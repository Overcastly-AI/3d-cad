/**
 * Rib and Web view logic (RIB-WEB), the pure half of the RibEditor.
 *
 * One command, two directions, as SolidWorks' Rib has them and Fusion 360
 * splits them: a RIB grows in the sketch's plane and is thick across it, a WEB
 * grows along the sketch's normal and is thick within it. The input is the
 * sketch's open lines; the ends run on to the walls by themselves. The form
 * carries text for the lengths and the draft, so a parameter or a formula
 * drives them.
 */
import type { LengthUnit } from "@loft/design";

import type {
  FeatureCreate,
  FeatureResponse,
  FeatureUpdate,
} from "../api/parts";
import type { RibFeature, RibParams } from "../api/partTypes";
import { openEnds } from "../sketch/openEnds";
import { parsePositiveLengthMm } from "../units/length";
import {
  storedLengthInput,
  storedLengthMm,
  storedNumber,
  storedNumberInput,
} from "./storedNumber";
import { fieldBlocker } from "./submitBlocker";

export type RibDirection = NonNullable<RibParams["direction"]>;
export type RibSide = NonNullable<RibParams["side"]>;
export type RibExtent = NonNullable<RibParams["extent"]>;
export type RibThicknessAt = NonNullable<RibParams["thickness_at"]>;

/** The steepest draft the rib takes (degrees). */
export const MAX_RIB_DRAFT_DEG = 30;

/** A sketch the rib can grow from. */
export interface RibSketchOption {
  id: string;
  name: string;
  /** It has a line with a free end, which is what a rib is drawn as. */
  open: boolean;
  /** Another rib already grows from it. */
  used: boolean;
}

export interface RibForm {
  sketchId: string;
  direction: RibDirection;
  thicknessInput: string;
  side: RibSide;
  extent: RibExtent;
  depthInput: string;
  flip: boolean;
  /** Degrees; the rib widens from its line toward its foot. */
  draftInput: string;
  thicknessAt: RibThicknessAt;
  /** The params as STORED, when editing (a no-op Save sends them back). */
  stored?: RibParams;
}

/**
 * The sketches a rib can use: those with a curve in them that come before
 * `beforeId` (the rib under edit; a later sketch is a forward reference).
 */
export function ribSketchOptions(
  features: readonly FeatureResponse[],
  beforeId?: string,
): RibSketchOption[] {
  const end = features.findIndex((f) => f.id === beforeId);
  const used = new Set(
    features.flatMap((f) =>
      f.feature.type === "rib" ? [f.feature.params.profile.feature_id] : [],
    ),
  );
  const out: RibSketchOption[] = [];
  for (const f of end < 0 ? features : features.slice(0, end)) {
    if (f.feature.type !== "sketch") continue;
    const curves = f.feature.params.entities.filter(
      (e) => e.kind !== "point" && e.construction !== true,
    );
    if (curves.length === 0) continue;
    out.push({
      id: f.id,
      name: f.name,
      open: openEnds(curves).length > 0,
      used: used.has(f.id),
    });
  }
  return out;
}

/** The sketch a new rib starts on: the latest open one no rib uses, or "". */
export function defaultRibSketchId(
  options: readonly RibSketchOption[],
): string {
  return options.filter((o) => o.open && !o.used).at(-1)?.id ?? "";
}

export function defaultRibForm(sketchId: string): RibForm {
  return {
    sketchId,
    direction: "parallel",
    thicknessInput: "3",
    side: "symmetric",
    extent: "to_next",
    depthInput: "10",
    flip: false,
    draftInput: "0",
    thicknessAt: "top",
  };
}

/** Seed the form from an existing rib for editing (lengths in `unit`). */
export function formFromRibParams(
  params: RibParams,
  unit: LengthUnit,
): RibForm {
  return {
    sketchId: params.profile.feature_id,
    direction: params.direction ?? "parallel",
    thicknessInput: storedLengthInput(params.thickness_mm, unit),
    side: params.side ?? "symmetric",
    extent: params.extent ?? "to_next",
    depthInput: storedLengthInput(params.distance_mm ?? 10, unit),
    flip: params.flip ?? false,
    draftInput: storedNumberInput(params.draft_angle_deg ?? 0),
    thicknessAt: params.thickness_at ?? "top",
    stored: params,
  };
}

