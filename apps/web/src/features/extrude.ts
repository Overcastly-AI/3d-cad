/**
 * Extrude-feature view logic — pure functions the ExtrudeEditor and the
 * PartPage share, kept out of the component so they can be unit-tested without
 * a DOM. Param shapes come from the generated client (CLAUDE.md DRY rule); the
 * builders live in `../api/parts` alongside the sketch builders.
 */
import type { LengthUnit } from "@loft/design";

import type { DatumParams, ExtrudeParams, FeatureResponse } from "../api/parts";
import {
  buildMidplaneSide,
  EMPTY_MIDPLANE_SIDE,
  type MidplaneSideForm,
  midplaneSideForm,
} from "./datum";
import { isApexSketch } from "../sketch/pointEntity";
import { parsePositiveLengthMm } from "../units/length";
import { storedLengthInput, storedLengthMm } from "./storedNumber";
import { fieldBlocker } from "./submitBlocker";
import {
  cutBodiesBlocker,
  cutBodiesField,
  type CutBodiesChoice,
  NEW_CUT_BODIES,
  seedCutBodies,
} from "./cutBodies";

export type ExtrudeOperation = ExtrudeParams["operation"];
export type ExtrudeDirection = ExtrudeParams["direction"];
/**
 * How far the extrude reaches each side of its plane (EXTRUDE-SYMMETRIC):
 * `"one_side"` sweeps the distance along `direction`; `"symmetric"` sweeps half
 * of it each way, the typed distance being the WHOLE length — SolidWorks Mid
 * Plane, Onshape and Fusion Symmetric. Absent on the wire reads `"one_side"`.
 */
export type ExtrudeExtent = NonNullable<ExtrudeParams["extent"]>;

/**
 * The extents a CUT only may take (EXTRUDE-EXTENTS): an add has nothing to go
 * through. Switching the operation to Add clears one (see {@link withOperation}).
 */
export const CUT_ONLY_EXTENTS: ReadonlySet<ExtrudeExtent> = new Set([
  "through_all",
  "through_all_both",
]);

/** The extents whose depth is not the typed distance: the field leaves. */
export const UNTIL_EXTENTS: ReadonlySet<ExtrudeExtent> = new Set([
  "through_all",
  "through_all_both",
  "to_next",
  "to_face",
]);

/**
 * The Extent dropdown, Fusion 360's list in its order (One Side, Symmetric,
 * then the end conditions). The cut-only two are offered on a cut only.
 */
export function extentOptions(
  operation: ExtrudeOperation,
): { value: ExtrudeExtent; label: string }[] {
  const all: { value: ExtrudeExtent; label: string }[] = [
    { value: "one_side", label: "One side" },
    { value: "symmetric", label: "Symmetric" },
    { value: "through_all", label: "Through All" },
    { value: "through_all_both", label: "Through All - Both" },
    { value: "to_next", label: "To Next" },
    { value: "to_face", label: "To Face" },
  ];
  return operation === "cut"
    ? all
    : all.filter((option) => !CUT_ONLY_EXTENTS.has(option.value));
}

/** Whether the Direction control means anything for `extent`: a symmetric or
 * a both-ways extrude has no side, and To Face goes toward its face. */
export function extentHasDirection(extent: ExtrudeExtent): boolean {
  return (
    extent === "one_side" || extent === "through_all" || extent === "to_next"
  );
}

/**
 * Where a sketch's plane came from — the fact that decides which way is "into
 * the material" (FB-4).
 *
 * `"face"`: the sketch is seated on a picked planar model face, through an
 * `on_face` datum. The kernel builds that plane's `z_dir` FROM the face's
 * OUTWARD normal (`services/geometry/src/geometry/kernel/faces.py`), so
 * `direction: "normal"` sweeps AWAY from the solid and `"reverse"` sweeps into
 * it. There is a material side and it is known.
 *
 * `"base"`: an origin datum (XY/XZ/YZ) or a constructed datum (offset,
 * offset-from, midplane). Those planes are free-standing — the body may sit on
 * either side of one, on both, or not exist yet — so there is no material side
 * to infer. Chained/derived datums land here too: an `offset_from` off an
 * on-face datum has been slid an arbitrary distance and may well sit outside
 * the part, so its provenance is not inherited.
 */
