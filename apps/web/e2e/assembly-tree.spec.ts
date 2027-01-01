import { clickBody, componentRow, onBody, waitForSolved } from "./assemblyFlow";
import { breakJoint, seedDriveUnit, type DriveUnit } from "./driveUnit";
import { expect, test } from "./fixtures";
import type { Page } from "./fixtures";
import { hold, middleOf } from "./menuFlow";

/**
 * The assembly's tree (docs/design/workspace-redesign, slice 3), over a drive
 * unit of twelve components: a base, four feet, a housing, a cap on a hinge, a
 * loose shaft and four library screws, with nine joints.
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

async function open(
  page: Page,
): Promise<DriveUnit & { id: (n: string) => string }> {
  const unit = await seedDriveUnit(page);
  await page.goto(`/assemblies/${unit.assemblyId}`);
  await waitForSolved(page);
  return { ...unit, id: (name) => unit.ids.get(name) as string };
}

test("copies share a row, and one selection is in the tree, the view and the panel", async ({
  page,
}) => {
  const { id } = await open(page);
  const feet = row(page, "Rubber foot, 4 of them");
  await expect(feet).toHaveAttribute("aria-expanded", "false");
  await expect(row(page, "Base plate, grounded")).toBeVisible();
  await expect(row(page, "Shaft, under-constrained")).toBeVisible();
  // Six for the shaft and one for the cap on its hinge: the seven of the panel.
  await expect(
    page.getByTestId(`instance-loose-${id("Shaft <1>")}`),
  ).toHaveAttribute("title", "Can still move: 6 degrees of freedom");
  await expect(
    page.getByTestId(`instance-loose-${id("End cap <1>")}`),
  ).toHaveAttribute("title", "Can still move: 1 degree of freedom");
  await expect(page.getByTestId("assembly-dof")).toHaveText(/7$/);
  await expect(row(page, "Fasteners, 4")).toBeVisible();
  await expect(row(page, "Joints, 9")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await shoot(page, "after");

  // Nothing is numbered; a name shows over what the pointer rests on.
  const housing = page.getByTestId(`component-tag-${id("Housing <1>")}`);
  await expect(housing).toHaveText("Housing <1>");
  await expect(housing).toHaveCSS("opacity", "0");
  await onBody(page, id("Housing <1>"));
  await expect(housing).toHaveCSS("opacity", "1");
  await shoot(page, "hover");

  // Picked in the view: its row is opened to, and the panel is about it.
  const second = id("Rubber foot <2>");
  await clickBody(page, second);
  const copy = page.getByTestId(`instance-select-${second}`);
  await expect(copy).toBeInViewport();
  await expect(copy).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("selected-component")).toContainText(
    "Rubber foot <2>",
  );
  // A screw is two folds down.
  await clickBody(page, id("ISO 4762 M8 x 16 <2>"));
  await expect(
    page.getByTestId(`instance-select-${id("ISO 4762 M8 x 16 <2>")}`),
  ).toBeInViewport();
  await expect(copy).toHaveAttribute("aria-selected", "false");

  // Picked in the tree: the view and the panel follow.
  await (await componentRow(page, id("Rubber foot <3>"))).click();
  await expect(page.getByTestId("selected-component")).toContainText(
    "Rubber foot <3>",
  );
  await shoot(page, "group-open");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("selected-component")).toHaveCount(0);
});

test("a shared row hides, isolates and shows all of its copies", async ({
  page,
}) => {
  const { id } = await open(page);
  const feet = row(page, "Rubber foot, 4 of them");
  const drawn = page.locator('[data-testid^="component-tag-"]');
  await expect(drawn).toHaveCount(12);
  await feet.hover();
  await page.getByTestId(`copies-visibility-${id("Rubber foot <1>")}`).click();
  await expect(drawn).toHaveCount(8);
  await expect(feet).toHaveAccessibleName(/hidden/);

  await feet.click({ button: "right" });
  const menu = page.getByTestId("tree-context-menu");
  await expect(menu).toContainText("Rubber foot");
  await page.getByTestId("copies-ctx-isolate").click();
  await expect(drawn).toHaveCount(4);
  await page.getByTestId("browser-group-components").click({ button: "right" });
  await page.getByTestId("ctx-show-all").click();
  await expect(drawn).toHaveCount(12);

  // One of them alone: the shared row says how many are not drawn.
  await (await componentRow(page, id("Rubber foot <4>"))).hover();
  await page
    .getByTestId(`instance-visibility-${id("Rubber foot <4>")}`)
    .click();
  await expect(feet).toHaveAccessibleName(/1 hidden/);
});

test("a joint that cannot hold is pinned, and its row is one click away", async ({
  page,
}) => {
  const unit = await open(page);
  await expect(page.getByTestId("assembly-failure")).toHaveCount(0);
  const mate = await breakJoint(page, unit);
  await page.reload();
  await waitForSolved(page);
  const pinned = page.getByTestId("assembly-failure");
  await expect(pinned).toContainText("Revolute 2 cannot hold");
  // Joints was folded; it opens for the one that failed.
  const failed = page.locator(
    `[data-testid="mate-row"][data-mate-id="${mate}"]`,
  );
  await expect(failed).toHaveAttribute("data-mate-state", "conflict");
  await expect(failed).toBeVisible();
  // The loose part is still loose, whatever the joints say.
  await expect(row(page, "Shaft, under-constrained")).toBeVisible();
  await shoot(page, "failing");

  await page.getByTestId("browser-group-joints").click();
  await expect(failed).toBeHidden();
  await page.getByTestId("assembly-show-failure").click();
  const item = failed.getByRole("treeitem");
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute("aria-selected", "true");

  // From the keyboard: Delete takes it out, and the notice goes with it.
  await page.keyboard.press("Delete");
  await expect(failed).toHaveCount(0);
  await waitForSolved(page);
  await expect(pinned).toHaveCount(0);
});

test("find, filter and the keyboard; a held finger opens the menu", async ({
  page,
}) => {
  const { id } = await open(page);
  await page.getByTestId("browser-search").fill("foot <2>");
  await expect(row(page, "Rubber foot <2>").first()).toBeVisible();
  await expect(
    page.getByTestId("instance-row").filter({ visible: true }),
  ).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByTestId("browser-filter").click();
  await page.getByTestId("browser-filter-loose").click();
  await expect(
    page.getByTestId("instance-row").filter({ visible: true }),
  ).toHaveCount(2);
  await expect(row(page, "End cap, under-constrained")).toBeVisible();
  await expect(row(page, "Shaft, under-constrained")).toBeVisible();
  await page.getByTestId("browser-filter-clear").click();

  // Down, open, in, hide, out.
  await page.getByTestId("browser-group-components").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Base plate, grounded")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const first = page.getByTestId(`instance-select-${id("Rubber foot <1>")}`);
  await expect(first).toBeFocused();
  await page.keyboard.press("v");
  await expect(first).toHaveAccessibleName(/hidden/);
  await page.keyboard.press("v");
  await page.keyboard.press("Shift+F10");
  await expect(page.getByTestId("instance-context-menu-heading")).toContainText(
    "Rubber foot <1>",
  );
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row(page, "Rubber foot, 4 of them")).toBeFocused();

  await hold(page, await middleOf(row(page, "Housing, grounded")), 800);
  await expect(page.getByTestId("instance-context-menu-heading")).toContainText(
    "Housing <1>",
  );
});

/** Names of the components, as the server has them. */
async function stored(page: Page, unit: DriveUnit) {
  const reply = await page.request.get(
    `/api/v1/assemblies/${unit.assemblyId}`,
    {
      headers: { Authorization: `Bearer ${unit.token}` },
    },
  );
  return (await reply.json()) as {
    doc_version: number;
    instances: { id: string; name: string; grounded: boolean }[];
    mates: unknown[];
  };
}

