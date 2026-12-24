/** A cell's field stays as it is while the sheet under it is drawn again. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SheetCellEditor } from "./SheetCellEditor";

const sheet = (value: string) =>
  ({ blocks: [{ cells: [{ key: "title", value, derived: false }] }] }) as never;

function setup(kept?: string) {
  const onCommit = vi.fn();
  const svgRef = { current: null as SVGSVGElement | null };
  const at = (value: string) => (
    <div>
      <svg ref={svgRef}>
        <rect data-cell="title" />
      </svg>
      <SheetCellEditor
        svgRef={svgRef}
        composed={sheet(value)}
        cellKey="title"
        kept={kept}
        onCommit={onCommit}
        onMove={vi.fn()}
        onClose={vi.fn()}
      />
    </div>
  );
  const { rerender } = render(at("one"));
  const field = screen.getByTestId<HTMLTextAreaElement>("sheet-cell-editor");
  return { field, onCommit, swap: (value: string) => rerender(at(value)) };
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
    expect(onCommit).toHaveBeenCalledWith("title", "typed");
  });

  it("opens on newer text than the sheet prints, and saves only a change", () => {
    const { field, onCommit, swap } = setup("newer");
    expect(field).toHaveValue("newer");
    swap("newer");
    fireEvent.blur(field);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
