/**
 * Hole-feature view logic — the pure functions the HoleEditor and PartPage
 * share, kept out of the components so they can be unit-tested without a DOM or
 * a WebGL context. Param shapes come from the generated client (CLAUDE.md DRY
 * rule); the builders live in `../api/parts`.
 *
 * A hole (design §7.6, the shell/draft sibling) drills a straight cylinder of
 * `diameter_mm` into the current body at a `position` on a picked planar
 * `face`, through-all or blind. The placement face is authored by clicking the
 * highlighted face in the viewport (`FacePickOverlay`) — the SAME stage-1
 * `PlanarFaceSignature` the sketch-on-face / on_face datum flows echo, reduced
 * to a `SubshapeRef` by {@link faceSubshapeRef} (one enumeration, pick side and
 * resolve side). The position is a WORLD-space point ON that face, picked from
 * the same DOM-in-canvas point affordance the measure overlay uses; the geometry
 * service projects it onto the face plane to fix the drill axis, so the only
 * shape the client guards is "a face, a point, a positive diameter, and — when
 * blind — a positive depth". Off-body / too-deep / unresolved-face are per-
 * feature REBUILD errors surfaced in the tree (see `./featureErrors`).
 */
import { formatLength, isPartialLength, type LengthUnit } from "@loft/design";

import type {
  HoleParams,
  HolePoint,
  PlanarFaceSignature,
  Vec3,
} from "../api/parts";
import { faceSubshapeRef } from "./face";
import {
  type FaceFrame,
  faceFrame,
  toFacePoint,
  toWorldPoint,
} from "./facePlacement";
import {
  lengthInputValue,
  parsePositiveLengthMm,
  parseSignedLengthMm,
} from "../units/length";
import {
  storedLengthInput,
  storedLengthMm,
  storedNumber,
  storedNumberInput,
} from "./storedNumber";
import {
  boreFitsThread,
  coarsePitchFor,
  DEFAULT_THREAD_NOMINAL_MM,
  DEFAULT_THREAD_PITCH_MM,
  formatDesignation,
  formatThreadNumber,
  isSupportedDesignation,
  pitchesFor,
  tapDrillMm,
} from "./thread";

/** Through-all cuts fully through; blind drills a finite pocket depth. */
export type HoleDepthMode = "through_all" | "blind";

/**
 * The recess at the mouth of the bore: a plain bore (`simple`), a larger coaxial
 * CYLINDER (`counterbore`, seats a socket-head cap screw), or a coaxial CONE
 * (`countersink`, seats a flat-head screw). Discriminates the generated
 * `HoleParamsV1.type` (`kind`), which defaults to `simple` when omitted — so a
 * slice-1 hole with no `type` still edits as a simple hole (backward-compatible).
 */
export type HoleTypeKind = "simple" | "counterbore" | "countersink";

/**
 * The flat-head fastener included-angle standards the countersink offers as
 * one-click presets. The angle is otherwise free within the open interval the
 * kernel accepts (0, 180); 82° (imperial) and 90° (metric) cover the everyday
 * screws, so the editor surfaces them as chips beside the free angle field.
 */
export const CSINK_STANDARD_ANGLES = [82, 90] as const;

/** Open interval the backend accepts for the countersink included angle. */
const CSINK_ANGLE_MIN_DEG = 0;
const CSINK_ANGLE_MAX_DEG = 180;

/**
 * A picked planar model face, as the hole editor carries it: the full-precision
 * stage-1 `signature` (the resolve identity — never quantized) plus the id of
 * the body-affecting feature whose body owns the face (the `SubshapeRef` anchor,
 * the strict-backward dependency the write records). Mirrors the datum editor's
 * `DatumFace`. The face's own `signature.centroid` is a world point guaranteed
 * ON the face, so it seeds the drill position (the everyday "hole in the middle"
 * default) the point pick then refines.
 */
export interface HoleFace {
  signature: PlanarFaceSignature;
  anchorId: string;
}

/**
 * Which viewport pick the hole editor has armed: the face, the (first) drill
 * point on it, or MORE points — SolidWorks Hole Wizard positions, where every
 * click on the face adds a hole and the pick stays armed until Enter or Esc.
 */
export type HolePickTarget = "face" | "point" | "add";

/**
 * A face delivered from the viewport pick into the editor, tagged with a
 * monotonic `nonce` so the editor folds each pick EXACTLY once (the same
 * nonce-guard the datum face pick + the sketch edit/offset effects use).
 */
export interface HoleFacePick {
  nonce: number;
  face: HoleFace;
}

/** A point delivered from the viewport pick into the editor (nonce-guarded). */
export interface HolePointPick {
  nonce: number;
  position: Vec3;
  /** True when the point is ANOTHER hole (the `add` pick), not the first one. */
  add?: boolean;
}

/** The editor's live face + position, mirrored up so the parent can draw the
 * point-pick overlay ON the chosen face (the edge-flange span / relief-bend
 * mirror-up pattern). */
export interface HolePreview {
  signature: PlanarFaceSignature | null;
  position: Vec3 | null;
  /** The further drill points (world mm), drawn as their own crosshairs. */
  extraPositions?: readonly Vec3[];
}

/**
 * The editable hole form (diameter/depth kept as raw text — unit inputs). The
 * face + world position are picked in the viewport; both null until chosen.
 */
