/**
 * The sketch store's two Project transitions (SKETCH-PROJECT-EDGES), as pure
 * functions of the state they read: the store's `projectEdge` / `breakLink`
 * actions only `set` what these return, through the history recorder, so both
 * are ordinary undoable edits.
 */
import type { OverlayEdge } from "../api/measure";
import { edgeSignatureKey } from "../features/edge";
import type { SketchPick } from "./pick";
import { resolveSpecBasis, type SketchPlaneSpec } from "./plane";
import type { InContextLink } from "../assembly/inContext";
import {
  breakLinks,
  inContextLinks,
  isProjected,
  projectedSignatures,
  type SketchProjectionStatus,
  withInContextLink,
} from "./project";
import {
  PROJECT_IN_CONTEXT_CURVE_HINT,
  projectOverlayEdge,
} from "./projectEdge";
import type { SketchEntity } from "./tools";

/** A picked edge; with `inContext`, another component's (Edit in Place). */
export type ContextEdge = OverlayEdge & { inContext?: InContextLink };

interface ProjectableState {
  plane: SketchPlaneSpec | null;
  entities: SketchEntity[];
  nextIdIndex: number;
  revision: number;
  selection: SketchPick[];
  projections: SketchProjectionStatus[];
}

/**
 * Append the entity each picked edge projects to, or say why none could be:
 * the edge is already projected, or it cannot be (an end-on line, a curve
 * folded edge-on). Null with no plane yet (nothing to project onto).
 *
 * Several edges (a FACE pick: its loops; a double-click: one loop) land as
 * ONE edit, so one undo takes them all back, as Fusion's Project and
 * SolidWorks' Convert Entities do. Of a face's edges, the ones that cannot be
 * projected are skipped, and the hint says how many.
 *
 * An edge carrying `inContext` belongs to another component (Edit in Place,
 * ASM-A3-IN-CONTEXT): it is already carried into this part's frame for the
 * first draw, and the entity stores the in-context link instead of a
 * body-edge reference. (It rides on the edge so the store's `projectEdge`
 * keeps its signature.)
 */
export function projectEdgeTransition(
  state: ProjectableState,
  picked: ContextEdge | readonly ContextEdge[],
  anchorFeatureId: string,
):
  | { hint: string }
  | (Pick<ProjectableState, "entities" | "nextIdIndex" | "revision"> & {
      hint: string | null;
    })
  | null {
  const { plane, revision } = state;
  if (plane === null) return null;
  const edges = Array.isArray(picked) ? picked : [picked as ContextEdge];
  const basis = resolveSpecBasis(plane);
  let { entities, nextIdIndex } = state;
  let refusal: string | null = null;
  let refused = 0;
  for (const edge of edges) {
    const link = edge.inContext;
    const taken =
      link === undefined
        ? projectedSignatures(entities).some(
            (s) => edgeSignatureKey(s) === edgeSignatureKey(edge.signature),
          )
        : inContextLinks(entities).some(
            (l) =>
              l.occurrence_id === link.occurrence_id &&
              edgeSignatureKey(l.edge) === edgeSignatureKey(link.edge),
          );
    if (taken) {
      refusal ??= "That edge is already projected into this sketch.";
      continue;
    }
    const result = projectOverlayEdge(
      edge,
      basis,
      anchorFeatureId,
      `e${nextIdIndex}`,
    );
    if (
      link !== undefined &&
      "entity" in result &&
      result.entity.kind === "spline"
    ) {
      refusal = PROJECT_IN_CONTEXT_CURVE_HINT;
      refused += 1;
      continue;
    }
    if (!("entity" in result)) {
      refusal = result.hint;
      refused += 1;
      continue;
    }
    const entity: SketchEntity =
      link === undefined
        ? result.entity
        : withInContextLink(result.entity, link);
    entities = [...entities, entity];
    nextIdIndex += 1;
  }
  if (entities === state.entities) {
    return refusal === null ? null : { hint: refusal };
  }
  return {
    entities,
    nextIdIndex,
    revision: revision + 1,
    hint:
      refused === 0
        ? null
        : `${refused} of those edges cannot be projected and were skipped.`,
  };
}

/** Break link on the selection: geometry kept, link gone, statuses pruned. */
export function breakLinkTransition(state: ProjectableState):
  | { hint: string }
  | {
      entities: SketchEntity[];
      revision: number;
      projections: SketchProjectionStatus[];
      selection: SketchPick[];
      editNote: string;
    } {
  const result = breakLinks(state.selection, state.entities);
  if (result === null) {
    return { hint: "Select projected geometry to break its link." };
  }
  const what = `${result.broken} ${result.broken === 1 ? "entity" : "entities"}`;
  return {
    entities: result.entities,
    revision: state.revision + 1,
    // The broken entities are no longer the solver's to report on.
    projections: state.projections.filter((status) =>
      isProjected(result.entities.find((e) => e.id === status.entity)),
    ),
    selection: [],
    editNote: `Link broken on ${what}. It no longer follows the body.`,
  };
}
