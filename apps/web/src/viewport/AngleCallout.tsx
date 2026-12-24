/**
 * What a line's angle cell is measured from, drawn at the corner for as long
 * as the box is up (LINE-ANGLE-REFERENCE): the reference ray (the sketch X
 * axis, or back along the last segment), the arc from it to the line, and the
 * reference's name. The angle is relative to the last line, as Fusion's is,
 * and a number typed the absolute way made a wrong profile with nothing on
 * screen to say so.
 */
import { sketch } from "@loft/design/tokens";
import { Html } from "@react-three/drei";
import { useMemo } from "react";

import {
  angleWitness,
  X_AXIS_REFERENCE,
  type AngleReference,
} from "../sketch/drawDimensions";
import { planeToWorld, type PlaneBasis, type Point2D } from "../sketch/plane";
import { SNAP_TOLERANCE_PX } from "../sketch/snap";
import { useSketchStore } from "../sketch/store";
import { DIMENSION_TAG_Z_RANGE } from "./drawTag";
import { segmentPositions } from "./drawWitness";
import { InkSegments } from "./sketchInk";

/** The arc's radius on screen; a shorter line takes 0.4 of its length. */
const ARC_PX = 56;

/** The reference in the user's words. */
export const angleReferenceName = (reference: AngleReference): string =>
  reference.entity === X_AXIS_REFERENCE.entity ? "X axis" : "last line";

export function AngleCallout({
  from,
  to,
  reference,
  basis,
}: {
  from: Point2D;
  to: Point2D;
  reference: AngleReference;
  basis: PlaneBasis;
}) {
  // The aim's tolerance is a fixed screen distance, so it gives the scale.
  const toleranceMm = useSketchStore((state) => state.aimToleranceMm);
  const maxRadiusMm =
    toleranceMm > 0 ? (ARC_PX / SNAP_TOLERANCE_PX) * toleranceMm : Infinity;
  const segments = useMemo(
    () => angleWitness(from, to, reference.direction, maxRadiusMm),
    [from, to, reference, maxRadiusMm],
  );
  const positions = useMemo(
    () => segmentPositions(segments, basis),
    [segments, basis],
  );
  const ray = segments[0];
  if (ray === undefined) return null;
  return (
    <>
      <InkSegments positions={positions} color={sketch.glyphDimension} onTop />
      <Html
        position={planeToWorld(basis, ray[1])}
        center
        zIndexRange={DIMENSION_TAG_Z_RANGE}
        style={{ pointerEvents: "none" }}
      >
        <span
          className="whitespace-nowrap border border-hairline bg-anvil px-1 font-body text-2xs text-mist"
          data-testid="angle-reference"
          data-reference={reference.entity}
        >
          ∠ from {angleReferenceName(reference)}
        </span>
      </Html>
    </>
  );
}
