import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "./fixtures";

import { waitForSolved } from "./assemblyFlow";
import {
  assemblyViaApi,
  circles,
  commitPattern,
  copyPoses,
  near,
  openPatternDialog,
  patternCounts,
  rectangle,
  solidViaApi,
} from "./patternFlow";
import { SCREENSHOT_DIR, seedSession } from "./support";

/**
 * ASM-HOLE-PATTERN-SEED — a bolt seated in one hole of a four-hole bracket is
 * patterned by clicking ANOTHER hole, and then the hole under its own head.
 * Either way the three copies land in the three free holes, they are on screen
 * before OK. A bolt in no hole is an offset pattern: placed, with a warning in
 * the dialog, on its row and on the export strip. The STEP holds every copy,
 * and undo takes the pattern back out.
 */

test.use({ deviceScaleFactor: 2 });

const PLATE = 8;
const HOLES = [
  { x: 10, y: 10 },
  { x: 90, y: 10 },
  { x: 10, y: 50 },
  { x: 90, y: 50 },
];
/** The seed sits in the second hole; its head's underside is on the plate. */
const SEED = { x: 90, y: 10 };
const FREE = ["10,10,8", "10,50,8", "90,50,8"];

/** Where the preview draws the copies (kernel mm), as "x,y,z" rows. */
async function previewed(page: Page): Promise<string[]> {
  const stamp = await page
    .getByTestId("viewport")
    .getAttribute("data-placement-preview");
  return (stamp ?? "")
    .split(";")
    .filter((row) => row !== "")
    .map((row) => row.split(",").map(Number).join(","))
    .sort();
}

/** A real mouse click on the top rim of the bracket's hole at `centre`. */
async function clickHole(
  page: Page,
  bracket: string,
  centre: { x: number; y: number },
): Promise<void> {
  const nodes = page.locator(
    `[data-testid^="mate-axis-${bracket}-"][data-edge-curve="circle"]`,
  );
  await expect(nodes.first()).toBeAttached({ timeout: 20_000 });
  const mids = await nodes.evaluateAll((all) =>
    all.map((node) =>
      (node.getAttribute("data-edge-mid") ?? "").split(",").map(Number),
    ),
  );
  const index = mids.findIndex(
    ([x = NaN, y = NaN, z = NaN]) =>
      near(z, PLATE) && near(x, centre.x, 3.5) && near(y, centre.y, 3.5),
  );
  expect(index, "the hole's rim is on offer").toBeGreaterThanOrEqual(0);
  const box = await nodes.nth(index).boundingBox();
  if (box === null) throw new Error("the hole's rim is not on screen");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("the pattern starts from the hole the bolt is in, whichever hole is clicked", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { token } = await seedSession(page);
  const bracket = await solidViaApi(page, token, "Bracket", [
    {
      entities: [...rectangle(0, 0, 100, 60), ...circles(3, HOLES)],
      depth: PLATE,
    },
  ]);
  const bolt = await solidViaApi(page, token, "Bolt", [
    { entities: circles(6, [{ x: 0, y: 0 }]), depth: 4 },
    { entities: circles(3, [{ x: 0, y: 0 }]), depth: -14 },
  ]);
  const assembly = await assemblyViaApi(page, token, "Bolted bracket", [
    { ref: bracket, name: "Bracket <1>", at: [0, 0, 0], grounded: true },
    {
      ref: bolt,
      name: "Bolt <1>",
      at: [SEED.x, SEED.y, PLATE],
      grounded: false,
    },
    { ref: bolt, name: "Bolt <2>", at: [50, 30, PLATE], grounded: false },
  ]);
  const [bracketId = "", boltId = "", strayId = ""] = assembly.ids;
  await page.goto(`/assemblies/${assembly.id}`);
  await waitForSolved(page);

  // ——— the hole under the bolt's own head can be clicked ————————————————
  await openPatternDialog(page, boltId);
  await page.getByTestId("pattern-kind-hole").click();
  await page.getByTestId("pattern-pick-hole").click();
  await clickHole(page, bracketId, SEED);
  await expect(page.getByTestId("pattern-hole")).toContainText("Bracket <1>");
  await expect.poll(() => previewed(page), { timeout: 30_000 }).toEqual(FREE);

  // ——— another hole: the same three copies ——————————————————————————————
  await page.getByTestId("pattern-pick-hole").click();
  await clickHole(page, bracketId, { x: 10, y: 50 });
  await expect(page.getByTestId("pattern-preview")).toHaveText("3 copies", {
    timeout: 30_000,
  });
  expect(await previewed(page)).toEqual(FREE);
  await page.mouse.move(720, 860);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/asm-hole-pattern-seed/preview-other-hole-clicked.png`,
  });
  await commitPattern(page, 1);
  expect(await patternCounts(page)).toEqual({ hole: "4" });
  // Scene is Y-up: kernel (x, y, z) is drawn at (x, z, -y).
  const seats = (await copyPoses(page, boltId))
    .map(([x = NaN, y = NaN, z = NaN]) =>
      [x, -z, y].map((n) => Math.round(n * 1000) / 1000).join(","),
    )
    .sort();
  expect(seats).toEqual(FREE);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/asm-hole-pattern-seed/placed-other-hole-clicked.png`,
  });

  await expect(page.getByTestId("assembly-export-status")).toHaveText("Ready");

  // ——— a bolt in no hole: offset copies, with a warning ————————————————————
  await openPatternDialog(page, strayId);
  await page.getByTestId("pattern-kind-hole").click();
  await page.getByTestId("pattern-pick-hole").click();
  await clickHole(page, bracketId, { x: 90, y: 50 });
  const warning = "Bolt <2> is not in any of these holes";
  await expect(page.getByTestId("pattern-warning")).toContainText(warning, {
    timeout: 30_000,
  });
  // Bolt <2> is at (50, 30): (-40, -20) from the clicked hole, kept everywhere.
  expect(await previewed(page)).toEqual(["-30,-10,8", "-30,30,8", "50,-10,8"]);
  await commitPattern(page, 2);
  await expect(page.getByTestId("pattern-row-warning")).toContainText(warning);
  await expect(page.getByTestId("assembly-export-status")).toHaveText(
    "Check 1 pattern",
  );
  await expect(page.getByTestId("assembly-export-notice")).toContainText(
    warning,
  );
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/asm-hole-pattern-seed/offset-pattern-warning.png`,
  });

  // ——— STEP: the bracket and eight bolts ——————————————————————————————————
  const pending = page.waitForEvent("download");
  await page.getByTestId("assembly-export-band-step").click();
  const file = await pending;
  expect(file.suggestedFilename()).not.toContain("partial");
  const text = (await readFile(await file.path())).toString("utf-8");
  expect(text.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(/g)).toHaveLength(9);

  // ——— undo ——————————————————————————————————————————————————————————————
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("pattern-row")).toHaveCount(1, {
    timeout: 30_000,
  });
  await waitForSolved(page);
  await expect(page.getByTestId("assembly-export-status")).toHaveText("Ready");
  expect(await patternCounts(page)).toEqual({ hole: "4" });
});