export type PlaneProvenance = "face" | "base";

/** The editable extrude form state (distance kept as raw text — unit input). */
export interface ExtrudeForm {
  profileFeatureId: string;
  distanceInput: string;
  operation: ExtrudeOperation;
  direction: ExtrudeDirection;
  /**
   * True once the USER has chosen a direction in this editing session — the
   * override flag that lets the operation re-default direction (FB-4) without
   * ever overwriting a deliberate choice.
   *
   * Tracked rather than inferred, because the VALUE cannot carry that meaning:
   * `"reverse"` is both the default for a cut on a face and the thing a user
   * picks by hand, so "it differs from the default" answers a different
   * question than "the user meant it". Session-scoped by design: an existing
   * feature seeds `false` (see {@link formFromParams}) so re-defaulting works
   * the same on the edit path, and it can only fire on an explicit operation or
   * profile switch — which is itself a statement of intent.
   */
  directionTouched: boolean;
  /**
   * One side or symmetric about the plane. While symmetric the direction is
   * kept but means nothing (the kernel ignores it), so switching back to one
   * side restores the side the user had.
   */
  extent: ExtrudeExtent;
  /**
   * The To Face target (EXTRUDE-EXTENTS): an origin plane, an earlier datum,
   * or a picked planar face, the midplane side's forms. Kept while another
   * extent is chosen, sent only with `to_face`.
   */
  toFace?: MidplaneSideForm;
  /**
   * "Merge result" (multi-body §MB-1): an ADD that fuses into the active body
   * (`true`, today's behavior) or starts a NEW body (`false`). Meaningless for
   * a cut (a cut always removes from the active body) — carried at `true` there
   * and never shown, but always sent (the wire field is required, MB-0).
   */
  merge: boolean;
  /**
   * Objects To Cut (CUT-OBJECTS-TO-CUT, `./cutBodies`): every body the cut
   * meets, the ticked bodies, or `undefined` for a cut saved before the list
   * (its active body only). Read on a cut only.
   */
  cutBodies?: CutBodiesChoice;
  /**
   * The feature's params as STORED, when this form edits an existing extrude
   * (absent on create). The form edits five fields; the feature can carry
   * more than the editor shows, and a PATCH replaces the whole envelope, so
   * {@link extrudeParamsFromForm} writes the edited fields OVER these rather
   * than instead of them.
   *
   * THE LEGACY TWIST rides here. Twist moved to Sweep (TWIST-TO-SWEEP, "twist
   * along path" as in Fusion 360 and SolidWorks), and the Extrude editor no
   * longer authors one, but a stored extrude may still carry
   * `twist_angle_deg` / `twist_center` (an older save, or loft-script). Both
   * pass through every save untouched: dropping them would straighten the
   * user's part silently.
   */
  stored?: ExtrudeParams;
}

/**
 * A stored extrude's LEGACY twist (see {@link ExtrudeForm.stored}): the angle
 * and axis point it rebuilds with, or null when it has none. Read-only: the
 * editor shows it and the preview draws it, and nothing here can change it.
 */
export function legacyExtrudeTwist(
  stored: ExtrudeParams | undefined,
): { deg: number; centre: { x: number; y: number } | null } | null {
  const deg = stored?.twist_angle_deg;
  if (deg === undefined || deg === null || deg === 0) return null;
  return { deg, centre: stored?.twist_center ?? null };
}

/** A sketch the extrude may consume, as offered in the profile picker. */
export interface ProfileOption {
  id: string;
  name: string;
  /** Where this sketch's plane is seated — decides the cut default (FB-4). */
  provenance: PlaneProvenance;
  /** The sketch is one lone point: a loft apex, not a profile. */
  apex?: true;
}

