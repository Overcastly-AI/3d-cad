/** A layout is one gesture: whatever happens on the way, each sheet and view is
 * there once, and another window's layout is not added to. */
import { beforeEach, expect, it, vi } from "vitest";

import { type DrawingTreeResponse, fetchDrawing } from "../../api/drawings";
import { forgetInMemory } from "../../api/ownWrites";
import { newSheet, newView } from "../../drawing/newIn";
import { LayoutGesture } from "./layoutGesture";

vi.mock("../../api/drawings");

class StaleDrawingVersionError extends Error {
  override name = "StaleDrawingVersionError";
}

interface View {
  id: string;
  projection: string;
  ref_document_id: string;
}
let version: number;
let sheets: { id: string; name: string; views: View[] }[];
let sameSteps: boolean[];
let ids: number;
/** What becomes of the next writes. */
let fates: ("lost" | "cut" | "never")[];
let offline: boolean;

const tree = () =>
  ({
    doc_version: version,
    sheets: sheets.map(({ views, ...sheet }) => ({ sheet, views: [...views] })),
  }) as unknown as DrawingTreeResponse;

beforeEach(() => {
  forgetInMemory();
  version = 1;
  sheets = [];
  sameSteps = [];
  ids = 0;
  fates = [];
  offline = false;
  vi.mocked(fetchDrawing).mockImplementation(async () => {
    if (offline) throw new TypeError("Failed to fetch");
    return tree();
  });
});

async function write(
  step: { expected_version: number; sameStep: boolean },
  store: (id: string) => void,
) {
  const fate = fates.shift();
  offline = fate === "cut" || fate === "never";
  if (fate === "never") throw new TypeError("Failed to fetch");
  if (step.expected_version !== version)
    throw new StaleDrawingVersionError("stale");
  ids += 1;
  const id = `n${ids}`;
  store(id);
  version += 1;
  sameSteps.push(step.sameStep);
  if (fate !== undefined) throw new TypeError("Failed to fetch");
  return { id, doc_version: version };
}

const VIEWS = ["front", "top", "right"] as const;
async function layOut(gesture: LayoutGesture) {
  const on = await gesture.add("sheet", newSheet("Sheet 1"), (step) =>
    write(step, (id) => sheets.push({ id, name: "Sheet 1", views: [] })),
  );
  for (const projection of VIEWS) {
    await gesture.add(projection, newView(on, projection, "part"), (step) =>
      write(step, (id) =>
        sheets
          .find((sheet) => sheet.id === on)
          ?.views.push({ id, projection, ref_document_id: "part" }),
      ),
    );
  }
}
const begin = () => new LayoutGesture("standard", "d", tree());
const laidOut = () => sheets.map((s) => s.views.map((v) => v.projection));

it("is one undo step", async () => {
  await layOut(begin());
  expect(laidOut()).toEqual([[...VIEWS]]);
  expect(sameSteps).toEqual([false, true, true, true]);
});

it("puts each in once, whichever write breaks and however", async () => {
  for (const fate of ["lost", "cut", "never"] as const) {
    for (let at = 0; at < 4; at += 1) {
      forgetInMemory();
      version = 1;
      sheets = [];
      sameSteps = [];
      fates = [...Array<undefined>(at), fate] as typeof fates;
      const gesture = begin();
      const shown = version;
      await layOut(gesture).catch(() => undefined);
      offline = false;
      // Pressed again on the same screen, it goes on.
      expect(gesture.goesOn("standard", shown)).toBe(true);
      await layOut(gesture);
      expect(laidOut(), `${fate} at ${at}`).toEqual([[...VIEWS]]);
      expect(sameSteps, `${fate} at ${at}`).toEqual([false, true, true, true]);
    }
  }
});

it("goes on beside another edit, which stays an undo step of its own", async () => {
  const gesture = begin();
  version = 5;
  await layOut(gesture);
  expect(laidOut()).toEqual([[...VIEWS]]);
});

it("adds nothing to a layout made in another window", async () => {
  const gesture = begin();
  await layOut(begin());
  await expect(layOut(gesture)).rejects.toThrow("laid out in another window");
  expect(laidOut()).toEqual([[...VIEWS]]);
});

it("stops when another window takes back what it had put in", async () => {
  const gesture = begin();
  fates = [undefined, "never"] as unknown as typeof fates;
  await expect(layOut(gesture)).rejects.toThrow("Failed to fetch");
  offline = false;
  sheets = [];
  version += 1;
  await expect(layOut(gesture)).rejects.toThrow("while it was being laid out");
  expect(sheets).toEqual([]);
});
