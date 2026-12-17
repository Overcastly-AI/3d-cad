/**
 * The fillet/chamfer edge preview (FILLET-RULES): every edge the dialog's
 * selector takes, drawn before Apply with the shared edge highlight (brass,
 * the selection colour), and the edges the blend adds along a tangent chain in
 * the hover brass, so a pick that runs round a whole loop shows as one
 * (benchmark 2026-12, enclosure note 11). Presentational: the store holds the
 * answer.
 */
import { measure } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";

import { useEdgePreviewStore } from "../features/edgePreviewStore";
import { polylineSegments } from "../measure/geometry";
import { ANNOTATION_LAYER } from "./instruments";
import { concatPositions, HighlightLines } from "./overlaySegments";
import { useViewportPickStamp } from "./pickStamp";

export function EdgePreviewLayer() {
  const result = useEdgePreviewStore((s) => s.result);
  const invalidate = useThree((s) => s.invalidate);
  const [named, chained] = useMemo(() => {
    const edges = result?.edges ?? [];
    return [
      concatPositions(
        edges
          .filter((e) => !e.chained)
          .map((e) => polylineSegments(e.polyline)),
      ),
      concatPositions(
        edges.filter((e) => e.chained).map((e) => polylineSegments(e.polyline)),
      ),
    ];
  }, [result]);
  /** QA hook: how many edges the preview draws. */
  useViewportPickStamp("edgePreviewCount", result?.edges.length ?? null);
  useEffect(() => {
    invalidate();
  }, [named, chained, invalidate]);
  if (result === null) return null;
  return (
    <group userData={ANNOTATION_LAYER}>
      <HighlightLines
        positions={named}
        color={measure.edgeSelected}
        widthPx={measure.edgeWidthPx}
        xrayOpacity={measure.edgeXrayOpacity}
        renderOrder={2}
        raycastable={false}
      />
      <HighlightLines
        positions={chained}
        color={measure.edgeHover}
        widthPx={measure.edgeWidthPx}
        xrayOpacity={measure.edgeXrayOpacity}
        renderOrder={2}
        raycastable={false}
      />
    </group>
  );
}
