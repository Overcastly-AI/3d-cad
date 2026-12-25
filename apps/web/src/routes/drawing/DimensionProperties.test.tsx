import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { DimensionResponse } from "../../api/drawings";
import { DimensionProperties } from "./DimensionProperties";

const dimension = (prefix: string, offset = 12) =>
  ({
    id: "d",
    view_id: "v",
    dimension: {
      type: "linear",
      measurement: { mode: "edge_length" },
      placement: { offset_mm: offset, text_pos: null },
      precision: "auto",
      prefix,
    },
  }) as unknown as DimensionResponse;

it("does not save over text another window changed until OK is pressed again", () => {
  const onSave = vi.fn();
  const panel = (stored: DimensionResponse) => (
    <DimensionProperties
      dimension={stored}
      printed={undefined}
      sheetUnit="mm"
      busy={false}
      onSave={onSave}
      onMove={() => undefined}
      onClose={() => undefined}
    />
  );
  const { rerender } = render(panel(dimension("2X")));
  fireEvent.change(screen.getByTestId("dimension-suffix"), {
    target: { value: "TYP" },
  });
  // The dimension's own place on the sheet is not in this form.
  rerender(panel(dimension("4X", 30)));
  fireEvent.click(screen.getByTestId("dimension-properties-ok"));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "changed after you opened it",
  );
  fireEvent.click(screen.getByTestId("dimension-properties-ok"));
  expect(onSave).toHaveBeenCalledTimes(1);
});
