/**
 * WHAT A FEATURE PATTERN OR A SCOPED REPEAT WILL MAKE (benchmark 2026-12b,
 * PATTERN-GHOST): the named features alone at every new place, not copies of
 * the whole body. Material the features ADD is warm brass, material they
 * REMOVE is the dark void of a cut, the same two readings the extrude ghost
 * has (`extrudeGhostAppearance`), so the preview never shows the opposite of
 * the result.
 *
 * The faces come from the drawn body's own mesh, so the ghost is the feature
 * the user sees, fillets and all, and nothing is asked of the kernel.
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  FrontSide,
  LineBasicMaterial,
  type Matrix4,
  MeshMatcapMaterial,
  type InstancedMesh,
  Vector3,
} from "three";

import type { ExtrudeOperation } from "../features/extrude";
import { extrudeGhostAppearance } from "./extrudeGhost";
import { subsetEdges, subsetSurface } from "./glbGeometry";
import { NO_RAYCAST } from "./pickRaycast";
import { useViewportPickStamp } from "./pickStamp";
import { studioMatcap } from "./studioMatcap";

/** Over the body, as the whole-body row ghost draws. */
const GHOST_RENDER_ORDER = 11;

export interface GhostFaces {
  /** Face ordinals of the features that add material. */
  added: ReadonlySet<number>;
  /** Face ordinals of the features that cut it away. */
  removed: ReadonlySet<number>;
}

export interface FeatureGhostsProps {
  /** The drawn body, whose face partition the ordinals name. */
  geometry: BufferGeometry;
  faces: GhostFaces;
  /** Where each copy goes, in the scene frame. */
  places: readonly Matrix4[];
}

/** The named faces as their own buffers, so disposing them leaves the body. */
export function ghostSurface(
  geometry: BufferGeometry,
  ordinals: ReadonlySet<number>,
): BufferGeometry | null {
  const shared = subsetSurface(geometry, ordinals);
  if (shared === null) return null;
  const normal = geometry.getAttribute("normal");
  if (normal !== undefined) shared.setAttribute("normal", normal);
  return shared.toNonIndexed();
}

/** `edges` once per place, in one buffer. */
export function repeatSegments(
  edges: BufferGeometry,
  places: readonly Matrix4[],
): Float32Array {
  const source = edges.getAttribute("position");
  const out = new Float32Array(source.count * 3 * places.length);
  const point = new Vector3();
  let at = 0;
  for (const place of places) {
    for (let i = 0; i < source.count; i += 1) {
      point.fromBufferAttribute(source, i).applyMatrix4(place).toArray(out, at);
      at += 3;
    }
  }
  return out;
}

export function FeatureGhosts({ geometry, faces, places }: FeatureGhostsProps) {
  const { added, removed } = faces;
  const kinds = [added.size > 0 && "added", removed.size > 0 && "removed"];
  useViewportPickStamp("featureGhostCopies", places.length);
  useViewportPickStamp(
    "featureGhostKinds",
    kinds.filter(Boolean).join(" ") || null,
  );
  // Read off the drawn lines, not off the count and spacing that made them, so
  // a picture that stops following its inputs shows.
  const addedLines = useGhostLines(geometry, added, places);
  const removedLines = useGhostLines(geometry, removed, places);
  const reach = useMemo(() => {
    const box = new Box3();
    let segments = 0;
    for (const lines of [addedLines, removedLines]) {
      const drawn = lines?.getAttribute("position");
      if (!(drawn instanceof BufferAttribute)) continue;
      segments += drawn.count / 2;
      box.union(new Box3().setFromBufferAttribute(drawn));
    }
    if (segments === 0) return null;
    const size = box.getSize(new Vector3());
    const span = Math.max(size.x, size.y, size.z);
    return { segments, spanMm: Math.round(span * 100) / 100 };
  }, [addedLines, removedLines]);
  useViewportPickStamp("featureGhostSegments", reach?.segments ?? null);
  useViewportPickStamp("featureGhostSpanMm", reach?.spanMm ?? null);
  return (
    <group name="feature-ghosts">
      <GhostSet
        geometry={geometry}
        ordinals={added}
        lines={addedLines}
        places={places}
        operation="add"
      />
      <GhostSet
        geometry={geometry}
        ordinals={removed}
        lines={removedLines}
        places={places}
        operation="cut"
      />
    </group>
  );
}

/** The outline of the named faces at every place, disposed with its inputs. */
function useGhostLines(
  geometry: BufferGeometry,
  ordinals: ReadonlySet<number>,
  places: readonly Matrix4[],
): BufferGeometry | null {
  const lines = useMemo(() => {
    const edges = ordinals.size === 0 ? null : subsetEdges(geometry, ordinals);
    if (edges === null) return null;
    const out = new BufferGeometry();
    out.setAttribute(
      "position",
      new BufferAttribute(repeatSegments(edges, places), 3),
    );
    edges.dispose();
    return out;
  }, [geometry, ordinals, places]);
  useEffect(() => () => lines?.dispose(), [lines]);
  return lines;
}

function GhostSet({
  geometry,
  ordinals,
  lines,
  places,
  operation,
}: {
  geometry: BufferGeometry;
  ordinals: ReadonlySet<number>;
  lines: BufferGeometry | null;
  places: readonly Matrix4[];
  operation: ExtrudeOperation;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const meshRef = useRef<InstancedMesh>(null);

  const surface = useMemo(
    () => (ordinals.size === 0 ? null : ghostSurface(geometry, ordinals)),
    [geometry, ordinals],
  );
  useEffect(() => () => surface?.dispose(), [surface]);

  const [fill, ink] = useMemo(() => {
    const look = extrudeGhostAppearance(operation);
    const fill = new MeshMatcapMaterial({ matcap: studioMatcap() });
    fill.color.set(look.surfaceTint);
    fill.transparent = true;
    fill.opacity = look.surfaceOpacity;
    fill.depthWrite = false;
    fill.depthTest = false;
    // These are the body's own faces: a cut's already look into the void, so
    // the front side is the cavity wall (a sketch ghost is a closed solid and
    // needs its back side for that).
    fill.side = FrontSide;
    const ink = new LineBasicMaterial({ color: look.edgeColor });
    ink.transparent = true;
    ink.opacity = look.edgeOpacity;
    ink.depthWrite = false;
    ink.depthTest = false;
    return [fill, ink] as const;
  }, [operation]);
  useEffect(
    () => () => {
      fill.dispose();
      ink.dispose();
    },
    [fill, ink],
  );

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (mesh !== null) {
      places.forEach((place, i) => mesh.setMatrixAt(i, place));
      mesh.instanceMatrix.needsUpdate = true;
      // The camera re-fit reads the box, which three caches on the mesh.
      mesh.computeBoundingBox();
    }
    invalidate();
  }, [places, surface, invalidate]);

  if (surface === null || lines === null || places.length === 0) return null;
  return (
    <>
      <instancedMesh
        // A new count is a new instance buffer.
        key={places.length}
        ref={meshRef}
        args={[surface, fill, places.length]}
        raycast={NO_RAYCAST}
        renderOrder={GHOST_RENDER_ORDER}
        frustumCulled={false}
        dispose={null}
      />
      <lineSegments
        geometry={lines}
        material={ink}
        raycast={NO_RAYCAST}
        renderOrder={GHOST_RENDER_ORDER + 1}
        frustumCulled={false}
        dispose={null}
      />
    </>
  );
}
