import { describe, expect, it } from "vitest";

import { componentUnder } from "./componentUnder";

const hit = (componentId: string, distance: number) => ({
  componentId,
  distance,
});

describe("componentUnder", () => {
  it("is null over nothing", () => {
    expect(componentUnder([], "a")).toBeNull();
  });

  it("takes the nearest, in whatever order the hits come", () => {
    expect(componentUnder([hit("b", 40), hit("a", 12)], null)).toBe("a");
  });

  it("gives a tie to the selected component", () => {
    const hits = [hit("a", 12), hit("b", 12.0004)];
    expect(componentUnder(hits, null)).toBe("a");
    expect(componentUnder(hits, "b")).toBe("b");
  });

  it("does not reach past a nearer body for the selected one", () => {
    expect(componentUnder([hit("a", 12), hit("b", 12.5)], "b")).toBe("a");
  });
});
