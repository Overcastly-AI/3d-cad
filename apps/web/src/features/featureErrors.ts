import type { FeatureResponse } from "../api/parts";
import { describeInputError, INPUT_ERROR_CODES } from "./fieldFormulas";

/** A feature's kind on the wire (sketch / extrude / revolve / …). */
type FeatureKind = FeatureResponse["feature"]["type"];

/**
 * Per-code copy for the rebuild errors where the web can say more than the
 * server, by naming a control of the editor. Every other code shows the
 * server's own message, which names the feature, the cause it found and one
 * thing to try. Do not add an entry for a code that covers several causes
 * (`invalid_body`, `cut_removed_nothing`, `twist_failed`, `mirror_failed`, `subshape_*`, ...): it would
 * hide the cause.
 *
 * `boolean_empty` covers two shapes (an intersect of non-overlapping bodies, or
 * a subtract that consumes the whole target); `boolean_disjoint` covers a
 * Combine whose result would be more than one piece, and names the
 * `allow_disjoint` recovery ("Keep as one body") the tree panel then offers as a
 * one-click fix (MB-4c).
 */
const FRIENDLY_FEATURE_ERROR: Record<string, string> = {
  boolean_empty:
    "These bodies don't overlap — or the subtract removes the whole body — so there's no solid left to keep.",
  boolean_disjoint:
    "This leaves separate pieces that don't touch. Turn on “Keep as one body” to keep them as a single body.",
  import_no_solid:
    "This STEP file has no solid geometry to import — only surfaces, shells, or wireframe. Provide a file with at least one closed solid.",
  // Hole (slice 1) rebuild errors — readable guidance, not bare codes.
  hole_off_body:
    "The hole misses the body — no material is removed. Move the point onto solid material on the face.",
  hole_too_deep:
    "This hole would break through the far side of the body. Reduce the depth or recess, or switch to Through all.",
  hole_cbore_invalid:
    "The counterbore doesn't fit — its diameter must be wider than the bore, and it must be shallower than the material. Widen the recess or reduce its depth.",
  hole_csink_invalid:
    "The countersink doesn't fit — its mouth must be wider than the bore. Widen the countersink, or reduce its angle so the cone sits shallower.",
  // Tapped-hole (slice-2 tail) rebuild errors. Both are checked BEFORE any
  // geometry runs, so the body in the viewport is the last good one — the copy
  // says what to change, not what was lost. The server's own message names the
  // standard pitches / the recommended tap drill for the specific designation;
  // this copy points at the control that fixes it (keying on the CODE, never
  // the prose — the stable half of the contract).
  hole_thread_unsupported:
    "That thread isn't a standard ISO size and pitch, so it can't be cut. Open the hole and choose a listed size and pitch — the picker only offers real combinations.",
  hole_thread_mismatch:
    "The drilled hole is the wrong size for this thread — a tap needs a bore between the thread's minor and nominal diameters. Open the hole and use the tap drill the editor derives, or change the thread.",
  // Extrude end conditions (EXTRUDE-EXTENTS) and several regions
  // (MULTI-PROFILE-EXTRUDE).
  extent_no_next:
    "There's no next face to stop at — part of the profile runs out without meeting one. Flip the direction, move the sketch over the body, or use To Face or a distance.",
  extent_face_unreachable:
    "The extrude can't reach that face or plane — it runs alongside the extrusion, or it passes through the profile itself. Pick a face or plane that lies wholly to one side of the sketch.",
  no_prior_body:
    "There's no body to modify yet. Add a feature that creates a body before this one.",
  // Revolve (#5b) rebuild errors — readable guidance for the axis idiom.
  no_axis:
    "The chosen axis isn't a usable line. Pick a construction centerline — or a straight profile edge with length — that lies in this sketch.",
  // Generic profile-not-closed copy — the fallback for any feature that builds
  // from a sketch profile. Feature-specific wording (a revolve's axis idiom, a
  // sweep's section, a loft's per-section rule) lives in FEATURE_SPECIFIC_ERROR
  // below so an EXTRUDE never reads revolve advice (FINDINGS #13).
  profile_not_closed:
    "This profile isn't a closed region to build. Close every gap between its edges so the sketch forms one continuous loop.",
  axis_intersects_profile:
    "The axis passes through the profile, so revolving would sweep material through itself. Move the axis to one side — a solid of revolution turns about a centerline the profile clears.",
  // TWIST-TO-SWEEP: a twisted sweep builds exactly only along ONE straight
  // line perpendicular to the profile's sketch plane that starts at the
  // profile (v1; an arc or a bent path is refused rather than approximated).
  // The copy names the two cures, as the kernel's own message does.
  twist_path_unsupported:
    "A twist needs a straight path: one line drawn perpendicular to the profile's sketch plane, starting at the profile. Redraw the path that way, or set the twist to 0.",
};