test("a joint picked in the tree lights what it joins, and Escape clears it", async ({
  page,
}) => {
  const { id } = await open(page);
  await page.getByTestId("browser-group-joints").click();
  const joint = row(page, /^Revolute 1/);
  await joint.click();
  await expect(joint).toHaveAttribute("aria-selected", "true");
  const lit = page.locator("[data-lit-component]");
  await expect(lit).toHaveCount(2);
  for (const name of ["Housing <1>", "End cap <1>"])
    await expect(page.getByTestId(`component-tag-${id(name)}`)).toHaveAttribute(
      "data-lit-component",
      "true",
    );
  await shoot(page, "joint-picked");
  await page.keyboard.press("Escape");
  await expect(joint).toHaveAttribute("aria-selected", "false");
  await expect(lit).toHaveCount(0);
});

test("select, ground and delete all the copies, each in one undo step", async ({
  page,
}) => {
  const unit = await open(page);
  const feet = row(page, /^Rubber foot, 4 of them/);
  const choose = async (item: string) => {
    await feet.click({ button: "right" });
    await page.getByTestId(`copies-ctx-${item}`).click();
  };
  await choose("select");
  await expect(feet).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("[data-lit-component]")).toHaveCount(4);
  await expect(page.getByTestId("selected-copies")).toContainText(
    "4 components",
  );
  await shoot(page, "all-selected");
  // A right-click on one of them in the view is about all of them; on another
  // component it is about that one, and neither changes the selection.
  const near = await onBody(page, unit.id("Rubber foot <2>"));
  await page.mouse.click(near.x, near.y, { button: "right" });
  await expect(page.getByTestId("copies-ctx-remove")).toHaveText(
    /Delete all 4/,
  );
  await shoot(page, "group-menu-in-view");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("copies-ctx-remove")).toHaveCount(0);
  const other = await onBody(page, unit.id("Housing <1>"));
  await page.mouse.click(other.x, other.y, { button: "right" });
  await expect(page.getByTestId("instance-ctx-remove")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(feet).toHaveAttribute("aria-selected", "true");
  // The keys act on all of them, as on one.
  await page.keyboard.press("v");
  await expect(feet).toHaveAccessibleName(/hidden/);
  await page.keyboard.press("v");

  const { doc_version } = await stored(page, unit);
  await choose("ground");
  await expect(feet).toHaveAccessibleName(/, grounded/);
  expect((await stored(page, unit)).doc_version).toBe(doc_version + 1);
  await waitForSolved(page);
  await choose("unground");
  await expect(feet).not.toHaveAccessibleName(/grounded/);
  await waitForSolved(page);

  const before = await stored(page, unit);
  await feet.click({ button: "right" });
  await expect(page.getByTestId("copies-ctx-remove")).toHaveText(
    /Delete all 4/,
  );
  await shoot(page, "group-menu");
  await page.getByTestId("copies-ctx-remove").click();
  await expect(feet).toHaveCount(0);
  await expect(page.getByTestId("instance-row")).toHaveCount(8);
  await waitForSolved(page);
  await page.keyboard.press("Control+z");
  await expect(feet).toBeVisible();
  const after = await stored(page, unit);
  expect(after.instances).toEqual(before.instances);
  expect(after.mates).toEqual(before.mates);
});

