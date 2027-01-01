/**
 * The pattern editor — the revolve editor's twin, in the same title-block seat
 * top-left of the viewport (you author one feature at a time). A pattern
 * repeats the WHOLE current body and unions the copies, so the copy is honest
 * about scope: it patterns the body, it is additive, and the copies must merge
 * into one connected solid. Its structural choice is linear ⇄ circular (a
 * SegmentedControl); COUNT is the parametric handle and wears brass focus.
 * Keyboard-first: count autofocuses, Enter commits, Escape cancels — the
 * sketcher's dimension grammar. World-space direction/axis are chosen from the
 * six principal axes (revolve's ruled-select idiom), not a raw vector widget.
 */
import {
  CircularPatternIcon,
  type LengthUnit,
  LinearPatternIcon,
  Checkbox,
  Panel,
  PanelActionCell,
  SegmentedControl,
  type SegmentOption,
  SelectField,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect } from "react";

import { useCommandBridge } from "../features/commandActions";
import { useDocumentLengthUnit } from "../units/documentUnit";
import type { PatternParams } from "../api/parts";
import {
  AXIS_PRESETS,
  angleError,
  buildPatternParams,
  instanceExists,
  parseAngleDeg,
  parseCoordMm,
  parseCount,
  parseSpacingMm,
  patternSubmitBlocker,
  coordError,
  countError,
  totalCountError,
  presetVec,
  type PatternForm,
  type PatternKind,
} from "../features/pattern";
import {
  linearInstances,
  type DirectionSpec,
  type PickedAxis,
  toggleSkip,
} from "../features/patternGrid";
import type { ScopeFeature } from "../features/patternScope";
import { lengthInputValue } from "../units/length";
import type { PatternPreviewState } from "../viewport/patternGhost";
import { EditorCard } from "./EditorCard";
import { ValueField } from "./ValueField";
import { ScopeRow } from "./ScopeRow";
import {
  PatternAxisPicker,
  PatternDirectionFields,
  PatternSkipSummary,
} from "./PatternLayoutFields";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";

/** One direction of the form as the instance math reads it, or null mid-edit. */
function directionSpec(
  form: PatternForm,
  unit: LengthUnit,
  which: 1 | 2,
): DirectionSpec | null {
  const second = which === 2;
  const count = parseCount(second ? form.count2Input : form.countInput);
  const distanceMm = parseSpacingMm(
    second ? form.spacing2Input : form.spacingInput,
    unit,
  );
  if (count === null || distanceMm === null) return null;
  return {
    direction: presetVec(second ? form.direction2 : form.direction),
    distanceMm,
    count,
    distanceType: second ? form.distanceType2 : form.distanceType,
    flip: second ? form.flip2 : form.flip,
    symmetric: second ? form.symmetric2 : form.symmetric,
  };
}

/**
 * What the viewport should draw for this form, or `null` when a half-typed
 * number leaves nothing honest to draw.
 *
 * A plain row (spacing, one side, unflipped) also drives the count and spacing
 * gauges; a grid, an extent, a flipped or symmetric row and a ring are drawn by
 * their ghosts and instance marks only, because the gauges' single rail would
 * describe something other than what the form says.
 */
function patternPreviewState(
  form: PatternForm,
  unit: LengthUnit,
): PatternPreviewState | null {
  const count = parseCount(form.countInput);
  // Past the limit nothing is listed, so nothing is drawn; the field says why.
  if (count === null || totalCountError(form) !== null) return null;
  if (form.kind === "circular") {
    const angleDeg = parseAngleDeg(form.angleInput);
    if (angleDeg === null) return null;
    let point = form.axisPick?.point ?? null;
    let direction = form.axisPick?.direction ?? presetVec(form.axisDirection);
    if (point === null) {
      const x = parseCoordMm(form.axisPointXInput, unit);
      const y = parseCoordMm(form.axisPointYInput, unit);
      const z = parseCoordMm(form.axisPointZInput, unit);
      if (x === null || y === null || z === null) return null;
      point = { x, y, z };
    }
    if (form.flipAxis) {
      direction = { x: -direction.x, y: -direction.y, z: -direction.z };
    }
    return {
      count,
      spacingMm: 0,
      direction,
      gauges: false,
      instances: [],
      ring: { point, direction, angleDeg, count },
      skip: form.skip,
    };
  }
  const first = directionSpec(form, unit, 1);
  if (first === null) return null;
  const second = form.secondOn ? directionSpec(form, unit, 2) : null;
  if (form.secondOn && second === null) return null;
  const instances = linearInstances(first, second, form.skip);
  if (instances === null) return null;
  return {
    count,
    spacingMm: first.distanceMm,
    direction: presetVec(form.direction),
    gauges:
      !form.secondOn &&
      !form.flip &&
      !form.symmetric &&
      form.distanceType === "spacing",
    instances,
    ring: null,
    skip: form.skip,
  };
}

