import {
  componentRow,
  fromRowMenu,
  onBody,
  waitForSolved,
} from "./assemblyFlow";
import { seedDriveUnit } from "./driveUnit";
import { get } from "./fastenerFlow";
import { expect, test } from "./fixtures";
import type { Page } from "./fixtures";

/**
 * Sub-assemblies opened in the assembly's tree (docs/design/workspace-redesign,
 * slice 8). A test stand holds a shaft, a drive unit of twelve components, and
 * a cart that has a drive unit of its own.
 */

test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

/** Pictures for the founder; kept only when a folder is named. */
const shoot = async (page: Page, name: string) => {
  const folder = process.env.TREE_SHOTS;
  if (folder === undefined) return;
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}/${name}.png` });
};

const row = (page: Page, name: string | RegExp) =>
  page.getByRole("tree").getByRole("treeitem", { name });

interface Graph {
  doc_version: number;
  instances: { id: string; name: string; ref_document_id: string }[];
}

async function open(page: Page) {
  const unit = await seedDriveUnit(page);
  const headers = { Authorization: `Bearer ${unit.token}` };
  const graphOf = (id: string) =>
    get<Graph>(page, unit.token, `/api/v1/assemblies/${id}`);
  const parts = new Map(
    (await graphOf(unit.assemblyId)).instances.map((i) => [
      i.name,
      i.ref_document_id,
    ]),
  );
  const part = (name: string) => parts.get(name) as string;
  const assembly = async (
    name: string,
    of: [string, "part" | "assembly", string, number, number][],
  ) => {
    const made = await page.request.post("/api/v1/assemblies", {
      data: { name },
      headers,
    });
    const { id } = (await made.json()) as { id: string };
    const ids: string[] = [];
    for (const [i, [name, kind, ref, x, z]] of of.entries()) {
      const placed = await page.request.post(
        `/api/v1/assemblies/${id}/instances`,
        {
          headers,
          data: {
            expected_version: i,
            ref_document_id: ref,
            ref_document_kind: kind,
            name,
            grounded: true,
            placement: {
              position: { x, y: 0, z },
              orientation: { w: 1, x: 0, y: 0, z: 0 },
            },
          },
        },
      );
      if (!placed.ok()) throw new Error(await placed.text());
      const body = (await placed.json()) as { instance: { id: string } };
      ids.push(body.instance.id);
    }
    return { id, ids };
  };
  const cart = await assembly("Cart", [
    ["Deck <1>", "part", part("Base plate <1>"), 0, 0],
    ["Drive unit <1>", "assembly", unit.assemblyId, 0, 19],
  ]);
  const stand = await assembly("Test stand", [
    ["Drive unit <1>", "assembly", unit.assemblyId, 0, 0],
    ["Cart <1>", "assembly", cart.id, 190, 0],
    ["Shaft <1>", "part", part("Shaft <1>"), -120, 0],
  ]);
  await page.goto(`/assemblies/${stand.id}`);
  await waitForSolved(page);
  const [unitId = "", cartId = "", shaftId = ""] = stand.ids;
  return {
    stand: stand.id,
    unit: unit.assemblyId,
    unitId,
    cartId,
    shaftId,
    cart: cart.id,
    token: unit.token,
    housing: part("Housing <1>"),
    ids: unit.ids,
    version: async () => (await graphOf(stand.id)).doc_version,
  };
}

const lit = (page: Page) => page.locator('[data-lit-component="true"]');
const drawn = (page: Page) => page.locator('[data-testid^="component-tag-"]');

test("a sub-assembly opens in the tree, and a part of it is picked on its own", async ({
  page,
}) => {
  const { unitId, stand, housing } = await open(page);
  const unit = row(page, "Drive unit, sub-assembly");
  await expect(unit).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, "Housing")).toHaveCount(0);
  await page.getByTestId(`instance-toggle-${unitId}`).click();
  // As its own tree lists it: four feet on one row, the screws under another.
  await expect(row(page, "Rubber foot, 4 of them")).toBeVisible();
  await expect(row(page, "Fasteners, 4 of them")).toBeVisible();
  await expect(page.getByTestId("inner-row")).toHaveCount(4);
  // Opening it is not picking it.
  await expect(lit(page)).toHaveCount(0);

  await row(page, "Housing").click();
  await expect(lit(page)).toHaveCount(1);
  await expect(lit(page)).toHaveAttribute("data-group-id", unitId);
  const card = page.getByTestId("selected-inner");
  await expect(card.getByTestId("panel-subject")).toHaveText("Housing <1>");
  await expect(card.getByTestId("selected-inner-owner")).toContainText(
    "Drive unit <1>",
  );
  await expect(card.getByTestId("selected-mass")).toBeVisible();
  await expect(card.getByTestId("selected-open-owner")).toHaveText(
    "Open Drive unit",
  );
  await shoot(page, "inside-picked");

  await row(page, "Housing").click({ button: "right" });
  await expect(page.getByTestId("inner-ctx-note")).toHaveText(
    "Remove it, ground it or change its joints in Drive unit.",
  );
  await expect(page.getByTestId("inner-ctx-open-owner")).toBeVisible();
  await shoot(page, "inside-menu");
  await page.getByTestId("inner-ctx-edit-in-place").click();
  await expect(page).toHaveURL(new RegExp(`/parts/${housing}\\?.*${stand}`));
});

test("two levels down: picked from the 3D view, hidden, isolated and brought back", async ({
  page,
}) => {
  const { cartId, unitId } = await open(page);
  const all = await drawn(page).count();
  expect(all).toBe(26);
  await page.getByTestId(`instance-toggle-${cartId}`).click();
  const nested = page
    .getByTestId("inner-row")
    .filter({ has: page.getByRole("treeitem", { name: /^Drive unit, sub/ }) });
  await nested.locator('[data-testid^="inner-toggle-"]').first().click();
  await nested.getByRole("treeitem", { name: "End cap" }).click();
  await expect(lit(page)).toHaveCount(1);
  await expect(page.getByTestId("selected-inner-owner")).toContainText(
    "Cart <1> / Drive unit <1>",
  );
  const id = (await lit(page).getAttribute("data-occurrence-id")) ?? "";
  await page.keyboard.press("Escape");
  await expect(lit(page)).toHaveCount(0);

  // Folded away again, and found from the 3D view.
  await page.getByTestId(`instance-toggle-${cartId}`).click();
  await expect(page.getByTestId("inner-row")).toHaveCount(0);
  const at = await onBody(page, id);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.getByTestId("instance-ctx-select-inside").click();
  const picked = row(page, "End cap");
  await expect(picked).toHaveAttribute("aria-selected", "true");
  await expect(picked).toBeInViewport();

  // It is what a right-click in the view is about, and what V hides.
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.getByTestId("inner-ctx-isolate").click();
  await expect(drawn(page)).toHaveCount(1);
  await expect(page.getByTestId("visibility-stamp")).toContainText(
    "Cart <1> / Drive unit <1> / End cap <1>",
  );
  await page.keyboard.press("Shift+V");
  await expect(drawn(page)).toHaveCount(all);
  await page.keyboard.press("v");
  await expect(drawn(page)).toHaveCount(all - 1);
  await expect(row(page, /^Cart, .*1 hidden/)).toBeVisible();
  await page.keyboard.press("v");
  await expect(drawn(page)).toHaveCount(all);

  // One part of a hidden sub-assembly comes back alone.
  await (await componentRow(page, unitId)).hover();
  await page.getByTestId(`instance-visibility-${unitId}`).click();
  await expect(drawn(page)).toHaveCount(all - 12);
  await page.getByTestId(`instance-toggle-${unitId}`).click();
  await page
    .locator('[data-testid="inner-row"][data-name="Shaft <1>"]')
    .first()
    .getByRole("button", { name: "Show Shaft" })
    .click();
  await expect(drawn(page)).toHaveCount(all - 11);
});

test("copies inside share a row, and a pattern's and a mirror's have rows of their own", async ({
  page,
}) => {
  const { cartId, cart, token, stand } = await open(page);
  const path = `/api/v1/assemblies/${cart}`;
  const { instances } = await get<Graph>(page, token, path);
  const deck = instances.find(({ name }) => name === "Deck <1>")?.id;
  for (const [version, [what, body]] of Object.entries({
    patterns: {
      pattern: {
        type: "linear",
        seed_instance_ids: [deck],
        direction: { kind: "origin_axis", axis: "y" },
        count: 3,
        spacing_mm: 140,
      },
    },
    mirrors: {
      mirror: {
        seed_instance_ids: [deck],
        plane: { kind: "origin_plane", plane: "yz", offset_mm: 90 },
      },
    },
  }).entries()) {
    const response = await page.request.post(`${path}/${what}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { expected_version: 2 + version, ...body },
    });
    if (!response.ok()) throw new Error(await response.text());
  }
  await page.goto(`/assemblies/${stand}`);
  await waitForSolved(page);
  await page.getByTestId(`instance-toggle-${cartId}`).click();
  const pattern = row(page, "Linear pattern 1, 2 of them");
  await expect(row(page, "Mirror 1, 1 of them")).toBeVisible();
  await pattern.click();
  await expect(pattern).toHaveAttribute("aria-expanded", "true");
  await row(page, "Deck <1>, copy 2").click();
  await expect(lit(page)).toHaveCount(1);
  await expect(page.getByTestId("panel-subject")).toHaveText(
    "Deck <1>, copy 2",
  );

  await pattern.click({ button: "right" });
  await page.getByTestId("inner-ctx-select").click();
  await expect(lit(page)).toHaveCount(2);
  await expect(page.getByTestId("panel-subject")).toHaveText(
    "Linear pattern 1",
  );
  await shoot(page, "inside-copies");
  const all = await drawn(page).count();
  await page.keyboard.press("v");
  await expect(drawn(page)).toHaveCount(all - 2);
  await page.keyboard.press("v");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("done-elsewhere")).toContainText(
    "These 2 are part of Cart. Open Cart to remove them.",
  );
});

