// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type BodyHit, bodyProbe } from "./bodyProbe";
import { useBodyClick } from "./useBodyClick";

const clicked = vi.fn<(hit: BodyHit | null) => void>();

function Scene({ armed = true }: { armed?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useBodyClick(ref, armed ? clicked : undefined);
  return (
    <div ref={ref}>
      <canvas data-testid="canvas" />
      <button data-testid="chip">chip</button>
      <div data-viewport-chrome="cube">
        <canvas data-testid="cube" />
      </div>
    </div>
  );
}

// jsdom has no PointerEvent, so testing-library drops the button and the place.
class TestPointerEvent extends MouseEvent {
  readonly isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.isPrimary = init.isPrimary ?? true;
  }
}

beforeEach(() => {
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  clicked.mockClear();
  bodyProbe.current = (x) => (x < 100 ? { face: 4, bodyFace: 4 } : null);
});
afterEach(() => {
  cleanup();
  bodyProbe.current = null;
  vi.unstubAllGlobals();
});

/** Press, move through *path*, and let go at its end. */
function gesture(testId: string, path: number[], button = 0) {
  const at = screen.getByTestId(testId);
  const [from = 0, ...rest] = path;
  fireEvent.pointerDown(at, { clientX: from, button });
  for (const x of rest) fireEvent.pointerMove(at, { clientX: x });
  fireEvent.click(at, { clientX: path.at(-1) });
}

describe("a click in the 3D view", () => {
  it("is on the face there, or beside the body", () => {
    render(<Scene />);
    gesture("canvas", [10]);
    expect(clicked).toHaveBeenLastCalledWith({ face: 4, bodyFace: 4 });
    gesture("canvas", [200]);
    expect(clicked).toHaveBeenLastCalledWith(null);
  });

  it("may tremble, but an orbit is not one, even one that comes back", () => {
    render(<Scene />);
    gesture("canvas", [10, 16]);
    expect(clicked).toHaveBeenCalledTimes(1);
    gesture("canvas", [10, 90]);
    gesture("canvas", [10, 90, 11]);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("is not one on a control over the scene, or with a second finger down", () => {
    render(<Scene />);
    gesture("chip", [10]);
    gesture("cube", [10]);
    const canvas = screen.getByTestId("canvas");
    fireEvent.pointerDown(canvas, { clientX: 10 });
    fireEvent.pointerDown(canvas, { clientX: 60, isPrimary: false } as never);
    fireEvent.click(canvas, { clientX: 10 });
    expect(clicked).not.toHaveBeenCalled();
  });

  it("only closes a menu that is open", () => {
    render(<Scene />);
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    const canvas = screen.getByTestId("canvas");
    fireEvent.pointerDown(canvas, { clientX: 10 });
    menu.remove();
    fireEvent.click(canvas, { clientX: 10 });
    expect(clicked).not.toHaveBeenCalled();
    gesture("canvas", [10]);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("is someone else's while a command has the body", () => {
    render(<Scene armed={false} />);
    gesture("canvas", [10]);
    expect(clicked).not.toHaveBeenCalled();
  });
});
