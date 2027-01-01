/**
 * ONE-FILE slice 1: a two-part hinge made from one assembly.
 *
 * New component, twice, each opened in place; a revolute joint through the
 * bore; neither leaf in the Parts list. Then the assembly is copied and the
 * copy's leaf made thicker in place: the original's volumes stay to the last
 * digit. The leaves' features go in through the API, as other specs draw
 * theirs by hand.
 */
import { pickDispatch, waitForSolved } from "./assemblyFlow";
import { expect, type Page, test } from "./fixtures";
import { createFeature } from "./partSeed";
import { openRowActions, seedSession } from "./support";

const BORE = 2.5;
const KNUCKLE = 6;
const HALF = 1.5;
const NECK = 10;
const WIDE = 50;

/** A knuckle around the pin with a neck to its plate, on *side* of the pin. */
function knuckle(side: 1 | -1) {
  const x = side * Math.sqrt(KNUCKLE ** 2 - HALF ** 2);
  const [near, far] = [
    { x, y: -side * HALF },
    { x, y: side * HALF },
  ];
  const [nearOut, farOut] = [
    { x: side * NECK, y: near.y },
    { x: side * NECK, y: far.y },
  ];
  return [
    { id: "e1", kind: "line", start: near, end: nearOut },
    { id: "e2", kind: "line", start: nearOut, end: farOut },
    { id: "e3", kind: "line", start: farOut, end: far },
    { id: "e4", kind: "arc", center: { x: 0, y: 0 }, start: far, end: near },
    { id: "bore", kind: "circle", center: { x: 0, y: 0 }, radius: BORE },
  ];
}

function plate(side: 1 | -1) {
  const corners = [
    [NECK, -HALF],
    [WIDE, -HALF],
    [WIDE, HALF],
    [NECK, HALF],
  ].map(([x = 0, y = 0]) => ({ x: side * x, y }));
  return corners.map((start, i) => ({
    id: `e${i + 1}`,
    kind: "line",
    start,
    end: corners[(i + 1) % 4],
  }));
}

/** Knuckles from each z in *at*, 20 high, on a plate 60 high. */
async function drawLeaf(
  page: Page,
  token: string,
  part: string,
  side: 1 | -1,
  at: readonly number[],
) {
  let version = 0;
  const add = async (name: string, type: string, params: object) => {
    const made = await createFeature(page, token, part, {
      name,
      feature: { type, version: 1, params },
      expected_tree_version: version,
    });
    version = made.tree_version;
    return made.feature.id;
  };
  const solid = async (
    name: string,
    plane: object,
    entities: object[],
    distance_mm: number,
  ) => {
    const feature_id = await add(`${name} outline`, "sketch", {
      plane,
      entities,
      constraints: [],
    });
    await add(name, "extrude", {
      profile: { kind: "feature", feature_id },
      distance_mm,
      operation: "add",
      direction: "normal",
    });
  };
  const xy = { kind: "datum_plane", plane: "XY" };
  await solid("Plate", xy, plate(side), 60);
  for (const [i, z] of at.entries()) {
    const plane =
      z === 0
        ? xy
        : {
            kind: "feature",
            feature_id: await add(`Knuckle plane ${i + 1}`, "datum", {
              kind: "offset",
              base: "XY",
              offset_mm: z,
              flip: false,
            }),
          };
    await solid(`Knuckle ${i + 1}`, plane, knuckle(side), 20);
  }
}

interface Graph {
  instances: { id: string; ref_document_id: string }[];
  own_parts: { id: string; name: string }[];
}