export interface HoleForm {
  /** The picked planar placement face, or null until one is picked. */
  face: HoleFace | null;
  /**
   * The world-space drill point ON the face (mm), or null until a face is
   * picked. DERIVED from `xInput`/`yInput` through the face frame — those two
   * are what the modeller types, this is what the wire carries. It holds its
   * last complete value while a coordinate is mid-keystroke, so the readout and
   * the viewport marker never flicker on a deleted digit; the submit gate is
   * what refuses to write a stale point (see {@link buildHoleParams}).
   * Its `id` stays with it however it is moved: a drawing's dimension on this
   * hole follows the id, never the place.
   */
  position: HolePoint | null;
  /**
   * Further drill points on the same face (world mm), each drilled with the
   * same size, depth, type and thread: SolidWorks Hole Wizard positions. The
   * first point is `position`; these are the rest, in the order they were
   * placed. Empty for a one-point hole, which then stores no `extra_positions`.
   * Each keeps its `id`; a new one has none until the save gives it one.
   */
  extraPositions: HolePoint[];
  /** Drill X in the face frame (see `./facePlacement`), as typed. */
  xInput: string;
  /** Drill Y in the face frame, as typed. */
  yInput: string;
  /** Hole diameter (mm), as typed. */
  diameterInput: string;
  /** Through-all, or a blind pocket. */
  depthMode: HoleDepthMode;
  /** Blind pocket depth (mm), as typed — only read when `depthMode === "blind"`. */
  depthInput: string;
  /** Plain bore, counterbore, or countersink — the recess at the face. */
  typeKind: HoleTypeKind;
  /** Counterbore recess diameter (mm), as typed — read when `typeKind === "counterbore"`. */
  cboreDiameterInput: string;
  /** Counterbore recess depth (mm), as typed — read when `typeKind === "counterbore"`. */
  cboreDepthInput: string;
  /** Countersink mouth diameter (mm), as typed — read when `typeKind === "countersink"`. */
  csinkDiameterInput: string;
  /** Countersink included angle (deg), as typed — read when `typeKind === "countersink"`. */
  csinkAngleInput: string;
  /**
   * The hole is TAPPED — it carries a thread callout. ORTHOGONAL to `typeKind`
   * (a counterbored tapped hole is one feature, and the wire says so: `thread`
   * is a sibling of `type`, not a fourth member of it), so this is a toggle, not
   * a segment.
   */
  tapped: boolean;
  /**
   * Nominal (major) thread diameter (mm) — the `M` number. Chosen from the ISO
   * 261 series, so it is a number, not typed text: there is no parse to fail.
   * Metric BY DEFINITION — never converted to the document unit, because an
   * M10x1.5 in an inch drawing is still an M10x1.5.
   */
  threadNominalMm: number;
  /** Thread pitch (mm) — one of that nominal's standard pitches, coarse first. */
  threadPitchMm: number;
  /**
   * The placement is the MODELLER'S, not a seed (T-22). False on a fresh form
   * and while the only position it holds is a face centroid the editor supplied;
   * true once the position came from the user — typed into the X/Y cells, picked
   * as a point in the viewport, or loaded from an existing hole's stored params.
   *
   * It exists because {@link applyHoleFace} is BOTH "place this new hole on the
   * face I just clicked" and "re-attach this existing hole to the face I just
   * re-picked", and those two want opposite things from the position. Adopting a
   * face used to re-seed unconditionally, so the failed-feature row's
   * `Re-pick face` repair reset a hole authored at `-23.5, -23.5` to `0, 0` and
   * the values were unrecoverable — the repair destroyed what it repaired. A
   * re-pick changes the ANCHOR and nothing else.
   */
  placementAuthored: boolean;
  /**
   * The save stores the face-frame X/Y (`face_x_mm`/`face_y_mm`) beside the
   * world `position`, which documents then derives from them, so a formula on
   * X or Y (`/face_x_mm: "W - 20"`) moves the hole when its parameter does
   * (HOLE-POSITION-FORMULA). True for every new hole and every hole stored
   * that way; false for a hole stored by world point alone until its
   * placement is touched, so a no-op Save of an old hole stays byte-identical.
   */
  faceLocal: boolean;
  /**
   * Feature Scope (SolidWorks; HOLE-SCOPE-UI): further bodies, by base
   * feature id, that a THROUGH-ALL bore also cuts. Kept (and saved) while
   * the depth is blind, where only the owner is cut, so switching back
   * restores it; the dialog says so ({@link holeScopeNote}).
   */
  scopeBodies?: string[];
  /** The params as STORED, when editing (a no-op Save sends them back). */
  stored?: HoleParams;
}

/**
 * The default new-hole form: a Ø6 through-all simple hole — the common first
 * bolt hole. The recess fields carry ready M6-scale defaults (an ~Ø11 cbore, an
 * ~Ø12 90° csink) so switching type is one click, not four fields to fill.
 *
 * `seed` is the face the cursor had ALREADY selected when the command was
 * invoked (UI-W3). Given one, the hole opens placed — face adopted, drill point
 * on its centre — so the anchor block reads as confirmation rather than a
 * to-do list, and the modeller types a diameter and hits Enter.
 */
export function defaultHoleForm(
  seed: HoleFace | null | undefined,
  unit: LengthUnit,
  remembered?: HoleSettings | null,
): HoleForm {
  const form =
    remembered == null
      ? emptyHoleForm()
      : withHoleSettings(emptyHoleForm(), remembered, unit);
  return seed == null ? form : applyHoleFace(form, seed, unit);
}

