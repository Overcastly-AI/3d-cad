/**
 * Fillet + chamfer view logic — the pure functions the FilletEditor,
 * ChamferEditor, and PartPage share, kept out of the components so they can be
 * unit-tested without a DOM (the extrude/revolve/pattern twins). Param shapes
 * come from the generated client (CLAUDE.md DRY rule); the builders live in
 * `../api/parts`.
 *
 * Both features round/bevel a set of edges chosen one of two ways (the
 * `SelectionMode`): "Pick edges" (the default, as in Fusion 360 and
 * SolidWorks) — click-specific edges named by stage-1 signature refs
 * (topological naming §10), extended along their tangent chain unless that is
 * switched off; or "By rule" — Fusion's rule fillet (edges between features or
 * faces, all edges of features, concave or convex only) or a geometric
 * predicate (all edges, one entry per world axis). A rule is stored as the
 * rule and re-resolved on every rebuild (FILLET-RULES). The picked signatures
 * live in the edge-pick store (shared with the viewport overlay); the size and
 * the rule stay in the editor's form.
 */
import type { LengthUnit } from "@loft/design";

import type {
  ChamferParams,
  EdgeSelector,
  EdgeSignature,
  FeatureResponse,
  FilletParams,
  PlanarFaceSignature,
} from "../api/parts";
import { parsePositiveLengthMm } from "../units/length";
import { pickedEdgesSelector } from "./edge";
import { BODY_AFFECTING_FEATURE_TYPES, faceSubshapeRef } from "./face";
import { storedLengthInput, storedLengthMm } from "./storedNumber";
import { fieldBlocker } from "./submitBlocker";

/** How the fillet/chamfer chooses its edges: clicked edges, or a rule. */
export type SelectionMode = "rule" | "pick";

/**
 * The flat id for the rule cell. `between` and `feature_edges` are Fusion's
 * rule fillet (FILLET-RULES); the rest are the geometric predicates.
 */
export type EdgeSelectorId =
  "between" | "feature_edges" | "all_edges" | "axis_x" | "axis_y" | "axis_z";

/** Which corners a rule keeps (Fusion's Topology option). */
export type EdgeConvexity = "all" | "concave" | "convex";

export interface EdgeSelectorOption {
  id: EdgeSelectorId;
  label: string;
}

/** The rule choices, the feature-aware ones first (Fusion's order). */
export const EDGE_SELECTORS: readonly EdgeSelectorOption[] = [
  { id: "between", label: "Between features / faces" },
  { id: "feature_edges", label: "All edges of features" },
  { id: "all_edges", label: "All edges of the body" },
  { id: "axis_x", label: "Edges parallel to X" },
  { id: "axis_y", label: "Edges parallel to Y" },
  { id: "axis_z", label: "Edges parallel to Z" },
];

/** One side of a rule: whole features (by id) and picked planar faces. */
export interface RuleSideForm {
  features: string[];
  faces: PlanarFaceSignature[];
}

/** The rule half of a fillet/chamfer form (FILLET-RULES). */
export interface EdgeRuleForm {
  /** `between`: the first set; `feature_edges`: the features whose edges. */
  a: RuleSideForm;
  /** `between` only: the second set. */
  b: RuleSideForm;
  convexity: EdgeConvexity;
}

/** A feature a rule side can name: its id and the tree's name for it. */
export interface RuleCandidate {
  id: string;
  name: string;
}

/**
 * The features a rule can name, in tree order: every body-affecting row
 * before `beforeId` (the feature under edit), or the whole tree for a new one,
 * that is built (not rolled back or suppressed).
 */
export function ruleCandidates(
  features: readonly FeatureResponse[],
  beforeId: string | null,
): RuleCandidate[] {
  const end =
    beforeId === null ? -1 : features.findIndex((f) => f.id === beforeId);
  const rows = end < 0 ? features : features.slice(0, end);
  return rows.flatMap((row) =>
    BODY_AFFECTING_FEATURE_TYPES.has(row.feature.type) &&
    !row.rolled_back &&
    !(row.feature.suppressed ?? false)
      ? [{ id: row.id, name: row.name }]
      : [],
  );
}

