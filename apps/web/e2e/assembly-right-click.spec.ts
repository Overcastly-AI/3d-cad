import { expect, type Page, test } from "./fixtures";

import {
  createPlateWithHoleViaApi,
  setupTwoInstances,
  waitForSolved,
} from "./assemblyFlow";
import { post } from "./fastenerFlow";
import { pickHoleCentres } from "./jointFlow";
import {
  hold,
  menuAt,
  middleOf,
  type Point,
  rightClick,
  shoot,
} from "./menuFlow";
import { seedSession } from "./support";

/**
 * Right-click menus in an assembly (right-click.md, slice R4): the heading
 * names one component or joint, and what the menu changes is that one.
 */

test.use({
  deviceScaleFactor: process.env["UPDATE_SCREENSHOTS"] === undefined ? 1 : 2,
});

const EMPTY: Point = { x: 640, y: 780 };

const balloon = (page: Page, id: string) =>
  page.getByTestId(`assembly-balloon-${id}`);
const row = (page: Page, id: string) =>
  page.locator(`[data-testid="instance-row"][data-instance-id="${id}"]`);
const selected = (page: Page, id: string) =>
  page.getByTestId(`instance-opacity-${id}`);
const component = (page: Page) => menuAt(page, "instance-context-menu");
const viewport = (page: Page) => menuAt(page, "viewport-context-menu");
const joint = (page: Page) => menuAt(page, "joint-context-menu");

/** A point on the component's body: its balloon floats just above it. */
async function onBody(page: Page, id: string): Promise<Point> {
  const at = await middleOf(balloon(page, id));
  return { x: at.x, y: at.y + 34 };
}

/** Two plates of one part, at these places along X, by the API. */
async function seedPlates(page: Page, at: readonly number[]) {
  const { token } = await seedSession(page);
  const part = await createPlateWithHoleViaApi(page, token, "Hole plate");
  const { id } = (await post(page, token, "/api/v1/assemblies", {
    name: "Right-click",
  })) as unknown as { id: string };
  let version = 0;
  const ids: string[] = [];
  for (const [index, x] of at.entries()) {
    const body = (await post(
      page,
      token,
      `/api/v1/assemblies/${id}/instances`,
      {
        expected_version: version,
        ref_document_id: part.id,
        ref_document_kind: "part",
        name: `Hole plate <${index + 1}>`,
        grounded: index === 0,
        placement: {
          position: { x, y: 0, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
      },
    )) as unknown as { instance: { id: string }; doc_version: number };
    version = body.doc_version;
    ids.push(body.instance.id);
  }
  await page.goto(`/assemblies/${id}`);
  await waitForSolved(page);
  await expect(page.locator("[data-component-id]")).toHaveCount(at.length);
  // The view eases onto the parts.
  let last = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(
          await middleOf(balloon(page, ids[0] as string)),
        );
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return ids as [string, string];
}

test("a component in the 3D view: Remove takes the one named, one undo restores it", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 80]);
  // A is selected; the menu is about B all the same.
  await page.getByTestId(`instance-select-${idA}`).click();
  await expect(selected(page, idA)).toBeVisible();
  await rightClick(page, await onBody(page, idB));
  const { menu, heading } = component(page);
  await expect(heading).toContainText("Hole plate <2>");
  await shoot(page, "assembly-component");

  // Closing it changes nothing, by Esc or by a press on another component.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(selected(page, idA)).toBeVisible();
  await rightClick(page, await onBody(page, idB));
  const atA = await onBody(page, idA);
  await page.mouse.click(atA.x, atA.y);
  await expect(menu).toHaveCount(0);
  await expect(selected(page, idA)).toBeVisible();

  await rightClick(page, await onBody(page, idB));
  await page.getByTestId("instance-ctx-remove").click();
  await expect(row(page, idB)).toHaveCount(0);
  await expect(row(page, idA)).toHaveCount(1);
  await expect(selected(page, idA)).toBeVisible();
  await waitForSolved(page);
  await page.keyboard.press("Control+z");
  await expect(row(page, idB)).toHaveCount(1);
  await expect(row(page, idA)).toHaveCount(1);
});

