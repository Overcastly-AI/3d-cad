import { describe, expect, it, vi } from "vitest";

import { trackBoxDrag, useBoxSelectStore } from "./boxSelect";

describe("box drag — which pointer, and how it ends", () => {
  const send = (type: string, x: number, pointerId = 1) =>
    window.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: x, clientY: x }), {
        pointerId,
      }),
    );
  const start = () => {
    const done = vi.fn();
    trackBoxDrag({ clientX: 0, clientY: 0, pointerId: 1 }, done);
    return done;
  };

  it("follows only the pointer that pressed", () => {
    const done = start();
    send("pointermove", 50, 2);
    expect(useBoxSelectStore.getState().drag).toBeNull();
    send("pointermove", 40);
    send("pointerup", 90, 2);
    expect(done).not.toHaveBeenCalled();
    send("pointerup", 40);
    expect(done).toHaveBeenCalledWith(
      { x0: 0, y0: 0, x1: 40, y1: 40 },
      "window",
    );
    expect(useBoxSelectStore.getState().drag).toBeNull();
  });

  it("a pointercancel takes nothing and stops following", () => {
    const done = start();
    send("pointermove", 40);
    send("pointercancel", 40);
    expect(useBoxSelectStore.getState().drag).toBeNull();
    send("pointermove", 60);
    send("pointerup", 60);
    expect(useBoxSelectStore.getState().drag).toBeNull();
    expect(done).not.toHaveBeenCalled();
  });

  it("Escape's cancel takes nothing, and the release's click is swallowed", () => {
    const done = start();
    const clicked = vi.fn();
    window.addEventListener("click", clicked);
    send("pointermove", 40);
    useBoxSelectStore.getState().cancel?.();
    send("pointermove", 60);
    expect(useBoxSelectStore.getState().drag).toBeNull();
    send("pointerup", 60);
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    window.removeEventListener("click", clicked);
    expect(done).not.toHaveBeenCalled();
    expect(clicked).not.toHaveBeenCalled();
  });
});
