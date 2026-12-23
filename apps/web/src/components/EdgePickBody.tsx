/**
 * The Pick edges half of the Fillet and Chamfer dialogs: how many edges are
 * picked, and the picks by name, as SolidWorks lists the items to fillet.
 * Hovering (or tabbing to) a row lights its edge in the viewport; its cross
 * takes that pick back, which is also the way to drop one the camera hides. A
 * long list scrolls in place, so it never pushes the dialog's options away.
 */
import { CloseIcon, cx } from "@loft/design";

import type { LengthUnit } from "@loft/design";
import { useEdgePickStore } from "../features/edgePickStore";
import { CornerSwatch } from "./CornerSwatch";
import { type PickedEdgeRow, usePickedEdges } from "./usePickedEdges";

export function EdgePickBody({
  prefix,
  unit,
}: {
  prefix: "fillet" | "chamfer";
  unit: LengthUnit;
}) {
  const rows = usePickedEdges(unit);
  const overlayError = useEdgePickStore((s) => s.overlayError);
  const clearPicks = useEdgePickStore((s) => s.clearPicks);
  return (
    <>
      <div className="flex items-baseline justify-between">
        <p
          data-testid="selected-count"
          aria-live="polite"
          className="font-data text-sm text-mist"
        >
          {rows.length === 0
            ? "No edges picked"
            : rows.length === 1
              ? "1 edge picked"
              : `${rows.length} edges picked`}
        </p>
        <button
          type="button"
          data-testid={`${prefix}-pick-clear`}
          disabled={rows.length === 0}
          onClick={clearPicks}
          className="font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:text-gauge disabled:opacity-50"
        >
          Clear
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="font-body text-xs text-gauge">
          Click an edge, or a face for all its edges. Double-click an edge for
          its loop. A large upstream change can move a picked edge.
        </p>
      ) : (
        <>
          <ul
            aria-label="Picked edges"
            data-testid={`${prefix}-pick-chips`}
            className="flex max-h-[7.75rem] flex-col overflow-y-auto border border-hairline bg-carbide"
          >
            {rows.map((row, i) => (
              <EdgeRow
                key={row.key}
                row={row}
                testId={`${prefix}-pick-chips-${i}`}
                rowTestId={`${prefix}-pick-row-${i}`}
              />
            ))}
          </ul>
          <p className="font-body text-xs text-gauge">
            A large upstream change can move a picked edge.
          </p>
        </>
      )}
      {overlayError ? (
        <p
          role="alert"
          data-testid={`${prefix}-pick-error`}
          className="font-body text-xs text-flag"
        >
          {overlayError}
        </p>
      ) : null}
    </>
  );
}

function EdgeRow({
  row,
  testId,
  rowTestId,
}: {
  row: PickedEdgeRow;
  testId: string;
  rowTestId: string;
}) {
  const toggle = useEdgePickStore((s) => s.toggle);
  const setHoverEdge = useEdgePickStore((s) => s.setHoverEdge);
  const light = () => setHoverEdge(row.index ?? null);
  const unlight = () => setHoverEdge(null);
  const tangent = row.facts?.tangent ?? 0;
  return (
    <li
      data-testid={rowTestId}
      data-failed={row.failed || undefined}
      onPointerEnter={light}
      onPointerLeave={unlight}
      onFocus={light}
      onBlur={unlight}
      className="flex min-h-target-dense shrink-0 items-center gap-1.5 pl-2 font-data text-xs text-mist transition-colors duration-fast focus-within:bg-brass/15 hover:bg-brass/15"
    >
      <CornerSwatch corner={row.facts?.corner} />
      <span
        title={row.name}
        className={cx("min-w-0 flex-1 truncate", row.failed && "text-flag")}
      >
        {row.name}
      </span>
      {row.failed ? (
        <span className="shrink-0 text-flag">fails</span>
      ) : tangent > 0 ? (
        <span className="shrink-0 text-gauge">+{tangent} tangent</span>
      ) : null}
      <button
        type="button"
        aria-label={`Remove ${row.name}`}
        title={`Remove ${row.name}`}
        data-testid={testId}
        onClick={() => {
          toggle(row.signature);
          setHoverEdge(null);
        }}
        className="flex min-h-target-dense min-w-target-dense shrink-0 items-center justify-center text-gauge hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass"
      >
        <CloseIcon size={10} aria-hidden />
      </button>
    </li>
  );
}
