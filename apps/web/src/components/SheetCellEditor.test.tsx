/** A cell's field stays as it is while the sheet under it is drawn again. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SheetCellEditor } from "./SheetCellEditor";

const sheet = (value: string) =>
  ({ blocks: [{ cells: [{ key: "title", value, derived: false }] }] }) as never;

function setup(kept?: string) {
  const onCommit = vi.fn();
  const svgRef = { current: null as SVGSVGElement | null };
  const at = (value: string | null, gone = false) => (
    <div>
      <svg ref={svgRef}>
        {value === null ? null : <rect data-cell="title" />}
      </svg>
      <SheetCellEditor
        svgRef={svgRef}
        composed={value === null ? ({ blocks: [] } as never) : sheet(value)}
        cellKey="title"
        gone={gone}
        kept={kept}
        onCommit={onCommit}
        onMove={vi.fn()}
        onClose={vi.fn()}
      />
    </div>
  );
  const { rerender, unmount } = render(at("one"));
  const field = screen.getByTestId<HTMLTextAreaElement>("sheet-cell-editor");
  return {
    field,
    onCommit,
    unmount,
    swap: (value: string | null, gone?: boolean) => rerender(at(value, gone)),
  };
}

describe("SheetCellEditor", () => {
  it("keeps its text and focus when a new sheet is swapped in", () => {
    const { field, onCommit, swap } = setup();
    fireEvent.change(field, { target: { value: "typed" } });
    swap("two");
    expect(screen.getByTestId("sheet-cell-editor")).toBe(field);
    expect(field).toHaveFocus();
    expect(field).toHaveValue("typed");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith("typed");
  });

  it("opens on newer text than the sheet prints, and saves only a change", () => {
    const { field, onCommit, swap } = setup("newer");
    expect(field).toHaveValue("newer");
    swap("newer");
    fireEvent.blur(field);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it.each([true, false])("outlasts its cell (row gone: %s)", (gone) => {
    const { field, onCommit, swap } = setup();
    fireEvent.change(field, { target: { value: "typed" } });
    swap(null, gone);
    expect(field).toHaveFocus();
    expect(field).toHaveValue("typed");
    expect(screen.queryAllByText(/no longer in the table/)).toHaveLength(
      gone ? 1 : 0,
    );
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith("typed");
  });

  it("saves what was typed when the sheet is taken off the screen", () => {
    const { field, onCommit, unmount } = setup();
    fireEvent.change(field, { target: { value: "typed" } });
    unmount();
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("typed");
  });
});