/**
 * What a new Hole takes from the last one written in this document session:
 * the size, the depth and the type, as SolidWorks' Hole Wizard and Fusion's
 * Hole dialog both reopen on the last hole you made. The placement is never
 * remembered; it belongs to the face being drilled.
 */
export interface HoleSettings {
  diameter_mm: number;
  depth: HoleParams["depth"];
  type?: HoleParams["type"];
  thread?: HoleParams["thread"];
}

/** The settings a saved hole leaves behind for the next one. */
export function holeSettingsOf(params: HoleParams): HoleSettings {
  const settings: HoleSettings = {
    diameter_mm: params.diameter_mm,
    depth: params.depth,
  };
  if (params.type != null) settings.type = params.type;
  if (params.thread != null) settings.thread = params.thread;
  return settings;
}

/** Seed a fresh form's size, depth, type and thread from `settings`. */
function withHoleSettings(
  form: HoleForm,
  settings: HoleSettings,
  unit: LengthUnit,
): HoleForm {
  const type = settings.type;
  const thread = settings.thread;
  return {
    ...form,
    diameterInput: lengthInputValue(settings.diameter_mm, unit),
    depthMode: settings.depth.kind === "blind" ? "blind" : "through_all",
    depthInput:
      settings.depth.kind === "blind"
        ? lengthInputValue(settings.depth.depth_mm, unit)
        : form.depthInput,
    typeKind: type?.kind ?? "simple",
    cboreDiameterInput:
      type?.kind === "counterbore"
        ? lengthInputValue(type.cbore_diameter_mm, unit)
        : form.cboreDiameterInput,
    cboreDepthInput:
      type?.kind === "counterbore"
        ? lengthInputValue(type.cbore_depth_mm, unit)
        : form.cboreDepthInput,
    csinkDiameterInput:
      type?.kind === "countersink"
        ? lengthInputValue(type.csink_diameter_mm, unit)
        : form.csinkDiameterInput,
    csinkAngleInput:
      type?.kind === "countersink"
        ? String(type.csink_angle_deg)
        : form.csinkAngleInput,
    tapped: thread != null,
    threadNominalMm: thread?.nominal_diameter_mm ?? form.threadNominalMm,
    threadPitchMm: thread?.pitch_mm ?? form.threadPitchMm,
  };
}

function emptyHoleForm(): HoleForm {
  return {
    face: null,
    position: null,
    extraPositions: [],
    xInput: "",
    yInput: "",
    diameterInput: "6",
    depthMode: "through_all",
    depthInput: "10",
    typeKind: "simple",
    cboreDiameterInput: "11",
    cboreDepthInput: "6",
    csinkDiameterInput: "12",
    csinkAngleInput: "90",
    tapped: false,
    threadNominalMm: DEFAULT_THREAD_NOMINAL_MM,
    threadPitchMm: DEFAULT_THREAD_PITCH_MM,
    placementAuthored: false,
    faceLocal: true,
  };
}

/** Seed the form from an existing hole feature for editing (lengths in `unit`). */
export function formFromHoleParams(
  params: HoleParams,
  unit: LengthUnit,
): HoleForm {
  const depth = params.depth;
  const type = params.type;
  const thread = params.thread;
  const base = defaultHoleForm(null, unit);
  const signature = params.face.selector.signature;
  const point = toFacePoint(faceFrame(signature), params.position);
  const faceX = params.face_x_mm;
  const faceY = params.face_y_mm;
  const faceLocal = faceX != null && faceY != null;
  return {
    face: {
      signature,
      anchorId: params.face.feature_id,
    },
    position: withPointId(params.position, 0),
    extraPositions: (params.extra_positions ?? []).map((p, i) =>
      withPointId(p, i + 1),
    ),
    xInput: faceLocal
      ? storedLengthInput(faceX, unit)
      : lengthInputValue(point.x, unit),
    yInput: faceLocal
      ? storedLengthInput(faceY, unit)
      : lengthInputValue(point.y, unit),
    diameterInput: storedLengthInput(params.diameter_mm, unit),
    depthMode: depth.kind === "blind" ? "blind" : "through_all",
    depthInput:
      depth.kind === "blind" ? storedLengthInput(depth.depth_mm, unit) : "10",
    // `type` is optional on the wire and DEFAULTS to simple — a slice-1 hole
    // with no `type` seeds a simple form (backward-compatible).
    typeKind: type?.kind ?? "simple",
    cboreDiameterInput:
      type?.kind === "counterbore"
        ? storedLengthInput(type.cbore_diameter_mm, unit)
        : base.cboreDiameterInput,
    cboreDepthInput:
      type?.kind === "counterbore"
        ? storedLengthInput(type.cbore_depth_mm, unit)
        : base.cboreDepthInput,
    csinkDiameterInput:
      type?.kind === "countersink"
        ? storedLengthInput(type.csink_diameter_mm, unit)
        : base.csinkDiameterInput,
    csinkAngleInput:
      type?.kind === "countersink"
        ? storedNumberInput(type.csink_angle_deg)
        : base.csinkAngleInput,
    // `thread` is optional AND nullable on the wire; absent/null = untapped, so
    // an existing untapped hole seeds the default (unticked) M6x1 designation
    // and edits byte-identically. A stored designation is adopted VERBATIM —
    // including one this client's table doesn't list — so a hole authored
    // through the API is shown honestly and can be repaired, not silently
    // rewritten to something the user never chose.
    tapped: thread != null,
    threadNominalMm: thread?.nominal_diameter_mm ?? base.threadNominalMm,
    threadPitchMm: thread?.pitch_mm ?? base.threadPitchMm,
    // A stored position IS the modeller's placement, whatever put it there, so
    // a later re-pick re-anchors it rather than re-seeding it (T-22).
    placementAuthored: true,
    faceLocal,
    scopeBodies: (params.scope_bodies ?? []).map((ref) => ref.feature_id),
    stored: params,
  };
}

