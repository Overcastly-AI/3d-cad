/** Deleting a section says how many dimensions go with it. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DimensionResponse, ViewResponse } from "../../api/drawings";
import { ViewsPanel } from "./SheetPanels";

const SECTION = "00000000-0000-4000-8000-000000000001";

function renderPanel(count: number) {
  const onDelete = vi.fn();
  const dimensions = Array.from({ length: count }, () => ({
    view_id: SECTION,
  })) as DimensionResponse[];
  render(
    <ViewsPanel
      projecting={false}
      busy={false}
      projections={["front", "section"]}
      viewKeys={["front", SECTION]}
      resultByProjection={new Map()}
      composedByProjection={new Map()}
      dimensions={[
        ...dimensions,
        { view_id: "another view" } as DimensionResponse,
      ]}
      onDeleteSection={onDelete}
    />,
  );
  fireEvent.click(screen.getByTestId("section-delete"));
  return onDelete;
}

describe("ViewsPanel section delete", () => {
  it("deletes a section without dimensions at once", () => {
    expect(renderPanel(0)).toHaveBeenCalledWith(SECTION);
  });

  it("asks first, with the number of dimensions", () => {
    const onDelete = renderPanel(2);
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId("section-delete-confirm").textContent).toContain(
      "and its 2 dimensions?",
    );
    fireEvent.click(screen.getByTestId("section-delete-ok"));
    expect(onDelete).toHaveBeenCalledWith(SECTION);
  });

  it("keeps the section on Cancel", () => {
    const onDelete = renderPanel(1);
    fireEvent.click(screen.getByText("Cancel"));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("section-delete-confirm")).toBeNull();
  });
});

describe("ViewsPanel scale and alignment", () => {
  it("sets a view's own scale, and breaks its alignment", () => {
    const onScale = vi.fn();
    const onAlign = vi.fn();
    const scale = { numerator: 1, denominator: 1 };
    const views = [
      { id: "f", projection: "front", scale, auto_place: true },
      { id: "t", projection: "top", scale, auto_place: true, aligned: true },
    ] as ViewResponse[];
    render(
      <ViewsPanel
        projecting={false}
        busy={false}
        projections={["front", "top"]}
        viewKeys={["front", "top"]}
        resultByProjection={new Map()}
        composedByProjection={new Map()}
        dimensions={[]}
        onDeleteSection={vi.fn()}
        views={views}
        onScaleView={onScale}
        onAlignView={onAlign}
      />,
    );
    fireEvent.change(screen.getByLabelText("Top scale"), {
      target: { value: "1:2" },
    });
    expect(onScale).toHaveBeenCalledWith("t", {
      numerator: 1,
      denominator: 2,
    });
    // The front view has nothing to line up with.
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onAlign).toHaveBeenCalledWith("t", false);
  });
});
