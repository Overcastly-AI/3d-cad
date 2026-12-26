// @vitest-environment jsdom
/** A flat-pattern drawing that broke off is gone on with, unless it cannot be. */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  createDrawing,
  createSheet,
  createView,
  type DrawingTreeResponse,
  fetchDrawing,
} from "../../api/drawings";
import { asRefusal } from "../../api/envelope";
import { useFlatPatternExport } from "./useFlatPatternExport";

vi.mock("../../api/drawings");

interface Stored {
  version: number;
  sheets: { id: string; name: string }[];
}
let drawings: Map<string, Stored>;
let ids: number;

const gone = () =>
  asRefusal(
    { error: { code: "not_found", message: "Drawing not found." } },
    new Error("Drawing not found."),
  );
const find = (id: string) => {
  const drawing = drawings.get(id);
  if (drawing === undefined) throw gone();
  return drawing;
};
/** The next view never gets through. */
const breakOff = () =>
  vi
    .mocked(createView)
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"));

beforeEach(() => {
  vi.resetAllMocks();
  drawings = new Map();
  ids = 0;
  vi.mocked(createDrawing).mockImplementation(async () => {
    const id = `d${(ids += 1)}`;
    drawings.set(id, { version: 1, sheets: [] });
    return { id, doc_version: 1 } as never;
  });
  vi.mocked(createSheet).mockImplementation(async (id, sheet) => {
    const drawing = find(id);
    const made = { id: `s${(ids += 1)}`, name: sheet.name ?? "" };
    drawing.sheets.push(made);
    drawing.version += 1;
    return { sheet: made, doc_version: drawing.version } as never;
  });
  vi.mocked(createView).mockImplementation(async (id, _sheet, view) => {
    const drawing = find(id);
    if (view.expected_version !== drawing.version) {
      const stale = new Error("stale");
      stale.name = "StaleDrawingVersionError";
      throw stale;
    }
    drawing.version += 1;
    return { view: { id: "v" }, doc_version: drawing.version } as never;
  });
  vi.mocked(fetchDrawing).mockImplementation(async (id) => {
    const { version, sheets } = find(id);
    return {
      doc_version: version,
      sheets: sheets.map((sheet) => ({ sheet, views: [] })),
    } as unknown as DrawingTreeResponse;
  });
});
afterEach(cleanup);

function open() {
  const navigate = vi.fn();
  const setFlatPatternError = vi.fn();
  const params = {
    partId: "part",
    navigate,
    part: { data: { name: "Bracket" } },
    flatPatternBusy: false,
    setFlatPatternBusy: vi.fn(),
    setFlatPatternError,
    flatDxfBusy: false,
    setFlatDxfBusy: vi.fn(),
  } as unknown as Parameters<typeof useFlatPatternExport>[0];
  const { result } = renderHook(() => useFlatPatternExport(params));
  return {
    press: () =>
      act(async () => {
        result.current.openFlatPattern();
        await new Promise((done) => setTimeout(done, 0));
      }),
    opened: () =>
      navigate.mock.calls.map(
        ([to]) => (to as { params: { drawingId: string } }).params.drawingId,
      ),
    said: () => setFlatPatternError.mock.lastCall?.[0] as string | null,
  };
}

it("goes on with the same drawing after a lost connection", async () => {
  const { press, opened } = open();
  breakOff();
  await press();
  expect(opened()).toEqual([]);
  await press();
  expect(opened()).toEqual(["d1"]);
  expect(createDrawing).toHaveBeenCalledOnce();
  expect(createSheet).toHaveBeenCalledOnce();
});

it("starts afresh after another window deleted the drawing", async () => {
  const { press, opened, said } = open();
  breakOff();
  await press();
  drawings.clear();
  await press();
  expect(said()).toBe("Drawing not found.");
  await press();
  expect(createDrawing).toHaveBeenCalledTimes(2);
  expect(opened()).toHaveLength(1);
  expect(opened()).not.toContain("d1");
});

it("starts afresh after another window undid its sheet", async () => {
  const { press, opened, said } = open();
  breakOff();
  await press();
  drawings.set("d1", { version: 3, sheets: [] });
  await press();
  expect(said()).toContain("changed in another window");
  await press();
  expect(createDrawing).toHaveBeenCalledTimes(2);
  expect(opened()).toHaveLength(1);
});
