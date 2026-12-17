/**
 * The drafted body as a ghost over the part while the Draft command is open
 * (benchmark 2026-12, enclosure 1). See `draftGhost.ts` for the geometry.
 *
 * Drawn the way the extrude ghost is: an X-ray (`depthTest: false`), because a
 * positive draft moves the walls INTO the body, where a depth-tested ghost
 * would be hidden by the very material it is about to remove. It takes no
 * pointer: the picks stay on the real faces underneath, and it does not
 * steer the camera (see the group's tag below).
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { EdgesGeometry, LineBasicMaterial, MeshMatcapMaterial } from "three";

import type { PlanarFaceSignature } from "../api/parts";
import { buildDraftGhost, type DraftGhostNeutral } from "./draftGhost";
import { extrudeGhostAppearance } from "./extrudeGhost";
import { ANNOTATION_LAYER } from "./instruments";
import { usePartViewStore } from "./partView";
import { useViewportPickStamp } from "./pickStamp";
import { studioMatcap } from "./studioMatcap";

export interface DraftPreviewProps {
  faces: readonly PlanarFaceSignature[];
  neutral: DraftGhostNeutral;
  angleDeg: number;
}

const noRaycast = () => null;

export function DraftPreview({ faces, neutral, angleDeg }: DraftPreviewProps) {
  const invalidate = useThree((state) => state.invalidate);
  const body = usePartViewStore((state) => state.pickGeometry);
  const { base, offsetMm, flip } = neutral;
  const built = useMemo(
    () =>
      body === null
        ? null
        : buildDraftGhost(body, faces, { base, offsetMm, flip }, angleDeg),
    [body, faces, base, offsetMm, flip, angleDeg],
  );
  const ghost = built?.geometry ?? null;
  // QA hook: how many drawn vertices the draft moves (0 = nothing previewed).
  useViewportPickStamp("draftGhostMoved", built === null ? null : built.moved);
  const edges = useMemo(
    () => (ghost === null ? null : new EdgesGeometry(ghost, 25)),
    [ghost],
  );
  const appearance = extrudeGhostAppearance("add");
  const surface = useMemo(() => {
    const material = new MeshMatcapMaterial({ matcap: studioMatcap() });
    material.color.set(appearance.surfaceTint);
    material.transparent = true;
    material.opacity = appearance.surfaceOpacity;
    material.depthWrite = false;
    material.depthTest = false;
    return material;
  }, [appearance.surfaceTint, appearance.surfaceOpacity]);
  const line = useMemo(() => {
    const material = new LineBasicMaterial({ color: appearance.edgeColor });
    material.transparent = true;
    material.opacity = appearance.edgeOpacity;
    material.depthWrite = false;
    material.depthTest = false;
    return material;
  }, [appearance.edgeColor, appearance.edgeOpacity]);

  useEffect(() => {
    invalidate();
    return () => {
      ghost?.dispose();
      edges?.dispose();
      invalidate();
    };
  }, [ghost, edges, invalidate]);
  useEffect(
    () => () => {
      surface.dispose();
      line.dispose();
    },
    [surface, line],
  );

  if (ghost === null || edges === null) return null;
  return (
    // An ANNOTATION to the command layer's framing: the ghost changes on every
    // step of a gauge drag, and a proposal box that grew with it would re-fit
    // the camera mid-drag and slide the grip out from under the pointer. The
    // drafted body stays inside the body it drafts, so it never needs framing.
    <group
      name="draft-ghost"
      userData={{ ...ANNOTATION_LAYER, draftGhost: true }}
    >
      <mesh geometry={ghost} material={surface} raycast={noRaycast} />
      <lineSegments geometry={edges} material={line} raycast={noRaycast} />
    </group>
  );
}
