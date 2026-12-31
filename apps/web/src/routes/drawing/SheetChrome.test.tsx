import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { SheetResponse } from "../../api/drawings";
import { SheetTabs } from "./SheetChrome";

function renderTabs(unit: "mm" | "in", onUnit = vi.fn()) {
  render(
    <SheetTabs
      sheets={[]}
      activeIndex={0}
      onSelect={vi.fn()}
      onAdd={vi.fn()}
      adding={false}
      sheet={{ dimension_unit: unit } as SheetResponse}
      fit={null}
      drawnScale="1:1"
      onFlipConvention={vi.fn()}
      onFlipOrientation={vi.fn()}
      onUnit={onUnit}
      reheading={false}
    />,
  );
  return onUnit;
}

describe("the sheet bar's unit", () => {
  it("says the unit the sheet prints", () => {
    renderTabs("in");
    expect(screen.getByTestId("document-unit")).toHaveAccessibleName(
      "Units: in",
    );
  });

  it("offers both, and writes only a change", () => {
    const onUnit = renderTabs("mm");
    fireEvent.click(screen.getByTestId("document-unit"));
    fireEvent.click(screen.getByTestId("sheet-unit-choice-mm"));
    expect(onUnit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("document-unit"));
    fireEvent.click(screen.getByTestId("sheet-unit-choice-in"));
    expect(onUnit).toHaveBeenCalledExactlyOnceWith("in");
  });
});
