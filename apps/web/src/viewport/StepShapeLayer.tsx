/**
 * THE PART BEFORE A STEP, over the part as it is (docs/design/timeline, A-7):
 * the part now goes dim, the earlier part is a pale outline with a faint fill,
 * what the step added is brass and what it cut is blue. While a long part's
 * solids are being made, the faces of the step stand in for them.
 *
 * Each solid is laid over the last whole, not depth-sorted into it: the piece a
 * step cut lies inside the earlier part, and would be hidden there. So each
 * starts on a cleared depth buffer, and writes its own depth before its color,
 * which keeps its back faces from showing through its front ones.
 *
 * THE OUTLINE is every edge of the mesh drawn wide, but only outside the area
 * the solid covers, which the stencil holds: what is left is the outer half of
 * the edges on its rim. A cylinder's side has a rim and no B-rep edge.
 */
import { viewport } from "@loft/design/tokens";
import { useEffect, useMemo } from "react";
import {
  AlwaysStencilFunc,
  type BufferGeometry,
  KeepStencilOp,
  Material,
  MeshBasicMaterial,
  MeshMatcapMaterial,
  type Plane,
  ReplaceStencilOp,
  type WebGLRenderer,
  WireframeGeometry,
} from "three";

import type { ShapeBefore } from "../features/shapeBefore";
import { EDGE_CLEARANCE } from "./edgeClearance";
import { EdgeInk } from "./EdgeInk";
import { faceBoundaryEdges } from "./glbGeometry";
import { NO_RAYCAST } from "./pickRaycast";
import { useViewportPickStamp } from "./pickStamp";
import { useSectionClip } from "./sectionView";
import { studioMatcap } from "./studioMatcap";

/** After the grid, the marks and every other see-through surface. */
const ORDER = 100;
/** What the earlier part leaves in the stencil. */
const COVERED = 7;

const clearDepth = (renderer: WebGLRenderer) => renderer.clearDepth();

interface SolidProps {
  geometry: BufferGeometry;
  /** Where in the stack; each solid takes four places. */
  at: number;
  tint: string;
  opacity: number;
  edge: string;
  edgeOpacity?: number;
  edgePx?: number;
  outline?: { color: string; widthPx: number };
  clip: Plane | null;
}

function Solid({
  geometry,
  at,
  tint,
  opacity,
  edge,
  edgeOpacity = 1,
  edgePx = viewport.modelEdgeWidthPx,
  outline,
  clip,
}: SolidProps) {
  const [depth, fill] = useMemo(
    () => [
      new MeshBasicMaterial({ colorWrite: false, ...EDGE_CLEARANCE }),
      new MeshMatcapMaterial({
        matcap: studioMatcap(),
        transparent: true,
        depthWrite: false,
        ...EDGE_CLEARANCE,
      }),
    ],
    [],
  );
  const outlined = outline !== undefined;
  useEffect(() => {
    fill.color.set(tint);
    fill.opacity = opacity;
    for (const material of [depth, fill] as Material[]) {
      material.clippingPlanes = clip === null ? null : [clip];
      material.needsUpdate = true;
    }
    // See-through too, or it is drawn before the grid.
    depth.transparent = true;
    depth.stencilWrite = outlined;
    depth.stencilFunc = AlwaysStencilFunc;
    depth.stencilRef = COVERED;
    depth.stencilFail = KeepStencilOp;
    depth.stencilZFail = ReplaceStencilOp;
    depth.stencilZPass = ReplaceStencilOp;
  }, [depth, fill, tint, opacity, clip, outlined]);
  const edges = useMemo(() => faceBoundaryEdges(geometry), [geometry]);
  const rim = useMemo(
    () => (outlined ? new WireframeGeometry(geometry) : null),
    [geometry, outlined],
  );
  useEffect(
    () => () => {
      depth.dispose();
      fill.dispose();
    },
    [depth, fill],
  );
  useEffect(() => () => edges?.dispose(), [edges]);
  useEffect(() => () => rim?.dispose(), [rim]);
  const order = ORDER + at * 4;
  return (
    <>
      <mesh
        geometry={geometry}
        material={depth}
        renderOrder={order}
        raycast={NO_RAYCAST}
        onBeforeRender={clearDepth}
      />
      <mesh
        geometry={geometry}
        material={fill}
        renderOrder={order + 1}
        raycast={NO_RAYCAST}
      />
      {edges !== null ? (
        <EdgeInk
          geometry={edges}
          color={edge}
          // Below 1 it is see-through, and so drawn in its place.
          opacity={Math.min(edgeOpacity, 0.99)}
          widthPx={edgePx}
          clip={clip}
          renderOrder={order + 2}
        />
      ) : null}
      {rim !== null && outline !== undefined ? (
        <EdgeInk
          geometry={rim}
          color={outline.color}
          opacity={0.99}
          // The inner half falls on the solid and is not drawn.
          widthPx={outline.widthPx * 2}
          clip={clip}
          renderOrder={order + 3}
          outside={COVERED}
        />
      ) : null}
    </>
  );
}

export function StepShapeLayer({
  shape,
  now,
}: {
  shape: ShapeBefore;
  /** The part's mesh as it is, which this is drawn over. */
  now: BufferGeometry | null;
}) {
  const clip = useSectionClip();
  const look = viewport.stepShape;
  const { before, added, removed, faces, answer } = shape;
  // The meshes are kept for the next time, off the graphics card.
  useEffect(
    () => () => {
      for (const mesh of [before, added, removed, faces]) mesh?.dispose();
    },
    [before, added, removed, faces],
  );
  /** QA hooks: what is drawn, and which mesh of the earlier part. */
  useViewportPickStamp(
    "stepShape",
    [
      before && "before",
      added && "added",
      removed && "removed",
      faces && "faces",
    ]
      .filter(Boolean)
      .join(" "),
  );
  useViewportPickStamp("stepShapeBefore", answer.before_mesh_id);
  return (
    <group name="step-shape">
      {now !== null ? (
        <Solid
          key="now"
          geometry={now}
          at={0}
          {...look.now}
          edge={viewport.modelEdge}
          clip={clip}
        />
      ) : null}
      {before !== null ? (
        <Solid
          key="before"
          geometry={before}
          at={1}
          tint={look.before.tint}
          opacity={look.before.opacity}
          edge={look.before.edge}
          edgeOpacity={look.before.edgeOpacity}
          edgePx={1}
          outline={{
            color: look.before.outline,
            widthPx: look.before.outlinePx,
          }}
          clip={clip}
        />
      ) : null}
      {[
        { mesh: removed, ...look.removed },
        { mesh: added, ...look.added },
        { mesh: faces, ...(shape.cuts ? look.removed : look.added) },
      ].map(({ mesh, tint, edge }, index) =>
        mesh === null ? null : (
          <Solid
            key={index}
            geometry={mesh}
            at={2 + index}
            tint={tint}
            opacity={look.changeOpacity}
            edge={edge}
            clip={clip}
          />
        ),
      )}
    </group>
  );
}