export interface PatternEditorProps {
  mode: "create" | "edit";
  /** The seed form (new-pattern defaults, or an existing pattern's params). */
  initial: PatternForm;
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: PatternParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /**
   * Project the live row for the viewport's ghosts and gauges — every
   * keystroke, and `null` on unmount so closing the editor leaves nothing
   * drawn. The editor stays the one owner of the form; the viewport never
   * parses a field.
   */
  onPreviewChange?: (preview: PatternPreviewState | null) => void;
  /**
   * CONTRACT β, the count half. The viewport's count gauge reports a number and
   * this is where it lands; the gauge's own `value` then comes back from the
   * form through `onPreviewChange`.
   *
   * Without this echo the gauge springs back to its starting count the instant
   * the pointer is released — the drag is smooth and correct for its whole
   * duration and the defect fires on `pointerup`, after every screenshot
   * anyone would take. Boxed (`{ n }`) so dragging out and back to a count you
   * already had still reaches the form instead of being dropped as equal.
   */
  countOverride?: { n: number } | null;
  /** CONTRACT β, the spacing half — canonical mm, boxed for the same reason. */
  spacingOverride?: { mm: number } | null;
  /**
   * The features the scope can name, in tree order (PATTERN-GRID: several
   * sources in one pattern, SolidWorks' Features to Pattern list).
   */
  candidates?: readonly ScopeFeature[];
  /** An instance mark clicked in the viewport: toggle it in `skip` (boxed). */
  skipOverride?: { i: number; j: number } | null;
  /** An axis picked in the viewport (edge or cylindrical face), boxed. */
  axisOverride?: { pick: PickedAxis } | null;
  /** The viewport axis pick is armed. */
  axisArmed?: boolean;
  /** Arm or disarm the viewport axis pick; absent where no body exists. */
  onToggleAxisPick?: () => void;
  /** Why the last axis pick was refused, or null. */
  axisPickError?: string | null;
}

const KINDS: ReadonlyArray<SegmentOption<PatternKind>> = [
  {
    value: "linear",
    label: "Linear",
    icon: <LinearPatternIcon />,
    "data-testid": "pattern-kind-linear",
    "aria-label": "Pattern: Linear row",
  },
  {
    value: "circular",
    label: "Circular",
    icon: <CircularPatternIcon />,
    "data-testid": "pattern-kind-circular",
    "aria-label": "Pattern: Circular ring",
  },
];

const AXIS_OPTIONS = AXIS_PRESETS.map((a) => ({ value: a.id, label: a.label }));

