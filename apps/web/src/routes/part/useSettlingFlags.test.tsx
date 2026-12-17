import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { settleFlags, useSettlingFlags } from "./useSettlingFlags";

describe("settleFlags (benchmark item 13: shortcuts right after a create)", () => {
  it("holds a verb that was available while the write settles", () => {
    expect(settleFlags({ hasBody: false }, { hasBody: true }, true)).toEqual({
      hasBody: true,
    });
  });

  it("returns to the live fact once nothing is in flight", () => {
    expect(settleFlags({ hasBody: false }, { hasBody: true }, false)).toEqual({
      hasBody: false,
    });
  });

  it("never invents a verb that was not available", () => {
    expect(settleFlags({ hasBody: false }, { hasBody: false }, true)).toEqual({
      hasBody: false,
    });
  });
});

describe("useSettlingFlags", () => {
  it("keeps Hole enabled through the evaluation that follows a create", () => {
    const { result, rerender } = renderHook(
      ({ body, settling }) => useSettlingFlags({ hasBody: body }, settling),
      { initialProps: { body: true, settling: false } },
    );
    const first = result.current;
    rerender({ body: false, settling: true });
    expect(result.current.hasBody).toBe(true);
    expect(result.current).toBe(first);
    rerender({ body: true, settling: false });
    expect(result.current.hasBody).toBe(true);
    rerender({ body: false, settling: false });
    expect(result.current.hasBody).toBe(false);
  });
});
