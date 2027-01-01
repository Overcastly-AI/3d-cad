// @vitest-environment jsdom
/**
 * A busy page: the hold's timer and the release are both late, and the timer
 * runs first. The events' own times say which it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHold, HOLD_MS } from "./holdToOpen";

const MOUSE_MS = 450;
const mouse = {
  ms: MOUSE_MS,
  slopPx: 5,
  takes: (event: { pointerType: string }) => event.pointerType !== "touch",
};

const at = (
  timeStamp: number,
  type = "pointerdown",
  pointerType = "touch",
) => ({
  pointerId: 1,
  pointerType,
  type,
  timeStamp,
  clientX: 5,
  clientY: 5,
  target: null,
  isPrimary: true,
});

describe.each([
  ["a finger", "touch", HOLD_MS, undefined],
  ["the mouse", "mouse", MOUSE_MS, mouse],
])("a hold with %s on a busy page", (_, pointerType, ms, options) => {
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
  const start = () => {
    const onHold = vi.fn();
    return { onHold, hold: createHold(onHold, options) };
  };
  /** The page does nothing for `busy` ms; then the overdue timer runs first. */
  const block = (busy: number) => {
    stalled += busy;
    vi.advanceTimersToNextTimer();
  };
  // The press happens now, and a release so long after it.
  let pressed = 0;
  const down = () => {
    pressed = performance.now();
    return at(pressed, "pointerdown", pointerType);
  };
  const up = (after: number, type = "pointerup") =>
    at(pressed + after, type, pointerType);

  it.each([300, 460, 3000])("is a click when it was quick (%i ms)", (busy) => {
    const { onHold, hold } = start();
    hold.down(down());
    block(busy);
    hold.end(up(90));
    vi.advanceTimersByTime(ms * 2);
    expect(onHold).not.toHaveBeenCalled();
  });

  it("opens while the button is still down", () => {
    const { onHold, hold } = start();
    hold.down(down());
    block(3000);
    expect(onHold).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onHold).toHaveBeenCalledOnce();
    hold.end(up(3200));
    expect(onHold).toHaveBeenCalledOnce();
  });

  it("opens on the release when it was held but the page never said so", () => {
    const { onHold, hold } = start();
    const clicked = vi.fn();
    document.body.addEventListener("click", clicked);
    hold.down(down());
    block(3000);
    hold.end(up(ms));
    expect(onHold).toHaveBeenCalledOnce();
    document.body.click();
    expect(clicked).not.toHaveBeenCalled();
    document.body.removeEventListener("click", clicked);
    vi.advanceTimersByTime(ms * 2);
    expect(onHold).toHaveBeenCalledOnce();
  });

  it("counts from when a late page took the press", () => {
    const { onHold, hold } = start();
    const press = down();
    stalled += 400;
    hold.down(press);
    hold.end(up(400 + 120));
    expect(onHold).not.toHaveBeenCalled();
  });

  it("does not open for a press the browser took away", () => {
    const { onHold, hold } = start();
    hold.down(down());
    block(3000);
    hold.end(up(2000, "pointercancel"));
    vi.advanceTimersByTime(ms * 2);
    expect(onHold).not.toHaveBeenCalled();
  });
});