/**
 * The live-preview projection of the extrude form (UI-REVIEW 2026-07-24 #8):
 * exactly what the viewport ghost needs to sweep the profile, or null when the
 * form has no valid profile + distance yet. Decoupled from the editor component
 * so the ghost math is unit-testable and PartPage never imports the form UI.
 */
export interface ExtrudePreviewState {
  profileFeatureId: string;
  /** Canonical mm, always positive (an empty/invalid field yields null). */
  distanceMm: number;
  direction: ExtrudeDirection;
  /** `"symmetric"` straddles the plane: half the distance each side. */
  extent: ExtrudeExtent;
  operation: ExtrudeOperation;
  /**
   * Signed twist, degrees; 0 = a straight prism. Only a stored LEGACY twist
   * is ever non-zero (the editor no longer authors one), so the ghost shows
   * the twisted solid that Save will rebuild.
   */
  twistDeg: number;
  /** The twist axis's sketch-plane point, or null for the sketch origin. */
  twistCentre: { x: number; y: number } | null;
}

/** The current form as a preview projection, or null while it is incomplete. */
export function extrudePreviewState(
  form: ExtrudeForm,
  unit: LengthUnit,
): ExtrudePreviewState | null {
  // The end conditions are measured by the kernel against the bodies, so the
  // ghost (a prism of the typed depth) would draw the wrong solid: none.
  if (UNTIL_EXTENTS.has(form.extent)) return null;
  const distanceMm = parseDistanceMm(form.distanceInput, unit);
  if (distanceMm === null || form.profileFeatureId === "") return null;
  const legacy = legacyExtrudeTwist(form.stored);
  return {
    profileFeatureId: form.profileFeatureId,
    distanceMm,
    direction: form.direction,
    extent: form.extent,
    operation: form.operation,
    twistDeg: legacy?.deg ?? 0,
    twistCentre: legacy?.centre ?? null,
  };
}

/**
 * Which way an extrude should sweep by DEFAULT, from the operation and the
 * plane the profile sits on (FB-4 — "I select a sketch do a cut it somehow
 * misses everything going a different way").
 *
 * On a face-seated sketch the plane normal is the face's OUTWARD normal, so a
 * cut along it leaves the solid immediately and removes nothing, every time —
 * the typed `cut_removed_nothing` error was firing for a default we chose, not
 * for anything the user did. A cut therefore runs `reverse`, into the material;
 * an add keeps `normal`, building off the face, which is where added metal
 * belongs.
 *
 * On a base or constructed datum there is genuinely no material side, so both
 * operations keep `normal`. Deliberately NOT guessed: a heuristic there (say,
 * "aim at the body's centroid") would be right about half the time and would
 * fight the user on the other half, which is worse than a stable default they
 * can see and flip.
 */
export function defaultExtrudeDirection(
  operation: ExtrudeOperation,
  provenance: PlaneProvenance,
): ExtrudeDirection {
  if (provenance === "face" && operation === "cut") return "reverse";
  return "normal";
}

/**
 * The default new-extrude form: 10 mm, add, and the direction the operation +
 * plane call for (an add is `normal` on either seat — the face case only bites
 * once the user switches to Cut, which {@link withOperation} handles).
 */
export function defaultExtrudeForm(
  profileFeatureId: string,
  provenance: PlaneProvenance = "base",
): ExtrudeForm {
  return {
    profileFeatureId,
    distanceInput: "10",
    operation: "add",
    direction: defaultExtrudeDirection("add", provenance),
    directionTouched: false,
    extent: "one_side",
    merge: true,
    cutBodies: NEW_CUT_BODIES,
  };
}

/**
 * Seed the form from an existing extrude feature for editing (in `unit`).
 *
 * `directionTouched` starts false: the stored direction is shown as authored,
 * but if the user switches the operation in THIS session the direction
 * re-defaults with it, exactly as on the create path. The stored value carries
 * no evidence of who chose it — most were the old hardcoded default — so
 * treating it as a deliberate override would preserve the bug on the edit path.
 */
