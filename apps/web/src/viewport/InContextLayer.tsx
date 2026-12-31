/**
 * EDIT IN PLACE, the scene half (ASM-A3-IN-CONTEXT): the assembly's other
 * components drawn ghosted around the part being edited, at their solved
 * poses relative to it, as Fusion 360 dims the rest of the assembly while a
 * component is active.
 *
 * While the sketcher's Project tool is armed, each component offers its
 * straight and circular edges through the SAME pick overlay a mate axis uses
 * (`InstanceMateOverlay`, riding the component's pose). A click projects that
 * edge into the sketch as an in-context link: the edge is carried into this
 * part's frame for the first draw, and the link stores it in the component's
 * own frame for geometry to follow.
 */
import { assembly, viewport } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Color, MeshMatcapMaterial } from "three";

import { placementToScene } from "../assembly/placement";
import {
  carryOverlayEdge,
  type ContextComponent,
  inContextLink,
} from "../assembly/inContext";
import type { ContextEdge } from "../sketch/projectActions";
import { useSketchStore } from "../sketch/store";
import type { InContextSession } from "../routes/part/useInContext";
import { occurrenceTints } from "../assembly/usePartColours";
import { EDGE_CLEARANCE } from "./edgeClearance";
import { EdgeInk } from "./EdgeInk";
import { colouredSurface } from "./faceColours";
import { faceCount } from "./glbGeometry";
import { InstanceMateOverlay } from "./InstanceMateOverlay";
import { NO_RAYCAST } from "./pickRaycast";
import { studioMatcap } from "./studioMatcap";

/** Over every faded surface, and under all that is drawn on top on purpose. */
const INK_ORDER = 0.5;
const WHITE = new Color("#ffffff");

const fadedFaces = new WeakMap<
  ReadonlyMap<number, string>,
  ReadonlyMap<number, string>
>();

/** The same for a part colored by face: one map, so one mesh, per part. */
function fadedTints(tints: ReadonlyMap<number, string>) {
  let made = fadedFaces.get(tints);
  if (made === undefined) {
    made = new Map([...tints].map(([face, tint]) => [face, faded(tint)]));
    fadedFaces.set(tints, made);
  }
  return made;
}

/** A component's own color, washed toward white (`assembly.context`). */
export function faded(tint: string): string {
  return `#${new Color(tint).lerp(WHITE, assembly.context.wash).getHexString()}`;
}

function ContextComponentGhost({
  session,
  component,
  projecting,
  hovered,
  onHover,
}: {
  session: InContextSession;
  component: ContextComponent;
  projecting: boolean;
  hovered: number | null;
  onHover: (index: number | null) => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const geometry = session.geometryOf(component);
  const colours = session.colours.get(component.partId);
  const { meshId, oppositeHand } = component;
  const surface = useMemo(() => {
    const own = occurrenceTints(colours, meshId, oppositeHand);
    if (geometry === null || own === null) return geometry?.surface ?? null;
    if (faceCount(geometry.surface) !== own.count) return geometry.surface;
    return colouredSurface(geometry.surface, fadedTints(own.tints));
  }, [colours, geometry, meshId, oppositeHand]);
  // The part's own studio material: the scene has no lamps, so a lit material
  // drew these nearly black.
  const material = useMemo(
    () =>
      new MeshMatcapMaterial({
        matcap: studioMatcap(),
        transparent: true,
        opacity: assembly.context.surfaceOpacity,
        depthWrite: false,
        ...EDGE_CLEARANCE,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  const inFaces = surface !== geometry?.surface;
  useEffect(() => {
    material.color.set(faded(colours?.tint ?? assembly.restTint));
    material.vertexColors = inFaces;
    material.needsUpdate = true;
    invalidate();
  }, [material, colours, inFaces, invalidate]);
  const transform = placementToScene(component.placement);
  const overlay = session.overlays.get(component.partId) ?? null;
  const onPickAxis = useCallback(
    (index: number) => {
      const picked = overlay?.edges[index];
      if (picked === undefined) return;
      const edge: ContextEdge = {
        ...carryOverlayEdge(picked, component.placement),
        inContext: inContextLink({
          assemblyId: session.assemblyId,
          hostOccurrenceId: session.hostOccurrenceId,
          component,
          edge: picked,
        }),
      };
      useSketchStore.getState().projectEdge(edge, "");
    },
    [overlay, component, session.assemblyId, session.hostOccurrenceId],
  );
  if (geometry === null || surface === null) return null;
  return (
    <>
      <group
        position={transform.position}
        quaternion={transform.quaternion}
        userData={{ inContextComponent: component.occurrenceId }}
      >
        <mesh geometry={surface} material={material} raycast={NO_RAYCAST} />
        <EdgeInk
          geometry={geometry.edges}
          color={assembly.instanceEdge}
          widthPx={viewport.modelEdgeWidthPx}
          opacity={assembly.context.edgeOpacity}
          renderOrder={INK_ORDER}
        />
      </group>
      {projecting && overlay !== null ? (
        <InstanceMateOverlay
          instanceId={component.occurrenceId}
          transform={transform}
          geometry={geometry.surface}
          tool="concentric"
          straightEdges
          overlay={overlay}
          selected={NONE_SELECTED}
          hovered={hovered}
          onHover={onHover}
          onPickFace={() => undefined}
          onPickAxis={onPickAxis}
        />
      ) : null}
    </>
  );
}

const NONE_SELECTED: ReadonlySet<number> = new Set();

export function InContextLayer({
  session,
  drawing,
}: {
  session: InContextSession | null;
  /** Sketching: Project may be armed. */
  drawing: boolean;
}) {
  const projecting = useSketchStore((s) => s.tool === "project") && drawing;
  const [hover, setHover] = useState<{ id: string; index: number } | null>(
    null,
  );
  if (session === null) return null;
  return (
    <>
      {session.components.map((component) => (
        <ContextComponentGhost
          key={component.occurrenceId}
          session={session}
          component={component}
          projecting={projecting}
          hovered={hover?.id === component.occurrenceId ? hover.index : null}
          onHover={(index) =>
            setHover(
              index === null ? null : { id: component.occurrenceId, index },
            )
          }
        />
      ))}
    </>
  );
}
