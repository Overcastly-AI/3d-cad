/**
 * One thing on the right at a time: the Output drawer or a tool, never one
 * over the other. A tool that opened behind the drawer took keys unseen and
 * stored a hole nobody had read (a 6 mm one, with 8 typed).
 */
import { expect, test, type Page } from "./fixtures";
import { waitForSolved } from "./assemblyFlow";
import { layOutPlate, sideEdge } from "./drawingBench";
import { clickExport, openOutput, outputButton } from "./header";
import { seedCube } from "./partSeed";
import { assemblyViaApi } from "./patternFlow";
import { createPartViaApi, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 180_000 });

async function openCube(page: Page) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Drilled cube");
  await seedCube(page, token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("prop-volume")).toContainText("8,000", {
    timeout: 45_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved");
  return { token, partId: part.id };
}

async function clickTopFace(page: Page): Promise<void> {
  const faces = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(faces).toHaveCount(6, { timeout: 30_000 });
  for (const face of await faces.all()) {
    const label = (await face.getAttribute("aria-label")) ?? "";
    const last = label.match(/-?\d+(?:\.\d+)?/g)?.at(-1);
    if (Math.abs(Number(last) - 20) < 0.5) return face.click();
  }
  throw new Error("no top face mark");
}

const drawer = (page: Page) => page.getByTestId("output-drawer");

/** The drawer then the tool, and the tool then the drawer. */
async function bothOrders(
  page: Page,
  tool: { open: () => Promise<void>; card: string; reason: string },
): Promise<void> {
  const card = page.getByTestId(tool.card);
  const held = page.getByTestId(/export-held$/);

  await openOutput(page);
  await tool.open();
  await expect(drawer(page), "the tool closes it").toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(held).toHaveCount(0);

  await page.keyboard.press("Control+e");
  await expect(held).toHaveText(tool.reason);
  await expect(drawer(page)).toHaveCount(0);
  await expect(card).toBeVisible();
  // The button is dimmed, and still answers a click.
  await expect(outputButton(page)).toHaveAttribute("aria-disabled", "true");
  await outputButton(page).click({ force: true });
  await expect(drawer(page)).toHaveCount(0);
}

async function drawerOpensAgain(page: Page): Promise<void> {
  await expect(page.getByTestId(/export-held$/)).toHaveCount(0);
  await page.keyboard.press("Control+e");
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
}

test("a hole typed after an export is the size that was typed", async ({
  page,
}) => {
  const { token, partId } = await openCube(page);
  const file = page.waitForEvent("download");
  await clickExport(page, "stl");
  await file;

  await page.keyboard.press("o");
  await expect(page.getByTestId("hole-editor")).toBeVisible();
  await expect(drawer(page)).toHaveCount(0);
  await clickTopFace(page);
  await page.keyboard.type("8");
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("feature-row").filter({ hasText: "Hole1" }),
  ).toBeVisible({ timeout: 30_000 });

  const tree = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { features } = (await tree.json()) as {
    features: { feature: { type: string; params: Record<string, unknown> } }[];
  };
  const hole = features.find(({ feature }) => feature.type === "hole");
  expect(hole?.feature.params["diameter_mm"]).toBe(8);
});

test("every editor of a part, before and after the drawer", async ({
  page,
}) => {
  await openCube(page);
  for (const [key, name] of [
    ["o", "Hole"],
    ["f", "Fillet"],
    ["c", "Chamfer"],
    ["i", "Mirror"],
    ["p", "Pattern"],
  ] as const) {
    const card = `${name.toLowerCase()}-editor`;
    await bothOrders(page, {
      open: () => page.keyboard.press(key),
      card,
      reason: `Finish ${name} first`,
    });
    // Not Esc: in Hole the first one only puts the face pick down.
    await page.getByTestId("in-command-cancel").click();
    await expect(page.getByTestId(card)).toHaveCount(0);
    await drawerOpensAgain(page);
  }
});

test("an assembly's commands, before and after the drawer", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Block");
  await seedCube(page, token, part.id);
  const assembly = await assemblyViaApi(page, token, "Blocks", [
    { ref: part.id, name: "Block <1>", at: [0, 0, 0], grounded: true },
  ]);
  await page.goto(`/assemblies/${assembly.id}`);
  await waitForSolved(page);
  for (const [tool, card, reason, close] of [
    [
      "pattern-components",
      "pattern-dialog",
      "Finish the pattern first",
      "pattern-cancel",
    ],
    [
      "mirror-components",
      "mirror-dialog",
      "Finish the mirror first",
      "mirror-cancel",
    ],
    [
      "add-instance",
      "add-instance-panel",
      "Close the part picker first",
      "add-instance-done",
    ],
  ] as const) {
    await bothOrders(page, {
      open: () => page.getByTestId(tool).click(),
      card,
      reason,
    });
    await page.getByTestId(close).click();
    await expect(page.getByTestId(card)).toHaveCount(0);
    await drawerOpensAgain(page);
  }
});

test("a dimension on a drawing, before and after the drawer", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  await layOutPlate(page, token);
  await bothOrders(page, {
    open: async () => {
      await (await sideEdge(page, "left")).click();
      await page.getByTestId("dimension-type-linear").click();
    },
    card: "dimension-pick-hint",
    reason: "Finish the dimension first",
  });
  // The keys that write a file without the drawer are held with it.
  const files: string[] = [];
  page.on("download", (file) => files.push(file.suggestedFilename()));
  await page.keyboard.press("e");
  await expect(page.getByTestId(/export-held$/)).toBeVisible();
  // Back to the kinds of dimension, then out.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await drawerOpensAgain(page);
  expect(files).toEqual([]);
});
