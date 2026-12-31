/**
 * QA 2026-10-10: an assembly whose joints stopped resolving exported as
 * "Ready". The gate reads the claimable solve facts and must say "Partial",
 * naming the count and the kind, for every way a mate can fail to be honoured.
 */
import { describe, expect, it } from "vitest";

import type { MateResponse } from "../api/assemblies";
import {
  assemblyExportBlockedReason,
  assemblyExporter,
  assemblyExportGate,
  assemblyFaultSummary,
  assemblySolveFaults,
  failedPartSummary,
  solveFacts,
  type AssemblySolveFacts,
} from "./assemblyExport";
import type { FailedPart } from "../assembly/partFailures";

const JOINT_A = "00000000-0000-0000-0000-00000000000a";
const JOINT_B = "00000000-0000-0000-0000-00000000000b";
const MATE_C = "00000000-0000-0000-0000-00000000000c";

const mates = [
  { id: JOINT_A, mate: { type: "joint" } },
  { id: JOINT_B, mate: { type: "joint" } },
  { id: MATE_C, mate: { type: "coincident" } },
] as unknown as Pick<MateResponse, "id" | "mate">[];

const unresolved = (id: string) => ({
  mate_id: id,
  error: { code: "subshape_unresolved", message: "gone" },
});

function facts(over: Partial<AssemblySolveFacts> = {}): AssemblySolveFacts {
  return {
    status: "well_constrained",
    conflictingMates: [],
    mateErrors: [],
    ...over,
  };
}

describe("assemblyExportGate", () => {
  it("is Ready for a clean solve, and leaves the filename alone", async () => {
    const gate = assemblyExportGate(facts(), mates);
    expect(gate.state).toBe("ready");
    expect(gate.statusLabel).toBeUndefined();
    expect(gate.confirmReason).toBeNull();
    const raw = async () => ({ blob: new Blob([]), filename: "hinge.step" });
    expect(assemblyExporter(raw, gate.partial)).toBe(raw);
  });

  it("is Partial for a part that lacks failed features, and asks nothing", () => {
    const bracket: FailedPart = {
      partDocumentId: "p1",
      name: "Bracket",
      code: "part_incomplete",
      message: "1 feature was not built, so the part is not complete.",
      componentIds: ["a"],
      occurrences: 1,
      incomplete: true,
    };
    const gate = assemblyExportGate(facts(), mates, [], [bracket]);
    expect(gate.state).toBe("partial");
    expect(gate.partial).toBe(true);
    expect(gate.statusLabel).toBe("Partial · Bracket not complete");
    expect(gate.notice).toBe(
      "The file would hold Bracket without the features that failed. Its name will say partial.",
    );
    expect(gate.confirmLabel).toBeNull();
  });

  it("is Partial when only a sub-assembly's own mates failed", () => {
    const gate = assemblyExportGate(
      facts({ subFaults: [{ path: ["w"], status: "conflicting" }] }),
      mates,
    );
    expect(gate.statusLabel).toBe(
      "Partial · 1 sub-assembly with failed joints or patterns",
    );
  });

  const pattern = (over: object) => ({
    pattern_id: "p",
    count: 4,
    ...over,
  });

  it("is Partial when a pattern of its own placed nothing", () => {
    const gate = assemblyExportGate(
      facts({
        patternStates: [
          pattern({ count: null, error_code: "x", error_message: "gone" }),
        ],
      }),
      mates,
    );
    expect(gate.partial).toBe(true);
    expect(gate.statusLabel).toBe("Partial · 1 pattern failed");
    expect(gate.notice).toContain("would leave out its copies");
    expect(gate.confirmLabel).toContain("without the pattern's copies");
  });

  it("asks for a look, but writes the whole file, over a pattern warning", () => {
    const gate = assemblyExportGate(
      facts({
        patternStates: [
          pattern({
            warning_code: "pattern_seed_not_in_hole",
            warning_message: "Clip <1> is not in any of these holes.",
          }),
        ],
      }),
      mates,
    );
    expect(gate.state).toBe("warning");
    expect(gate.partial).toBe(false);
    expect(gate.statusLabel).toBe("Check 1 pattern");
    expect(gate.notice).toBe("Clip <1> is not in any of these holes.");
    expect(gate.confirmReason).toBeNull();
  });

  it("is Ready for an under-constrained solve with nothing dropped", () => {
    expect(
      assemblyExportGate(facts({ status: "under_constrained" }), mates).state,
    ).toBe("ready");
  });

  it("names unresolved joints by count and kind", async () => {
    const gate = assemblyExportGate(
      facts({
        status: "under_constrained",
        mateErrors: [unresolved(JOINT_A), unresolved(JOINT_B)],
      }),
      mates,
    );
    expect(gate.state).toBe("partial");
    expect(gate.statusLabel).toBe("Partial · 2 joints unresolved");
    expect(gate.notice).toMatch(
      /^2 joints unresolved, so the file would hold the parts at their last solved or initial positions/,
    );
    expect(gate.confirmReason).toBe("2 joints unresolved.");
    const raw = async () => ({ blob: new Blob([]), filename: "hinge.step" });
    const file = await assemblyExporter(raw, gate.partial)("step");
    expect(file.filename).toBe("hinge-partial.step");
  });

  it("splits joints from mates, and unresolved wins over conflict", () => {
    const faults = assemblySolveFaults(
      facts({
        status: "conflicting",
        mateErrors: [unresolved(JOINT_A)],
        conflictingMates: [JOINT_A, MATE_C],
      }),
      mates,
    );
    expect(assemblyFaultSummary(faults)).toBe(
      "1 joint unresolved, 1 mate conflicting",
    );
  });

  it("names a joint that resolves but conflicts (a moved hole, both grounded)", () => {
    // Joints follow a moved hole now, so that edit can leave a joint resolved
    // but unsatisfiable — the tree's "conflict" badge, and still Partial.
    const gate = assemblyExportGate(
      facts({ status: "conflicting", conflictingMates: [JOINT_A] }),
      mates,
    );
    expect(gate.statusLabel).toBe("Partial · 1 joint conflicting");
    expect(gate.confirmReason).toBe("1 joint conflicting.");
  });

  it("flags a solve that gave up without naming a mate", () => {
    expect(
      assemblyExportGate(facts({ status: "not_converged" }), mates).statusLabel,
    ).toBe("Partial · solve did not converge");
  });

  it("does not count redundant mates: the assembly still solves", () => {
    const gate = assemblyExportGate(
      solveFacts({
        stale: false,
        activity: "idle",
        status: "over_constrained",
        diagnosis: {
          classification: "redundant",
          remaining_dof: 0,
          removable: true,
          conflicting_mates: [],
          redundant_mates: [MATE_C],
          message: "redundant",
        },
        mateErrors: [],
        failedRows: [],
        incompleteRows: [],
        subFaults: [],
        patternStates: [],
      }),
      mates,
    );
    expect(gate.state).toBe("ready");
  });
});