test("with grouping off in Settings, each has its own row at every depth", async ({
  page,
}) => {
  const { cartId, unitId, stand } = await open(page);
  await page.goto("/settings");
  await page.getByTestId("settings-grouping-off").click();
  await expect(page.getByTestId("settings-error")).toHaveCount(0);
  await page.goto(`/assemblies/${stand}`);
  await waitForSolved(page);
  await page.getByTestId(`instance-toggle-${unitId}`).click();
  for (const n of [1, 2, 3, 4])
    await expect(row(page, `Rubber foot <${n}>`)).toHaveCount(1);
  await page.getByTestId(`instance-toggle-${cartId}`).click();
  // The cart's own drive unit, a level further down.
  await page
    .getByTestId("inner-row")
    .filter({ hasText: /^Drive unit/ })
    .getByRole("treeitem")
    .press("ArrowRight");
  for (const n of [1, 2, 3, 4])
    await expect(row(page, `Rubber foot <${n}>`)).toHaveCount(2);
  await expect(row(page, /^Rubber foot, 4 of them/)).toHaveCount(0);
});

test("Delete on a part inside deletes nothing and says where to do it", async ({
  page,
}) => {
  const { unitId, unit, version } = await open(page);
  const before = await version();
  await page.getByTestId(`instance-toggle-${unitId}`).click();
  await row(page, "Housing").click();
  await page.keyboard.press("Delete");
  const notice = page.getByTestId("done-elsewhere");
  await expect(notice).toContainText(
    "Housing <1> is part of Drive unit. Open Drive unit to remove it.",
  );
  await expect(page.getByTestId("instance-row")).toHaveCount(3);
  expect(await version()).toBe(before);
  // Something else picked: it is no longer about anything.
  await row(page, "Shaft, grounded").click();
  await expect(notice).toHaveCount(0);

  await row(page, "Housing").click();
  await page.keyboard.press("Delete");
  await page.getByTestId("done-elsewhere-open").click();
  await expect(page).toHaveURL(new RegExp(`/assemblies/${unit}$`));
});

test("a refused Delete is sent once, and what was selected stays selected", async ({
  page,
}) => {
  const { shaftId } = await open(page);
  let sent = 0;
  await page.route(/\/instances\/(batch$|[0-9a-f-]+)/, (route) => {
    sent += 1;
    return route.fulfill({
      status: 503,
      json: {
        error: {
          code: "documents_over_budget",
          message: "This took too long.",
          details: {},
        },
      },
    });
  });
  const shaft = await componentRow(page, shaftId);
  await shaft.click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("assembly-action-error")).toContainText(
    "This took too long.",
  );
  await expect(shaft).toHaveAttribute("aria-selected", "true");
  expect(sent).toBe(1);
  await page.unroute(/\/instances\/(batch$|[0-9a-f-]+)/);
  await fromRowMenu(page, shaftId, "remove");
  await expect(shaft).toHaveCount(0);
});