test("a hinge is made in one assembly, and editing a copy leaves it alone", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const graphOf = async (id: string) =>
    (await (
      await page.request.get(`/api/v1/assemblies/${id}`, { headers })
    ).json()) as Graph;
  /** Each own part's volume, by name, from the kernel. */
  const volumes = async (id: string) => {
    const out: Record<string, number> = {};
    for (const part of (await graphOf(id)).own_parts) {
      const answer = await page.request.post(
        `/api/v1/parts/${part.id}/evaluate`,
        { headers },
      );
      expect(answer.ok(), await answer.text()).toBe(true);
      const { properties } = (await answer.json()) as {
        properties: { volume: number };
      };
      out[part.name] = properties.volume;
    }
    return out;
  };
  const back = async () => {
    await page
      .getByRole("button", { name: "Back to the whole design" })
      .click();
    await expect(page).toHaveURL(/\/assemblies\/[0-9a-f-]+$/);
  };

  // --- Two leaves, from one assembly ---------------------------------------
  await page.goto("/assemblies");
  await page.getByTestId("create-assembly-name").fill("Hinge");
  await page.getByTestId("create-assembly-name").press("Enter");
  await page.getByTestId("assembly-open").click();
  await expect(page.getByTestId("assembly-hint")).toContainText(
    "New component",
  );
  const hinge = page.url().split("/").pop() ?? "";

  const leaf = async (side: 1 | -1, at: readonly number[], name: string) => {
    await page.getByRole("button", { name: "New component" }).click();
    // With a leaf there already it asks where to start.
    if (name === "Leaf B")
      await page.getByTestId("new-component-origin").click();
    await expect(page).toHaveURL(/\/parts\/[0-9a-f-]+\?context=/);
    await expect(page.getByTestId("in-context-banner")).toContainText(
      "in Hinge",
    );
    if (name === "Leaf B") {
      // Left undrawn, it is empty: not a failure, and nothing is missing.
      await back();
      await waitForSolved(page);
      await expect(page.getByTestId("instance-row")).toHaveCount(2);
      const empty = page.getByRole("treeitem", { name: /^Part 1, empty/ });
      await expect(empty).toBeVisible();
      await expect(page.getByTestId("assembly-failure")).toHaveCount(0);
      await empty.dblclick();
      await expect(page.getByTestId("in-context-banner")).toBeVisible();
    }
    const id = new URL(page.url()).pathname.split("/").pop() ?? "";
    await drawLeaf(page, token, id, side, at);
    await page.reload();
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
      timeout: 60_000,
    });
    await back();
    const row = page.getByTestId("instance-row").last();
    await row.getByRole("treeitem").click();
    await page.keyboard.press("F2");
    await page.getByTestId("instance-rename").fill(name);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("treeitem", { name })).toBeVisible();
  };
  await leaf(1, [0, 40], "Leaf A");
  await leaf(-1, [20], "Leaf B");
  await expect(page.getByTestId("instance-row")).toHaveCount(2);

  // --- The joint, through the bore -----------------------------------------
  await waitForSolved(page);
  const [a, b] = (await graphOf(hinge)).instances.map((row) => row.id);
  await page.keyboard.press("Escape");
  await page.keyboard.press("j");
  await expect(page.getByTestId("mate-hud")).toBeVisible();
  for (const id of [a, b])
    await pickDispatch(
      page,
      `[data-testid^="joint-origin-${id}-circle-"][aria-label$="at 0, 0, 20 millimeters"]`,
    );
  await page.getByTestId("joint-motion-revolute").click();
  await page.getByTestId("joint-rotValue").fill("50");
  await page.getByTestId("joint-ok").click();
  await expect(page.getByTestId("joint-dialog")).toBeHidden({
    timeout: 30_000,
  });
  await waitForSolved(page);
  await expect(page.getByTestId("assembly-dof")).toHaveText(/1$/);

  // --- One row in the lists ------------------------------------------------
  const before = await volumes(hinge);
  expect(Object.keys(before)).toEqual(["Leaf A", "Leaf B"]);
  await page.goto("/");
  await expect(page.getByTestId("create-part-name")).toBeVisible();
  await expect(page.getByTestId("part-row")).toHaveCount(0);
  await page.goto("/assemblies");
  await expect(page.getByTestId("assembly-holds")).toHaveText("2 components");

  // --- A copy, made thicker in place ---------------------------------------
  await openRowActions(page, "assembly");
  await page.getByTestId("assembly-duplicate").click();
  const copyRow = page
    .getByTestId("assembly-row")
    .filter({ hasText: "Hinge copy" });
  await expect(copyRow).toBeVisible();
  await copyRow.getByTestId("assembly-open").click();
  await expect(page.getByTestId("instance-row")).toHaveCount(2);
  const copy = page.url().split("/").pop() ?? "";
  await waitForSolved(page);
  expect(await volumes(copy)).toEqual(before);
  await page.getByRole("treeitem", { name: /^Leaf B/ }).dblclick();
  await expect(page.getByTestId("in-context-banner")).toContainText(
    "in Hinge copy",
  );
  await page.getByTestId("feature-select-1").dblclick();
  await page.getByTestId("extrude-distance").fill("80");
  await page.getByTestId("extrude-submit").click();
  await expect(page.getByTestId("extrude-editor")).toBeHidden({
    timeout: 30_000,
  });
  await back();
  await waitForSolved(page);

  const changed = await volumes(copy);
  expect(changed["Leaf A"]).toBe(before["Leaf A"]);
  // 20 more of a plate 40 x 3.
  expect(changed["Leaf B"]).toBeCloseTo((before["Leaf B"] ?? 0) + 2400, 6);
  expect(await volumes(hinge)).toEqual(before);

  // --- Deleting the copy names what goes with it ---------------------------
  await page.goto("/assemblies");
  await openRowActions(copyRow, "assembly");
  await page.getByTestId("assembly-delete").click();
  await expect(page.getByTestId("assembly-delete-takes")).toHaveText(
    "Its parts go with it: Leaf A and Leaf B.",
  );
  await page.getByTestId("assembly-delete-confirm").click();
  await expect(copyRow).toHaveCount(0);
  expect(await volumes(hinge)).toEqual(before);
});