test("Ctrl+Z is not lost while the server is slow to answer", async ({
  page,
}) => {
  const unit = await open(page);
  const feet = row(page, /^Rubber foot, 4 of them/);
  const before = await stored(page, unit);
  const late = (url: RegExp, ms: number) =>
    page.route(url, async (route) => {
      const response = await route.fetch();
      await new Promise((done) => setTimeout(done, ms));
      await route.fulfill({ response });
    });
  const removeAll = async () => {
    await feet.click({ button: "right" });
    await page.getByTestId("copies-ctx-remove").click();
  };

  // Pressed before the delete is answered.
  const batch = /\/instances\/batch$/;
  await late(batch, 3000);
  const deleted = page.waitForResponse(batch);
  await removeAll();
  const undone = page.waitForResponse(/\/undo$/);
  await page.keyboard.press("Control+z");
  await deleted;
  expect((await undone).ok()).toBe(true);
  await expect(feet).toBeVisible();
  expect((await stored(page, unit)).instances).toEqual(before.instances);
  await page.unroute(batch);
  await waitForSolved(page);

  // Every read of the assembly is behind, and the undo is answered before it.
  const read = new RegExp(`/assemblies/${unit.assemblyId}$`);
  await late(read, 2500);
  await removeAll();
  await expect(feet).toHaveCount(0, { timeout: 15_000 });
  await page.keyboard.press("Control+z");
  await expect(feet).toBeVisible({ timeout: 15_000 });
  await waitForSolved(page);
  await expect(feet).toBeVisible();
  expect((await stored(page, unit)).instances).toEqual(before.instances);
  await page.unroute(read);
});

