/**
 * Pattern-feature view logic — the pure functions the PatternEditor and the
 * PartPage share, kept out of the component so they can be unit-tested without
 * a DOM (the revolve module's twin). Param shapes come from the generated
 * client (CLAUDE.md DRY rule); the builders live in `../api/parts`.
 *
 * A pattern repeats its SUBJECT into a linear row or circular ring — the whole
 * body, or the features the tree named (`./patternScope`, the `scope` field of
 * docs/design/pattern-scope.md). It carries no profile/axis reference to
 * sketch geometry — its direction/axis are WORLD-space vectors. Rather than a
 * novel three-number vector widget, we offer the six principal axes as a ruled
 * SelectField (revolve's axis idiom: keyboard-first, deterministically
 * testable, one small set) — the overwhelmingly common pattern direction is a
 * principal axis. `count` INCLUDES the seed (instance 0), so the smallest
 * pattern that adds anything is `count = 2`.
 */
import type { LengthUnit } from "@loft/design";

import type {
  FeatureResponse,
  LinearPatternDirection,
  PatternInstance,
  PatternParams,
  Vec3,
} from "../api/parts";
import { parsePositiveLengthMm, parseSignedLengthMm } from "../units/length";
import { storedLengthInput, storedLengthMm } from "./storedNumber";
// WHAT a pattern repeats is its own decision, shared verbatim with the mirror.
import {
  buildScope,
  defaultScopeMode,
  type ScopeFeature,
  type ScopeMode,
  type ScopeSeed,
  scopeFromParams,
} from "./patternScope";
// The angle field shares revolve's (0, 360] parse/validation exactly (DRY).
import { angleError, parseAngleDeg } from "./revolve";
import { fieldBlocker } from "./submitBlocker";
import {
  directionIndices,
  type DistanceType,
  MAX_PATTERN_COUNT,
  type PickedAxis,
  storedAxisPick,
  wireSkip,
} from "./patternGrid";

export { angleError, parseAngleDeg };

export type PatternKind = PatternParams["pattern"]["kind"];

/** A world-space principal axis, offered in the direction/axis ruled selects. */
export type AxisPreset = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

export interface AxisPresetOption {
  id: AxisPreset;
  label: string;
}

/** The six principal axes, in a stable order (positive then negative per axis). */
export const AXIS_PRESETS: readonly AxisPresetOption[] = [
  { id: "+x", label: "+X" },
  { id: "-x", label: "-X" },
  { id: "+y", label: "+Y" },
  { id: "-y", label: "-Y" },
  { id: "+z", label: "+Z" },
  { id: "-z", label: "-Z" },
];

const PRESET_VEC: Record<AxisPreset, Vec3> = {
  "+x": { x: 1, y: 0, z: 0 },
  "-x": { x: -1, y: 0, z: 0 },
  "+y": { x: 0, y: 1, z: 0 },
  "-y": { x: 0, y: -1, z: 0 },
  "+z": { x: 0, y: 0, z: 1 },
  "-z": { x: 0, y: 0, z: -1 },
};

/** The preset pointing the other way (`+x` ⇄ `-x`). */
export function opposite(id: AxisPreset): AxisPreset {
  return `${id.startsWith("+") ? "-" : "+"}${id.slice(1)}` as AxisPreset;
}

/** The unit vector for a principal-axis preset. */
export function presetVec(id: AxisPreset): Vec3 {
  return PRESET_VEC[id];
}

/**
 * The principal axis best aligned with an arbitrary vector — used to seed the
 * editor from an existing pattern. UI-authored patterns always store an exact
 * preset, so this is lossless in practice; a hand-authored oblique vector snaps
 * to its nearest principal axis (defaulting to +X for a zero vector).
 */
