import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useCommandActionStore } from "../../features/commandActions";
import { useEditorEnter } from "./useEditorEnter";

function press(target: EventTarget, init: KeyboardEventInit = {}): boolean {
  return target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  );
}

afterEach(() => {
  useCommandActionStore.setState({ submitNonce: 0, okReady: false });
  document.body.innerHTML = "";
});

describe("useEditorEnter (benchmark item 13: Enter is OK after a viewport pick)", () => {
  it("commits the open editor from the body, where a canvas click leaves focus", () => {
    useCommandActionStore.setState({ okReady: true });
    renderHook(() => useEditorEnter(true));
    expect(press(document.body)).toBe(false);
    expect(useCommandActionStore.getState().submitNonce).toBe(1);
  });

  it("does not commit an invalid form, but still claims the key", () => {
    renderHook(() => useEditorEnter(true));
    expect(press(document.body)).toBe(false);
    expect(useCommandActionStore.getState().submitNonce).toBe(0);
  });

  it("stands down with no editor open, for a modified Enter, and in another field", () => {
    useCommandActionStore.setState({ okReady: true });
    const { rerender } = renderHook(({ on }) => useEditorEnter(on), {
      initialProps: { on: false },
    });
    press(document.body);
    rerender({ on: true });
    press(document.body, { ctrlKey: true });
    const field = document.createElement("input");
    document.body.append(field);
    press(field);
    expect(useCommandActionStore.getState().submitNonce).toBe(0);
  });

  it("leaves Enter on a focused button to that button", () => {
    useCommandActionStore.setState({ okReady: true });
    renderHook(() => useEditorEnter(true));
    const button = document.createElement("button");
    document.body.append(button);
    expect(press(button)).toBe(true);
    expect(useCommandActionStore.getState().submitNonce).toBe(0);
  });
});
