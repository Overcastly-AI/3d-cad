/**
 * The web half of the associative offset (SKETCH-OFFSET-CHAIN): committing a
 * previewed offset, editing one, where its label sits, and its sick reasons.
 */
import { describe, expect, it } from "vitest";

import { constraintEntityRefs, reconcileConstraints } from "./constraints";
import {
  commitOffset,
  editOffset,
  offsetCopyIds,
  offsetGlyphAnchor,
  sickOffsets,
  type OffsetConstraint,
} from "./offsetChain";
import type { SketchEntity } from "./tools";

const line = (
  id: string,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): SketchEntity => ({
  id,
  kind: "line",
  start: { x: ax, y: ay },
  end: { x: bx, y: by },
  construction: false,
});

const OFFSET: OffsetConstraint = {
  kind: "offset",
  source: ["a"],
  entities: ["a.2"],
  value_mm: 2,
  flip: false,
};

describe("the associative offset", () => {
  it("commits the copies and the constraint together", () => {
    const next = commitOffset([line("a", 0, 0, 10, 0)], [], {
      entities: [line("a.2", 0, 2, 10, 2)],
      constraint: OFFSET,
    });
    expect(next.entities.map((e) => e.id)).toEqual(["a", "a.2"]);
    expect(next.constraints).toEqual([OFFSET]);
    expect(offsetCopyIds(next.constraints)).toEqual(new Set(["a.2"]));
  });

  it("edits the distance and the side of one offset only", () => {
    const other = { kind: "horizontal", entity: "a" } as const;
    const edited = editOffset([other, OFFSET], 1, 3.5, true);
    expect(edited[0]).toBe(other);
    expect(edited[1]).toMatchObject({ value_mm: 3.5, flip: true });
  });

  it("binds its chain and its copies, so deleting either drops the link", () => {
    expect(constraintEntityRefs(OFFSET)).toEqual(["a", "a.2"]);
    const kept = reconcileConstraints([OFFSET], [line("a.2", 0, 2, 10, 2)]);
    expect(kept.constraints).toEqual([]);
    expect(kept.removed).toBe(1);
  });

  it("labels the gap between the chain and its copy", () => {
    const at = offsetGlyphAnchor(OFFSET, [
      line("a", 0, 0, 10, 0),
      line("a.2", 0, 2, 10, 2),
    ]);
    expect(at).toEqual({ x: 5, y: 1 });
    expect(offsetGlyphAnchor(OFFSET, [])).toBeNull();
  });

  it("reads the sick offsets of a solve by constraint index", () => {
    const sick = sickOffsets([
      { constraint_index: 0, state: "ok" },
      { constraint_index: 3, state: "sick", reason: "collapsed" },
    ]);
    expect([...sick]).toEqual([[3, "collapsed"]]);
  });
});