export function PatternEditor({
  mode,
  initial,
  onSubmit,
  onCancel,
  saving,
  error,
  onPreviewChange,
  countOverride = null,
  spacingOverride = null,
  candidates = [],
  skipOverride = null,
  axisOverride = null,
  axisArmed = false,
  onToggleAxisPick,
  axisPickError = null,
}: PatternEditorProps) {
  const unit = useDocumentLengthUnit();
  // The viewport's gauges write the fields. A count is a plain integer; a
  // spacing is written in the DOCUMENT unit through the same formatter the seed
  // uses, so a dragged spacing and a typed one are indistinguishable afterwards
  // — including on an inch part, where the stored millimetres are not what the
  // field shows. Re-seeded when the editor is retargeted at a different
  // feature; every write lands during render (`useGaugeFedForm`), in this
  // order, so a field commits WITH the override that carries it.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(countOverride, (f: PatternForm, o) => ({
      ...f,
      countInput: String(Math.round(o.n)),
    })),
    gaugeWrite(
      spacingOverride,
      (f: PatternForm, o) => ({
        ...f,
        spacingInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
    gaugeWrite(skipOverride, (f: PatternForm, o) => ({
      ...f,
      skip: toggleSkip(f.skip, o.i, o.j),
    })),
    gaugeWrite(axisOverride, (f: PatternForm, o) => ({
      ...f,
      axisPick: o.pick,
    })),
  );

  // Feed the live ghosts and gauges: every form/unit change re-projects the
  // row; the cleanup clears it so closing the editor never leaves copies drawn.
  useEffect(() => {
    onPreviewChange?.(patternPreviewState(form, unit));
    return () => onPreviewChange?.(null);
  }, [form, unit, onPreviewChange]);

  const submit = useCallback(() => {
    const params = buildPatternParams(form, unit);
    if (params === null) return;
    onSubmit(params);
  }, [form, onSubmit, unit]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!saving) submit();
      }
    },
    [saving, submit],
  );

  const set = useCallback(
    <K extends keyof PatternForm>(key: K, value: PatternForm[K]) =>
      setForm((f) => ({ ...f, [key]: value })),
    [],
  );
  const patch = useCallback(
    (update: Partial<PatternForm>) => setForm((f) => ({ ...f, ...update })),
    [],
  );
  const skipped = form.skip.filter((s) => instanceExists(form, s.i, s.j ?? 0));

  // ONE computation, two readings (REASON-GATE-1): `canSubmit` is DEFINED as
  // "nothing is blocking", so a grey Save with an empty reason line is
  // unreachable rather than merely absent. Null while saving — the label says
  // that already.
  const blocker = saving ? null : patternSubmitBlocker(form, unit);
  const canSubmit = blocker === null && !saving;
  useCommandBridge(submit, canSubmit);
  // When the count is valid (or still being typed) show the informational note;
  // an invalid count already flags "use 2 or more", so don't say it twice.
  const showCountNote = countError(form.countInput) === null;

  return (
    <EditorCard
      onKeyDown={onKeyDown}
      // THE ACTION ROW IS PINNED, not scrolled (REASON-GATE-1, the shape
      // `HoleEditor` has used since UI-REVIEW 2026-07-30 P1 and `HemEditor`
      // since HEM-1B). It used to ride inside the scrolling body, so at the
      // 1280x800 floor a tall form could put the commit action — and the
      // sentence explaining why it is grey — below the fold of its own card.
      // An explanation the stuck user has to scroll for is the defect wearing
      // a longer sentence.
      footer={
        <>
          {error ? (
            <p
              role="alert"
              data-testid="pattern-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="pattern-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              caption="Enter"
              data-testid="pattern-submit"
              aria-busy={saving}
              disabled={!canSubmit}
              // The reason takes the caption's line while gated and is wired as
              // the cell's `aria-describedby` — eye, pointer and screen reader
              // get the same sentence. `blocker` is null while SAVING: the
              // label already says so, and a second sentence saying it again
              // would be the one accessory to remove.
              disabledReason={blocker ?? undefined}
              onClick={submit}
            />
          </div>
        </>
      }
    >
      <Panel aria-label="Pattern" data-testid="pattern-editor">
        <div>
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New pattern" : "Edit pattern"}
          </h2>
          <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
            {/* WHAT is repeated, before HOW it is repeated: the subject is the
                question a pattern got wrong for a year (pattern-scope §1), and
                it is the first thing the user should read. */}
            <ScopeRow
              verb="pattern"
              mode={form.scope}
              features={form.scopeFeatures}
              olderCut={form.olderCut}
              onChange={(scope) => set("scope", scope)}
              candidates={candidates}
              onFeaturesChange={(features) => set("scopeFeatures", features)}
            />

            <SegmentedControl
              label="Pattern"
              value={form.kind}
              options={KINDS}
              onChange={(kind) => set("kind", kind)}
            />

            <ValueField
              label="Count"
              kind="int"
              pointer="/pattern/count"
              data-testid="pattern-count"
              autoFocus
              value={form.countInput}
              error={
                countError(form.countInput) ??
                (form.secondOn ? null : totalCountError(form))
              }
              onValueChange={(value) => set("countInput", value)}
              onFocus={(e) => e.currentTarget.select()}
            />
            {showCountNote ? (
              <p
                className="-mt-1 font-body text-xs text-gauge"
                data-testid="pattern-count-note"
              >
                {form.scope === "features" ||
                (form.scope === "older" && form.olderCut)
                  ? "Includes the original — a count of 3 makes 2 more."
                  : "Includes the seed body — a count of 3 makes 2 more."}
              </p>
            ) : null}

            {form.kind === "linear" ? (
              <>
                <PatternDirectionFields
                  which={1}
                  form={form}
                  unit={unit}
                  set={patch}
                />
                <Checkbox
                  label="Direction 2"
                  data-testid="pattern-d2-on"
                  checked={form.secondOn}
                  onChange={(secondOn) => patch({ secondOn })}
                  description="Add a second row direction for a grid."
                />
                {form.secondOn ? (
                  <>
                    <PatternDirectionFields
                      which={2}
                      form={form}
                      unit={unit}
                      set={patch}
                    />
                    <ValueField
                      label="Count 2"
                      kind="int"
                      pointer="/pattern/direction_2/count"
                      data-testid="pattern-d2-count"
                      value={form.count2Input}
                      error={
                        countError(form.count2Input) ?? totalCountError(form)
                      }
                      onValueChange={(value) => set("count2Input", value)}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                  </>
                ) : null}
              </>
            ) : (
              <>
                <PatternAxisPicker
                  form={form}
                  armed={axisArmed}
                  error={axisPickError}
                  onToggle={onToggleAxisPick}
                  set={patch}
                />
                {form.axisPick !== null ? null : (
                  <>
                    <SelectField
                      label="Axis direction"
                      data-testid="pattern-axis-direction"
                      value={form.axisDirection}
                      options={AXIS_OPTIONS}
                      onChange={(e) =>
                        set(
                          "axisDirection",
                          e.target.value as PatternForm["axisDirection"],
                        )
                      }
                    />
                    <div className="flex flex-col gap-0.5">
                      <span className="font-body text-xs text-gauge">
                        Axis point
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        <ValueField
                          label="X"
                          unit={unit}
                          kind="length"
                          pointer="/pattern/axis_point/x"
                          data-testid="pattern-axis-x"
                          value={form.axisPointXInput}
                          error={coordError(form.axisPointXInput, unit)}
                          onValueChange={(value) =>
                            set("axisPointXInput", value)
                          }
                          onFocus={(e) => e.currentTarget.select()}
                        />
                        <ValueField
                          label="Y"
                          unit={unit}
                          kind="length"
                          pointer="/pattern/axis_point/y"
                          data-testid="pattern-axis-y"
                          value={form.axisPointYInput}
                          error={coordError(form.axisPointYInput, unit)}
                          onValueChange={(value) =>
                            set("axisPointYInput", value)
                          }
                          onFocus={(e) => e.currentTarget.select()}
                        />
                        <ValueField
                          label="Z"
                          unit={unit}
                          kind="length"
                          pointer="/pattern/axis_point/z"
                          data-testid="pattern-axis-z"
                          value={form.axisPointZInput}
                          error={coordError(form.axisPointZInput, unit)}
                          onValueChange={(value) =>
                            set("axisPointZInput", value)
                          }
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </div>
                    </div>
                  </>
                )}
                <ValueField
                  label="Angle"
                  unit="°"
                  kind="angle"
                  pointer="/pattern/angle_deg"
                  data-testid="pattern-angle"
                  value={form.angleInput}
                  error={angleError(form.angleInput)}
                  onValueChange={(value) => set("angleInput", value)}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </>
            )}
            <PatternSkipSummary
              count={skipped.length}
              onRestore={() => patch({ skip: [] })}
            />
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