export function nearestPreset(v: Vec3): AxisPreset {
  const mag = Math.hypot(v.x, v.y, v.z);
  if (mag === 0) return "+x";
  let best: AxisPreset = "+x";
  let bestDot = -Infinity;
  for (const { id } of AXIS_PRESETS) {
    const u = PRESET_VEC[id];
    const dot = (v.x * u.x + v.y * u.y + v.z * u.z) / mag;
    if (dot > bestDot) {
      bestDot = dot;
      best = id;
    }
  }
  return best;
}

/** The editable pattern form (numeric fields kept as raw text — unit inputs). */
export interface PatternForm {
  kind: PatternKind;
  /** WHAT is repeated: the whole body, or the named features (`patternScope`). */
  scope: ScopeMode;
  /** The named subject, carried with its NAME so the row can render it. */
  scopeFeatures: readonly ScopeFeature[];
  /** The cut a stored pattern copies under the older rule (`olderCut`). */
  olderCut?: ScopeFeature | null;
  /** TOTAL instances INCLUDING the seed; shared by both modes. */
  countInput: string;
  // Linear, direction 1
  direction: AxisPreset;
  /** The spacing OR the extent, per `distanceType` (the field is relabelled). */
  spacingInput: string;
  distanceType: DistanceType;
  flip: boolean;
  /** Copies on both sides of the seed, `count` per side including the seed. */
  symmetric: boolean;
  // Linear, direction 2 (a grid) — kept while off so re-ticking restores it.
  secondOn: boolean;
  direction2: AxisPreset;
  spacing2Input: string;
  count2Input: string;
  distanceType2: DistanceType;
  flip2: boolean;
  symmetric2: boolean;
  /** Instances left out, picked on their markers in the viewport. */
  skip: PatternInstance[];
  // Circular
  /** A picked axis (edge, cylindrical face, origin axis), or null for the typed one. */
  axisPick: PickedAxis | null;
  flipAxis: boolean;
  axisDirection: AxisPreset;
  axisPointXInput: string;
  axisPointYInput: string;
  axisPointZInput: string;
  angleInput: string;
  /** The params as STORED, when editing (a no-op Save sends them back). */
  stored?: PatternParams;
}

/**
 * The default new-pattern form: a 3-up linear row 10 mm apart along +X, on the
 * subject the tree proposes (`seed` — a selected row, else the tip). Called with
 * no seed it opens on the whole body, which is what a pattern authored before
 * this scope row meant.
 */
export function defaultPatternForm(seed: ScopeSeed | null = null): PatternForm {
  return {
    kind: "linear",
    scope: defaultScopeMode(seed),
    scopeFeatures: seed === null ? [] : [seed],
    countInput: "3",
    direction: "+x",
    spacingInput: "10",
    distanceType: "spacing",
    flip: false,
    symmetric: false,
    secondOn: false,
    direction2: "+y",
    spacing2Input: "10",
    count2Input: "2",
    distanceType2: "spacing",
    flip2: false,
    symmetric2: false,
    skip: [],
    axisPick: null,
    flipAxis: false,
    axisDirection: "+z",
    axisPointXInput: "0",
    axisPointYInput: "0",
    axisPointZInput: "0",
    angleInput: "360",
  };
}

/** Trim trailing zeros for a UNITLESS value (an angle in degrees); -0 → "0". */
function formatDeg(value: number): string {
  return String(Object.is(value, -0) ? 0 : value);
}

/**
 * Seed the form from an existing pattern feature for editing (lengths in
 * `unit`). `features` is the tree, so a persisted `features` scope can be shown
 * by NAME rather than by uuid, and `id` is the pattern's own row in it.
 */