/**
 * Fold a picked face into the form. Two cases, and conflating them was T-22:
 *
 * - **No placement of the modeller's yet** (a fresh hole, or one whose position
 *   is still the seed a previous face supplied) — adopt the face AND seed the
 *   drill position to its centroid, a point guaranteed on the face, so the form
 *   is immediately submittable and the point pick only REFINES the placement.
 * - **A placement the modeller authored** (typed, point-picked, or loaded from
 *   the stored feature) — RE-ANCHOR: keep the in-face X/Y exactly and re-derive
 *   the world point in the new face's frame. This is the `Re-pick face` repair
 *   path, where the whole point is that only the anchor changes; re-seeding
 *   there silently overwrote the feature's own parameters with `0, 0` and left
 *   nothing in the UI to recover them from.
 *
 * The frame ({@link faceFrame}) is origin-at-part-origin, so the same physical
 * face re-picked yields the same numbers, and a face that MOVED (the depth
 * change that orphaned it) keeps the hole at the coordinates it was drilled at.
 */
export function applyHoleFace(
  form: HoleForm,
  face: HoleFace,
  unit: LengthUnit,
): HoleForm {
  const previous = form.face;
  // The further points ride with the face exactly as an authored first point
  // does: same in-face X/Y, re-derived in the new face's frame.
  const extraPositions =
    previous === null
      ? form.extraPositions
      : form.extraPositions.map((p) =>
          movedTo(
            p,
            toWorldPoint(
              faceFrame(face.signature),
              toFacePoint(faceFrame(previous.signature), p),
            ),
          ),
        );
  const next: HoleForm = { ...form, face, extraPositions };
  if (form.placementAuthored && previous !== null && form.position !== null) {
    // Carried through the FULL-PRECISION face point, not the rendered X/Y
    // strings: a re-pick of the same face must be a no-op on the position, and
    // round-tripping through a formatted input would quantize it.
    const point = toFacePoint(faceFrame(previous.signature), form.position);
    return {
      ...next,
      position: movedTo(
        form.position,
        toWorldPoint(faceFrame(face.signature), point),
      ),
      xInput: lengthInputValue(point.x, unit),
      yInput: lengthInputValue(point.y, unit),
    };
  }
  return placeHole(next, face.signature.centroid, unit);
}

/** Fold a picked world point into the form as the drill position. */
export function applyHolePosition(
  form: HoleForm,
  position: Vec3,
  unit: LengthUnit,
): HoleForm {
  // A point picked in the viewport is the modeller's placement — a later
  // re-pick of the face must not throw it away (T-22).
  return placeHole(
    { ...form, placementAuthored: true, faceLocal: true },
    position,
    unit,
  );
}

/** Drill point `from` at `to`: the same hole, so the same id. */
function movedTo(from: HolePoint | null, to: Vec3): HolePoint {
  const at = { x: to.x, y: to.y, z: to.z };
  return from?.id == null ? at : { ...at, id: from.id };
}

/**
 * Drill point `index` with its id. One saved before points had ids answers to
 * `p<index>` (`implied_point_id` in loft_wire), so an edit that inserts, removes
 * or reorders points still says which is which.
 */
function withPointId(point: HolePoint, index: number): HolePoint {
  return point.id == null ? { ...point, id: `p${index}` } : point;
}

/** The form's points as the save writes them. Points that were saved without
 * ids and are all where they were go back as they came: a Save that changes
 * nothing else changes nothing. */
function savedPoints(
  form: HoleForm,
  position: HolePoint,
): [HolePoint, ...HolePoint[]] {
  const { stored } = form;
  const before = stored
    ? [stored.position, ...(stored.extra_positions ?? [])]
    : [];
  const points = [position, ...form.extraPositions];
  const untouched =
    before.length === points.length &&
    points.every((p, i) => {
      const was = before[i];
      return was?.id == null && p.id === `p${i}` && samePoint(was ?? null, p);
    });
  const plain = ({ x, y, z, id }: HolePoint): HolePoint =>
    untouched || id == null ? { x, y, z } : { x, y, z, id };
  return [plain(position), ...form.extraPositions.map(plain)];
}

/** Add another drill point (the `add` pick). A repeat of a point is ignored. */
export function addHolePosition(form: HoleForm, position: Vec3): HoleForm {
  if (
    samePoint(form.position, position) ||
    form.extraPositions.some((p) => samePoint(p, position))
  ) {
    return form;
  }
  return {
    ...form,
    placementAuthored: true,
    extraPositions: [...form.extraPositions, position],
  };
}