/**
 * Per-feature copy for codes that ARE shared across feature types but whose one
 * generic string would misadvise — keyed `[code][featureType]` (FINDINGS #13:
 * an open-profile extrude was told to snap a revolve centerline). A feature
 * without an override here falls through to {@link FRIENDLY_FEATURE_ERROR}, so
 * this table stays a targeted set of corrections, not a full matrix.
 */
const FEATURE_SPECIFIC_ERROR: Partial<
  Record<string, Partial<Record<FeatureKind, string>>>
> = {
  profile_not_closed: {
    extrude:
      "This profile isn't a closed region to extrude. Close every gap between its edges so the sketch forms one continuous loop.",
    revolve:
      "This profile isn't a closed region to revolve. Close every gap between its edges — snap a construction centerline's two ends onto the profile's open corners on the axis so it closes the open side.",
    sweep:
      "The swept profile isn't a closed region. Close every gap between its edges so the section forms one continuous loop.",
    loft: "A loft section isn't a closed region. Close every gap so each section forms one continuous loop.",
  },
  no_prior_body: {
    rib: "There's no body for the rib to reach. Model the walls first, then the rib.",
  },
  reference_unresolved: {
    rib: "The rib's sketch is missing or didn't solve. Fix that sketch, or pick another.",
  },
};

/**
 * The user-facing copy for a per-feature error: the feature-specific override
 * when one exists (so an extrude and a revolve read their own advice for the
 * same `profile_not_closed` code — FINDINGS #13), else the friendly copy for
 * codes we humanise, else the server's own message (unchanged for every other
 * feature).
 */
export function friendlyFeatureError(
  code: string,
  serverMessage: string,
  featureType?: FeatureKind,
): string {
  // A formula that no longer resolves names its field and the reason, from
  // the message itself: `Width: parameter 'W' not found.` (PART-PARAMETERS).
  if (INPUT_ERROR_CODES.has(code)) return describeInputError(serverMessage);
  if (featureType !== undefined) {
    const specific = FEATURE_SPECIFIC_ERROR[code]?.[featureType];
    if (specific !== undefined) return specific;
  }
  return FRIENDLY_FEATURE_ERROR[code] ?? serverMessage;
}

/** The action label for the `boolean_disjoint` guided recovery — the same words
 * as the Combine editor's opt-in so the vocabulary is consistent (a control that
 * says "Keep as one body" produces the same-named recovery). */
export const KEEP_AS_ONE_BODY_ACTION = "Keep as one body";

/** The action label for the `subshape_unresolved` re-pick repair (FINDINGS #3). */
export const REPICK_FACE_ACTION = "Re-pick face";

/**
 * True when a feature's error is a `subshape_unresolved` the user can repair by
 * re-attaching the referenced face (FINDINGS #3). The kernel now re-matches a
 * same-face reference resiliently, so this fires only for a GENUINELY
 * unresolvable face — an earlier edit removed or fundamentally changed it — where
 * the one-click fix is to re-arm face selection for the feature and re-pick.
 * Offered only for feature types whose editor CAN re-arm a face pick.
 */
export function offersRepickFace(
  feature: FeatureResponse,
  code: string,
): boolean {
  return code === "subshape_unresolved" && feature.feature.type === "hole";
}

/**
 * True when a feature's error is a `boolean_disjoint` the user can recover from
 * in place (MB-4c): the feature is a `boolean` whose `allow_disjoint` is still
 * off, so re-running it with the opt-in ON turns the disconnected pieces into
 * one multi-lump body. A boolean that ALREADY set `allow_disjoint` can't reach
 * this code, so no recovery is offered (nothing left to toggle).
 */
export function offersBooleanDisjointRecovery(
  feature: FeatureResponse,
  code: string,
): boolean {
  return (
    code === "boolean_disjoint" &&
    feature.feature.type === "boolean" &&
    feature.feature.params.allow_disjoint !== true
  );
}
