/**
 * THE HANDS STAY ON THE WORK (benchmark 2026-12b, gaps 10 and 13, defect 8).
 * Real stack, real keys:
 *
 *  · Shift+digit is a view, also with a field focused; a digit is always a
 *    value, also with focus on the canvas.
 *  · Enter is the dialog's button after an option, a pick row or a plane was
 *    clicked, and it writes once however long it is held.
 *  · Enter in the section Offset commits and hands the keyboard back.
 *  · A size typed while drawing is kept when the click comes before Enter.
 */
import { expect, test, type Page } from "./fixtures";
import { pickDispatch, waitForSolved } from "./assemblyFlow";
import { seedCube } from "./partSeed";
import { assemblyViaApi, circles, partViaApi, rectangle } from "./patternFlow";
import { createPartViaApi, seedSession } from "./support";

test.use({ viewport: { width: 1280, height: 800 } });
test.describe.configure({ timeout: 180_000 });

/**
 * Shift+4 as a US keyboard sends it from inside a field: the character is `$`.
 * Playwright's "Shift+4" sends the character `4`, as an AZERTY keyboard does,
 * and in a field that is a typed 4.
 */
const SHIFT_4 = "Shift+$";

async function openCube(page: Page, name: string): Promise<string> {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, name);
  await seedCube(page, token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("prop-volume")).toContainText("8,000", {
    timeout: 45_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved");
  await expect(page.getByTestId("new-fillet")).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
  return part.id;
}

/** Every feature write the page sends from now on. */
function writes(page: Page, partId: string): string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith(`/parts/${partId}/features`)
    ) {
      sent.push(request.url());
    }
  });
  return sent;
}

async function clickTopFace(page: Page): Promise<void> {
  const nodes = page.locator('[data-testid^="plane-pick-face-"]');
  await expect(nodes).toHaveCount(6, { timeout: 30_000 });
  for (let i = 0; i < 6; i += 1) {
    const label = (await nodes.nth(i).getAttribute("aria-label")) ?? "";
    const nums = label.match(/-?\d+(?:\.\d+)?/g) ?? [];
    if (Math.abs(Number(nums[nums.length - 1]) - 20) < 0.5) {
      await nodes.nth(i).click();
      return;
    }
  }
  throw new Error("no top face mark");
}

test("a view key never changes the radius; a digit after a pick is the radius", async ({
  page,
}) => {
  await openCube(page, "Radius keys");
  const viewport = page.getByTestId("viewport");
  await page.keyboard.press("f");
  const radius = page.getByTestId("fillet-radius");
  await expect(radius).toBeFocused();
  const before = await radius.inputValue();
  await page.keyboard.press(SHIFT_4);
  await expect(viewport).toHaveAttribute("data-view", "iso", {
    timeout: 20_000,
  });
  await expect(radius).toHaveValue(before);
  await expect(radius).toBeFocused();

  // Pick an edge, then type: no click back into the field.
  await page.locator('[data-testid^="edge-pick-"]').first().click();
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await page.keyboard.type("3");
  await expect(radius).toHaveValue("3");
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("feature-row").filter({ hasText: "Fillet1" }),
  ).toBeVisible({ timeout: 30_000 });
  // 8000 - (1 - pi/4) x 3^2 x 20
  await expect(page.getByTestId("prop-volume")).toContainText("7,961.37", {
    timeout: 30_000,
  });
});

test("Enter creates after Counterbore, and after a mirror plane, once", async ({
  page,
}) => {
  const partId = await openCube(page, "Enter after options");
  const sent = writes(page, partId);

  await page.keyboard.press("o");
  await clickTopFace(page);
  await expect(page.getByTestId("hole-face")).toContainText("20");
  await page.getByTestId("hole-type-counterbore").click();
  // Held down: the repeats must not write again, here or in what opens next.
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(
    page.getByTestId("feature-row").filter({ hasText: "Hole1" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 30_000,
  });
  expect(sent).toHaveLength(1);

  await page.keyboard.press("i");
  await expect(page.getByTestId("mirror-editor")).toBeVisible();
  await page.getByTestId("mirror-plane-XZ").click();
  await page.keyboard.press("Enter");
  await expect(
    page.getByTestId("feature-row").filter({ hasText: "Mirror1" }),
  ).toBeVisible({ timeout: 30_000 });
  // The mirrored hole misses the cube, which is beside the point here.
  await expect(page.getByTestId("eval-status")).toHaveText("Failed", {
    timeout: 30_000,
  });
  expect(sent).toHaveLength(2);

  // Reached with the keyboard, a button keeps its own Enter: this is Cancel.
  await page.keyboard.press("i");
  await expect(page.getByTestId("mirror-editor")).toBeVisible();
  await page.getByTestId("mirror-cancel").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("mirror-editor")).toHaveCount(0);
  expect(sent).toHaveLength(2);
});

