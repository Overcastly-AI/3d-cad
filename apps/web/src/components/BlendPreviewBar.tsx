/**
 * The shaded preview's line in the Fillet and Chamfer footers: the Preview box
 * (SolidWorks' Full preview), what is on screen, and why there is nothing to
 * show. It sits in the pinned footer, so a radius that cannot be built is said
 * where it is always in sight, however long the edge list above has grown.
 */
import { Checkbox } from "@loft/design";
import type { LengthUnit } from "@loft/design";
import { useEffect, useMemo } from "react";

import type { BlendCorner } from "../api/edgePreview";
import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { blendFailureText } from "../features/edgeNames";
import { useEdgePreviewStore } from "../features/edgePreviewStore";
import { CornerSwatch } from "./CornerSwatch";
import { usePickedEdges } from "./usePickedEdges";

const LEGEND: readonly BlendCorner[] = ["concave", "convex", "mixed"];

export function BlendPreviewBar({
  prefix,
  sizeMm,
  unit,
}: {
  prefix: "fillet" | "chamfer";
  /** The size the form carries, mm; null while it is not a number. */
  sizeMm: number | null;
  unit: LengthUnit;
}) {
  const setSize = useBlendPreviewStore((s) => s.setSize);
  useEffect(() => {
    setSize(sizeMm !== null && sizeMm > 0 ? sizeMm : null);
  }, [sizeMm, setSize]);
  useEffect(() => () => setSize(null), [setSize]);

  const enabled = useBlendPreviewStore((s) => s.enabled);
  const setEnabled = useBlendPreviewStore((s) => s.setEnabled);
  const updating = useBlendPreviewStore((s) => s.updating);
  const busy = useBlendPreviewStore((s) => s.busy);
  const shown = useBlendPreviewStore((s) => s.shown);
  const corners = useMemo(() => {
    const present = new Set(shown?.faces.values());
    return LEGEND.filter((corner) => present.has(corner));
  }, [shown]);
  return (
    <div className="flex flex-col border border-b-0 border-hairline bg-anvil px-3 py-1">
      <div className="flex items-center justify-between gap-2">
        <Checkbox
          label="Preview"
          data-testid={`${prefix}-preview-toggle`}
          checked={enabled}
          onChange={setEnabled}
        />
        <span
          role="status"
          data-testid={`${prefix}-preview-state`}
          className="flex items-center gap-2 font-data text-xs text-gauge"
        >
          {!enabled
            ? null
            : busy
              ? "Preview busy, retrying…"
              : updating
                ? "Updating…"
                : corners.map((corner) => (
                    <span key={corner} className="flex items-center gap-1">
                      <CornerSwatch corner={corner} />
                      {corner}
                    </span>
                  ))}
        </span>
      </div>
      {enabled ? <Failure prefix={prefix} unit={unit} /> : null}
    </div>
  );
}

function Failure({
  prefix,
  unit,
}: {
  prefix: "fillet" | "chamfer";
  unit: LengthUnit;
}) {
  const failure = useBlendPreviewStore((s) => s.failure);
  const result = useEdgePreviewStore((s) => s.result);
  const failed = usePickedEdges(unit).filter((row) => row.failed);
  // A selection that takes nothing is already said beside the selection.
  if (failure === null || result?.error || result?.warning) return null;
  // The edge list for this selection is still on its way: the one held is the
  // last selection's, and would name or count the wrong edges.
  const listed = new Set(result?.edges.map((edge) => edge.index));
  if (result !== null && failure.edges.some((index) => !listed.has(index)))
    return null;
  return (
    <p
      role="alert"
      data-testid={`${prefix}-preview-failure`}
      className="pb-1 font-body text-xs text-flag"
    >
      {blendFailureText(failure, {
        picked: failed.map((row) => row.short),
        of: result?.edges.length ?? failure.edges.length,
        chamfer: prefix === "chamfer",
        unit,
      })}
    </p>
  );
}