export function formFromPatternParams(
  params: PatternParams,
  unit: LengthUnit,
  features: readonly FeatureResponse[] = [],
  id: string | null = null,
): PatternForm {
  const base = defaultPatternForm();
  const scope = scopeFromParams("pattern", params.scope, features, id);
  base.scope = scope.mode;
  base.scopeFeatures = scope.features;
  base.olderCut = scope.cut;
  base.stored = params;
  const p = params.pattern;
  base.skip = (p.skip ?? []).map((s) => ({ i: s.i, j: s.j ?? 0 }));
  if (p.kind === "linear") {
    const second = p.direction_2 ?? null;
    return {
      ...base,
      kind: "linear",
      countInput: String(p.count),
      direction: nearestPreset(p.direction),
      spacingInput: storedLengthInput(p.spacing_mm, unit),
      distanceType: p.distance_type ?? "spacing",
      flip: p.flip ?? false,
      symmetric: p.symmetric ?? false,
      ...(second === null
        ? {}
        : {
            secondOn: true,
            direction2: nearestPreset(second.direction),
            spacing2Input: storedLengthInput(second.spacing_mm, unit),
            count2Input: String(second.count),
            distanceType2: second.distance_type ?? "spacing",
            flip2: second.flip ?? false,
            symmetric2: second.symmetric ?? false,
          }),
    };
  }
  return {
    ...base,
    kind: "circular",
    countInput: String(p.count),
    axisPick:
      p.axis_ref === undefined || p.axis_ref === null
        ? null
        : storedAxisPick(p.axis_ref, p.axis_point, p.axis_direction),
    flipAxis: p.flip ?? false,
    axisDirection: nearestPreset(p.axis_direction),
    axisPointXInput: storedLengthInput(p.axis_point.x, unit),
    axisPointYInput: storedLengthInput(p.axis_point.y, unit),
    axisPointZInput: storedLengthInput(p.axis_point.z, unit),
    angleInput: formatDeg(p.angle_deg),
  };
}

/**
 * Parse the count field. `count` includes the seed, so a value below 2 repeats
 * nothing — we treat non-integers and anything under 2 as not-yet-valid so the
 * form does not submit a no-op. Above the server's limit is not valid either.
 */
export function parseCount(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 2) return null;
  return value > MAX_PATTERN_COUNT ? null : value;
}

/** The Save cell's half; the field gives the numbers. */
const TOO_MANY = `Use ${MAX_PATTERN_COUNT} instances or fewer.`;
const LIMIT = `A pattern can have at most ${MAX_PATTERN_COUNT} instances.`;

/**
 * Why a row or grid of valid counts is still too many, or null: two directions
 * multiply, and a symmetric one counts both sides. Counted, never listed, so a
 * mistyped 500 x 500 costs nothing.
 */
export function totalCountError(form: PatternForm): string | null {
  if (form.kind !== "linear") return null;
  const along = (input: string, symmetric: boolean) => {
    const count = parseCount(input);
    if (count === null) return null;
    return symmetric ? 2 * count - 1 : count;
  };
  const first = along(form.countInput, form.symmetric);
  const second = form.secondOn ? along(form.count2Input, form.symmetric2) : 1;
  if (first === null || second === null) return null;
  const total = first * second;
  return total > MAX_PATTERN_COUNT ? `${LIMIT} This one has ${total}.` : null;
}

/** Field-level count message, or null when valid (empty is pending). */
export function countError(input: string): string | null {
  if (input.trim() === "") return null;
  if (Number(input) > MAX_PATTERN_COUNT) return LIMIT;
  return parseCount(input) === null
    ? "Count includes the seed — enter a whole number of 2 or more."
    : null;
}

/** Parse the spacing field to a positive canonical-mm step in `unit`, or null. */
export function parseSpacingMm(input: string, unit: LengthUnit): number | null {
  return parsePositiveLengthMm(input, unit);
}

/** Field-level spacing message, or null when valid (empty is pending). */
export function spacingError(
  input: string,
  unit: LengthUnit,
  distanceType: DistanceType = "spacing",
): string | null {
  if (input.trim() === "") return null;
  return parseSpacingMm(input, unit) === null
    ? `${distanceLabel(distanceType)} must be a positive length.`
    : null;
}

