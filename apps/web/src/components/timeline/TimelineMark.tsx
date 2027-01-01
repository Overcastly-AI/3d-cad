import { cx, HazardIcon, VerbGlyph } from "@loft/design";
import type { ComponentPropsWithRef } from "react";

import type { FeatureResponse, FeatureResult } from "../../api/parts";
import { friendlyFeatureError } from "../../features/featureErrors";
import { featureTypeLabel } from "../../features/featureLabels";
import type { FeatureRowPlace } from "../../features/partBrowser";
import type { StepKind } from "../../features/stepWords";
import { featureWarning } from "../../features/subshapeResolution";

/** What a mark says about its feature and the sketches under it. */
export function markState(
  { feature, sketches }: FeatureRowPlace,
  rolledBack: boolean,
  resultOf: (id: string) => FeatureResult | undefined,
) {
  const all: FeatureResponse[] = [...sketches, feature];
  const status = resultOf(feature.id)?.status;
  const failed = all
    .map((one) => ({ one, error: resultOf(one.id)?.error }))
    .find(({ one }) => resultOf(one.id)?.status === "error");
  const suppressed =
    (feature.feature.suppressed ?? false) || status === "suppressed";
  const errored = !rolledBack && failed !== undefined;
  // The tree row's "Projection lost", as one sign on the mark.
  const lost = rolledBack
    ? null
    : (all
        .map((one) => featureWarning(one, resultOf(one.id)))
        .find((warning) => warning !== null) ?? null);
  const said = rolledBack
    ? ", not built — past the travel stop"
    : errored
      ? ", failed to build"
      : status === "skipped"
        ? ", waiting for a feature that failed"
        : suppressed
          ? ", suppressed"
          : "";
  const reason =
    errored && failed.error != null
      ? friendlyFeatureError(
          failed.error.code,
          failed.error.message,
          failed.one.feature.type,
        )
      : null;
  return { status, suppressed, errored, reason, lost, said };
}

/**
 * One step on the timeline: its icon. White with a line above puts material on,
 * blue with a line below takes it off, gray does neither. Failed is flag,
 * suppressed is struck through, and past the stop it is dim on hatching.
 */
export function TimelineMark({
  row: { feature, index },
  at,
  count,
  kind,
  selected,
  scoped,
  rolledBack,
  dragging,
  closed,
  state: { status, suppressed, errored, lost, said },
  children,
  className,
  ...rest
}: {
  row: FeatureRowPlace;
  /** Its place among the marks. */
  at: number;
  count: number;
  kind: StepKind;
  selected: boolean;
  scoped: boolean;
  rolledBack: boolean;
  dragging: boolean;
  /** The step being moved cannot go here. */
  closed: boolean;
  state: ReturnType<typeof markState>;
} & ComponentPropsWithRef<"button">) {
  const off = rolledBack || suppressed;
  return (
    <button
      type="button"
      data-testid={`timeline-chip-${index}`}
      data-kind={kind}
      data-scoped={scoped || undefined}
      data-rolled-back={rolledBack || undefined}
      data-suppressed={suppressed || undefined}
      data-status={status}
      data-dragging={dragging || undefined}
      data-closed={closed || undefined}
      aria-pressed={selected}
      aria-label={`${feature.name} — ${featureTypeLabel(feature.feature.type)}${
        kind === "neither" ? "" : `, ${kind} material`
      }, step ${at + 1} of ${count}${said}${
        scoped ? ", in scope for the open command" : ""
      }${lost !== null ? `, ${lost.sentence}` : ""}`}
      className={cx(
        "relative flex h-full w-6 shrink-0 items-center justify-center [@media(pointer:coarse)]:w-10",
        "motion-safe:transition-colors motion-safe:duration-fast",
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass",
        selected && "shadow-[inset_0_0_0_1px] shadow-brass",
        errored
          ? "bg-flag/20 hover:bg-flag/30"
          : scoped
            ? "bg-brass/20 hover:bg-brass/30"
            : "hover:bg-hairline",
        errored
          ? "text-flag"
          : off || kind === "neither"
            ? "text-gauge"
            : kind === "removes"
              ? "text-cut"
              : "text-aluminum",
        rolledBack && "hatch-held",
        dragging && "opacity-50",
        className,
      )}
      {...rest}
    >
      <VerbGlyph
        verb={feature.feature.type}
        size={16}
        className={cx("shrink-0", off && !errored && "opacity-70")}
      />
      {errored || (!off && kind !== "neither") ? (
        <span
          aria-hidden
          data-line={errored ? "failed" : kind}
          className={cx(
            "pointer-events-none absolute bg-current",
            errored
              ? "inset-x-0 bottom-0 h-[3px]"
              : kind === "adds"
                ? "inset-x-[7px] top-0.5 h-0.5"
                : "inset-x-[7px] bottom-0.5 h-0.5",
          )}
        />
      ) : null}
      {suppressed ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-1/2 h-px -rotate-45 bg-mist"
        />
      ) : null}
      {lost !== null ? (
        <span
          aria-hidden
          data-testid={`timeline-projection-${index}`}
          className="pointer-events-none absolute right-0 top-0 bg-anvil text-flag"
        >
          <HazardIcon size={10} />
        </span>
      ) : null}
      {scoped ? (
        <span
          aria-hidden
          data-testid={`timeline-scoped-${index}`}
          className="pointer-events-none absolute inset-0 border border-brass/50"
        />
      ) : null}
      {closed ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-flag/20"
        />
      ) : null}
      {children}
    </button>
  );
}