/** Drop further point `index` (0 = the first of `extraPositions`). */
export function removeHolePosition(form: HoleForm, index: number): HoleForm {
  return {
    ...form,
    extraPositions: form.extraPositions.filter((_, i) => i !== index),
  };
}

/** A further point as its face-frame X/Y, for the points list. */
export function holePointLabel(
  form: HoleForm,
  position: Vec3,
  unit: LengthUnit,
): string {
  if (form.face === null) return "";
  const p = toFacePoint(faceFrame(form.face.signature), position);
  return `X ${formatLength(p.x, unit)}, Y ${formatLength(p.y, unit)}`;
}

/**
 * Seat a world point as the drill position AND spell it back into the X/Y
 * cells, so a viewport pick and a typed coordinate are the same placement in
 * two notations — pick a bore centre and its coordinates are there to dial from.
 */
function placeHole(form: HoleForm, at: Vec3, unit: LengthUnit): HoleForm {
  const position = movedTo(form.position, at);
  if (form.face === null) return { ...form, position };
  const point = toFacePoint(faceFrame(form.face.signature), position);
  return {
    ...form,
    position,
    xInput: lengthInputValue(point.x, unit),
    yInput: lengthInputValue(point.y, unit),
  };
}

/** The face frame the X/Y cells are dialled in, or null before a face. */
export function holeFaceFrame(form: HoleForm): FaceFrame | null {
  return form.face === null ? null : faceFrame(form.face.signature);
}

/**
 * Type one coordinate. The position re-derives on EVERY keystroke that leaves
 * both cells complete, so the readout, the viewport marker and the material
 * check all track the digit you just pressed; an incomplete cell leaves the
 * previous point standing and blocks the write instead of guessing at it.
 */
export function applyHoleCoordinate(
  form: HoleForm,
  axis: "x" | "y",
  raw: string,
  unit: LengthUnit,
): HoleForm {
  // Typing a coordinate is authoring the placement, so a later face re-pick
  // re-anchors it instead of re-seeding to the new face's centroid (T-22).
  const typed: HoleForm = {
    ...form,
    placementAuthored: true,
    faceLocal: true,
  };
  const next: HoleForm =
    axis === "x" ? { ...typed, xInput: raw } : { ...typed, yInput: raw };
  if (next.face === null) return next;
  const x = parseSignedLengthMm(next.xInput, unit);
  const y = parseSignedLengthMm(next.yInput, unit);
  if (x === null || y === null) return next;
  return {
    ...next,
    position: movedTo(
      form.position,
      toWorldPoint(faceFrame(next.face.signature), { x, y }),
    ),
  };
}

/**
 * Field-level message for a coordinate cell, or null when it is valid OR still
 * being typed. `-`, `1.` and `12 i` are keystrokes on the way to a number, not
 * mistakes (`isPartialLength`, the design system's units core) — calling them
 * invalid mid-word is the lie this control must not tell.
 */
export function coordinateError(
  input: string,
  unit: LengthUnit,
  axis: "X" | "Y",
): string | null {
  if (parseSignedLengthMm(input, unit) !== null) return null;
  if (isPartialLength(input)) return null;
  return `${axis} must be a number.`;
}

/** True when both coordinate cells hold a complete number (the write gate). */
export function coordinatesComplete(form: HoleForm, unit: LengthUnit): boolean {
  return (
    parseSignedLengthMm(form.xInput, unit) !== null &&
    parseSignedLengthMm(form.yInput, unit) !== null
  );
}

/** Field-level diameter message, or null when valid (empty is pending). */
export function diameterError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null;
  return parsePositiveLengthMm(input, unit) === null
    ? "Diameter must be a positive length."
    : null;
}

/** Field-level blind-depth message, or null when valid (empty is pending). */
export function depthError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null;
  return parsePositiveLengthMm(input, unit) === null
    ? "Depth must be a positive length."
    : null;
}

/**
 * Field-level recess-diameter message, or null when valid (empty is pending).
 * The recess (counterbore / countersink) mouth must be a positive length AND
 * strictly exceed the bore — a recess no wider than the hole is no recess (the
 * backend's `hole_cbore_invalid` / `hole_csink_invalid` precondition, guarded
 * client-side so the modeler gets it before a round-trip).
 */
export function recessDiameterError(
  recessInput: string,
  boreInput: string,
  unit: LengthUnit,
): string | null {
  if (recessInput.trim() === "") return null;
  const recess = parsePositiveLengthMm(recessInput, unit);
  if (recess === null) return "Diameter must be a positive length.";
  const bore = parsePositiveLengthMm(boreInput, unit);
  if (bore !== null && recess <= bore) {
    return `Must be wider than the Ø${formatLength(bore, unit)} bore.`;
  }
  return null;
}

/** Parse the countersink included angle → degrees, or null when empty/out of (0, 180). */
export function parseCsinkAngleDeg(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  if (value <= CSINK_ANGLE_MIN_DEG || value >= CSINK_ANGLE_MAX_DEG) return null;
  return value;
}

/** Field-level countersink-angle message, or null when valid (empty is pending). */
export function csinkAngleError(input: string): string | null {
  if (input.trim() === "") return null;
  return parseCsinkAngleDeg(input) === null
    ? "Angle must be between 0 and 180 degrees."
    : null;
}