test("a part being drawn in place: the notes keep clear of each other, and nothing is called failed", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await seedSession(page);
  await page.goto("/assemblies");
  await page.getByTestId("create-assembly-name").fill("Lamp");
  await page.getByTestId("create-assembly-name").press("Enter");
  await page.getByTestId("assembly-open").click();
  await page.getByRole("button", { name: "New component" }).click();
  const banner = page.getByTestId("in-context-banner");
  await expect(banner).toContainText("in Lamp");

  /** Both on screen, the first wholly above the second. */
  const above = async (upper: string, lower: string) => {
    const [a, b] = await Promise.all(
      [upper, lower].map(async (id) => {
        await expect(page.getByTestId(id)).toBeVisible();
        return page.getByTestId(id).boundingBox();
      }),
    );
    if (!a || !b) throw new Error(`${upper} or ${lower} is not drawn`);
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  };
  await above("nav-cue", "in-context-banner");

  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-XY").click();
  await expect(page.getByTestId("sketch-step")).toHaveText("On XY");
  await page.keyboard.press("c");
  await page.mouse.click(620, 380);
  await page.mouse.move(680, 380);
  await page.mouse.click(680, 380);
  await expect(page.getByTestId("sketch-save")).toContainText("1 entity");
  await page.reload();
  await expect(page.getByTestId("sketch-draft-restored")).toBeVisible({
    timeout: 30_000,
  });
  await above("sketch-draft-restored", "in-context-banner");
  await above("in-context-banner", "sketch-dro");

  // Saved, the sketch is no draft, and the way back is a click.
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("sketch-draft-restored")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to the whole design" }).click();
  await expect(
    page.getByRole("treeitem", { name: /^Part 1.*nothing solid yet/ }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("instance-failed-part")).toHaveCount(0);
  await expect(page.getByTestId("assembly-failure")).toHaveCount(0);
  await expect(page.getByTestId("assembly-export-controls")).toHaveAttribute(
    "data-export-state",
    "ready",
  );
  await page.getByTestId("assembly-export-button").click();
  await expect(page.getByTestId("assembly-export-notice")).toHaveText(
    "Part 1 has nothing solid yet",
  );
});