test("an undo whose answer is lost is shown as the server has it", async ({
  page,
}) => {
  const unit = await open(page);
  const feet = row(page, /^Rubber foot, 4 of them/);
  const before = await stored(page, unit);
  await feet.click({ button: "right" });
  await page.getByTestId("copies-ctx-remove").click();
  await expect(feet).toHaveCount(0, { timeout: 15_000 });
  await waitForSolved(page);

  // Done by the server, and the connection drops before it can say so.
  await page.route(
    /\/undo$/,
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await page.keyboard.press("Control+z");
  await expect(feet).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("No answer came to that undo")).toBeVisible();
  await waitForSolved(page);
  expect((await stored(page, unit)).instances).toEqual(before.instances);
});

test("F2 renames a component, never over another window's name", async ({
  page,
}) => {
  const unit = await open(page);
  const foot = unit.id("Rubber foot <2>");
  const field = page.getByTestId("instance-rename");
  const nameOf = async (id: string) =>
    (await stored(page, unit)).instances.find((i) => i.id === id)?.name;

  // Selected in the view, its row brought out from under the shared one.
  await clickBody(page, unit.id("Housing <1>"));
  await page.keyboard.press("F2");
  await expect(field).toHaveValue("Housing");
  await field.fill("Gearbox");
  await field.press("Enter");
  const gearbox = row(page, /^Gearbox/);
  await expect(gearbox).toBeFocused();
  expect(await nameOf(unit.id("Housing <1>"))).toBe("Gearbox");

  await (await componentRow(page, foot)).click();
  await page.keyboard.press("F2");
  await expect(field).toHaveValue("Rubber foot <2>");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await page.keyboard.press("F2");
  await field.fill("Front foot");
  // Another window renames it while this one types.
  const { doc_version } = await stored(page, unit);
  const theirs = await page.request.patch(
    `/api/v1/assemblies/${unit.assemblyId}/instances/${foot}`,
    {
      data: { expected_version: doc_version, name: "Rear foot" },
      headers: { Authorization: `Bearer ${unit.token}` },
    },
  );
  expect(theirs.ok()).toBe(true);
  await field.press("Enter");
  await expect(page.getByTestId("assembly-action-error")).toContainText(
    "changed in another window",
  );
  expect(await nameOf(foot)).toBe("Rear foot");
  // The copies still share a row, under the part's own name.
  await expect(page.getByTestId(`instance-select-${foot}`)).toHaveText(
    "Rear foot",
  );
  await expect(row(page, /^Rubber foot, 4 of them/)).toBeVisible();
});

test("Delete takes the component that is lit, and nothing when none is", async ({
  page,
}) => {
  const { id } = await open(page);
  const rows = page.getByTestId("instance-row");
  const foot = page.getByTestId(`instance-select-${id("Rubber foot <2>")}`);
  await clickBody(page, id("Rubber foot <2>"));
  await expect(foot).toHaveAttribute("aria-selected", "true");
  // A menu about another component changes neither the selection nor where the
  // keyboard is.
  const cap = await onBody(page, id("End cap <1>"));
  await page.mouse.click(cap.x, cap.y, { button: "right" });
  await expect(page.getByTestId("instance-ctx-remove")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("instance-ctx-remove")).toHaveCount(0);
  await page.keyboard.press("Delete");
  await expect(foot).toHaveCount(0);
  await expect(rows).toHaveCount(11);
  await expect(row(page, /^End cap/)).toBeVisible();
  await waitForSolved(page);

  // From a row's own menu, with the keyboard left on that row.
  await row(page, /^End cap/).click({ button: "right" });
  await page.keyboard.press("Escape");
  await expect(row(page, /^End cap/)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  // Undo is the next edit: had one of those been a delete, it would be that.
  await page.keyboard.press("Control+z");
  await expect(foot).toBeAttached();
  await expect(rows).toHaveCount(12);
});

test("with grouping off in Settings, every component has its own row", async ({
  page,
}) => {
  const { assemblyId } = await open(page);
  await expect(row(page, "Rubber foot, 4 of them")).toBeVisible();
  await page.goto("/settings");
  await page.getByTestId("settings-grouping-off").click();
  await expect(page.getByTestId("settings-error")).toHaveCount(0);
  await page.goto(`/assemblies/${assemblyId}`);
  await waitForSolved(page);
  for (const n of [1, 2, 3, 4]) {
    await expect(row(page, `Rubber foot <${n}>`)).toBeVisible();
  }
  await expect(row(page, "Rubber foot, 4 of them")).toHaveCount(0);
  // The screws keep their fold.
  await expect(row(page, "Fasteners, 4")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});