// ---------------------------------------------------------------------------
// Tapped hole — the thread callout (`thread`, a SIBLING of `type` on the wire).
//
// The kernel cuts the tap-drill bore and nothing else, so the drilled diameter
// and the callout must agree or the part is silently wrong. The editor DERIVES
// the bore from the chosen designation (`D - P`, the published tap drill) rather
// than locking it: a shop's rounded stock drill (6.8 for M8x1.25) is a real tap
// drill, and the kernel accepts the whole band `[minor, nominal)`.
// ---------------------------------------------------------------------------

/** The designation a form's thread selection spells — `M10x1.5`. */
export function threadDesignation(form: HoleForm): string {
  return formatDesignation(form.threadNominalMm, form.threadPitchMm);
}

/** The ISO tap drill (mm) for a form's designation — the derived bore. */
export function threadTapDrillMm(form: HoleForm): number {
  return tapDrillMm(form.threadNominalMm, form.threadPitchMm);
}

/** The tap drill as the bore field would spell it, in the document unit. */
export function tapDrillInputValue(form: HoleForm, unit: LengthUnit): string {
  return lengthInputValue(threadTapDrillMm(form), unit);
}

/**
 * Adopt the ISO tap drill as the bore — the "Tap drill" chip's action, and the
 * fill every designation change performs so the two typed thread errors are
 * unreachable by accident.
 */
export function applyTapDrill(form: HoleForm, unit: LengthUnit): HoleForm {
  return { ...form, diameterInput: tapDrillInputValue(form, unit) };
}

/** True when the authored bore already IS the derived tap drill (chip state). */
export function boreIsTapDrill(form: HoleForm, unit: LengthUnit): boolean {
  const bore = parsePositiveLengthMm(form.diameterInput, unit);
  return bore !== null && Math.abs(bore - threadTapDrillMm(form)) <= 1e-6;
}

/**
 * Tick/untick Tapped. Ticking derives the bore from the designation (the tap
 * drill); unticking leaves the bore alone — the drilled size the user has is a
 * perfectly good plain hole, and silently resizing it would edit geometry the
 * user didn't touch.
 */
export function applyTapped(
  form: HoleForm,
  tapped: boolean,
  unit: LengthUnit,
): HoleForm {
  const next = { ...form, tapped };
  return tapped ? applyTapDrill(next, unit) : next;
}

/**
 * Choose a nominal size. The pitch resets to that size's COARSE pitch (what a
 * shop taps unless a drawing says otherwise) — which also keeps the pair a real
 * ISO combination, since a fine pitch of the old size may not exist for the new
 * one. Unknown sizes keep the current pitch so an off-series stored designation
 * survives until the user picks a listed one.
 */
export function applyThreadNominal(
  form: HoleForm,
  nominalMm: number,
  unit: LengthUnit,
): HoleForm {
  const pitch = coarsePitchFor(nominalMm) ?? form.threadPitchMm;
  return applyTapDrill(
    { ...form, threadNominalMm: nominalMm, threadPitchMm: pitch },
    unit,
  );
}

/** Choose a pitch for the current size, re-deriving the bore. */
export function applyThreadPitch(
  form: HoleForm,
  pitchMm: number,
  unit: LengthUnit,
): HoleForm {
  return applyTapDrill({ ...form, threadPitchMm: pitchMm }, unit);
}

/**
 * Field-level message when the nominal SIZE is off the ISO 261 series, or null.
 * Unreachable from the size picker (it only lists real sizes) — it fires for a
 * designation authored elsewhere (API/script/import) and opened for edit, which
 * is exactly the `hole_thread_unsupported` case, caught before the round-trip.
 */
export function threadSizeError(form: HoleForm): string | null {
  if (!form.tapped) return null;
  return pitchesFor(form.threadNominalMm).length > 0
    ? null
    : `M${formatThreadNumber(form.threadNominalMm)} isn't a standard ISO size. Choose a listed size.`;
}

/**
 * Field-level message when the PITCH isn't standard for the chosen size, or
 * null — the other half of `hole_thread_unsupported`. Names the pitches that
 * size IS standardised at, coarse first, the way the server's message does.
 */
export function threadPitchError(form: HoleForm): string | null {
  if (!form.tapped) return null;
  const pitches = pitchesFor(form.threadNominalMm);
  // No pitches at all means the SIZE is wrong; that message owns the failure.
  if (pitches.length === 0) return null;
  if (isSupportedDesignation(form.threadNominalMm, form.threadPitchMm)) {
    return null;
  }
  const offered = pitches.map(formatThreadNumber).join(", ");
  return `M${formatThreadNumber(form.threadNominalMm)} is standardised at ${offered} mm. Choose a listed pitch.`;
}

/**
 * Field-level message when the bore can't be tapped to the chosen designation,
 * or null (empty is pending). Mirrors the kernel's `[minor, nominal)` band, so
 * the modeler learns before the round-trip what `hole_thread_mismatch` would
 * tell them after it. Names the direction of the miss and the fix.
 */
export function threadBoreError(
  form: HoleForm,
  unit: LengthUnit,
): string | null {
  if (!form.tapped) return null;
  if (!isSupportedDesignation(form.threadNominalMm, form.threadPitchMm)) {
    // The designation itself is the problem — the size/pitch field says so; a
    // second message on the bore would just be noise.
    return null;
  }
  const bore = parsePositiveLengthMm(form.diameterInput, unit);
  if (bore === null) return null;
  if (boreFitsThread(form.threadNominalMm, form.threadPitchMm, bore)) {
    return null;
  }
  const designation = threadDesignation(form);
  const drill = formatLength(threadTapDrillMm(form), unit);
  return bore < form.threadNominalMm
    ? `Too small to tap ${designation} — use the Ø${drill} tap drill.`
    : `Too wide to tap ${designation} — use the Ø${drill} tap drill.`;
}

