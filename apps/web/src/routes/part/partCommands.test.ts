import { describe, expect, it, vi } from "vitest";

import { partVerbKey } from "../../shortcuts/registry";
import { partCommands, type PartCommandInput } from "./partCommands";

const input = (extra: Partial<PartCommandInput> = {}): PartCommandInput => ({
  hasBody: false,
  hasSolvedSketch: true,
  canSweep: false,
  canLoft: false,
  bodyCount: 0,
  openers: {
    sketch: vi.fn(),
    extrude: vi.fn(),
    draft: vi.fn(),
    combine: vi.fn(),
  },
  measure: vi.fn(),
  parameters: vi.fn(),
  saveVersion: vi.fn(),
  view: vi.fn(),
  toggleProjection: vi.fn(),
  shortcutSheet: vi.fn(),
  ...extra,
});

describe("partCommands", () => {
  it("gates each verb as the band does and prints the registry's letter", () => {
    const byId = new Map(partCommands(input()).map((c) => [c.id, c]));
    expect(byId.get("extrude")?.unavailable).toBeNull();
    expect(byId.get("extrude")?.keys).toBe(
      partVerbKey("extrude")?.toUpperCase(),
    );
    expect(byId.get("draft")?.unavailable).toBe("needs a body");
    expect(byId.get("combine")?.unavailable).toBe("needs two bodies");
    // A verb the page did not hand an opener for is not offered.
    expect(byId.has("hole")).toBe(false);
  });

  it("runs views, and opens the key card", () => {
    const view = vi.fn();
    const shortcutSheet = vi.fn();
    const all = partCommands(input({ view, shortcutSheet }));
    all.find((c) => c.id === "view-top")?.run();
    expect(view).toHaveBeenCalledWith("top");
    all.find((c) => c.id === "shortcuts")?.run();
    expect(shortcutSheet).toHaveBeenCalledOnce();
  });
});
