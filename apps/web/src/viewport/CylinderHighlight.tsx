/**
 * A cylindrical face lit as an assembly pick: the face itself washed and
 * traced, and its axis drawn through it (the axis is what the pick takes).
 * Display only; mount it inside the instance's transform group.
 */
import { measure } from "@loft/design/tokens";
import { useMemo } from "react";
import type { BufferGeometry } from "three";

import { type AxisCylinder, axisSegment } from "../assembly/cylinderFaces";
import { polylineSegments } from "../measure/geometry";
import { FaceTrace } from "./faceTrace";
import { Segments } from "./overlaySegments";

export interface CylinderHighlightProps {
  geometry: BufferGeometry | null;
  faceIndex: number;
  cylinder: AxisCylinder;
  /** Committed to the mate rather than merely hovered. */
  selected?: boolean;
}

export function CylinderHighlight({
  geometry,
  faceIndex,
  cylinder,
  selected = false,
}: CylinderHighlightProps) {
  const ordinals = useMemo(() => new Set([faceIndex]), [faceIndex]);
  const axis = useMemo(
    () => polylineSegments(axisSegment(cylinder)),
    [cylinder],
  );
  return (
    <>
      <FaceTrace
        geometry={geometry}
        faceOrdinals={ordinals}
        fill
        selected={selected}
      />
      <Segments
        positions={axis}
        color={selected ? measure.edgeSelected : measure.edgeHover}
        depthTest={false}
        renderOrder={4}
        raycastable={false}
      />
    </>
  );
}