test("Enter in the section Offset commits it and gives the keyboard back", async ({
  page,
}) => {
  await openCube(page, "Section keys");
  await page.keyboard.press("/");
  await page.keyboard.type("section");
  await page.keyboard.press("Enter");
  const offset = page.getByTestId("section-offset");
  await expect(offset).toBeVisible();
  await offset.fill("-5");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("section-readout")).toHaveAttribute(
    "data-offset-mm",
    "-5",
  );
  await expect(offset).not.toBeFocused();
  await page.keyboard.press("f");
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await expect(offset).toHaveValue(/^-5(\.0+)?$/);
});

test("a size typed while drawing is kept when a click ends the shape", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Typed then clicked");
  await page.goto(`/parts/${part.id}`);
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  await page.keyboard.press("r");
  await page.mouse.click(600, 420);
  await page.mouse.move(800, 560, { steps: 5 });
  await page.keyboard.type("37");
  await expect(page.getByTestId("draw-dimension-width")).toHaveValue("37");
  await page.mouse.click(820, 580);
  // Placed at the typed width, which is now a dimension of the sketch.
  await expect(page.getByTestId("draw-dimensions")).toHaveCount(0);
  await expect(page.getByText("37", { exact: true }).first()).toBeVisible();

  // The same for a size typed after the shape is drawn: the next shape's
  // first click keeps it.
  await page.mouse.click(700, 620);
  await page.mouse.move(800, 690, { steps: 5 });
  await page.mouse.click(800, 690);
  await expect(page.getByTestId("draw-dimensions")).toHaveAttribute(
    "data-state",
    "armed",
  );
  await page.keyboard.type("23");
  await expect(page.getByTestId("draw-dimension-width")).toHaveValue("23");
  await page.mouse.click(900, 250);
  await expect(page.getByText("23", { exact: true }).first()).toBeVisible();
});

test("an assembly keeps the same rule: a digit is the joint's, Shift+digit the view", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const plate = await partViaApi(
    page,
    token,
    "Plate",
    [...rectangle(0, 0, 60, 20), ...circles(3, [{ x: 10, y: 10 }])],
    8,
  );
  const pin = await partViaApi(
    page,
    token,
    "Pin",
    circles(3, [{ x: 0, y: 0 }]),
    12,
  );
  const { id, ids } = await assemblyViaApi(page, token, "Pinned plate", [
    { ref: plate, name: "Plate <1>", at: [0, 0, 0], grounded: true },
    { ref: pin, name: "Pin <1>", at: [0, 0, 40], grounded: false },
  ]);
  const [plateId = "", pinId = ""] = ids;
  await page.goto(`/assemblies/${id}`);
  await waitForSolved(page);
  await page.keyboard.press("j");
  await pickDispatch(
    page,
    `[data-testid^="joint-origin-${plateId}-circle-"][aria-label$="at 10, 10, 8 millimeters"]`,
  );
  await pickDispatch(
    page,
    `[data-testid^="joint-origin-${pinId}-circle-"][aria-label$="at 0, 0, 0 millimeters"]`,
  );
  await expect(page.getByTestId("joint-ok")).toBeVisible();
  await page.keyboard.type("3");
  await expect(page.getByTestId("joint-offset")).toHaveValue("3");
  await page.keyboard.press(SHIFT_4);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-view",
    "iso",
    { timeout: 20_000 },
  );
  await expect(page.getByTestId("joint-offset")).toHaveValue("3");
  await page.getByTestId("joint-motion-rigid").click();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("joint-ok")).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId("mate-row")).toHaveCount(1);
});