export function formFromParams(
  params: ExtrudeParams,
  unit: LengthUnit,
): ExtrudeForm {
  return {
    profileFeatureId: params.profile.feature_id,
    distanceInput: storedLengthInput(params.distance_mm, unit),
    operation: params.operation,
    direction: params.direction,
    directionTouched: false,
    extent: params.extent ?? "one_side",
    ...(params.to_face === undefined || params.to_face === null
      ? {}
      : { toFace: midplaneSideForm(params.to_face) }),
    merge: params.merge,
    cutBodies: seedCutBodies(params),
    stored: params,
  };
}

/**
 * The params a submit writes: the edited fields OVER the stored params, so
 * every field the editor does not show (today, a legacy twist and its axis
 * point) survives the round trip byte for byte. The ONE builder for every
 * extrude write the editor makes, the typed Save and the depth gauge's commit
 * alike.
 */
export function extrudeParamsFromForm(
  form: ExtrudeForm,
  distanceMm: number,
): ExtrudeParams {
  // `one_side` is the wire's absent value: it is left out rather than sent, so
  // a one-sided save carries exactly the keys it carried before the extent
  // existed (and a symmetric extrude switched back drops the stored key).
  const stored: Partial<ExtrudeParams> = { ...form.stored };
  delete stored.extent;
  delete stored.to_face;
  delete stored.cut_bodies;
  const toFace =
    form.extent === "to_face"
      ? buildMidplaneSide(form.toFace ?? EMPTY_MIDPLANE_SIDE)
      : null;
  return {
    ...stored,
    profile: { kind: "feature", feature_id: form.profileFeatureId },
    distance_mm: distanceMm,
    operation: form.operation,
    direction: form.direction,
    ...(form.extent === "one_side" ? {} : { extent: form.extent }),
    ...(toFace === null ? {} : { to_face: toFace }),
    // Merge is an ADD choice only; a cut's bodies are its Objects To Cut, so
    // it sends the neutral `true` regardless of a stale toggle.
    merge: form.operation === "add" ? form.merge : true,
    ...cutBodiesField(
      form.operation,
      form.stored === undefined
        ? (form.cutBodies ?? NEW_CUT_BODIES)
        : form.cutBodies,
    ),
  };
}

/**
 * Switch the operation, re-defaulting the direction for the new operation —
 * unless the user has already chosen one, in which case their choice stands.
 */
export function withOperation(
  form: ExtrudeForm,
  operation: ExtrudeOperation,
  provenance: PlaneProvenance,
): ExtrudeForm {
  // A cut-only extent (Through All) means nothing on an add: back to One side.
  const extent =
    operation === "add" && CUT_ONLY_EXTENTS.has(form.extent)
      ? "one_side"
      : form.extent;
  if (form.directionTouched) return { ...form, operation, extent };
  return {
    ...form,
    operation,
    extent,
    direction: defaultExtrudeDirection(operation, provenance),
  };
}

/**
 * Retarget the profile. The new sketch may sit on a different seat (a face
 * rather than a datum), so an untouched direction re-defaults for it.
 */
export function withProfile(
  form: ExtrudeForm,
  profileFeatureId: string,
  provenance: PlaneProvenance,
): ExtrudeForm {
  if (form.directionTouched) return { ...form, profileFeatureId };
  return {
    ...form,
    profileFeatureId,
    direction: defaultExtrudeDirection(form.operation, provenance),
  };
}

/** Record the user's own direction choice — from here on it is never re-defaulted. */
export function withDirection(
  form: ExtrudeForm,
  direction: ExtrudeDirection,
): ExtrudeForm {
  return { ...form, direction, directionTouched: true };
}

/**
 * Where the sweep goes, in plain language — the caption under the Direction
 * control, so the user reads the resolved direction before committing rather
 * than discovering it from a failed cut. Says what happens to the MATERIAL on a
 * face-seated sketch (the seat where "normal" and "into the part" disagree),
 * and falls back to naming the axis on a free-standing plane, where claiming a
 * material side would be a lie.
 */