/** An empty rule: nothing named yet, both corners. */
export function emptyEdgeRule(): EdgeRuleForm {
  return {
    a: { features: [], faces: [] },
    b: { features: [], faces: [] },
    convexity: "all",
  };
}

function sideEmpty(side: RuleSideForm): boolean {
  return side.features.length === 0 && side.faces.length === 0;
}

/** The wire side for a form side (empty lists omitted; faces anchored). */
function wireSide(side: RuleSideForm, anchor: string) {
  return {
    ...(side.features.length > 0
      ? {
          features: side.features.map((id) => ({
            kind: "feature" as const,
            feature_id: id,
          })),
        }
      : {}),
    ...(side.faces.length > 0
      ? { faces: side.faces.map((sig) => faceSubshapeRef(anchor, sig)) }
      : {}),
  };
}

/** The form side for a stored wire side. */
function formSide(side: {
  features?: { feature_id: string }[];
  faces?: { selector: { signature: PlanarFaceSignature } }[];
}): RuleSideForm {
  return {
    features: (side.features ?? []).map((ref) => ref.feature_id),
    faces: (side.faces ?? []).map((ref) => ref.selector.signature),
  };
}

/**
 * The rule selector for a rule-cell id, or null when the rule names nothing
 * yet (a side with no feature and no face) or a face needs an anchor and
 * there is no body.
 */
export function edgeSelector(
  id: EdgeSelectorId,
  rule: EdgeRuleForm = emptyEdgeRule(),
  anchor: string | null = null,
): EdgeSelector | null {
  switch (id) {
    case "all_edges":
      return { kind: "all_edges" };
    case "axis_x":
      return { kind: "axis_parallel", axis: "X" };
    case "axis_y":
      return { kind: "axis_parallel", axis: "Y" };
    case "axis_z":
      return { kind: "axis_parallel", axis: "Z" };
    case "feature_edges":
      if (sideEmpty(rule.a) || anchor === null) return null;
      return {
        kind: "feature_edges",
        source: wireSide(rule.a, anchor),
        convexity: rule.convexity,
      };
    case "between":
      if (sideEmpty(rule.a) || sideEmpty(rule.b) || anchor === null) {
        return null;
      }
      return {
        kind: "between",
        a: wireSide(rule.a, anchor),
        b: wireSide(rule.b, anchor),
        convexity: rule.convexity,
      };
  }
}

/** Seed the rule-cell id from an existing selector (edit path). */
export function edgeSelectorId(selector: EdgeSelector): EdgeSelectorId {
  switch (selector.kind) {
    case "axis_parallel":
      return selector.axis === "X"
        ? "axis_x"
        : selector.axis === "Y"
          ? "axis_y"
          : "axis_z";
    case "between":
    case "feature_edges":
      return selector.kind;
    default:
      return "all_edges";
  }
}

/** Seed the rule half of a form from an existing selector (edit path). */
export function edgeRuleFromSelector(selector: EdgeSelector): EdgeRuleForm {
  switch (selector.kind) {
    case "between":
      return {
        a: formSide(selector.a),
        b: formSide(selector.b),
        convexity: selector.convexity ?? "all",
      };
    case "feature_edges":
      return {
        a: formSide(selector.source),
        b: { features: [], faces: [] },
        convexity: selector.convexity ?? "all",
      };
    default:
      return emptyEdgeRule();
  }
}

/**
 * The tangent-chain flag of a stored selector: true only when a pick stored
 * it. A pick stored before the flag existed reads false, and so builds back
 * unchanged on a no-op Save.
 */
export function storedTangentChain(selector: EdgeSelector): boolean {
  return selector.kind === "edges" ? (selector.tangent_chain ?? false) : false;
}

/**
 * Parse a positive size field (fillet radius / chamfer distance) → canonical mm
 * in the document `unit`, or null when empty, non-numeric, or non-positive (a
 * zero radius is no round). A bare number reads in `unit`; a suffix overrides it.
 */
export function parseSizeMm(input: string, unit: LengthUnit): number | null {
  return parsePositiveLengthMm(input, unit);
}

/** The selection half of a fillet/chamfer form (shared by both). */
export interface EdgeSelectionForm {
  mode: SelectionMode;
  edges: EdgeSelectorId;
  /** Pick mode: extend each pick along its tangent chain. Absent: on. */
  tangentChain?: boolean;
  /** Rule mode, `between` / `feature_edges`: what the rule names. */
  rule?: EdgeRuleForm;
}