/**
 * The thread designation an EXISTING hole feature carries, or null when it is
 * untapped. A tapped hole's solid is byte-identical to its bore, so this string
 * is the only place tapped-ness exists for the user: the feature tree reads it.
 */
export function holeThreadDesignation(params: HoleParams): string | null {
  const thread = params.thread;
  return thread == null
    ? null
    : formatDesignation(thread.nominal_diameter_mm, thread.pitch_mm);
}

/**
 * Build the hole params from the form, or null when a required field is
 * missing/invalid (the submit gate). Server-side rebuild resolves the face and
 * projects the point — this only guards the shape: a face, a point, a positive
 * diameter, and (when blind) a positive depth.
 */
export function buildHoleParams(
  form: HoleForm,
  unit: LengthUnit,
): HoleParams | null {
  if (form.face === null || form.position === null) return null;
  // `position` deliberately survives a half-typed coordinate so the readout and
  // the viewport marker hold still (see `HoleForm.position`) — which makes THIS
  // the gate that refuses to drill at a point the cells no longer spell.
  if (!coordinatesComplete(form, unit)) return null;
  // Every stored number goes back EXACTLY while its field is untouched
  // (`storedNumber.ts`); only an edited field is parsed.
  const stored = form.stored;
  const storedType = stored?.type;
  const diameter = storedLengthMm(
    form.diameterInput,
    unit,
    stored?.diameter_mm,
    parsePositiveLengthMm,
  );
  if (diameter === null) return null;

  let depth: HoleParams["depth"];
  if (form.depthMode === "blind") {
    const depthMm = storedLengthMm(
      form.depthInput,
      unit,
      stored?.depth.kind === "blind" ? stored.depth.depth_mm : undefined,
      parsePositiveLengthMm,
    );
    if (depthMm === null) return null;
    depth = { kind: "blind", depth_mm: depthMm };
  } else {
    depth = { kind: "through_all" };
  }

  // The recess type. `simple` OMITS `type` on the wire (the schema default), so
  // a simple hole is byte-identical to a slice-1 hole (backward-compatible); a
  // recess whose mouth doesn't exceed the bore fails the client guard (null).
  let type: HoleParams["type"] | undefined;
  if (form.typeKind === "counterbore") {
    const cbore = storedType?.kind === "counterbore" ? storedType : undefined;
    const cboreDia = storedLengthMm(
      form.cboreDiameterInput,
      unit,
      cbore?.cbore_diameter_mm,
      parsePositiveLengthMm,
    );
    const cboreDepth = storedLengthMm(
      form.cboreDepthInput,
      unit,
      cbore?.cbore_depth_mm,
      parsePositiveLengthMm,
    );
    if (cboreDia === null || cboreDepth === null || cboreDia <= diameter) {
      return null;
    }
    type = {
      kind: "counterbore",
      cbore_diameter_mm: cboreDia,
      cbore_depth_mm: cboreDepth,
    };
  } else if (form.typeKind === "countersink") {
    const csink = storedType?.kind === "countersink" ? storedType : undefined;
    const csinkDia = storedLengthMm(
      form.csinkDiameterInput,
      unit,
      csink?.csink_diameter_mm,
      parsePositiveLengthMm,
    );
    const csinkAngle = storedNumber(
      form.csinkAngleInput,
      csink?.csink_angle_deg,
      parseCsinkAngleDeg,
    );
    if (csinkDia === null || csinkAngle === null || csinkDia <= diameter) {
      return null;
    }
    type = {
      kind: "countersink",
      csink_diameter_mm: csinkDia,
      csink_angle_deg: csinkAngle,
    };
  }

  // The thread callout. Untapped OMITS `thread` entirely, so an untapped hole's
  // wire is byte-identical to a pre-tapped-holes one. A designation the kernel
  // can't honour, or a bore it can't be tapped in, are both blocked here (the
  // same client-guard posture the recess uses) — they'd otherwise come back as
  // `hole_thread_unsupported` / `hole_thread_mismatch` with no body built.
  let thread: HoleParams["thread"] | undefined;
  if (form.tapped) {
    if (!isSupportedDesignation(form.threadNominalMm, form.threadPitchMm)) {
      return null;
    }
    if (!boreFitsThread(form.threadNominalMm, form.threadPitchMm, diameter)) {
      return null;
    }
    thread = {
      standard: "iso_metric",
      nominal_diameter_mm: form.threadNominalMm,
      pitch_mm: form.threadPitchMm,
    };
  }

  const [first, ...rest] = savedPoints(form, form.position);
  const params: HoleParams = {
    face: faceSubshapeRef(form.face.anchorId, form.face.signature),
    position: first,
    diameter_mm: diameter,
    depth,
  };
  if (type !== undefined) params.type = type;
  if (thread !== undefined) params.thread = thread;
  // Omitted for a one-point hole, so its bytes are what they always were.
  if (rest.length > 0) params.extra_positions = rest;
  if (form.faceLocal) {
    const exact = toFacePoint(faceFrame(form.face.signature), form.position);
    params.face_x_mm = faceCoordinate(
      form.xInput,
      exact.x,
      stored?.face_x_mm,
      unit,
    );
    params.face_y_mm = faceCoordinate(
      form.yInput,
      exact.y,
      stored?.face_y_mm,
      unit,
    );
  }
  // The Feature Scope: the form's list (seeded from the stored one, so a
  // no-op Save keeps it). Kept while blind too, where the kernel cuts the
  // owner only and the dialog says so (`holeScopeNote`).
  const scope =
    form.scopeBodies ??
    (stored?.scope_bodies ?? []).map((ref) => ref.feature_id);
  if (scope.length > 0) {
    params.scope_bodies = scope.map((id) => ({
      kind: "feature" as const,
      feature_id: id,
    }));
  }
  return params;
}