test("a right-drag over a component pans: no menu, and the selection stays", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 80]);
  await page.getByTestId(`instance-select-${idA}`).click();
  const from = await onBody(page, idB);
  const before = await middleOf(balloon(page, idB));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(from.x + 60, from.y + 30, { steps: 6 });
  await page.mouse.up({ button: "right" });
  await expect
    .poll(async () => (await middleOf(balloon(page, idB))).x)
    .not.toBeCloseTo(before.x, 0);
  await expect(component(page).menu).toHaveCount(0);
  await expect(selected(page, idA)).toBeVisible();
});

test("two components in one place: the selected one is meant", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 0]);
  const { heading, menu } = component(page);
  // Close up, so the balloons float higher over the plates than elsewhere.
  const above = await middleOf(balloon(page, idA));
  const at = { x: above.x, y: above.y + 180 };
  for (const [id, name] of [
    [idB, "Hole plate <2>"],
    [idA, "Hole plate <1>"],
  ] as const) {
    await page.getByTestId(`instance-select-${id}`).click();
    await expect(selected(page, id)).toBeVisible();
    await rightClick(page, at);
    await expect(heading).toContainText(name);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  }
});

test("each edit acts on the component named, whatever is selected", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 80]);
  await page.getByTestId(`instance-select-${idA}`).click();
  const open = async () => {
    await rightClick(page, await onBody(page, idB));
    await expect(component(page).heading).toContainText("Hole plate <2>");
  };
  await open();
  await page.getByTestId("ctx-more").click();
  await page.getByTestId("instance-ctx-ghost").click();
  await expect(row(page, idB)).toHaveAttribute("data-visibility", "ghost");
  await expect(row(page, idA)).toHaveAttribute("data-visibility", "solid");

  await open();
  await page.getByTestId("ctx-more").click();
  await page.getByTestId("instance-ctx-pattern").click();
  const panel = page.getByTestId("pattern-dialog");
  await expect(page.getByTestId(`pattern-seed-${idB}`)).toBeChecked();
  await expect(page.getByTestId(`pattern-seed-${idA}`)).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  await open();
  await page.getByTestId("instance-ctx-move").click();
  await expect(page.getByTestId("move-panel")).toContainText("Hole plate <2>");
  await page.keyboard.press("Escape");

  // Repeat stands in for Move and takes the component under the pointer.
  await rightClick(page, await onBody(page, idB));
  await expect(component(page).rows.first()).toHaveAccessibleName(
    "Repeat Move",
  );
  await expect(page.getByTestId("instance-ctx-move")).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("Shift+F10 opens it on the selection, or on empty space without one", async ({
  page,
}) => {
  const [, idB] = await seedPlates(page, [0, 80]);
  await page.keyboard.press("Shift+F10");
  await expect(viewport(page).menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewport(page).menu).toHaveCount(0);

  // Select in the view: the key belongs to the row while the row is focused.
  await balloon(page, idB).click();
  await page.keyboard.press("Shift+F10");
  await expect(component(page).heading).toContainText("Hole plate <2>");
  await expect(
    component(page).menu.getByRole("menuitem").first(),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(selected(page, idB)).toBeVisible();
});

test("a held finger opens it and gives the selection back; a tap still selects", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 80]);
  await page.getByTestId(`instance-select-${idA}`).click();
  const at = await onBody(page, idB);
  await hold(page, at, 800);
  await expect(component(page).heading).toContainText("Hole plate <2>");
  await expect(selected(page, idA)).toBeVisible();
  const item = await page.getByTestId("instance-ctx-move").boundingBox();
  expect(item?.height).toBeGreaterThanOrEqual(40);
  await page.keyboard.press("Escape");
  await hold(page, at, 100);
  await expect(selected(page, idB)).toBeVisible();
});

