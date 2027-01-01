import { describe, expect, it } from "vitest";

import type { FeatureResponse } from "../api/parts";
import { readRepoSource } from "../test/wireSource";
import {
  buildScope,
  type ScopeFeature,
  defaultScopeMode,
  REPEATABLE_FEATURE_TYPES,
  scopeFeature,
  scopeBadgeSuffix,
  scopeFromParams,
  scopeNote,
  scopeSeed,
  scopeSubject,
  verbHint,
  verbLabel,
} from "./patternScope";

/**
 * The kernel module this list mirrors.
 *
 * Read LAZILY through {@link readRepoSource} (the idiom `face.test.ts` uses for
 * the body-affecting set, and `thread.test.ts` for the pitch table). The read
 * was already lazy here, which is why a move would have cost this file one
 * named failure rather than all of it — but the path was a bare `resolve()`
 * with no "it moved" message, so that one failure would have said `ENOENT` and
 * left the reader to work out that a drift guard had stopped guarding.
 */
const PATTERN_MIRROR_PY =
  "services/geometry/src/geometry/features/pattern_mirror.py";

const evaluateSource = (): string =>
  readRepoSource(PATTERN_MIRROR_PY, {
    declaredIn:
      "PATTERN_MIRROR_PY in apps/web/src/features/patternScope.test.ts",
    guards:
      "the kernel's _MIRROR_REFLECTABLE_TYPES set, a semantic subset that no " +
      "generated type carries",
  });

/**
 * Parse `_MIRROR_REFLECTABLE_TYPES` out of the geometry evaluator — THE source
 * of truth for which kinds contribute a rigid tool, which
 * `docs/design/pattern-scope.md` §3 adopts unchanged for the pattern ("Identical
 * to mirror-semantics §4.1–§4.4 and §4.7 … that table is not restated").
 *
 * The set is a semantic subset, not a field, so it cannot come from the
 * generated contract today — the same limitation `face.test.ts` documents.
 */
function kernelReflectableTypes(source: string): string[] {
  const marker = "\n_MIRROR_REFLECTABLE_TYPES: frozenset[str] = frozenset(";
  const start = source.indexOf(marker);
  expect(start, "kernel _MIRROR_REFLECTABLE_TYPES not found").toBeGreaterThan(
    -1,
  );
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  const body = source.slice(open + 1, close);
  return [...body.matchAll(/"([a-z_]+)"/g)].map((m) => m[1] as string);
}

/** A minimal tree row with the fields this module reads. */
function row(
  id: string,
  type: string,
  params: Record<string, unknown> = {},
  extra: { rolled_back?: boolean; suppressed?: boolean; name?: string } = {},
): FeatureResponse {
  const feature = {
    type,
    params,
    suppressed: extra.suppressed ?? false,
  } as unknown as FeatureResponse["feature"];
  return {
    id,
    name: extra.name ?? id,
    part_id: "p",
    order_index: 0,
    created_at: "2026-08-26T00:00:00Z",
    updated_at: "2026-08-26T00:00:00Z",
    rolled_back: extra.rolled_back ?? false,
    feature,
  } as unknown as FeatureResponse;
}

const HOLE = row("h1", "hole", { diameter_mm: 8 }, { name: "Hole1" });
const BOSS = row("e1", "extrude", { operation: "add" }, { name: "Extrude1" });
const POCKET = row("e2", "extrude", { operation: "cut" }, { name: "Pocket1" });
const FILLET = row("f1", "fillet", { radius_mm: 3 }, { name: "Fillet1" });

describe("REPEATABLE_FEATURE_TYPES", () => {
  // The negative control: reverting a member here (or the kernel widening its
  // own set) turns this red. Without it the UI could offer a subject the kernel
  // refuses with `pattern_feature_unsupported` AFTER the user commits — the
  // "refused kinds are non-selectable, not a post-OK error" rule of §7.4.
  it("matches the kernel's own reflectable set exactly", () => {
    const kernel = kernelReflectableTypes(evaluateSource());
    expect(kernel.length).toBeGreaterThan(0);
    expect([...REPEATABLE_FEATURE_TYPES].sort()).toEqual([...kernel].sort());
  });

  it("excludes every modifier, boolean, sketch and datum", () => {
    for (const type of [
      "fillet",
      "chamfer",
      "shell",
      "draft",
      "boolean",
      "sketch",
      "datum",
      "sheet_metal_base_flange",
      "sheet_metal_edge_flange",
    ]) {
      expect(REPEATABLE_FEATURE_TYPES.has(type)).toBe(false);
    }
  });
});

