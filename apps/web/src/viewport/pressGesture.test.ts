// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { wasDrag } from "./pressGesture";

/** jsdom has no PointerEvent; the watcher reads only these fields. */
function pointer(type: string, clientX: number, init: PointerEventInit = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX,
    buttons: 1,
    ...init,
  });
  Object.defineProperty(event, "isPrimary", { value: init.isPrimary ?? true });
  document.body.dispatchEvent(event);
}

/** Press at the first x, hold through the rest, let go at the last. */
function press(path: number[]) {
  const [from = 0, ...rest] = path;
  pointer("pointerdown", from);
  for (const x of rest) pointer("pointermove", x);
  pointer("pointerup", path.at(-1) ?? from, { buttons: 0 });
}

const clickNow = () => new MouseEvent("click");

afterEach(() => {
  document.body.replaceChildren();
});

describe("a drag is never a pick", () => {
  it("lets a click through, with a hand's tremble", () => {
    press([10]);
    expect(wasDrag(clickNow())).toBe(false);
    press([10, 16]);
    expect(wasDrag(clickNow())).toBe(false);
  });

  it("refuses an orbit, even one that comes back to where it began", () => {
    press([10, 90]);
    expect(wasDrag(clickNow())).toBe(true);
    press([10, 90, 10]);
    expect(wasDrag(clickNow())).toBe(true);
  });

  it("reads neither the hover after a click nor a second finger", () => {
    press([10]);
    pointer("pointermove", 200, { buttons: 0 });
    expect(wasDrag(clickNow())).toBe(false);
    pointer("pointerdown", 10);
    pointer("pointermove", 200, { isPrimary: false });
    expect(wasDrag(clickNow())).toBe(false);
  });

  it("keeps an orbit off the mark it ends on, but not Space on that mark", () => {
    const mark = document.createElement("button");
    mark.dataset["pickShape"] = "edge";
    const picked = vi.fn();
    mark.addEventListener("click", picked);
    document.body.append(mark);
    const click = (detail: number) =>
      mark.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));

    press([10, 90]);
    click(1);
    expect(picked).not.toHaveBeenCalled();
    click(0);
    expect(picked).toHaveBeenCalledTimes(1);
    press([10, 13]);
    click(1);
    expect(picked).toHaveBeenCalledTimes(2);
  });
});