function thickness(form: RibForm, unit: LengthUnit): number | null {
  return storedLengthMm(
    form.thicknessInput,
    unit,
    form.stored?.thickness_mm,
    parsePositiveLengthMm,
  );
}

function depth(form: RibForm, unit: LengthUnit): number | null {
  return storedLengthMm(
    form.depthInput,
    unit,
    form.stored?.distance_mm,
    parsePositiveLengthMm,
  );
}

/** Degrees from 0 to the limit, or null. */
function parseDraft(input: string): number | null {
  const value = input.trim() === "" ? Number.NaN : Number(input);
  return value >= 0 && value <= MAX_RIB_DRAFT_DEG ? value : null;
}

/** The form's draft angle, or null while the field does not hold one. */
export function ribDraft(form: RibForm): number | null {
  return storedNumber(
    form.draftInput,
    form.stored?.draft_angle_deg,
    parseDraft,
  );
}

/** What the draft field says is wrong with it, if anything. */
export function ribDraftError(form: RibForm): string | undefined {
  return form.draftInput.trim() === "" || ribDraft(form) !== null
    ? undefined
    : `Enter 0 to ${MAX_RIB_DRAFT_DEG} degrees.`;
}

/** WHY the rib cannot be created yet, or null (REASON-GATE-1). */
export function ribSubmitBlocker(
  form: RibForm,
  unit: LengthUnit,
): string | null {
  if (form.sketchId === "") return "Pick the sketch with the rib's line.";
  const thick = fieldBlocker(
    form.thicknessInput,
    thickness(form, unit),
    "thickness",
  );
  if (thick !== null) return thick;
  const draft = fieldBlocker(form.draftInput, ribDraft(form), "draft angle");
  if (draft !== null) return draft;
  if (form.extent === "to_next") return null;
  return fieldBlocker(form.depthInput, depth(form, unit), "depth");
}

/** The params the form means, or null while it is blocked. */
export function buildRibParams(
  form: RibForm,
  unit: LengthUnit,
): RibParams | null {
  if (ribSubmitBlocker(form, unit) !== null) return null;
  const thick = thickness(form, unit);
  if (thick === null) return null;
  return {
    profile: { kind: "feature", feature_id: form.sketchId },
    direction: form.direction,
    thickness_mm: thick,
    side: form.side,
    extent: form.extent,
    // Kept while To Next hides the field, so switching back finds it.
    distance_mm: depth(form, unit) ?? form.stored?.distance_mm ?? 10,
    flip: form.flip,
    draft_angle_deg: ribDraft(form) ?? 0,
    thickness_at: form.thicknessAt,
  };
}

/** The next free name: Fusion 360's two words for the two directions. */
export function ribName(
  params: RibParams,
  features: readonly FeatureResponse[],
): string {
  const word = params.direction === "normal" ? "Web" : "Rib";
  const taken = new Set(features.map((f) => f.name));
  let index = 1;
  while (taken.has(`${word}${index}`)) index += 1;
  return `${word}${index}`;
}

function envelope(params: RibParams): RibFeature {
  return { type: "rib", version: 1, params };
}

/** The create payload for a rib feature. */
export function ribFeatureCreate(
  name: string,
  params: RibParams,
  expectedTreeVersion: number,
): FeatureCreate {
  return {
    name,
    expected_tree_version: expectedTreeVersion,
    feature: envelope(params),
  };
}

/** The PATCH payload that re-parametrizes an existing rib (no rename). */
export function ribFeatureUpdate(
  params: RibParams,
  expectedTreeVersion: number,
): FeatureUpdate {
  return {
    expected_tree_version: expectedTreeVersion,
    feature: envelope(params),
  };
}
