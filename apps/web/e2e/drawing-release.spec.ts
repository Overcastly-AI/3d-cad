import { mkdir, readFile, writeFile } from "node:fs/promises";

import { expect, test } from "./fixtures";
import { clickExport, closeOutput } from "./header";
import {
  blockText,
  cell,
  createPlate,
  cutThrough,
  dim,
  labels,
  openDimension,
  sideEdge,
} from "./drawingBench";
import { clickHoleRim, seedSession } from "./support";

/**
 * A drawing that can go to a machine shop (benchmark 2026-12b gaps 8 and 9): on one
 * sheet of a bracket plate a drafter sets a tolerance by clicking the dimension,
 * types in the title block where it stands, states a general tolerance, adds
 * revisions and cuts two sections. The exported files print the same.
 */

const SHOTS = "../../docs/screenshots/drawings-release";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

test("make a bracket drawing releasable on the sheet itself", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const account = await seedSession(page);
  const part = await createPlate(page, account.token);
  await page.goto("/drawings");
  await page.getByTestId("create-drawing-name").fill("Bracket plate");
  await page.getByTestId("create-drawing-submit").click();
  await page
    .getByTestId("drawing-row")
    .first()
    .getByTestId("drawing-open")
    .click();
  await page.getByTestId("drawing-part-select").selectOption(part.id);
  await page.getByTestId("drawing-size-select").selectOption("A3");
  await page.getByTestId("drawing-autolayout").click();
  await expect(page.getByTestId("drawing-sheet")).toBeVisible({
    timeout: 30_000,
  });

  // 1) Overall width, then +0.10/-0.05 by clicking the value itself.
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await openDimension(page, "100");
  await page.getByTestId("dimension-tolerance-type").selectOption("deviation");
  // Nothing is filled in for the drafter, so OK asks for the values.
  await page.getByTestId("dimension-properties-ok").click();
  await expect(page.getByTestId("dimension-properties")).toContainText(
    "Type a number.",
  );
  await page.getByTestId("dimension-upper").fill("0.1");
  await page.getByTestId("dimension-lower").fill("-0.05");
  await page.getByTestId("dimension-properties-ok").click();
  await expect(dim(page, "100 +0.10/-0.05")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(
    page.getByTestId("dimension-row-value").filter({ hasText: "+0.10/-0.05" }),
  ).toHaveCount(1);

  // 2) A fit on the holes, reached from the side list.
  await clickHoleRim(
    page
      .locator(
        '[data-testid="drawing-pick-edge"][data-view="top"][data-primitive="circle"]',
      )
      .first(),
  );
  await page.getByTestId("dimension-type-hole_callout").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "4X Ø9 THRU")).toHaveCount(1, { timeout: 30_000 });
  await page
    .getByTestId("dimension-row")
    .filter({ hasText: "4X Ø9 THRU" })
    .getByTestId("dimension-edit")
    .click();
  await page.getByTestId("dimension-tolerance-type").selectOption("fit");
  await page.getByTestId("dimension-fit").selectOption("H7");
  await page.getByTestId("dimension-properties-ok").click();
  await expect(dim(page, "4X Ø9 H7 THRU")).toHaveCount(1, { timeout: 30_000 });

  // 3) Two sections, lettered in order.
  await cutThrough(page, "lower");
  await expect
    .poll(() => labels(page), { timeout: 30_000 })
    .toEqual(["SECTION A-A"]);
  await cutThrough(page, "upper");
  await expect
    .poll(() => labels(page), { timeout: 30_000 })
    .toEqual(["SECTION A-A", "SECTION B-B"]);

  // 4) The title block, typed where it stands. Tab goes to the next cell.
  await cell(page, "short_title_block").click();
  const editor = page.getByTestId("sheet-cell-editor");
  await expect(editor).toHaveAttribute("aria-label", "Title", {
    timeout: 30_000,
  });
  await editor.fill("Bracket plate");
  await editor.press("Enter");
  await expect(editor).toHaveCount(0);
  const long = "Drill jig bracket plate, four mounting holes, left hand";
  for (const [key, text] of [
    ["part_number", "LB-1042"],
    ["description", long],
    ["company", "Loft Machine Works"],
    ["material", "EN AW-6082 T6"],
    ["finish", "Anodise clear 10 um"],
    ["revision", "B"],
    ["author", "R. Meyer"],
    ["date", "2026-12-20"],
    ["checked_by", "J. Okafor"],
    ["checked_date", "2026-12-21"],
    ["approved_by", "L. Santos"],
    ["approved_date", "2026-12-22"],
  ] as const) {
    await cell(page, key).click();
    await expect(editor).toBeVisible();
    await editor.fill(text);
    await editor.press("Enter");
    await expect(editor).toHaveCount(0);
  }
  await expect
    .poll(async () => (await blockText(page)).join(" "), { timeout: 30_000 })
    .toContain("2026-12-22");
  const printed = (await blockText(page)).join(" ");
  for (const text of ["LB-1042", "EN AW-6082 T6", "J. Okafor", long]) {
    expect(printed).toContain(text);
  }

  // Tab saves this cell and opens the next one.
  await cell(page, "part_number").click();
  await editor.fill("LB-1043");
  await editor.press("Tab");
  await expect(editor).not.toHaveAttribute("aria-label", "Part number");
  await editor.press("Escape");
  await expect
    .poll(async () => (await blockText(page)).join(" "), { timeout: 30_000 })
    .toContain("LB-1043");

  // 5) The general tolerance the drafter chooses; none until then.
  expect((await blockText(page)).join(" ")).not.toContain("ISO 2768");
  await cell(page, "general_tolerance").click();
  await expect(page.getByTestId("general-tolerance-type")).toBeFocused();
  await page.getByTestId("general-tolerance-type").selectOption("iso2768");
  await page.getByTestId("general-tolerance-linear").selectOption("m");
  await page.getByTestId("general-tolerance-geometric").selectOption("K");
  await page.getByTestId("general-tolerance-apply").click();
  await expect
    .poll(async () => (await blockText(page)).join(" "), { timeout: 30_000 })
    .toContain("ISO 2768-mK");

  // 6) Two revisions: the letter is offered, the row is editable on the sheet.
  for (const text of ["First issue", "Width tolerance added"]) {
    await page.getByTestId("revision-by").fill("RM");
    await page.getByTestId("revision-description").fill(text);
    await page.getByTestId("revision-add").click();
    await expect(
      page.getByTestId("revision-row").filter({ hasText: text }),
    ).toHaveCount(1, { timeout: 30_000 });
  }
  await expect(cell(page, "revision:1:date")).toHaveCount(1, {
    timeout: 30_000,
  });
  for (const row of [0, 1]) {
    await cell(page, `revision:${row}:date`).click();
    await editor.fill(`2026-12-2${row}`);
    await editor.press("Enter");
  }
  const table = page.getByTestId("drawing-revision-table");
  await expect(table).toContainText("2026-12-21", { timeout: 30_000 });
  await expect(table).toContainText("Width tolerance added");

  await page.mouse.move(20, 980);
  // Both sections found clear paper.
  await expect(page.getByTestId("sheet-issue-strip")).toHaveCount(0);
  // The fixture gates `page.screenshot`, not a locator's, so gate both here.
  if (process.env.UPDATE_SCREENSHOTS) {
    await mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/releasable-sheet-app.png` });
    await page
      .getByTestId("drawing-sheet")
      .screenshot({ path: `${SHOTS}/releasable-sheet.png` });
  }

  // 7) The browser's own SVG and the server's say the same, and carry no
  //    click targets.
  const auth = { Authorization: `Bearer ${account.token}` };
  const drawingId = page.url().split("/").pop() ?? "";
  const server = await page.request.post(
    `/api/v1/drawings/${drawingId}/export?format=svg`,
    { headers: auth },
  );
  expect(server.ok()).toBe(true);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    clickExport(page, "svg"),
  ]);
  await closeOutput(page);
  const own = await readFile((await download.path())!, "utf8");
  expect(own).not.toContain("data-cell");
  for (const svg of [own, await server.text()]) {
    for (const text of ["+0.10", "-0.05", "LB-1043", "ISO 2768-mK", "B-B"]) {
      expect(svg).toContain(text);
    }
  }
  for (const format of ["pdf", "dxf"]) {
    const file = await page.request.post(
      `/api/v1/drawings/${drawingId}/export?format=${format}`,
      { headers: auth },
    );
    expect(file.ok()).toBe(true);
    await writeFile(
      test.info().outputPath(`sheet.${format}`),
      await file.body(),
    );
  }

  // 8) Inch: the size converts, the tolerance the drafter typed in mm with it.
  await page.getByTestId("sheet-unit-in").click();
  await expect(dim(page, "100 +0.10/-0.05")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(
    page.locator(
      '[data-testid="drawing-dimension"][data-dimension-value^="3.93"]',
    ),
  ).toHaveCount(1);
  await page.getByTestId("sheet-unit-mm").click();
  await expect(dim(page, "100 +0.10/-0.05")).toHaveCount(1, {
    timeout: 30_000,
  });

  // 9) Delete A-A: B-B keeps its letter, and the freed one is used next.
  await page
    .getByTestId("drawing-view-row")
    .filter({ hasText: "A-A" })
    .getByTestId("section-delete")
    .click();
  await expect
    .poll(() => labels(page), { timeout: 30_000 })
    .toEqual(["SECTION B-B"]);
});