/** What the distance field is called for its type (Fusion's Spacing / Extent). */
export function distanceLabel(distanceType: DistanceType): string {
  return distanceType === "extent" ? "Extent" : "Spacing";
}

/** True when instance `(i, j)` exists in the form's current layout. */
export function instanceExists(
  form: PatternForm,
  i: number,
  j: number,
): boolean {
  const count = parseCount(form.countInput);
  if (count === null) return false;
  if (form.kind === "circular") return j === 0 && i >= 1 && i < count;
  if (!directionIndices(count, form.symmetric).includes(i)) return false;
  if (!form.secondOn) return j === 0;
  const count2 = parseCount(form.count2Input);
  return (
    count2 !== null && directionIndices(count2, form.symmetric2).includes(j)
  );
}

/** The skip list to send: in-range instances only, absent when empty. */
function skipField(form: PatternForm): { skip?: PatternInstance[] } {
  const skip = wireSkip(form.skip, (i, j) => instanceExists(form, i, j));
  return skip.length === 0 ? {} : { skip };
}

/** Parse an axis-point coordinate → canonical mm in `unit` (0 / negative ok). */
export function parseCoordMm(input: string, unit: LengthUnit): number | null {
  return parseSignedLengthMm(input, unit);
}

/** Field-level coordinate message, or null when valid (empty is pending). */
export function coordError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null;
  return parseCoordMm(input, unit) === null ? "Enter a length." : null;
}

/**
 * Build the `PatternParamsV1` from the form for the active mode, or null when a
 * required field is missing/invalid (the submit gate). Server-side rebuild
 * still validates geometry (disjoint copies, degenerate axes) — this only
 * guards the shape.
 */
export function buildPatternParams(
  form: PatternForm,
  unit: LengthUnit,
): PatternParams | null {
  const count = parseCount(form.countInput);
  if (count === null || totalCountError(form) !== null) return null;
  // ALWAYS sent, never omitted: an absent `scope` key means the older rule
  // forever (RESEARCH §42). Note the key is `scope` and NOT
  // `features` — params models are pydantic-default `extra="ignore"`, so the
  // wrong spelling would validate, evaluate and silently give the old reading.
  const scope = buildScope(form.scope, form.scopeFeatures);
  if (scope === null) return null;
  // Every stored number goes back EXACTLY while its field is untouched
  // (`storedNumber.ts`); only an edited field is parsed.
  const stored = form.stored?.pattern;
  if (form.kind === "linear") {
    const spacing = storedLengthMm(
      form.spacingInput,
      unit,
      stored?.kind === "linear" ? stored.spacing_mm : undefined,
      parseSpacingMm,
    );
    if (spacing === null) return null;
    let second: LinearPatternDirection | null = null;
    if (form.secondOn) {
      const storedSecond =
        stored?.kind === "linear" ? (stored.direction_2 ?? null) : null;
      const count2 = parseCount(form.count2Input);
      const spacing2 = storedLengthMm(
        form.spacing2Input,
        unit,
        storedSecond?.spacing_mm,
        parseSpacingMm,
      );
      if (count2 === null || spacing2 === null) return null;
      second = {
        direction: presetVec(form.direction2),
        spacing_mm: spacing2,
        count: count2,
        ...(form.distanceType2 === "extent"
          ? { distance_type: "extent" as const }
          : {}),
        ...(form.flip2 ? { flip: true } : {}),
        ...(form.symmetric2 ? { symmetric: true } : {}),
      };
    }
    return {
      pattern: {
        kind: "linear",
        direction: presetVec(form.direction),
        spacing_mm: spacing,
        count,
        ...(form.distanceType === "extent"
          ? { distance_type: "extent" as const }
          : {}),
        ...(form.flip ? { flip: true } : {}),
        ...(form.symmetric ? { symmetric: true } : {}),
        ...(second === null ? {} : { direction_2: second }),
        ...skipField(form),
      },
      scope,
    };
  }
  const angle = parseAngleDeg(form.angleInput);
  if (angle === null) return null;
  const pick = form.axisPick;
  let axisPoint: Vec3;
  let axisDirection: Vec3;
  if (pick !== null) {
    axisPoint = pick.point;
    axisDirection = pick.direction;
  } else {
    const point = stored?.kind === "circular" ? stored.axis_point : undefined;
    const x = storedLengthMm(
      form.axisPointXInput,
      unit,
      point?.x,
      parseCoordMm,
    );
    const y = storedLengthMm(
      form.axisPointYInput,
      unit,
      point?.y,
      parseCoordMm,
    );
    const z = storedLengthMm(
      form.axisPointZInput,
      unit,
      point?.z,
      parseCoordMm,
    );
    if (x === null || y === null || z === null) return null;
    axisPoint = { x, y, z };
    axisDirection = presetVec(form.axisDirection);
  }
  return {
    pattern: {
      kind: "circular",
      axis_point: axisPoint,
      axis_direction: axisDirection,
      angle_deg: angle,
      count,
      ...(pick === null ? {} : { axis_ref: pick.ref }),
      ...(form.flipAxis ? { flip: true } : {}),
      ...skipField(form),
    },
    scope,
  };
}

