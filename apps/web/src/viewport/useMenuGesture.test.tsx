// @vitest-environment jsdom
import {
  configure,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type MenuRequest, useMenuGesture } from "./useMenuGesture";

// As the app runs: every effect starts twice.
configure({ reactStrictMode: true });

const opened = vi.fn<(request: MenuRequest) => void>();

function Scene() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={ref} data-testid="scene" {...useMenuGesture(ref, opened)}>
        <input data-testid="field" />
        <div data-viewport-chrome="panel">
          <button data-testid="row">row</button>
        </div>
      </div>
      <button data-testid="outside">outside</button>
    </>
  );
}

// jsdom has no PointerEvent, so testing-library drops the button and the place.
class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "mouse";
  }
}

beforeEach(() => {
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  opened.mockClear();
  render(<Scene />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const scene = () => screen.getByTestId("scene");
const right = (x: number, y = 0) => ({ button: 2, clientX: x, clientY: y });

describe("the right button", () => {
  it("opens on release when the browser asks on press", () => {
    fireEvent.pointerDown(scene(), right(10));
    fireEvent.contextMenu(scene(), right(10));
    expect(opened).not.toHaveBeenCalled();
    fireEvent.pointerUp(scene(), right(12));
    expect(opened).toHaveBeenCalledOnce();
    expect(opened.mock.calls[0]?.[0]).toMatchObject({ x: 10, from: "mouse" });
  });

  it("opens when the browser asks on release", () => {
    fireEvent.pointerDown(scene(), right(10));
    fireEvent.pointerUp(scene(), right(10));
    fireEvent.contextMenu(scene(), right(10));
    expect(opened).toHaveBeenCalledOnce();
  });

  it("never opens from a drag, even one that comes back", () => {
    for (const askOnPress of [true, false]) {
      fireEvent.pointerDown(scene(), right(10));
      if (askOnPress) fireEvent.contextMenu(scene(), right(10));
      fireEvent.pointerMove(scene(), right(90));
      fireEvent.pointerMove(scene(), right(10));
      fireEvent.pointerUp(scene(), right(10));
      if (!askOnPress) fireEvent.contextMenu(scene(), right(10));
    }
    expect(opened).not.toHaveBeenCalled();
  });

  it("leaves a text field and a panel to themselves", () => {
    // The field keeps the browser's menu (paste, spelling).
    expect(fireEvent.contextMenu(screen.getByTestId("field"))).toBe(true);
    fireEvent.contextMenu(screen.getByTestId("row"));
    expect(opened).not.toHaveBeenCalled();
  });
});

describe("the keyboard", () => {
  it("opens on Shift+F10 and on the menu key", () => {
    fireEvent.keyDown(document.body, { key: "F10", shiftKey: true });
    fireEvent.keyDown(document.body, { key: "ContextMenu" });
    fireEvent.keyDown(document.body, { key: "F10" });
    expect(opened).toHaveBeenCalledTimes(2);
    expect(opened.mock.calls[0]?.[0].from).toBe("keyboard");
  });

  it("leaves the key to a focused row, and to anything outside", () => {
    for (const id of ["row", "outside"]) {
      const element = screen.getByTestId(id);
      element.focus();
      fireEvent.keyDown(element, { key: "F10", shiftKey: true });
    }
    expect(opened).not.toHaveBeenCalled();
  });
});

describe("a finger", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const touch = { pointerType: "touch", clientX: 30, clientY: 40 };

  it("held still opens the menu, once", () => {
    fireEvent.pointerDown(scene(), touch);
    vi.advanceTimersByTime(500);
    fireEvent.contextMenu(scene(), { clientX: 30, clientY: 40 });
    expect(opened).toHaveBeenCalledOnce();
    expect(opened.mock.calls[0]?.[0]).toMatchObject({ y: 40, from: "touch" });
  });

  it("dragging does not", () => {
    fireEvent.pointerDown(scene(), touch);
    fireEvent.pointerMove(scene(), { ...touch, clientX: 80 });
    vi.advanceTimersByTime(600);
    expect(opened).not.toHaveBeenCalled();
  });
});
