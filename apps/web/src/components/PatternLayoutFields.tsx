/**
 * The pattern dialog's layout fields (PATTERN-GRID): a linear direction's
 * distance type, flip and symmetric options (SolidWorks' Direction 1/2 group,
 * Fusion's Rectangular Pattern rows), the circular axis selector, and the skip
 * summary. Split from `PatternEditor` so each direction is the same control.
 */
import {
  Button,
  Checkbox,
  type LengthUnit,
  SegmentedControl,
  type SegmentOption,
  SelectField,
} from "@loft/design";

import {
  AXIS_PRESETS,
  distanceLabel,
  type PatternForm,
  spacingError,
} from "../features/pattern";
import { originAxisPick, type DistanceType } from "../features/patternGrid";
import { ValueField } from "./ValueField";

const AXIS_OPTIONS = AXIS_PRESETS.map((a) => ({ value: a.id, label: a.label }));

/** One linear direction's fields, bound to the form keys of direction 1 or 2. */
export function PatternDirectionFields({
  which,
  form,
  unit,
  set,
}: {
  which: 1 | 2;
  form: PatternForm;
  unit: LengthUnit;
  set: (patch: Partial<PatternForm>) => void;
}) {
  const second = which === 2;
  const id = second ? "pattern-d2" : "pattern";
  const distanceType = second ? form.distanceType2 : form.distanceType;
  const spacing = second ? form.spacing2Input : form.spacingInput;
  const types: ReadonlyArray<SegmentOption<DistanceType>> = [
    {
      value: "spacing",
      label: "Spacing",
      "data-testid": `${id}-type-spacing`,
      "aria-label": `Direction ${which}: distance between neighbors`,
    },
    {
      value: "extent",
      label: "Extent",
      "data-testid": `${id}-type-extent`,
      "aria-label": `Direction ${which}: distance from the seed to the last`,
    },
  ];
  return (
    <>
      <SelectField
        label={second ? "Direction 2" : "Direction"}
        data-testid={second ? "pattern-d2-direction" : "pattern-direction"}
        value={second ? form.direction2 : form.direction}
        options={AXIS_OPTIONS}
        onChange={(e) => {
          const v = e.target.value as PatternForm["direction"];
          set(second ? { direction2: v } : { direction: v });
        }}
      />
      <SegmentedControl
        label="Distance"
        size="dense"
        value={distanceType}
        options={types}
        onChange={(v) =>
          set(second ? { distanceType2: v } : { distanceType: v })
        }
      />
      <ValueField
        label={distanceLabel(distanceType)}
        unit={unit}
        kind="length"
        pointer={
          second ? "/pattern/direction_2/spacing_mm" : "/pattern/spacing_mm"
        }
        data-testid={`${id}-spacing`}
        gauge={second ? undefined : "pattern-spacing-gauge"}
        value={spacing}
        error={spacingError(spacing, unit, distanceType)}
        onValueChange={(v) =>
          set(second ? { spacing2Input: v } : { spacingInput: v })
        }
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="grid grid-cols-2 gap-2">
        <Checkbox
          label="Flip"
          data-testid={`${id}-flip`}
          checked={second ? form.flip2 : form.flip}
          onChange={(v) => set(second ? { flip2: v } : { flip: v })}
        />
        <Checkbox
          label="Symmetric"
          data-testid={`${id}-symmetric`}
          checked={second ? form.symmetric2 : form.symmetric}
          onChange={(v) => set(second ? { symmetric2: v } : { symmetric: v })}
        />
      </div>
    </>
  );
}

/**
 * The circular axis: a picked reference (edge, cylindrical face, origin axis)
 * shown as a chip with Clear, or the typed fallback below it. Fusion's Axis
 * selector, with the origin axes one click away as SolidWorks' temporary axes.
 */
export function PatternAxisPicker({
  form,
  armed,
  error,
  onToggle,
  set,
}: {
  form: PatternForm;
  armed: boolean;
  error: string | null;
  onToggle: (() => void) | undefined;
  set: (patch: Partial<PatternForm>) => void;
}) {
  const pick = form.axisPick;
  return (
    <div className="flex flex-col gap-1" data-testid="pattern-axis-pick">
      <span className="font-body text-xs text-gauge">Axis</span>
      <div className="flex flex-wrap items-center gap-1">
        {pick === null ? (
          <Button
            size="dense"
            variant={armed ? "solid" : "ghost"}
            data-testid="pattern-axis-pick-button"
            aria-pressed={armed}
            disabled={onToggle === undefined}
            onClick={onToggle}
          >
            {armed ? "Picking… (click an edge or face)" : "Pick edge or face"}
          </Button>
        ) : (
          <>
            <span
              className="border border-hairline bg-carbide px-2 py-0.5 font-body text-xs text-brass"
              data-testid="pattern-axis-chip"
            >
              {pick.label}
            </span>
            <Button
              size="dense"
              variant="ghost"
              data-testid="pattern-axis-clear"
              onClick={() => set({ axisPick: null })}
            >
              Clear
            </Button>
          </>
        )}
        {(["X", "Y", "Z"] as const).map((axis) => (
          <Button
            key={axis}
            size="dense"
            variant={
              pick?.ref.kind === "origin_axis" && pick.ref.axis === axis
                ? "solid"
                : "ghost"
            }
            data-testid={`pattern-axis-origin-${axis.toLowerCase()}`}
            aria-label={`Turn about the ${axis} axis through the origin`}
            onClick={() => set({ axisPick: originAxisPick(axis) })}
          >
            {axis}
          </Button>
        ))}
      </div>
      {error === null ? null : (
        <p
          role="alert"
          className="font-body text-xs text-flag"
          data-testid="pattern-axis-error"
        >
          {error}
        </p>
      )}
      <Checkbox
        label="Flip"
        data-testid="pattern-axis-flip"
        checked={form.flipAxis}
        onChange={(flipAxis) => set({ flipAxis })}
        description="Turn the other way about the axis."
      />
    </div>
  );
}

/** How many instances are skipped, and the one-click way back. */
export function PatternSkipSummary({
  count,
  onRestore,
}: {
  count: number;
  onRestore: () => void;
}) {
  return (
    <div
      className="flex items-center justify-between gap-2"
      data-testid="pattern-skip"
    >
      <p
        className="font-body text-xs text-gauge"
        data-testid="pattern-skip-note"
      >
        {count === 0
          ? "Click an instance mark in the view to skip it."
          : `${count} instance${count === 1 ? "" : "s"} skipped.`}
      </p>
      {count === 0 ? null : (
        <Button
          size="dense"
          variant="ghost"
          data-testid="pattern-skip-restore"
          onClick={onRestore}
        >
          Restore all
        </Button>
      )}
    </div>
  );
}
