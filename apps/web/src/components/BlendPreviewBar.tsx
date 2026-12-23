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
import { edgesInWords } from "../features/edgeNames";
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
  const at = prefix === "fillet" ? "at this radius" : "at this distance";
  const count = failure.edges.length;
  const which =
    failed.length > 0
      ? `${edgesInWords(failed.map((row) => row.short))} ${failed.length === 1 ? "fails" : "fail"} ${at}.`
      : count > 0
        ? `${count} of ${result?.edges.length ?? count} edges ${count === 1 ? "fails" : "fail"} ${at}, marked in the view.`
        : null;
  return (
    <p
      role="alert"
      data-testid={`${prefix}-preview-failure`}
      className="pb-1 font-body text-xs text-flag"
    >
      {which !== null ? (
        <strong className="block font-medium">{which}</strong>
      ) : null}
      {failure.message}
    </p>
  );
}
