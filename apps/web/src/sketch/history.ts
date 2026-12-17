/**
 * Sketch-local history (`past` / `future`): the snapshot an edit records, the
 * recorder that wraps the store's `set`, and the undo/redo transitions. The
 * model is described at the top of `store.ts`.
 */
import type { StateCreator } from "zustand";

import type { Point2D } from "./plane";
import type { SketchPick } from "./pick";
import type { DimensionPointRef } from "./pointDimension";
import type { SnapAnchor } from "./snap";
import type { SketchConstraint } from "./constraints";
import type { SketchEntity } from "./tools";
import type { SketchState } from "./store";

/**
 * One reversible sketch edit: everything an edit can change, and nothing else.
 * Selection, tool and cursor are deliberately absent — restoring them would
 * make undo move the user's hands as well as their geometry.
 */
export interface SketchSnapshot {
  entities: SketchEntity[];
  constraints: SketchConstraint[];
  nextIdIndex: number;
}

/** Deepest history the sketcher keeps (entity buffers are small; this is ample). */
export const SKETCH_HISTORY_LIMIT = 200;

export const snapshotOf = (state: SketchState): SketchSnapshot => ({
  entities: state.entities,
  constraints: state.constraints,
  nextIdIndex: state.nextIdIndex,
});

/**
 * What an undo/redo hands back besides the geometry: every transient draft that
 * addressed the state being replaced. A pending placement anchored to an entity
 * that just left, or size cells describing a shape that no longer exists, would
 * be a live editor pointing at nothing.
 */
export const CLEARED_BY_HISTORY = {
  pending: [] as Point2D[],
  // The anchors belong to the pending sequence that is being thrown away with
  // them; kept, they would bind the NEXT shape to a target the user aimed at
  // before the undo.
  snapAnchors: [] as SnapAnchor[],
  selection: [] as SketchPick[],
  hoverPick: null,
  selectedConstraint: null,
  dimensionEdit: null,
  dimensionPick: null,
  dimensionOperands: [] as DimensionPointRef[],
  dimensionPlace: null,
  drawDimension: null,
  pointEntry: null,
  drawDimensionFocus: null,
  offsetDraft: null,
  hint: null,
} as const;

/** The `set` signature every action in this store uses (no `replace`). */
export type SketchSet = (
  partial:
    Partial<SketchState> | ((state: SketchState) => Partial<SketchState>),
) => void;

/**
 * History recorder. Wraps the store's `set` so that any transition which BUMPS
 * `revision` — the existing, already-load-bearing definition of "a sketch edit
 * the server needs to hear about" — pushes the pre-edit state onto `past`.
 *
 * Derived rather than hand-rolled in each of the fifteen mutating actions: a
 * new action becomes undoable by construction, and a transient one (selection,
 * tool, cursor, `adoptSolved`) can never become a history step by accident.
 *
 * Two transitions are NOT edits and are skipped:
 *   · `revision` unchanged or RESET — `exit` / the Escape cascade zero the
 *     counter through `freshSession`, which is the opposite of an edit;
 *   · a set that rewrites `past`/`future` itself — that IS the history move
 *     (undo/redo), and recording it would push a step per undo, leaving a stack
 *     that can never empty.
 */
export const withSketchHistory =
  (
    creator: (set: SketchSet, get: () => SketchState) => SketchState,
  ): StateCreator<SketchState> =>
  (rawSet, get) =>
    creator((partial) => {
      const before = get();
      rawSet(partial);
      const after = get();
      if (after.revision <= before.revision) return;
      if (after.past !== before.past || after.future !== before.future) return;
      const past = [...before.past, snapshotOf(before)];
      rawSet({
        past:
          past.length > SKETCH_HISTORY_LIMIT
            ? past.slice(past.length - SKETCH_HISTORY_LIMIT)
            : past,
        // A new edit forks the timeline: what was undone is unreachable now.
        future: [],
      });
    }, get);

/** The undo step, or null when there is none (or an edit is in flight). */
export const undoTransition = (
  state: SketchState,
): Partial<SketchState> | null => {
  const previous = state.past[state.past.length - 1];
  // A trim/offset/mirror/corner in flight will land on the CURRENT entity set
  // when it returns; rewinding underneath it would apply its result to a
  // sketch it never saw. The button holds for the same reason.
  if (previous === undefined || state.editBusy) return null;
  return {
    ...previous,
    past: state.past.slice(0, -1),
    future: [...state.future, snapshotOf(state)],
    // A restored sketch is a change like any other: bump so it saves and
    // re-solves. Undo is not a local rewind the server never hears about.
    revision: state.revision + 1,
    ...CLEARED_BY_HISTORY,
    // Multi-phase tools stay armed but drop picks, which may name entities
    // the restored state no longer holds — the same rung their own Escape
    // cascade stops at.
    mirror: state.mirror === null ? null : { phase: "targets", targets: [] },
    corner: state.corner === null ? null : { op: state.corner.op, picks: [] },
  };
};

/** The redo step, or null when there is none (or an edit is in flight). */
export const redoTransition = (
  state: SketchState,
): Partial<SketchState> | null => {
  const next = state.future[state.future.length - 1];
  if (next === undefined || state.editBusy) return null;
  return {
    ...next,
    past: [...state.past, snapshotOf(state)],
    future: state.future.slice(0, -1),
    revision: state.revision + 1,
    ...CLEARED_BY_HISTORY,
    mirror: state.mirror === null ? null : { phase: "targets", targets: [] },
    corner: state.corner === null ? null : { op: state.corner.op, picks: [] },
  };
};
