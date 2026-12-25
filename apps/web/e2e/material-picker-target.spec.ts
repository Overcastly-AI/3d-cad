import { expect, type Page, test } from "./fixtures";
import { outlineSketch, PartWriter, rect } from "./materialParts";
import { createPartViaApi, distinctCanvasColors, seedSession } from "./support";

/**
 * A material goes on what was pointed at and on nothing else: not on the whole
 * part because the pointer was not followed in time, and not over what another
 * window has stored since.
 */
test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

/** The software renderer takes seconds a frame on a busy machine. */
const SETTLE = { timeout: 40_000 };

async function openThreeBlocks(page: Page) {
  const { token } = await seedSession(page);
  const { id } = await createPartViaApi(page, token, "Three blocks");
  const part = new PartWriter(page, token, id);
  const ids: string[] = [];
  for (const [i, name] of ["Left", "Middle", "Right"].entries()) {
    const at = i * 50;
    ids.push(
      await part.extrude(name, outlineSketch(rect(at, 0, at + 40, 40)), 40, {
        merge: false,
      }),
    );
  }
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  await expect
    .poll(() => distinctCanvasColors(page), SETTLE)
    .toBeGreaterThan(24);
  await page
    .getByRole("button", { name: /got it/i })
    .click({ timeout: 3_000 })
    .catch(() => undefined);
  const materials = async () => {
    const got = await page.request.get(`/api/v1/parts/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return ((await got.json()) as { materials: unknown }).materials;
  };
  const box = await page.locator("canvas").first().boundingBox();
  if (box === null) throw new Error("no canvas");
  return {
    part,
    ids,
    materials,
    middle: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    empty: { x: box.x + 420, y: box.y + box.height - 90 },
  };
}

test("a material keeps what another window has stored since", async ({
  page,
}) => {
  const { part, ids, materials } = await openThreeBlocks(page);
  await page.getByTestId("material-pick").click();
  const oak = { base_feature_id: ids[1], material: "white_oak" };
  await part.dress({ materials: { default_material: null, bodies: [oak] } });

  await page.getByTestId("material-option-steel_1018").click();
  await expect
    .poll(materials, SETTLE)
    .toEqual({ default_material: "steel_1018", bodies: [oak] });
  await expect(page.getByTestId("picker-kept-material")).toHaveText(
    "Middle keeps its own material.",
    SETTLE,
  );
});

test("right-click takes the body under the pointer, however it got there", async ({
  page,
}) => {
  const { ids, materials, middle, empty } = await openThreeBlocks(page);
  const targets = page.getByTestId("picker-targets");
  const menu = page.getByTestId("viewport-context-menu");
  const rightClick = async () => {
    await page.mouse.down({ button: "right" });
    await page.mouse.up({ button: "right" });
    await expect(menu).toBeVisible(SETTLE);
  };
  const isMiddle = async () => {
    await page.getByTestId("ctx-material").click();
    await expect(targets).toContainText("Middle", SETTLE);
    await page.getByTestId("appearance-close").click();
  };

  // The pointer has only just arrived.
  await page.mouse.move(empty.x, empty.y);
  await page.waitForTimeout(1_000);
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await isMiddle();

  // Escape, then again without moving.
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await rightClick();
  await isMiddle();

  // While measuring the menu is about the measurement; right after it, about
  // the body again.
  await page.mouse.move(middle.x, middle.y);
  await page.keyboard.press("i");
  await rightClick();
  await expect(page.getByTestId("ctx-material")).toHaveCount(0);
  await page.getByTestId("ctx-command-stop").click();
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await isMiddle();

  // The same with a feature open for editing.
  await page.getByTestId(`feature-select-${5}`).dblclick();
  await expect(page.getByTestId("extrude-editor")).toBeVisible(SETTLE);
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await expect(page.getByTestId("ctx-material")).toHaveCount(0);
  await page.getByTestId("ctx-command-cancel").click();
  await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await page.getByTestId("ctx-material").click();
  await page.getByTestId("material-option-steel_1018").click();
  await expect.poll(materials, SETTLE).toEqual({
    default_material: null,
    bodies: [{ base_feature_id: ids[1], material: "steel_1018" }],
  });
  await page.getByTestId("appearance-close").click();

  // Only empty space stands for the whole part.
  await page.mouse.move(empty.x, empty.y);
  await rightClick();
  await page.getByTestId("ctx-material").click();
  await expect(targets).toContainText("Whole part");
});

test("choosing the look a body already has leaves the picker free", async ({
  page,
}) => {
  await openThreeBlocks(page);
  await page.getByTestId("material-pick").click();
  await page.getByTestId("picker-kind-appearance").click();
  const cedar = page.getByTestId("appearance-look-wood_cedar");
  const shown = () =>
    page.evaluate(async () => {
      const { useLookPreview } = (await import(
        /* @vite-ignore */ "/src/features/lookPreview.ts" as string
      )) as typeof import("../src/features/lookPreview");
      return useLookPreview.getState().shown?.phase ?? null;
    });
  await cedar.click();
  await expect(cedar).toHaveAttribute("aria-pressed", "true", SETTLE);
  await page.mouse.move(720, 890);
  await expect.poll(shown, SETTLE).toBeNull();
  await cedar.click();
  await page.mouse.move(720, 890);
  await expect.poll(shown, SETTLE).toBeNull();
  await page.getByTestId("appearance-look-wood_oak").hover();
  await expect.poll(shown, SETTLE).toBe("trying");
});
