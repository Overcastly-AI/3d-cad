import { expect, it } from "vitest";

import { faded } from "./InContextLayer";

it("fades a component's own color toward white, and keeps its hue", () => {
  const channels = (hex: string) =>
    [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [r = 0, g = 0, b = 0] = channels(faded("#3b7dd8"));
  expect(r).toBeGreaterThan(0x3b);
  expect(b).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(r);
  expect(faded("#ffffff")).toBe("#ffffff");
});
