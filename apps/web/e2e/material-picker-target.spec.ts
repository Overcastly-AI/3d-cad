import { expect, type Page, test } from "./fixtures";
import { outlineSketch, PartWriter, rect } from "./materialParts";
import { openGroup } from "./partBrowser";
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
    "Body 2 · Middle keeps its own material.",
    SETTLE,
  );
});

test("a material another window gave to the part is not replaced unseen", async ({
  page,
}) => {
  const { part, materials } = await openThreeBlocks(page);
  await page.getByTestId("material-pick").click();
  const oak = { default_material: "white_oak", bodies: [] };
  await part.dress({ materials: oak });
  await page.getByTestId("material-option-steel_1018").click();
  await expect(
    page.getByText("This material was changed in another window").first(),
  ).toBeVisible(SETTLE);
  expect(await materials()).toEqual(oak);
  // Seen now, it is this user's to change.
  await page.getByTestId("material-option-steel_1018").click();
  await expect
    .poll(materials, SETTLE)
    .toEqual({ default_material: "steel_1018", bodies: [] });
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
  await page.keyboard.press("m");
  await rightClick();
  await expect(page.getByTestId("ctx-material")).toHaveCount(0);
  await page.getByTestId("ctx-command-stop").click();
  await page.mouse.move(middle.x, middle.y);
  await rightClick();
  await isMiddle();

  // The same with a feature open for editing.
  await page.getByTestId("feature-select-5").dblclick();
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

  // The tree's row for it opens the picker on the same body, by the same name.
  await openGroup(page, "bodies");
  await expect(page.getByTestId("body-material-1")).toContainText(
    "Steel",
    SETTLE,
  );
  await expect(page.getByTestId("body-material-0")).toHaveCount(0);
  await page.getByTestId("body-select-1").click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Body 2" })).toBeVisible();
  await page.getByTestId("body-ctx-material").click();
  await expect(targets).toContainText("Body 2 · Middle");
  await expect(page.getByTestId("material-option-steel_1018")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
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

test("the Bodies row gives every body a material, and one undo takes it back", async ({
  page,
}) => {
  const { part, ids, materials } = await openThreeBlocks(page);
  const oak = { base_feature_id: ids[1], material: "white_oak" };
  await part.dress({ materials: { default_material: null, bodies: [oak] } });
  await page.reload();
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  await page.getByTestId("browser-group-bodies").click({ button: "right" });
  await page.getByTestId("group-ctx-material").click();
  await expect(page.getByTestId("picker-targets")).toContainText("3 bodies");
  await page.getByTestId("material-option-brass_c360").click();
  const sorted = async () =>
    ((await materials()) as { bodies: (typeof oak)[] }).bodies
      .map((one) => [one.base_feature_id, one.material])
      .sort();
  await expect
    .poll(sorted, SETTLE)
    .toEqual(ids.map((id) => [id, "brass_c360"]).sort());
  await page.getByTestId("appearance-close").click();
  await expect(page.getByTestId("undo-button")).toBeEnabled(SETTLE);
  await page.getByTestId("undo-button").click();
  await expect.poll(sorted, SETTLE).toEqual([[ids[1], "white_oak"]]);
});

test("with a section on, right-click takes the body that is drawn there", async ({
  page,
}) => {
  const { ids, materials, middle, empty } = await openThreeBlocks(page);
  const targets = page.getByTestId("picker-targets");
  const offset = page.getByTestId("section-offset");
  const face = page.getByTestId("ctx-face-appearance");
  const rightClick = async () => {
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down({ button: "right" });
    await page.mouse.up({ button: "right" });
    await expect(page.getByTestId("viewport-context-menu")).toBeVisible(SETTLE);
  };
  const cutAt = async (mm: string) => {
    await offset.fill(mm);
    await offset.press("Enter");
    await page.waitForTimeout(2_500);
  };
  // From the right the blocks stand one behind the other, Right in front.
  await page.getByTestId("view-right").click();
  await page.waitForTimeout(3_000);
  await page.getByTestId("inspect-more").click();
  await page.getByTestId("section-tool").click();
  await page.getByTestId("section-plane-YZ").click();

  // Nothing of the block in front is cut away: it is still the one.
  await cutAt("145");
  await rightClick();
  await page.getByTestId("ctx-material").click();
  await expect(targets).toContainText("Body 3 · Right", SETTLE);
  await page.getByTestId("appearance-close").click();

  // Cut away, it is not there: the face behind it is Middle's.
  await cutAt("95");
  await rightClick();
  await expect(face).toBeVisible();
  await page.getByTestId("ctx-material").click();
  await expect(targets).toContainText("Body 2 · Middle", SETTLE);
  await page.getByTestId("appearance-close").click();

  // The cut face shows Middle, and is no face to color or sketch on.
  await cutAt("70");
  await rightClick();
  await expect(face).toHaveCount(0);
  await expect(page.getByTestId("ctx-sketch-here")).toHaveCount(0);
  await page.getByTestId("ctx-material").click();
  await expect(targets).toContainText("Body 2 · Middle", SETTLE);
  await page.getByTestId("material-option-steel_1018").click();
  await expect.poll(materials, SETTLE).toEqual({
    default_material: null,
    bodies: [{ base_feature_id: ids[1], material: "steel_1018" }],
  });
  await page.mouse.move(empty.x, empty.y);
});

test("a save that fails after the panel is closed says what was not saved", async ({
  page,
}) => {
  await openThreeBlocks(page);
  await page.route("**/api/v1/parts/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await new Promise((next) => setTimeout(next, 1_500));
    return route.abort();
  });
  for (const [kind, swatch, what] of [
    ["material", "material-option-white_oak", "The material was not saved."],
    [
      "appearance",
      "appearance-look-wood_cedar",
      "The appearance was not saved.",
    ],
  ] as const) {
    await page.getByTestId("material-pick").click();
    await page.getByTestId(`picker-kind-${kind}`).click();
    await page.getByTestId(swatch).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("appearance-panel")).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: what })).toBeVisible(
      SETTLE,
    );
  }
});
