import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import type { DimensionParams, DimensionResponse } from "../../api/drawings";
import { ChangedElsewhereError } from "../../lib/saveOver";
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

it("does not save over text another window changed until OK is pressed again", async () => {
  // The dimension's own place on the sheet is not in this form.
  const theirs = dimension("4X", 30).dimension;
  const saved: DimensionParams[] = [];
  render(
    <DimensionProperties
      dimension={dimension("2X")}
      printed={undefined}
      sheetUnit="mm"
      busy={false}
      onSave={async (basis, edit, changed) => {
        if (changed(basis.opened as DimensionParams, theirs)) {
          throw new ChangedElsewhereError("This dimension", theirs);
        }
        saved.push(edit(theirs));
      }}
      onMove={() => undefined}
      onClose={() => undefined}
    />,
  );
  fireEvent.change(screen.getByTestId("dimension-suffix"), {
    target: { value: "TYP" },
  });
  fireEvent.click(screen.getByTestId("dimension-properties-ok"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "changed after you opened it",
  );
  expect(saved).toEqual([]);
  fireEvent.click(screen.getByTestId("dimension-properties-ok"));
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({
    prefix: "2X",
    suffix: "TYP",
    placement: { offset_mm: 30 },
  });
  expect(screen.queryByRole("alert")).toBeNull();
});
