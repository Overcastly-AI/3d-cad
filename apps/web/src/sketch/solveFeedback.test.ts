/** BENCH-12 bracket note 6: the ink follows the solver's verdict on THIS buffer. */
import { describe, expect, it } from "vitest";

import { sketchFullyDefined, type SolveInfo } from "./solveFeedback";

const solve = (status: SolveInfo["status"], dof: number | null): SolveInfo => ({
  status,
  dof,
  conflicting: [],
  redundant: [],
});

describe("sketchFullyDefined", () => {
  it("is true at DOF 0 for the buffer the solve describes", () => {
    expect(
      sketchFullyDefined({
        solve: solve("converged", 0),
        solveRevision: 7,
        revision: 7,
      }),
    ).toBe(true);
  });

  it("is false while free, before any solve, and after an unjudged edit", () => {
    expect(
      sketchFullyDefined({
        solve: solve("underconstrained", 3),
        solveRevision: 7,
        revision: 7,
      }),
    ).toBe(false);
    expect(
      sketchFullyDefined({ solve: null, solveRevision: null, revision: 0 }),
    ).toBe(false);
    expect(
      sketchFullyDefined({
        solve: solve("converged", 0),
        solveRevision: 7,
        revision: 8,
      }),
    ).toBe(false);
  });

  it("is false for a sick solve", () => {
    for (const status of ["conflicting", "diverged", "invalid"] as const) {
      expect(
        sketchFullyDefined({
          solve: solve(status, null),
          solveRevision: 1,
          revision: 1,
        }),
      ).toBe(false);
    }
  });
});
