import { cx, HazardIcon, Stamp, VerbGlyph } from "@loft/design";
import type { ComponentPropsWithRef } from "react";

import type { FeatureResponse, FeatureResult } from "../../api/parts";
import { featureTypeLabel } from "../../features/featureLabels";
import type { FeatureRowPlace } from "../../features/partBrowser";
import { featureWarning } from "../../features/subshapeResolution";

/** What a mark says about its feature and the sketches under it. */
export function markState(
  { feature, sketches }: FeatureRowPlace,
  rolledBack: boolean,
  resultOf: (id: string) => FeatureResult | undefined,
) {
  const all: FeatureResponse[] = [...sketches, feature];
  const status = resultOf(feature.id)?.status;
  const suppressed =
    (feature.feature.suppressed ?? false) || status === "suppressed";
  const errored =
    !rolledBack && all.some((one) => resultOf(one.id)?.status === "error");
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
  return { status, suppressed, errored, lost, said };
}

/**
 * One feature on the timeline: its icon, and its name while the names fit. Past
 * the stop it is dashed and dim, failed is flag, suppressed is struck through.
 */
export function TimelineMark({
  row: { feature, index },
  at,
  count,
  named,
  selected,
  scoped,
  rolledBack,
  dragging,
  state: { status, suppressed, errored, lost, said },
  ...rest
}: {
  row: FeatureRowPlace;
  /** Its place among the marks. */
  at: number;
  count: number;
  named: boolean;
  selected: boolean;
  scoped: boolean;
  rolledBack: boolean;
  dragging: boolean;
  state: ReturnType<typeof markState>;
} & ComponentPropsWithRef<"button">) {
  const { name } = feature;
  return (
    <button
      type="button"
      data-testid={`timeline-chip-${index}`}
      data-scoped={scoped || undefined}
      data-rolled-back={rolledBack || undefined}
      data-suppressed={suppressed || undefined}
      data-status={status}
      data-dragging={dragging || undefined}
      aria-pressed={selected}
      aria-label={`${name} — ${featureTypeLabel(feature.feature.type)}, step ${
        at + 1
      } of ${count}${said}${scoped ? ", in scope for the open command" : ""}${
        lost !== null ? `, ${lost.sentence}` : ""
      }`}
      title={
        lost !== null
          ? `${name}: ${lost.sentence}`
          : `${name}${named ? "" : said}`
      }
      className={cx(
        "relative flex min-h-target shrink-0 items-center justify-center gap-1.5 rounded-sm border",
        named ? "px-2" : "w-6",
        "motion-safe:transition-colors motion-safe:duration-fast",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass",
        rolledBack ? "border-dashed" : "border-solid",
        selected ? "bg-hairline" : "bg-carbide",
        dragging && "opacity-50",
        errored
          ? "border-flag"
          : selected
            ? "border-mist"
            : "border-etch hover:border-gauge",
      )}
      {...rest}
    >
      <VerbGlyph
        verb={feature.feature.type}
        size={14}
        className={cx(
          "shrink-0",
          errored
            ? "text-flag"
            : rolledBack || suppressed
              ? "text-gauge"
              : "text-mist",
        )}
      />
      {named ? (
        <span
          className={cx(
            "max-w-[7.5rem] truncate font-body text-xs leading-none",
            suppressed && "line-through decoration-etch",
            rolledBack || suppressed ? "text-gauge" : "text-mist",
          )}
        >
          {name}
        </span>
      ) : suppressed ? (
        <span
          aria-hidden
          className="absolute inset-x-0.5 top-1/2 h-px -rotate-45 bg-gauge"
        />
      ) : null}
      {lost !== null ? (
        <span
          aria-hidden
          data-testid={`timeline-projection-${index}`}
          className={cx(
            "shrink-0 text-flag",
            !named && "absolute -right-1 -top-1 bg-anvil",
          )}
        >
          <HazardIcon size={named ? 12 : 10} />
        </span>
      ) : null}
      {scoped ? (
        named ? (
          // The tree row wears the same stamp for the same fact.
          <Stamp tone="brass" data-testid={`timeline-scoped-${index}`}>
            Scope
          </Stamp>
        ) : (
          <span
            aria-hidden
            data-testid={`timeline-scoped-${index}`}
            className="absolute inset-x-0 bottom-0 h-0.5 bg-brass"
          />
        )
      ) : null}
    </button>
  );
}