/**
 * The edge selector from an editor's form + picked signatures, or null when it
 * cannot be built (pick mode with no body anchor or no picks; a rule that
 * names nothing yet). The shared fillet/chamfer bridge between the form and
 * the edge-pick store (signatures).
 */
export function buildEdgeSelector(
  mode: SelectionMode,
  predicate: EdgeSelectorId,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  options: Pick<EdgeSelectionForm, "tangentChain" | "rule"> = {},
): EdgeSelector | null {
  if (mode === "pick") {
    const selector = pickedEdgesSelector(bodyFeatureId, picked);
    if (selector === null || selector.kind !== "edges") return selector;
    return (options.tangentChain ?? true)
      ? { ...selector, tangent_chain: true }
      : selector;
  }
  return edgeSelector(predicate, options.rule, bodyFeatureId);
}

/** {@link buildEdgeSelector} over a whole form. */
export function selectorFromForm(
  form: EdgeSelectionForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
): EdgeSelector | null {
  return buildEdgeSelector(form.mode, form.edges, picked, bodyFeatureId, form);
}

/** The form's selection half seeded from a stored selector (edit path). */
function selectionFromSelector(selector: EdgeSelector): EdgeSelectionForm {
  return {
    mode: selector.kind === "edges" ? "pick" : "rule",
    edges: edgeSelectorId(selector),
    tangentChain: storedTangentChain(selector),
    rule: edgeRuleFromSelector(selector),
  };
}

/**
 * A new fillet/chamfer's selection: Pick edges, tangent chain on, as Fusion
 * 360 and SolidWorks open (benchmark 2026-12, bracket note 10). A switch to
 * "By rule" lands on "Between features / faces".
 */
function defaultSelection(): EdgeSelectionForm {
  return {
    mode: "pick",
    edges: "between",
    tangentChain: true,
    rule: emptyEdgeRule(),
  };
}

// ---------------------------------------------------------------------------
// Fillet
// ---------------------------------------------------------------------------
/**
 * The editable fillet form (radius kept as raw text — a unit input). `mode`
 * chooses the predicate cell vs. the click-pick flow; `edges` is the predicate
 * used in "rule" mode. The picked signatures live in the edge-pick store, not
 * here (the viewport overlay writes them), so the form stays serialisable.
 */
export interface FilletForm extends EdgeSelectionForm {
  radiusInput: string;
  /** The params as STORED, when editing (a no-op Save sends them back). */
  stored?: FilletParams;
}

/** The default new-fillet form: a 2 mm round of the edges you pick. */
export function defaultFilletForm(): FilletForm {
  return { radiusInput: "2", ...defaultSelection() };
}

/** Seed the form from an existing fillet feature for editing (in `unit`). */
export function formFromFilletParams(
  params: FilletParams,
  unit: LengthUnit,
): FilletForm {
  return {
    radiusInput: storedLengthInput(params.radius_mm, unit),
    ...selectionFromSelector(params.edges),
    stored: params,
  };
}

/** The picked-edge signatures of a persisted fillet (empty for a predicate). */
export function pickedFromFilletParams(params: FilletParams): EdgeSignature[] {
  return params.edges.kind === "edges"
    ? params.edges.refs.map((ref) => ref.selector.signature)
    : [];
}

/** Field-level radius message, or null when valid (empty is pending). */
export function radiusError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null;
  return parseSizeMm(input, unit) === null
    ? "Radius must be a positive length."
    : null;
}

/**
 * Build the `FilletParamsV1` from the form + the picked signatures, or null
 * when the radius is invalid OR pick mode has no resolvable edge selector (no
 * body anchor / no picks).
 */
export function buildFilletParams(
  form: FilletForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): FilletParams | null {
  const radius = storedLengthMm(
    form.radiusInput,
    unit,
    form.stored?.radius_mm,
    parseSizeMm,
  );
  if (radius === null) return null;
  const edges = selectorFromForm(form, picked, bodyFeatureId);
  if (edges === null) return null;
  return { radius_mm: radius, edges };
}