/**
 * The Feature Scope's warning, or null: a blind hole cuts only the body it
 * sits on, so its scope is kept (saved, restored at through-all) but not cut
 * while it stays blind. Said beside the depth control (HOLE-SCOPE-UI).
 */
export function holeScopeNote(form: HoleForm): string | null {
  const count = form.scopeBodies?.length ?? 0;
  if (form.depthMode !== "blind" || count === 0) return null;
  const bodies =
    count === 1 ? "1 scoped body is" : `${count} scoped bodies are`;
  return `Blind cuts its own body only: ${bodies} kept, not cut.`;
}

/** The Feature Scope after (un)ticking body `id`, kept in `order`'s order. */
export function toggleHoleScope(
  form: HoleForm,
  id: string,
  checked: boolean,
  order: readonly string[],
): HoleForm {
  const held = new Set(form.scopeBodies ?? []);
  if (checked) held.add(id);
  else held.delete(id);
  return { ...form, scopeBodies: order.filter((body) => held.has(body)) };
}

/**
 * The face-frame coordinate a save stores: the STORED number while the cell
 * still reads it; the typed number when the cell spells the point; and the
 * point's own full-precision coordinate when the cell only shows its rounding
 * (a viewport pick on a bore centre is `12.3457` in the cell and must not be
 * drilled 4e-5 mm off-centre, QA3-2's eccentric ring).
 */
function faceCoordinate(
  input: string,
  exactMm: number,
  storedMm: number | null | undefined,
  unit: LengthUnit,
): number {
  const typed = storedLengthMm(input, unit, storedMm, parseSignedLengthMm);
  if (typed === null) return exactMm;
  if (typed === storedMm) return typed;
  const shown = lengthInputValue(exactMm, unit);
  return Math.abs(typed - exactMm) > 1e-9 && shown === input.trim()
    ? exactMm
    : typed;
}

/** True when the form can be submitted (all required fields present + valid). */
export function canSubmitHole(form: HoleForm, unit: LengthUnit): boolean {
  return buildHoleParams(form, unit) !== null;
}

/**
 * A short readout for the drill placement — the point's coords in mm, rounded.
 * Names what the engineer placed (a hole at a point), never how it's stored.
 * "Centre of face" when the point still sits on the face centroid (the seed).
 */
export function positionReadout(form: HoleForm): string {
  if (form.position === null) return "No point chosen";
  const round = (n: number) => Math.round(n * 10) / 10;
  const { x, y, z } = form.position;
  const c = form.face?.signature.centroid;
  const onCentroid =
    c !== undefined &&
    Math.abs(c.x - x) < 1e-6 &&
    Math.abs(c.y - y) < 1e-6 &&
    Math.abs(c.z - z) < 1e-6;
  const coords = `${round(x)}, ${round(y)}, ${round(z)} mm`;
  return onCentroid ? `Centre of face (${coords})` : coords;
}

/**
 * A short readout for the picked face — its area centroid, rounded, in the same
 * grammar as the datum editor's `faceReadout`.
 */
export function holeFaceReadout(face: HoleFace): string {
  const round = (n: number) => Math.round(n * 10) / 10;
  const { x, y, z } = face.signature.centroid;
  return `Face at ${round(x)}, ${round(y)}, ${round(z)} mm`;
}

/**
 * Indices of the overlay vertices that lie ON the picked face's plane — the
 * snappable points the point pick offers besides the centre. A vertex is on the
 * plane when its signed distance to the face plane is within `tol` mm (B-rep
 * vertices are exact, so a generous 1e-3 mm keeps only genuine on-plane corners
 * without admitting a parallel face's vertices). The face's OWN corners are the
 * result for a convex planar face — real "points on the face".
 */
export function coplanarVertexIndices(
  signature: PlanarFaceSignature,
  vertices: readonly Vec3[],
  tol = 1e-3,
): number[] {
  const { normal: n, centroid: c } = signature;
  const nLen = Math.hypot(n.x, n.y, n.z) || 1;
  const indices: number[] = [];
  vertices.forEach((v, i) => {
    const signed =
      ((v.x - c.x) * n.x + (v.y - c.y) * n.y + (v.z - c.z) * n.z) / nLen;
    if (Math.abs(signed) <= tol) indices.push(i);
  });
  return indices;
}

/** True when two world points are the same drill placement (pick selection). */
export function samePoint(a: Vec3 | null, b: Vec3): boolean {
  return (
    a !== null &&
    Math.abs(a.x - b.x) < 1e-6 &&
    Math.abs(a.y - b.y) < 1e-6 &&
    Math.abs(a.z - b.z) < 1e-6
  );
}
