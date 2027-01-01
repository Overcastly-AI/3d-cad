import { cx, volumeUnitLabel } from "@loft/design";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import type { FeatureRowPlace } from "../../features/partBrowser";
import { useStepShapeStore } from "../../features/shapeBefore";
import { type StepKind, stepWords } from "../../features/stepWords";
import { formatVolume } from "../../lib/format";
import { useReadoutUnits } from "../../units/documentUnit";
import type { markState } from "./TimelineMark";

/** Clear of the frame's own edge. */
const INSET = 8;

/**
 * What one step did, over its mark: its name, what it is, and what is wrong
 * with it. The mark's own accessible name says the same, so it is hidden from
 * a screen reader.
 */
export function StepCard({
  row,
  at,
  count,
  kind,
  state: { suppressed, errored, reason, lost, status },
  rolledBack,
  scoped,
  over,
  note,
}: {
  row: FeatureRowPlace;
  at: number;
  count: number;
  kind: StepKind;
  state: ReturnType<typeof markState>;
  rolledBack: boolean;
  scoped: boolean;
  /** What it stands over. */
  over: () => Element | null | undefined;
  /** A last line of its own, for what the hand is doing. */
  note?: ReactNode;
}) {
  const { unit, places } = useReadoutUnits();
  const change = useStepShapeStore(({ shown }) =>
    shown?.featureId === row.feature.id ? shown.answer : null,
  );
  const card = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(INSET);
  // Again on every render: the way may have scrolled under it.
  useLayoutEffect(() => {
    const frame = card.current?.offsetParent?.getBoundingClientRect();
    const mark = over()?.getBoundingClientRect();
    if (frame === undefined || mark === undefined || card.current === null)
      return;
    const width = card.current.offsetWidth;
    const middle = mark.left + mark.width / 2 - frame.left;
    setLeft(
      Math.max(
        INSET,
        Math.min(middle - width / 2, frame.width - width - INSET),
      ),
    );
  });
  const wrong = errored
    ? (reason ?? "Failed to build")
    : (lost?.sentence ?? null);
  const quiet = rolledBack
    ? "Not built: past the stop"
    : status === "skipped"
      ? "Waiting for a step that failed"
      : suppressed
        ? "Suppressed: skipped"
        : null;
  return (
    <div
      ref={card}
      aria-hidden
      data-testid="timeline-card"
      style={{ left }}
      className="pointer-events-none absolute bottom-full z-band mb-2 max-w-xs border border-etch bg-anvil px-3 py-2 font-body text-xs text-mist shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
    >
      <div className="truncate text-sm">{row.feature.name}</div>
      <div
        className={cx(
          kind === "removes" && !rolledBack && !suppressed && "text-cut",
        )}
      >
        {stepWords(row.feature.feature, unit, places)}
      </div>
      {(["added", "removed"] as const).map((way) => {
        const mm3 = change?.[`${way}_mm3`] ?? 0;
        return mm3 > 0 ? (
          <div
            key={way}
            data-testid={`timeline-card-${way}`}
            className={way === "added" ? "text-brass" : "text-cut"}
          >
            {way === "added" ? "Adds" : "Removes"}{" "}
            {formatVolume(mm3, unit, places)} {volumeUnitLabel(unit)}
          </div>
        ) : null;
      })}
      {wrong !== null ? <div className="text-flag">{wrong}</div> : null}
      {quiet !== null ? <div className="text-gauge">{quiet}</div> : null}
      {scoped ? (
        <div className="text-brass">In scope for the open command</div>
      ) : null}
      <div className="text-gauge">
        Step {at + 1} of {count}
      </div>
      {note === undefined ? null : (
        <div className="mt-1 border-t border-hairline pt-1 text-brass">
          {note}
        </div>
      )}
    </div>
  );
}
