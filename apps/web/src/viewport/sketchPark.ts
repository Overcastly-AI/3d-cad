/**
 * WHERE THE CAMERA PARKS WHEN A SKETCH OPENS (SKETCH-VIEW): square on to the
 * plane, under a PARALLEL projection, framed on the part and the geometry
 * already there, as Fusion's and SolidWorks' sketch views are. In perspective a
 * body behind or in front of the plane is drawn at another scale than the
 * sketch, so an edge under the cursor was not where the sketch said it was.
 *
 * The default frame is the plane's own: a fixed sheet about a datum's origin,
 * or the picked face and its surroundings. It is kept while the part fits in
 * it (a small part keeps room to draw round it, the rule `standoff.ts` has for
 * the plane pick); otherwise the part is centred in the part of the canvas the
 * panels leave clear. Pure, so the rule is testable without a GPU.
 */
import { type Box3, Vector3 } from "three";

import {
  type CameraPose,
  type PlaneBasis,
  planeCameraPose,
  type SketchPlaneSpec,
} from "../sketch/plane";
import {
  SKETCH_CAMERA_DISTANCE_MM,
  SKETCH_CAMERA_FOV_DEG,
} from "../sketch/origin";
import { fitZoom, type Rect, targetShift } from "./fitFraming";
import {
  distanceForOrthoZoom,
  orthoClipPlanes,
  orthoZoomForDistance,
} from "./projection";
import { boxCornersInCameraAxes, frameOverrun } from "./standoff";

/**
 * How much MORE than the picked face its frame shows, so the face's outline
 * and what lies beyond it say where you are.
 */
const FACE_FRAME_MARGIN = 1.7;
/** Never a smaller frame than this standoff gives (mm): a tiny face. */
const MIN_FACE_CAMERA_MM = 45;
/**
 * A part this many face-widths across is not framed for a sketch on that face:
 * a 5 mm boss on a 400 mm plate would be a speck.
 */
const SMALL_FACE_RATIO = 4;
/** Room left round a framed part, to draw and to dimension in. */
const PART_MARGIN = 1.2;

export interface SketchPark extends CameraPose {
  /** Pixels per mm. */
  zoom: number;
  /** Half the canvas's height at that zoom, in mm. */
  halfHeightMm: number;
  near: number;
  far: number;
}

/** The side of the square with the picked face's area; 0 for a datum plane. */
function faceSpanMm(plane: SketchPlaneSpec): number {
  return plane.kind === "on_face"
    ? Math.sqrt(Math.max(plane.signature.area_mm2, 0))
    : 0;
}

/** The standoff whose 40-degree frame is the plane's own default frame. */
function defaultDistanceMm(faceSpan: number): number {
  if (!(faceSpan > 0)) return SKETCH_CAMERA_DISTANCE_MM;
  const tan = Math.tan((SKETCH_CAMERA_FOV_DEG * Math.PI) / 360);
  return Math.max(MIN_FACE_CAMERA_MM, (faceSpan * FACE_FRAME_MARGIN) / 2 / tan);
}

export function sketchPark(
  plane: SketchPlaneSpec,
  basis: PlaneBasis,
  /** The body, the drawn sketches and this sketch's own ink; may be empty. */
  subject: Box3,
  framing: { canvas: Rect; free: Rect } | null,
  canvasHeightPx: number,
): SketchPark {
  const faceSpan = faceSpanMm(plane);
  const heightPx = Math.max(canvasHeightPx, 1);
  const target = new Vector3(...basis.origin);
  let zoom = orthoZoomForDistance(
    heightPx,
    defaultDistanceMm(faceSpan),
    SKETCH_CAMERA_FOV_DEG,
  );
  const right = new Vector3(...basis.u);
  const up = new Vector3(...basis.v);
  const normal = new Vector3(...basis.normal);
  const corners = (about: Vector3) =>
    boxCornersInCameraAxes(subject, about, right, up, normal);

  const extents = corners(target);
  const width = (axis: "a" | "b") =>
    Math.max(...extents.map((p) => p[axis])) -
    Math.min(...extents.map((p) => p[axis]));
  const smallFace =
    faceSpan > 0 &&
    extents.length > 0 &&
    Math.max(width("a"), width("b")) > SMALL_FACE_RATIO * faceSpan;
  const overrun = frameOverrun(extents, framing, {
    kind: "orthographic",
    zoom,
  });
  if (framing !== null && overrun > 1 && !smallFace) {
    // Centre the part on the plane; its depth never enters a parallel frame.
    const center = subject.getCenter(new Vector3());
    center.addScaledVector(normal, -center.clone().sub(target).dot(normal));
    const solved = fitZoom(corners(center), framing.free) / PART_MARGIN;
    if (solved > 0) {
      zoom = Math.min(zoom, solved);
      const shift = targetShift(framing.canvas, framing.free, {
        width: framing.canvas.width / zoom,
        height: framing.canvas.height / zoom,
      });
      target
        .copy(center)
        .addScaledVector(right, shift.right)
        .addScaledVector(up, shift.up);
    }
  }

  // Outside the part whichever side of the plane it is on, so an orbit in the
  // sketch turns about it rather than inside it.
  const depth = extents.reduce((far, p) => Math.max(far, Math.abs(p.c)), 0);
  const distance = Math.max(
    distanceForOrthoZoom(heightPx, zoom, SKETCH_CAMERA_FOV_DEG),
    2 * depth,
  );
  const reach = subject.isEmpty() ? 0 : subject.getSize(new Vector3()).length();
  return {
    ...planeCameraPose(
      { ...basis, origin: [target.x, target.y, target.z] },
      distance,
    ),
    zoom,
    halfHeightMm: heightPx / zoom / 2,
    ...orthoClipPlanes(distance, Math.max(distance, reach)),
  };
}
