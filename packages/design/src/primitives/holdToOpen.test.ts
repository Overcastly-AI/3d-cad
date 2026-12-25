// @vitest-environment jsdom
/** A stalled page: the hold's timer and the finger's lift are both late. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHold, HOLD_MS } from "./holdToOpen";

const finger = {
  pointerId: 1,
  pointerType: "touch",
  clientX: 5,
  clientY: 5,
  target: null,
  isPrimary: true,
};

describe("a hold on a stalled page", () => {
  let stalled = 0;
  beforeEach(() => {
    stalled = 0;
    vi.useFakeTimers();
    const now = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => now() + stalled);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("is a tap when the lift was waiting behind the timer", () => {
    const onHold = vi.fn();
    const hold = createHold(onHold);
    hold.down(finger);
    stalled = 400;
    vi.advanceTimersByTime(HOLD_MS);
    hold.end(finger);
    vi.advanceTimersByTime(HOLD_MS);
    expect(onHold).not.toHaveBeenCalled();
  });

  it("still opens for a finger that is really down", () => {
    const onHold = vi.fn();
    createHold(onHold).down(finger);
    stalled = 400;
    vi.advanceTimersByTime(HOLD_MS + 100);
    expect(onHold).toHaveBeenCalledTimes(1);
  });
});
