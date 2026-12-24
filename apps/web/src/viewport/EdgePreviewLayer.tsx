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

import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { useEdgePreviewStore } from "../features/edgePreviewStore";
import { polylineSegments } from "../measure/geometry";
import { ANNOTATION_LAYER } from "./instruments";
import { concatPositions, HighlightLines } from "./overlaySegments";
import { useViewportPickStamp } from "./pickStamp";

export function EdgePreviewLayer() {
  const result = useEdgePreviewStore((s) => s.result);
  const failure = useBlendPreviewStore((s) => s.failure);
  const invalidate = useThree((s) => s.invalidate);
  const [named, chained, failing] = useMemo(() => {
    const failed = new Set(failure?.edges);
    const all = result?.edges ?? [];
    const edges = all.filter((e) => !failed.has(e.index));
    return [
      concatPositions(
        edges
          .filter((e) => !e.chained)
          .map((e) => polylineSegments(e.polyline)),
      ),
      concatPositions(
        edges.filter((e) => e.chained).map((e) => polylineSegments(e.polyline)),
      ),
      concatPositions(
        all
          .filter((e) => failed.has(e.index))
          .map((e) => polylineSegments(e.polyline)),
      ),
    ];
  }, [result, failure]);
  /** QA hook: how many edges the preview draws. */
  useViewportPickStamp("edgePreviewCount", result?.edges.length ?? null);
  /** QA hook: how many of them the shaded preview says fail. */
  useViewportPickStamp("edgePreviewFailed", failure?.edges.length || null);
  useEffect(() => {
    invalidate();
  }, [named, chained, failing, invalidate]);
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
      {/* The edges the blend cannot be built on, in the alarm colour. They are
          usually picked too, so they draw over the pick highlight. */}
      <HighlightLines
        positions={failing}
        color={measure.edgeFailed}
        widthPx={measure.edgeWidthPx}
        xrayOpacity={1}
        renderOrder={8}
        raycastable={false}
      />
    </group>
  );
}