describe("scopeFeature", () => {
  it("names a hole as a subtractive subject", () => {
    expect(scopeFeature(HOLE)).toEqual({
      id: "h1",
      name: "Hole1",
      subtractive: true,
    });
  });

  it("reads an extrude's own operation for the cut flag", () => {
    expect(scopeFeature(BOSS)?.subtractive).toBe(false);
    expect(scopeFeature(POCKET)?.subtractive).toBe(true);
  });

  it("refuses a modifier — it has a result and no tool", () => {
    expect(scopeFeature(FILLET)).toBeNull();
  });

  it("refuses a rolled-back or suppressed row (it contributes nothing)", () => {
    expect(
      scopeFeature(row("h2", "hole", {}, { rolled_back: true })),
    ).toBeNull();
    expect(
      scopeFeature(row("h3", "hole", {}, { suppressed: true })),
    ).toBeNull();
  });

  // A whole-BODY mirror/pattern records no tool of its own (mirror-semantics
  // §4.6), so membership in the kind list is necessary and not sufficient.
  it("refuses a body-scope mirror but accepts a features-scope one", () => {
    expect(scopeFeature(row("m1", "mirror", {}))).toBeNull();
    expect(
      scopeFeature(row("m2", "mirror", { scope: { kind: "body" } })),
    ).toBeNull();
    expect(
      scopeFeature(
        row("m3", "mirror", {
          scope: { kind: "features", features: [] },
        }),
      ),
    ).not.toBeNull();
  });
});

describe("scopeSeed", () => {
  const tree = [BOSS, HOLE, FILLET];

  it("prefers the row the user selected", () => {
    expect(scopeSeed(tree, "h1")).toEqual({
      id: "h1",
      name: "Hole1",
      subtractive: true,
      fromSelection: true,
    });
  });

  it("falls back to the TIP repeatable feature when nothing is selected", () => {
    // Fillet1 is the tip of the tree and cannot be repeated, so the seed walks
    // back to Hole1 rather than proposing a subject the kernel would refuse.
    expect(scopeSeed(tree, null)).toEqual({
      id: "h1",
      name: "Hole1",
      subtractive: true,
      fromSelection: false,
    });
  });

  it("does not take an unrepeatable selection as the subject", () => {
    expect(scopeSeed(tree, "f1")?.id).toBe("h1");
    expect(scopeSeed(tree, "f1")?.fromSelection).toBe(false);
  });

  it("is null when nothing in the tree can be repeated", () => {
    expect(scopeSeed([FILLET], null)).toBeNull();
  });
});

describe("defaultScopeMode", () => {
  /** The seed a tree row would produce, with where it came from stated. */
  const seedOf = (r: FeatureResponse, fromSelection: boolean) => ({
    ...(scopeFeature(r) as ScopeFeature),
    fromSelection,
  });

  it("opens on the selection when the user named one", () => {
    expect(defaultScopeMode(seedOf(BOSS, true))).toBe("features");
  });

  // §1's coin flip: with a cut as the subject, `body` means "the hole today,
  // the whole plate once a fillet lands in between", so the tool proposes the
  // reading that can only mean one thing.
  it("opens on the feature for an INFERRED cut tip", () => {
    expect(defaultScopeMode(seedOf(HOLE, false))).toBe("features");
  });

  // An additive tip reads the same either way, so the legacy spelling holds —
  // the byte-identical behaviour every existing part already has.
  it("keeps the body reading for an INFERRED additive tip", () => {
    expect(defaultScopeMode(seedOf(BOSS, false))).toBe("body");
  });

  it("keeps the body reading when nothing can be repeated", () => {
    expect(defaultScopeMode(null)).toBe("body");
  });
});

describe("buildScope", () => {
  it("asks for the whole body, and keeps the older rule only as stored", () => {
    expect(buildScope("body", [])).toEqual({ kind: "body", whole: true });
    expect(buildScope("older", [])).toEqual({ kind: "body" });
  });

  it("emits FeatureRefs for a selection", () => {
    expect(
      buildScope("features", [
        { id: "h1", name: "Hole1", subtractive: true },
        { id: "e1", name: "Extrude1", subtractive: false },
      ]),
    ).toEqual({
      kind: "features",
      features: [
        { kind: "feature", feature_id: "h1" },
        { kind: "feature", feature_id: "e1" },
      ],
    });
  });

  it("refuses an empty selection (min_length=1)", () => {
    expect(buildScope("features", [])).toBeNull();
  });
});

