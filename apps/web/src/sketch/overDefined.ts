/**
 * Over-defined sketches (SKETCH-OVERDEFINE): which dimensions and relations
 * are wrong together, and the two ways out, delete one or make a dimension
 * driven. SolidWorks and Fusion 360 ask the moment the dimension is added;
 * this holds that question. The geometry service finds the group
 * (`/sketch/check`); nothing here re-derives it.
 */
import { create } from "zustand";

import {
  dimensionEditorTarget,
  formatDimensionMm,
  type SketchConstraint,
} from "./constraints";
import { isDatumPin } from "./datum";
import { SKETCH_HISTORY_LIMIT, snapshotOf } from "./history";
import {
  currentReadoutsFor,
  solvedReadouts,
  type SolvedReadout,
} from "./readouts";
import { sketchFullyDefined } from "./solveFeedback";
import { useSketchStore } from "./store";

export interface OverDefinition {
  /** The sketch revision it describes; stale the moment the sketch moves on. */
  revision: number;
  classification: "redundant" | "conflicting";
  /** Constraint indices, input order. */
  group: number[];
  /** The one just added, or null when the sketch was opened like this. */
  added: number | null;
  /** `added` changed a size that was already there, rather than adding one. */
  edited: boolean;
  /** The question is on screen; false once answered "leave it" or on open. */
  asking: boolean;
}

interface OverDefinedState {
  found: OverDefinition | null;
  /** The group member under the pointer in the card, picked out on the sheet. */
  pointed: number | null;
  setFound: (found: OverDefinition | null) => void;
  setPointed: (index: number | null) => void;
  /** "Leave it": the sketch stays over-defined, flagged, and says so. */
  dismiss: () => void;
}

export const useOverDefinedStore = create<OverDefinedState>((set) => ({
  found: null,
  pointed: null,
  setFound: (found) => set({ found, pointed: null }),
  setPointed: (pointed) => set({ pointed }),
  dismiss: () =>
    set((state) => ({
      pointed: null,
      found: state.found === null ? null : { ...state.found, asking: false },
    })),
}));

/** The finding, only while it still describes the sketch on screen. */
export function useOverDefinition(): OverDefinition | null {
  const found = useOverDefinedStore((state) => state.found);
  const revision = useSketchStore((state) => state.revision);
  const drawing = useSketchStore((state) => state.mode === "draw");
  return drawing && found !== null && found.revision === revision
    ? found
    : null;
}

/** Fully defined, and not by saying the same thing twice. */
export function useSketchFullyDefined(): boolean {
  const over = useOverDefinition();
  return useSketchStore(sketchFullyDefined) && over === null;
}

const RELATION: Partial<Record<SketchConstraint["kind"], string>> = {
  horizontal: "Horizontal",
  vertical: "Vertical",
  coincident: "Coincident",
  fixed: "Fix",
  parallel: "Parallel",
  perpendicular: "Perpendicular",
  tangent: "Tangent",
  equal: "Equal",
  symmetric: "Symmetric",
  symmetric_lines: "Symmetric",
  collinear: "Collinear",
  midpoint: "Midpoint",
  concentric: "Concentric",
  offset: "Offset",
};

export interface OverDefinedMember {
  index: number;
  /** "Length", "Angle", "Vertical". */
  noun: string;
  /** Millimetres or degrees, null for a relation. */
  value: number | null;
  unit: "mm" | "deg" | null;
  /** A dimension nothing else's formula reads can be made driven. */
  canDrive: boolean;
}

const isDimension = (
  constraint: SketchConstraint,
): constraint is Extract<SketchConstraint, { driving?: boolean | null }> =>
  dimensionEditorTarget(constraint, 0) !== null;

/** Does another dimension's formula read this one by name? A driven one has no
 * value to give it, so making it driven would only trade one failure for another. */
function isReferenced(
  name: string | null | undefined,
  constraints: readonly SketchConstraint[],
): boolean {
  if (name === null || name === undefined || name === "") return false;
  const word = new RegExp(`(^|[^A-Za-z0-9_])${name}($|[^A-Za-z0-9_])`);
  return constraints.some(
    (c) =>
      "expression" in c &&
      typeof c.expression === "string" &&
      word.test(c.expression),
  );
}

/** The group as the user knows it; the frame's own pins are never in it. */
export function overDefinedMembers(
  group: readonly number[],
  constraints: readonly SketchConstraint[],
  readouts: ReadonlyMap<number, SolvedReadout>,
): OverDefinedMember[] {
  const members = group.flatMap((index): OverDefinedMember[] => {
    const constraint = constraints[index];
    if (constraint === undefined || isDatumPin(constraint)) return [];
    const target = dimensionEditorTarget(constraint, index);
    if (target === null) {
      const noun = RELATION[constraint.kind] ?? constraint.kind;
      return [{ index, noun, value: null, unit: null, canDrive: false }];
    }
    const solved = readouts.get(index);
    return [
      {
        index,
        noun: target.noun,
        value:
          target.initialExpression !== null && solved !== undefined
            ? solved.value
            : target.initialValue,
        unit: target.unit === "deg" ? "deg" : "mm",
        canDrive: !isReferenced(target.initialName, constraints),
      },
    ];
  });
  // Sizes first: they are what somebody chose, and what can be made driven.
  return [
    ...members.filter((m) => m.value !== null),
    ...members.filter((m) => m.value === null),
  ];
}

/** Degrees as the drawing prints them; lengths are the caller's, in its unit. */
export const formatDegrees = (value: number): string =>
  `${formatDimensionMm(value)}°`;

/**
 * The sketch to check: values, not formulas, because a formula over the part's
 * parameters means nothing to the stateless service. A driven dimension keeps
 * its place, so indices line up.
 */
export function checkableConstraints(
  constraints: readonly SketchConstraint[],
  readouts: ReadonlyMap<number, SolvedReadout>,
): SketchConstraint[] {
  return constraints.map((constraint, index) => {
    if (!("expression" in constraint) || constraint.expression == null)
      return constraint;
    const solved = readouts.get(index);
    const value =
      solved !== undefined && solved.value > 0 ? solved.value : null;
    if ("value_deg" in constraint)
      return {
        ...constraint,
        expression: null,
        value_deg: value ?? constraint.value_deg,
      };
    return {
      ...constraint,
      expression: null,
      value_mm: value ?? constraint.value_mm,
    };
  });
}

/** One undoable edit of the constraint list (the store's history step). */
function editConstraints(
  edit: (constraints: SketchConstraint[]) => SketchConstraint[],
): void {
  useSketchStore.setState((state) => ({
    constraints: edit(state.constraints),
    revision: state.revision + 1,
    past: [...state.past, snapshotOf(state)].slice(-SKETCH_HISTORY_LIMIT),
    future: [],
    dimensionEdit: null,
    selectedConstraint: null,
  }));
}

/** Measured from now on: bracketed, never fed to the solver. */
export function makeDriven(index: number): void {
  editConstraints((constraints) =>
    constraints.map((constraint, i) =>
      i === index && isDimension(constraint)
        ? { ...constraint, driving: false, expression: null }
        : constraint,
    ),
  );
}

/** The live readouts, outside React. */
export function currentReadouts(): ReadonlyMap<number, SolvedReadout> {
  const { solvedDimensions, solvedAngles, solvedFor, constraints } =
    useSketchStore.getState();
  return currentReadoutsFor(
    solvedReadouts(solvedDimensions, solvedAngles),
    constraints,
    solvedFor,
  );
}