/**
 * WHY a picked-edge selection is not resolvable yet, or null when it is — the
 * half fillet and chamfer share, so the two cards say the same thing about the
 * same situation (REASON-GATE-1). `verb` is the operation in the user's words
 * ("round", "bevel"), which is the only part that legitimately differs.
 *
 * A predicate always resolves; a feature rule waits for what it names.
 */
function edgeSelectorBlocker(
  form: EdgeSelectionForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  verb: string,
): string | null {
  if (selectorFromForm(form, picked, bodyFeatureId) !== null) return null;
  if (bodyFeatureId === null) return "Add a body before picking edges.";
  if (form.mode === "pick") return `Click one or more edges to ${verb}.`;
  return form.edges === "between"
    ? "Choose what each side of the rule takes."
    : `Choose the features whose edges to ${verb}.`;
}

/**
 * WHY the fillet cannot be created yet, or null when it can (REASON-GATE-1 —
 * see `submitBlocker.ts` for the rule and the 48-character budget).
 */
export function filletSubmitBlocker(
  form: FilletForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): string | null {
  return (
    fieldBlocker(
      form.radiusInput,
      parseSizeMm(form.radiusInput, unit),
      "radius",
    ) ?? edgeSelectorBlocker(form, picked, bodyFeatureId, "round")
  );
}

/** True when the fillet form can be submitted (valid radius + edge selector). */
export function canSubmitFillet(
  form: FilletForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): boolean {
  return filletSubmitBlocker(form, picked, bodyFeatureId, unit) === null;
}

// ---------------------------------------------------------------------------
// Chamfer
// ---------------------------------------------------------------------------
/** The editable chamfer form — the fillet twin (distance in place of radius). */
export interface ChamferForm extends EdgeSelectionForm {
  distanceInput: string;
  /** The params as STORED, when editing (a no-op Save sends them back). */
  stored?: ChamferParams;
}

/** The default new-chamfer form: a 1 mm bevel of the edges you pick. */
export function defaultChamferForm(): ChamferForm {
  return { distanceInput: "1", ...defaultSelection() };
}

/** Seed the form from an existing chamfer feature for editing (in `unit`). */
export function formFromChamferParams(
  params: ChamferParams,
  unit: LengthUnit,
): ChamferForm {
  return {
    distanceInput: storedLengthInput(params.distance_mm, unit),
    ...selectionFromSelector(params.edges),
    stored: params,
  };
}

/** The picked-edge signatures of a persisted chamfer (empty for a predicate). */
export function pickedFromChamferParams(
  params: ChamferParams,
): EdgeSignature[] {
  return params.edges.kind === "edges"
    ? params.edges.refs.map((ref) => ref.selector.signature)
    : [];
}

/** Field-level distance message, or null when valid (empty is pending). */
export function distanceError(input: string, unit: LengthUnit): string | null {
  if (input.trim() === "") return null;
  return parseSizeMm(input, unit) === null
    ? "Distance must be a positive length."
    : null;
}

/**
 * Build the `ChamferParamsV1` from the form + the picked signatures, or null
 * when the distance is invalid OR pick mode has no resolvable edge selector.
 */
export function buildChamferParams(
  form: ChamferForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): ChamferParams | null {
  const distance = storedLengthMm(
    form.distanceInput,
    unit,
    form.stored?.distance_mm,
    parseSizeMm,
  );
  if (distance === null) return null;
  const edges = selectorFromForm(form, picked, bodyFeatureId);
  if (edges === null) return null;
  return { distance_mm: distance, edges };
}

/**
 * WHY the chamfer cannot be created yet, or null when it can (REASON-GATE-1 —
 * see `submitBlocker.ts` for the rule and the 48-character budget).
 */
export function chamferSubmitBlocker(
  form: ChamferForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): string | null {
  return (
    fieldBlocker(
      form.distanceInput,
      parseSizeMm(form.distanceInput, unit),
      "distance",
    ) ?? edgeSelectorBlocker(form, picked, bodyFeatureId, "bevel")
  );
}

/** True when the chamfer form can be submitted (valid distance + selector). */
export function canSubmitChamfer(
  form: ChamferForm,
  picked: readonly EdgeSignature[],
  bodyFeatureId: string | null,
  unit: LengthUnit,
): boolean {
  return chamferSubmitBlocker(form, picked, bodyFeatureId, unit) === null;
}
