import { describe, expect, it } from "vitest";

import { editsOnClick } from "./editsOnClick";

const click = (detail: number, pointerType?: string) => ({
  detail,
  nativeEvent: { pointerType } as unknown as Event,
});

describe("editsOnClick", () => {
  it("a mouse click selects", () => {
    expect(editsOnClick(click(1, "mouse"))).toBe(false);
    expect(editsOnClick(click(1))).toBe(false);
  });
  it("the keyboard and a tap edit", () => {
    expect(editsOnClick(click(0))).toBe(true);
    expect(editsOnClick(click(1, "touch"))).toBe(true);
  });
});
