import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PickItem } from "../features/materialPick";
import { LookGrid } from "./LookGrid";

const ITEMS: PickItem<string>[] = [
  {
    key: "steel_1018",
    name: "Steel 1018",
    family: "Steel and iron",
    words: "Steel 1018 Steel and iron",
    look: "steel_machined",
    density: 7870,
  },
  {
    key: "white_oak",
    name: "White oak",
    family: "Wood",
    words: "White oak Wood",
    look: "wood_oak",
    density: 770,
  },
];

function open(over: { busy?: boolean; disabled?: boolean } = {}) {
  const calls = {
    onTry: vi.fn(),
    onPutBack: vi.fn(),
    onPick: vi.fn(),
    onEscape: vi.fn(),
  };
  render(
    <LookGrid
      kind="material"
      items={ITEMS}
      current={null}
      disabled={false}
      busy={false}
      empty="Reading the materials…"
      {...calls}
      {...over}
    />,
  );
  return calls;
}

describe("LookGrid", () => {
  beforeEach(() => localStorage.clear());

  it("tries a swatch rested on, not one crossed, and never picks it", () => {
    vi.useFakeTimers();
    try {
      const calls = open();
      const steel = screen.getByTestId("material-option-steel_1018");
      fireEvent.pointerEnter(steel);
      fireEvent.pointerLeave(steel);
      act(() => vi.advanceTimersByTime(500));
      expect(calls.onTry).not.toHaveBeenCalled();
      fireEvent.pointerEnter(steel);
      act(() => vi.advanceTimersByTime(500));
      expect(calls.onTry).toHaveBeenCalledWith(ITEMS[0]);
      fireEvent.pointerLeave(screen.getByTestId("picker-grid"));
      expect(calls.onPutBack).toHaveBeenCalled();
      expect(calls.onPick).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens at what is chosen, until the user moves in it", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const at = this.dataset.pick === "white_oak" ? 2000 : 0;
        return { top: at, height: at === 0 ? 400 : 100 } as DOMRect;
      });
    try {
      const grid = (items: PickItem<string>[]) => (
        <LookGrid
          kind="material"
          items={items}
          current="white_oak"
          disabled={false}
          busy={false}
          empty=""
          onTry={vi.fn()}
          onPutBack={vi.fn()}
          onPick={vi.fn()}
          onEscape={vi.fn()}
        />
      );
      const { rerender, container } = render(grid([]));
      rerender(grid(ITEMS));
      const view = container.querySelector(".overflow-y-auto") as HTMLElement;
      expect(view.scrollTop).toBe(1850);
      view.scrollTop = 10;
      fireEvent.wheel(screen.getByTestId("picker-grid"));
      rerender(grid([...ITEMS]));
      expect(view.scrollTop).toBe(10);
    } finally {
      rect.mockRestore();
    }
  });

  it("applies on a click, remembers it, and says its density", () => {
    const calls = open();
    const oak = screen.getByRole("button", { name: "White oak, 770 kg/m³" });
    fireEvent.click(oak);
    expect(calls.onPick).toHaveBeenCalledWith(ITEMS[1]);
    expect(screen.getByTestId("material-recent-white_oak")).toBeInTheDocument();
  });

  it("takes no click while a choice is being saved, and keeps its focus", () => {
    const calls = open({ busy: true });
    const oak = screen.getByTestId("material-option-white_oak");
    oak.focus();
    fireEvent.click(oak);
    expect(calls.onPick).not.toHaveBeenCalled();
    expect(oak).toHaveFocus();
  });

  it("clears the search on Escape before anything else", () => {
    const calls = open();
    const search = screen.getByTestId("picker-search");
    fireEvent.change(search, { target: { value: "zinc" } });
    expect(screen.getByRole("status")).toHaveTextContent("Nothing matches");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(calls.onEscape).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(calls.onEscape).toHaveBeenCalledOnce();
  });
});