test("the tree row has the same menu, by the key and by a held finger", async ({
  page,
}) => {
  const [idA, idB] = await seedPlates(page, [0, 80]);
  await page.getByTestId(`instance-visibility-${idB}`).focus();
  await page.keyboard.press("Shift+F10");
  const { heading, menu } = component(page);
  await expect(heading).toContainText("Hole plate <2>");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await hold(
    page,
    await middleOf(page.getByTestId(`instance-select-${idA}`)),
    800,
  );
  await expect(heading).toContainText("Hole plate <1>");
  await expect(heading).toContainText("Grounded");
  await expect(selected(page, idA)).toHaveCount(0);
  await expect(page.getByTestId("instance-ctx-move")).toContainText(
    "Unground it to move it",
  );
});

test("empty space adds and checks, and Parts list unfolds its panel", async ({
  page,
}) => {
  await seedPlates(page, [0, 80]);
  await page.getByTestId("panel-collapse-inspector").click();
  await rightClick(page, EMPTY);
  const { rows, menu } = viewport(page);
  await expect(rows.first()).toHaveAccessibleName("Add part");
  await shoot(page, "assembly-empty-space");
  await page.getByTestId("ctx-parts-list").click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId("bom-panel")).toBeVisible();

  await rightClick(page, EMPTY);
  await page.getByTestId("ctx-add-part").click();
  await expect(page.getByTestId("add-instance-panel")).toBeVisible();
  // A command is open: the menu is about it.
  await rightClick(page, EMPTY);
  await expect(viewport(page).heading).toHaveText("Add part");
  await page.getByTestId("ctx-command-cancel").click();
  await expect(page.getByTestId("add-instance-panel")).toHaveCount(0);
  await rightClick(page, EMPTY);
  await expect(rows.first()).toHaveAccessibleName("Repeat Add part");
});

test("a joint's row: Edit, Drive and Remove are that joint's", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { idA, idB } = await setupTwoInstances(page);
  await page.keyboard.press("j");
  await expect(page.getByTestId("mate-hud")).toBeVisible();
  await rightClick(page, EMPTY);
  await expect(viewport(page).heading).toHaveText("Joint");
  await shoot(page, "assembly-command-open");
  await page.getByTestId("ctx-command-cancel").click();
  await expect(page.getByTestId("mate-hud")).toHaveCount(0);

  await pickHoleCentres(page, idA, idB);
  await page.getByTestId("joint-motion-revolute").click();
  await page.getByTestId("joint-ok").click();
  const mate = page.getByTestId("mate-row");
  await expect(mate).toHaveAttribute("data-mate-label", "Revolute 1", {
    timeout: 30_000,
  });
  await waitForSolved(page);

  await mate.click({ button: "right" });
  await expect(joint(page).heading).toContainText("Revolute 1");
  await expect(joint(page).heading).toContainText("M1");
  await shoot(page, "assembly-joint");
  await page.getByTestId("joint-ctx-edit").click();
  await expect(page.getByTestId("joint-dialog")).toHaveAttribute(
    "data-joint-mode",
    "edit",
  );
  await page.getByTestId("joint-cancel").click();

  // From the keyboard, on the focused row.
  await mate.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByTestId("joint-ctx-drive").click();
  await expect(page.getByTestId("move-instance")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");

  await mate.click({ button: "right" });
  await page.getByTestId("joint-ctx-remove").click();
  await expect(mate).toHaveCount(0);
  await expect(page.getByTestId("instance-row")).toHaveCount(2);
  await waitForSolved(page);
  await page.keyboard.press("Control+z");
  await expect(mate).toHaveAttribute("data-mate-label", "Revolute 1");
});

test("a finger held on a jointed part writes nothing, even if it then slides", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { idA, idB } = await setupTwoInstances(page);
  await pickHoleCentres(page, idA, idB);
  await page.getByTestId("joint-motion-revolute").click();
  await page.getByTestId("joint-ok").click();
  await expect(page.getByTestId("mate-row")).toHaveCount(1, {
    timeout: 30_000,
  });
  await waitForSolved(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (["PATCH", "POST"].includes(request.method())) {
      if (/\/(mates|instances)\//.test(request.url()))
        writes.push(request.url());
    }
  });
  const at = await onBody(page, idB);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
  });
  await expect(component(page).heading).toContainText("Hole plate <2>");
  for (const step of [10, 25, 45]) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: at.x + step, y: at.y }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
  await expect(selected(page, idB)).toHaveCount(0);
});
