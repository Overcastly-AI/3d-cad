/**
 * What each dimension reads NOW. A typed number is its own value the moment it
 * is typed, and so is a formula: its value comes from the names it reads, not
 * from the last solve, which trails every edit and stops when a sketch fails.
 * The solve answers only for what the browser cannot: a driven dimension's
 * measure, and a formula it cannot read as the save will.
 */
import type { LengthUnit } from "@loft/design";
import { useMemo } from "react";

import {
  bareScanNames,
  scopeQuantities,
  useParameterScopeStore,
  type ScopeDimension,
  type ScopeParameter,
} from "../features/fieldFormulas";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { bareFieldFormula, resolveFieldFormula } from "../units/length";
import type { SketchConstraint } from "./constraints";
import {
  currentReadoutsFor,
  solvedReadouts,
  type SolvedAngle,
  type SolvedDimension,
  type SolvedReadout,
} from "./readouts";
import { useSketchStore } from "./store";

const WORDS = /[A-Za-z_][A-Za-z0-9_]*/g;

export interface LiveReadouts {
  readouts: ReadonlyMap<number, SolvedReadout>;
  /** Every formula's value is of this sketch, not of the one before an edit. */
  settled: boolean;
}

/** The parts of the sketch store the readouts come from. */
interface Solved {
  constraints: readonly SketchConstraint[];
  solvedDimensions: readonly SolvedDimension[];
  solvedAngles: readonly SolvedAngle[];
  solvedFor: readonly SketchConstraint[];
}

export function liveReadouts(
  state: Solved,
  parameters: readonly ScopeParameter[] | null,
  unit: LengthUnit,
): LiveReadouts {
  const { constraints, solvedFor } = state;
  const readouts = currentReadoutsFor(
    solvedReadouts(state.solvedDimensions, state.solvedAngles),
    constraints,
    solvedFor,
  );
  const known: ScopeDimension[] = [];
  const open = new Map<
    number,
    { text: string; name: string | null; kind: "length" | "angle" }
  >();
  constraints.forEach((constraint, index) => {
    if (!("value_mm" in constraint || "value_deg" in constraint)) return;
    if (constraint.driving === false) return;
    const angle = "value_deg" in constraint;
    const kind = angle ? "angle" : "length";
    const name = constraint.name ?? null;
    if (constraint.expression != null) {
      open.set(index, { text: constraint.expression, name, kind });
    } else if (name !== null) {
      const value = angle ? constraint.value_deg : constraint.value_mm;
      known.push({ name, value, kind });
    }
  });

  // A formula may read another dimension's, so go round until nothing moves.
  for (let moved = true; moved && open.size > 0;) {
    moved = false;
    for (const [index, { text, name, kind }] of open) {
      const waiting = new Set([...open.values()].map((other) => other.name));
      if ((text.match(WORDS) ?? []).some((word) => waiting.has(word))) continue;
      const names = scopeQuantities(parameters ?? [], known);
      // A bare number in an inch part is stored with the unit written in, and
      // the buffer does not say whether that has happened yet.
      if (bareFieldFormula(text, kind, bareScanNames(names, known), unit)) {
        continue;
      }
      const result = resolveFieldFormula(text, kind, names);
      if (!result.ok || !(result.value > 0)) continue;
      open.delete(index);
      moved = true;
      if (name !== null) known.push({ name, value: result.value, kind });
      readouts.set(index, {
        constraint_index: index,
        driving: true,
        expression: text,
        name,
        value: result.value,
        unit: kind === "angle" ? "deg" : "mm",
      });
    }
  }
  const solvedAsIs = solvedFor === constraints;
  return {
    readouts,
    settled: [...open.keys()].every((i) => solvedAsIs && readouts.has(i)),
  };
}

/** The live readouts, for a component inside the part's unit. */
export function useLiveReadouts(): LiveReadouts {
  const constraints = useSketchStore((state) => state.constraints);
  const solvedDimensions = useSketchStore((state) => state.solvedDimensions);
  const solvedAngles = useSketchStore((state) => state.solvedAngles);
  const solvedFor = useSketchStore((state) => state.solvedFor);
  const parameters = useParameterScopeStore((state) => state.parameters);
  const unit = useDocumentLengthUnit();
  return useMemo(
    () =>
      liveReadouts(
        { constraints, solvedDimensions, solvedAngles, solvedFor },
        parameters,
        unit,
      ),
    [constraints, solvedDimensions, solvedAngles, solvedFor, parameters, unit],
  );
}