export function describeExtrudeDirection(
  operation: ExtrudeOperation,
  direction: ExtrudeDirection,
  provenance: PlaneProvenance,
  extent: ExtrudeExtent = "one_side",
): string {
  if (extent === "symmetric") {
    return "Half the distance each side of the plane.";
  }
  if (extent === "through_all_both") {
    return "Through every body, both sides of the plane.";
  }
  if (extent === "to_face") {
    return "Up to the chosen face or plane, whichever side it is on.";
  }
  if (extent === "through_all" || extent === "to_next") {
    const what =
      extent === "through_all"
        ? "Through every body"
        : operation === "cut"
          ? "Until it leaves the material"
          : "Up to the next face";
    const way =
      provenance === "face"
        ? direction === "normal"
          ? "out from the face"
          : "into the part"
        : direction === "normal"
          ? "along the plane normal"
          : "against the plane normal";
    return `${what}, ${way}.`;
  }
  if (provenance !== "face") {
    return direction === "normal"
      ? "Along the plane normal."
      : "Against the plane normal.";
  }
  if (operation === "cut") {
    return direction === "reverse"
      ? "Cuts into the part, behind the face."
      : "Runs out from the face — nothing to remove there.";
  }
  return direction === "normal"
    ? "Builds out from the face."
    : "Builds into the part, behind the face.";
}

/**
 * Where each sketch feature's plane is seated, by feature id — an `on_face`
 * datum makes the sketch face-seated; every other plane ref is `"base"`.
 * Resolved from the tree the same way the kernel resolves the sketch plane: the
 * sketch's `plane` slot is either an origin `DatumPlaneRef` or a `FeatureRef`
 * to a datum feature, whose `kind` says how that datum was built.
 */
export function planeProvenanceById(
  features: readonly FeatureResponse[],
): Map<string, PlaneProvenance> {
  const datums = new Map<string, DatumParams>();
  for (const feature of features) {
    if (feature.feature.type === "datum") {
      datums.set(feature.id, feature.feature.params);
    }
  }
  const byId = new Map<string, PlaneProvenance>();
  for (const feature of features) {
    if (feature.feature.type !== "sketch") continue;
    const plane = feature.feature.params.plane;
    const seated =
      plane.kind === "feature" &&
      datums.get(plane.feature_id)?.kind === "on_face";
    byId.set(feature.id, seated ? "face" : "base");
  }
  return byId;
}

/** One sketch's plane seat, or `"base"` when it is unknown/unresolvable. */
export function planeProvenance(
  features: readonly FeatureResponse[],
  sketchFeatureId: string,
): PlaneProvenance {
  return planeProvenanceById(features).get(sketchFeatureId) ?? "base";
}

/**
 * Parse the distance field to a positive CANONICAL millimetre value in the
 * document `unit`, or null when empty, non-numeric, or non-positive (an extrude
 * of zero depth is no solid). A bare number reads in `unit`; a suffix (`2in`)
 * overrides it — the storage value is always mm.
 */
export function parseDistanceMm(
  input: string,
  unit: LengthUnit,
): number | null {
  return parsePositiveLengthMm(input, unit);
}

/**
 * The distance Save sends: the STORED distance, exactly, while the field
 * still reads its seed; otherwise the parsed field (see `storedNumber.ts`).
 */
export function extrudeDistanceMm(
  form: ExtrudeForm,
  unit: LengthUnit,
): number | null {
  const typed = storedLengthMm(
    form.distanceInput,
    unit,
    form.stored?.distance_mm,
    parseDistanceMm,
  );
  // An end condition does not read the distance, but the wire keeps one so
  // switching back restores it: the typed one, the stored one, or 10.
  if (typed === null && UNTIL_EXTENTS.has(form.extent)) {
    return form.stored?.distance_mm ?? 10;
  }
  return typed;
}

/** Field-level validation message for the distance, or null when it is valid. */
export function distanceError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null; // empty is pending, not yet wrong
  return parseDistanceMm(input, unit) === null
    ? "Distance must be a positive length."
    : null;
}