describe("assemblyExportGate with a part that failed to build", () => {
  // BIKE2-FAILED-PART-KILLS-PICKS: STEP silently held 72 of 74 occurrences.
  const crankArm: FailedPart = {
    partDocumentId: "doc-crank",
    name: "Crank arm",
    code: "profile_unsupported",
    message: "The profile crosses the arm's end edge.",
    componentIds: ["crankset"],
    occurrences: 2,
  };

  it("is Partial, names the part and counts what the file leaves out", async () => {
    const gate = assemblyExportGate(facts(), mates, [crankArm]);
    expect(gate.state).toBe("partial");
    expect(gate.statusLabel).toBe("Partial · Crank arm failed to build");
    expect(gate.notice).toBe(
      "Crank arm failed to build, so the file would leave out 2 bodies. " +
        "Its name will say partial.",
    );
    expect(gate.confirmReason).toBe("Crank arm failed to build.");
    expect(gate.confirmLabel).toBe("Export anyway — without Crank arm");
    const raw = async () => ({ blob: new Blob([]), filename: "bike.stl" });
    const file = await assemblyExporter(raw, gate.partial)("stl");
    expect(file.filename).toBe("bike-partial.stl");
  });

  it("says both when a part failed and a joint is unresolved", () => {
    const gate = assemblyExportGate(
      facts({ mateErrors: [unresolved(JOINT_A)] }),
      mates,
      [crankArm],
    );
    expect(gate.statusLabel).toBe(
      "Partial · Crank arm failed to build, 1 joint unresolved",
    );
    expect(gate.confirmLabel).toBe(
      "Export anyway — without Crank arm, parts at their last solved or initial positions",
    );
  });

  it("lists two parts and shortens a longer list", () => {
    const named = (name: string): FailedPart => ({
      ...crankArm,
      partDocumentId: name,
      name,
      occurrences: 1,
    });
    expect(failedPartSummary([named("Crank arm"), named("Pedal")])).toBe(
      "Crank arm and Pedal failed to build",
    );
    expect(
      failedPartSummary([
        named("Crank arm"),
        named("Pedal"),
        named("Spindle"),
        named("Cog"),
      ]),
    ).toBe("Crank arm, Pedal and 2 more failed to build");
  });

  it("names a part with no solid yet, and is Ready all the same", () => {
    const pin: FailedPart = {
      ...crankArm,
      name: "Pin",
      code: "no_body",
      occurrences: 1,
    };
    const gate = assemblyExportGate(facts(), mates, [], [], [pin]);
    expect(gate).toMatchObject({
      state: "ready",
      partial: false,
      statusLabel: undefined,
      notice: "Pin has nothing solid yet",
      confirmReason: null,
    });
    // Beside a part that failed, only that one is left out of the file.
    const both = assemblyExportGate(facts(), mates, [crankArm], [], [pin]);
    expect(both.statusLabel).toBe("Partial · Crank arm failed to build");
    expect(both.notice).toContain("Pin has nothing solid yet.");
    expect(both.confirmLabel).toBe("Export anyway — without Crank arm");
  });

  it("is Ready again once the part builds", () => {
    expect(assemblyExportGate(facts(), mates, []).state).toBe("ready");
  });
});

describe("assemblyExportBlockedReason", () => {
  // Review 2026-10-10: during a re-solve the faults are emptied (not yet
  // known), so the partial gate read "Ready" while the export solved again
  // server-side and wrote the new pose unannounced.
  it("waits for an in-flight solve rather than reading Ready", () => {
    expect(
      assemblyExportBlockedReason(undefined, {
        stale: true,
        activity: "solving",
      }),
    ).toBe("Solving…");
  });

  it("refuses a solve that failed", () => {
    expect(
      assemblyExportBlockedReason(undefined, { stale: true, activity: "idle" }),
    ).toBe("Not solved");
  });

  it("is open over a settled solve, and keeps the page's own reason first", () => {
    expect(
      assemblyExportBlockedReason(undefined, {
        stale: false,
        activity: "idle",
      }),
    ).toBeUndefined();
    expect(
      assemblyExportBlockedReason("No body", {
        stale: true,
        activity: "solving",
      }),
    ).toBe("No body");
  });
});