/**
 * WHY the pattern cannot be created yet, or null when it can (REASON-GATE-1 —
 * see `submitBlocker.ts` for the rule and the 48-character budget).
 *
 * Only the ACTIVE mode's fields are consulted, exactly as `buildPatternParams`
 * does — a circular pattern must not be blocked by a linear spacing the user
 * cannot see.
 */
export function patternSubmitBlocker(
  form: PatternForm,
  unit: LengthUnit,
): string | null {
  const count = fieldBlocker(
    form.countInput,
    parseCount(form.countInput),
    "count",
  );
  if (count !== null) return count;
  if (buildScope(form.scope, form.scopeFeatures) === null) {
    return "Pick at least one feature to pattern.";
  }
  if (form.kind === "linear") {
    const first = fieldBlocker(
      form.spacingInput,
      parseSpacingMm(form.spacingInput, unit),
      distanceLabel(form.distanceType).toLowerCase(),
    );
    if (first !== null) return first;
    if (!form.secondOn) return totalCountError(form) === null ? null : TOO_MANY;
    const count2 = fieldBlocker(
      form.count2Input,
      parseCount(form.count2Input),
      "direction 2 count",
    );
    if (count2 !== null) return count2;
    if (totalCountError(form) !== null) return TOO_MANY;
    if (
      form.direction2 === form.direction ||
      form.direction2 === opposite(form.direction)
    ) {
      return "Direction 2 must not be parallel to direction 1.";
    }
    return fieldBlocker(
      form.spacing2Input,
      parseSpacingMm(form.spacing2Input, unit),
      `direction 2 ${distanceLabel(form.distanceType2).toLowerCase()}`,
    );
  }
  const angle = fieldBlocker(
    form.angleInput,
    parseAngleDeg(form.angleInput),
    "angle",
  );
  if (angle !== null) return angle;
  // A picked axis replaces the typed point; only the typed one is checked.
  if (form.axisPick !== null) return null;
  // The axis point is three fields, so the sentence names the AXIS it is one of
  // — "Check the X." beside a Y and a Z would be the shortest useless reason in
  // the product.
  for (const [axis, input] of [
    ["X", form.axisPointXInput],
    ["Y", form.axisPointYInput],
    ["Z", form.axisPointZInput],
  ] as const) {
    const coord = fieldBlocker(
      input,
      parseCoordMm(input, unit),
      `axis point ${axis}`,
    );
    if (coord !== null) return coord;
  }
  return null;
}

/** True when the form can be submitted (all active-mode fields valid). */
export function canSubmitPattern(form: PatternForm, unit: LengthUnit): boolean {
  return patternSubmitBlocker(form, unit) === null;
}
