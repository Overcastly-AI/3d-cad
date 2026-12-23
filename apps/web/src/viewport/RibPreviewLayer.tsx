/**
 * The rib about to exist (RIB-WEB), drawn over the body while the Rib editor is
 * open. The mesh is the kernel's own (`ribPreviewStore`), so where it stops is
 * where the feature stops. Drawn as the extrude ghost is: an X-ray, because a
 * rib sits down inside a housing, behind the walls that hold it.
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BufferGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  MeshMatcapMaterial,
} from "three";

import type { RibPreviewResult } from "../api/ribPreview";
import { useRibPreviewStore } from "../features/ribPreviewStore";
import { occtToSceneTuple } from "../sketch/plane";
import { extrudeGhostAppearance } from "./extrudeGhost";
import { ANNOTATION_LAYER } from "./instruments";
import { useViewportPickStamp } from "./pickStamp";
import { studioMatcap } from "./studioMatcap";

const noRaycast = () => null;

/** The preview's triangles and edges in the scene's frame. */
export function ribGhostGeometry(result: RibPreviewResult): {
  surface: BufferGeometry;
  lines: BufferGeometry;
} {
  const soup: number[] = [];
  for (let i = 0; i + 2 < result.triangles.length; i += 3) {
    const [x = 0, y = 0, z = 0] = result.triangles.slice(i, i + 3);
    soup.push(...occtToSceneTuple([x, y, z]));
  }
  const segments: number[] = [];
  for (const edge of result.edges) {
    for (let i = 1; i < edge.length; i += 1) {
      for (const p of [edge[i - 1], edge[i]]) {
        if (p !== undefined)
          segments.push(...occtToSceneTuple([p.x, p.y, p.z]));
      }
    }
  }
  const surface = new BufferGeometry();
  surface.setAttribute("position", new Float32BufferAttribute(soup, 3));
  surface.computeVertexNormals();
  const lines = new BufferGeometry();
  lines.setAttribute("position", new Float32BufferAttribute(segments, 3));
  return { surface, lines };
}

export function RibPreviewLayer() {
  const invalidate = useThree((state) => state.invalidate);
  const result = useRibPreviewStore((s) => s.result);
  const drawn = useMemo(
    () =>
      result === null || result.triangles.length === 0
        ? null
        : ribGhostGeometry(result),
    [result],
  );
  /** QA hook: the volume of the rib on screen, or null with none drawn. */
  useViewportPickStamp(
    "ribPreviewVolume",
    drawn === null || result === null ? null : result.volume_mm3,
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
      drawn?.surface.dispose();
      drawn?.lines.dispose();
      invalidate();
    };
  }, [drawn, invalidate]);
  useEffect(
    () => () => {
      surface.dispose();
      line.dispose();
    },
    [surface, line],
  );
  if (drawn === null) return null;
  return (
    // An annotation: a rib grows inside the part, so it never needs framing.
    <group name="rib-ghost" userData={ANNOTATION_LAYER}>
      <mesh geometry={drawn.surface} material={surface} raycast={noRaycast} />
      <lineSegments
        geometry={drawn.lines}
        material={line}
        raycast={noRaycast}
      />
    </group>
  );
}