/**
 * WHY the extrude cannot be created yet, or null when it can (REASON-GATE-1 —
 * see `submitBlocker.ts` for the rule and the 48-character budget).
 */
export function extrudeSubmitBlocker(
  form: ExtrudeForm,
  unit: LengthUnit,
): string | null {
  if (form.profileFeatureId === "") return "Choose a sketch profile.";
  if (
    form.extent === "to_face" &&
    buildMidplaneSide(form.toFace ?? EMPTY_MIDPLANE_SIDE) === null
  ) {
    return "Choose a face or plane to extrude to.";
  }
  if (UNTIL_EXTENTS.has(form.extent)) {
    return cutBodiesBlocker(form.operation, form.cutBodies);
  }
  return (
    fieldBlocker(
      form.distanceInput,
      parseDistanceMm(form.distanceInput, unit),
      "distance",
    ) ?? cutBodiesBlocker(form.operation, form.cutBodies)
  );
}

/** True when the form can be submitted — the blocker, read as a verdict. */
export function canSubmitExtrude(form: ExtrudeForm, unit: LengthUnit): boolean {
  return extrudeSubmitBlocker(form, unit) === null;
}

/** The sketch features a new extrude may consume, in build order. */
export function profileOptions(
  features: readonly FeatureResponse[],
): ProfileOption[] {
  const provenance = planeProvenanceById(features);
  return features.flatMap((f) =>
    f.feature.type === "sketch"
      ? [
          {
            id: f.id,
            name: f.name,
            provenance: provenance.get(f.id) ?? "base",
            ...(isApexSketch(f.feature.params) ? { apex: true as const } : {}),
          },
        ]
      : [],
  );
}

/** The seat of the sketch `profileFeatureId` names, from offered options. */
export function optionProvenance(
  profiles: readonly ProfileOption[],
  profileFeatureId: string,
): PlaneProvenance {
  return profiles.find((p) => p.id === profileFeatureId)?.provenance ?? "base";
}

/**
 * WHICH PROFILE A NEW EXTRUDE OPENS ON, given what the caller named.
 *
 * Three answers, and the middle one is the W2 review's third finding:
 *
 *  · nothing named — the tree's default (the band's Extrude button);
 *  · a name the tree still offers — that one (the proposal chip, a scripted
 *    call, anything that knows its noun);
 *  · a name the tree does NOT offer — **null, meaning refuse**. It used to
 *    fall back to the default, so a chip whose accessible name said "Extrude
 *    Sketch2" could open the editor holding a different sketch. Silently. A
 *    seed goes stale for ordinary reasons — a tree refetch landing between the
 *    chip's render and the click, a rollback, an undo — and the caller that
 *    passed it is the only one that knows what it meant, so the honest answer
 *    is to do nothing rather than to guess a noun.
 *
 * A caller with no seed can never be refused, which is what keeps the band's
 * own button unaffected.
 */
export function seededProfileId(
  profiles: readonly ProfileOption[],
  features: readonly FeatureResponse[],
  seed: string | null,
): string | null {
  if (seed === null) {
    const fallback = defaultProfileId(features);
    return fallback === "" ? null : fallback;
  }
  if (!profiles.some((option) => option.id === seed)) return null;
  return seed;
}

/**
 * The sketches a PROFILE picker offers (extrude, revolve, sweep): every sketch
 * except a lone-point apex, which has no closed profile to consume. The SAME
 * `apex` rule the loft section list labels, so the two lists cannot disagree
 * about what a one-point sketch is.
 */
export function closedProfileOptions(
  features: readonly FeatureResponse[],
): ProfileOption[] {
  return profileOptions(features).filter((option) => option.apex !== true);
}

/** Default profile for a NEW extrude: the last sketch in the tree, or "". */
export function defaultProfileId(features: readonly FeatureResponse[]): string {
  const sketches = closedProfileOptions(features);
  return sketches.length > 0 ? (sketches[sketches.length - 1]?.id ?? "") : "";
}
