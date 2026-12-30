/**
 * The unit a sketch's formulas are read in. The server reads a bare number in
 * the part's unit at the moment it takes the save, which may be long after it
 * was typed. So a formula typed in any other unit than millimeters says that
 * unit as it enters the sketch ({@link enteredFormula}), and one that says
 * nothing means millimeters, whatever the part has become by the time it is
 * saved ({@link constraintsReadInMm}).
 */
import type { LengthUnit } from "@loft/design";

import { formulaKinds, type ScopeDimension } from "../features/fieldFormulas";
import { formulaReadIn } from "../units/length";
import type { SketchConstraint } from "./constraints";
import { sketchDimensionScope } from "./readouts";

/** A formula as it enters the sketch. In a millimeter part it stays as typed:
 * people read it. */
export function enteredFormula(
  expression: string,
  field: "length" | "angle",
  readIn: LengthUnit,
  partUnit: LengthUnit,
  dimensions: readonly ScopeDimension[],
): string {
  return readIn === "mm" && partUnit === "mm"
    ? expression
    : formulaReadIn(expression, formulaKinds(dimensions), field, readIn);
}

/**
 * *constraints* for a part that is not in millimeters, with the bare numbers of
 * their formulas said to be. One the *stored* sketch has keeps its text, as the
 * server keeps its meaning.
 */
export function constraintsReadInMm(
  constraints: readonly SketchConstraint[],
  stored: readonly object[],
): readonly SketchConstraint[] {
  const kept = stored.map(formulaOf);
  const kinds = formulaKinds(
    sketchDimensionScope(constraints, new Map(), null),
  );
  return constraints.map((constraint) => {
    const text = formulaOf(constraint);
    if (text === null) return constraint;
    const at = kept.indexOf(text);
    if (at >= 0) {
      kept.splice(at, 1);
      return constraint;
    }
    const field = "value_deg" in constraint ? "angle" : "length";
    const expression = formulaReadIn(text, kinds, field, "mm");
    return expression === text ? constraint : { ...constraint, expression };
  });
}

const formulaOf = (constraint: object): string | null =>
  (constraint as { expression?: string | null }).expression ?? null;
