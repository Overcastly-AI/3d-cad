/**
 * THE MODEL'S EDGE INK — "shaded with edges", the SolidWorks and Fusion 360
 * default: dark, crisp B-rep edges over the shaded body (benchmark 2026-12,
 * top-15 item 15: "1 px grey on grey", the model "reads as a grey blob").
 *
 * A GL line is one device pixel whatever is asked of it (WebGL ignores
 * `linewidth`), so at deviceScaleFactor 2 the old overlay was half a CSS pixel
 * of #333B46 and vanished on the gold selection tint. `LineSegments2` draws
 * screen-space QUADS instead: a real CSS-pixel width from the token, and the
 * quads are fills, so the surface's polygon offset (`ModelMesh`'s
 * EDGE_CLEARANCE) keeps them in front of the faces they lie on.
 */
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { type BufferGeometry, NotEqualStencilFunc, type Plane } from "three";
import {
  LineMaterial,
  LineSegments2,
  LineSegmentsGeometry,
} from "three-stdlib";
import { NO_RAYCAST } from "./pickRaycast";

export interface EdgeInkProps {
  /**
   * A `LineSegments`-style geometry (position pairs, one per segment), or ink
   * already built from one ({@link inkSegments}), which its owner shares
   * between bodies and disposes.
   */
  geometry: BufferGeometry | LineSegmentsGeometry;
  color: string;
  widthPx: number;
  /** Below 1, the ink is transparent (a ghosted body). */
  opacity?: number;
  /** The section view's clip plane: ink on the removed side is not drawn. */
  clip?: Plane | null;
  /** Later than a see-through surface it lies on, which would wash it out. */
  renderOrder?: number;
  /**
   * Only where the stencil buffer is not this value, and over everything: an
   * outline around whatever wrote it.
   */
  outside?: number;
}

/** The screen-space quads for `edges`: one upload for every body sharing it. */
export function inkSegments(edges: BufferGeometry): LineSegmentsGeometry {
  const segments = new LineSegmentsGeometry();
  const position = edges.getAttribute("position");
  segments.setPositions(Array.from(position.array as ArrayLike<number>));
  return segments;
}

export function EdgeInk({
  geometry,
  color,
  widthPx,
  opacity = 1,
  clip = null,
  renderOrder = 0,
  outside,
}: EdgeInkProps) {
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const invalidate = useThree((s) => s.invalidate);
  const material = useMemo(
    () => new LineMaterial({ toneMapped: false, worldUnits: false }),
    [],
  );
  const shared = geometry instanceof LineSegmentsGeometry;
  const line = useMemo(
    () =>
      new LineSegments2(
        geometry instanceof LineSegmentsGeometry
          ? geometry
          : inkSegments(geometry),
        material,
      ),
    [geometry, material],
  );

  useEffect(() => {
    material.color.set(color);
    material.linewidth = widthPx;
    material.transparent = opacity < 1;
    material.opacity = opacity;
    material.depthWrite = opacity >= 1;
    material.resolution.set(width, height);
    material.depthTest = outside === undefined;
    material.stencilWrite = outside !== undefined;
    material.stencilFunc = NotEqualStencilFunc;
    material.stencilRef = outside ?? 0;
    invalidate();
  }, [material, color, widthPx, opacity, width, height, outside, invalidate]);

  useEffect(() => {
    material.clippingPlanes = clip === null ? null : [clip];
    material.needsUpdate = true;
    invalidate();
  }, [material, clip, invalidate]);

  useEffect(
    () => () => {
      if (!shared) line.geometry.dispose();
    },
    [line, shared],
  );
  useEffect(() => () => material.dispose(), [material]);

  // Not pickable: the pick overlays own the hit-test, and a raycast against
  // thousands of quads per pointer move would be pure cost.
  return (
    <primitive object={line} raycast={NO_RAYCAST} renderOrder={renderOrder} />
  );
}