describe("scopeFromParams", () => {
  it("reads a body scope without `whole` as the older rule", () => {
    const older = { mode: "older", features: [], cut: null };
    expect(scopeFromParams("pattern", undefined, [])).toEqual(older);
    expect(scopeFromParams("pattern", null, [])).toEqual(older);
    expect(scopeFromParams("mirror", { kind: "body" }, [])).toEqual(older);
    expect(
      scopeFromParams("mirror", { kind: "body", whole: true }, []).mode,
    ).toBe("body");
  });

  it("names the cut an older pattern or mirror copies", () => {
    const self = row("p1", "pattern");
    const after = row("h9", "hole", {}, { name: "Hole9" });
    const cutOf = (verb: "pattern" | "mirror", before: FeatureResponse[]) =>
      scopeFromParams(
        verb,
        { kind: "body" },
        [...before, self, after],
        self.id,
      );
    const hole = { id: "h1", name: "Hole1", subtractive: true };
    const sketch = row("s9", "sketch");
    expect(cutOf("pattern", [BOSS, HOLE, sketch])).toEqual({
      mode: "older",
      features: [hole],
      cut: hole,
    });
    // A feature in between: the pattern copies the body, the mirror the cut.
    expect(cutOf("pattern", [BOSS, HOLE, FILLET]).cut).toBeNull();
    expect(cutOf("mirror", [BOSS, HOLE, FILLET]).cut).toEqual(hole);
    expect(cutOf("mirror", [BOSS]).cut).toBeNull();
    const off = row("h1", "hole", {}, { suppressed: true });
    expect(cutOf("mirror", [BOSS, off]).cut).toBeNull();
  });

  it("names a persisted selection from the tree, never by uuid", () => {
    expect(
      scopeFromParams(
        "pattern",
        { kind: "features", features: [{ kind: "feature", feature_id: "h1" }] },
        [BOSS, HOLE],
      ),
    ).toEqual({
      mode: "features",
      features: [{ id: "h1", name: "Hole1", subtractive: true }],
      cut: null,
    });
  });
});

describe("scopeSubject", () => {
  it("uses the feature's own name for a single subject", () => {
    expect(scopeSubject([{ id: "h1", name: "Hole1", subtractive: true }])).toBe(
      "Hole1",
    );
  });

  it("counts a multi-feature selection", () => {
    expect(
      scopeSubject([
        { id: "h1", name: "Hole1", subtractive: true },
        { id: "e1", name: "Extrude1", subtractive: false },
      ]),
    ).toBe("2 features");
  });
});

describe("scopeNote", () => {
  const hole = [{ id: "h1", name: "Hole1", subtractive: true }];
  const boss = [{ id: "e1", name: "Extrude1", subtractive: false }];

  it("states what a features-scope pattern does to a cut", () => {
    expect(scopeNote("pattern", "features", hole)).toBe(
      "Repeats Hole1's cut at every placement. Nothing else about the body moves.",
    );
  });

  it("says a stored feature still copies the cut", () => {
    expect(scopeNote("pattern", "older", hole, "Hole1")).toBe(
      "An older pattern: repeats Hole1's cut, or the whole body if the copied cut misses it. Pick This body to always copy all of it.",
    );
    expect(scopeNote("mirror", "older", hole, "Hole1")).toContain(
      "An older mirror: reflects Hole1's cut",
    );
  });

  it("says the same of the body after a cut as after anything else", () => {
    const body =
      "Repeats the whole body and joins the copies. A copy over a hole fills it.";
    expect(scopeNote("pattern", "body", boss)).toBe(body);
    expect(scopeNote("pattern", "body", hole)).toBe(body);
    expect(scopeNote("pattern", "older", boss)).toBe(body);
  });

  it("speaks the mirror's verb without a second vocabulary", () => {
    // A mirror has ONE reflection, so it must not borrow the pattern's "at
    // every placement" — the copy is shared, the phrasing is not.
    expect(scopeNote("mirror", "features", boss)).toBe(
      "Reflects Extrude1 about the plane and re-applies its own join or cut.",
    );
    expect(scopeNote("mirror", "features", hole)).toBe(
      "Reflects Hole1's cut about the plane. Nothing else about the body moves.",
    );
    expect(scopeNote("mirror", "body", boss)).toBe(
      "Reflects the whole body and joins the copy. A copy over a hole fills it.",
    );
  });
});

describe("verbLabel / verbHint", () => {
  it("keeps the plain verb when nothing is selected", () => {
    expect(verbLabel("pattern", null)).toBe("Pattern");
    expect(verbLabel("mirror", null)).toBe("Mirror");
    expect(verbHint("pattern", null)).toContain("(P)");
  });

  it("proposes the selected feature by name", () => {
    expect(verbLabel("pattern", "Hole1")).toBe("Repeat Hole1");
    expect(verbLabel("mirror", "Hole1")).toBe("Mirror Hole1");
    expect(verbHint("pattern", "Hole1")).toBe(
      "Repeat Hole1 — place it in a linear or circular array (P)",
    );
  });
});

describe("scopeBadgeSuffix", () => {
  const scoped = row("p1", "pattern", {
    scope: {
      kind: "features",
      features: [{ kind: "feature", feature_id: "h1" }],
    },
  });

  it("names the subject on a scoped pattern row", () => {
    expect(scopeBadgeSuffix(scoped.feature, [HOLE, scoped])).toBe("Hole1");
  });

  it("says nothing extra for a whole-body pattern", () => {
    expect(
      scopeBadgeSuffix(
        row("p2", "pattern", { scope: { kind: "body" } }).feature,
        [],
      ),
    ).toBeNull();
  });

  it("says nothing for a kind that has no scope", () => {
    expect(scopeBadgeSuffix(HOLE.feature, [HOLE])).toBeNull();
  });
});
