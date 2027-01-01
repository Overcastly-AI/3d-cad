import { expect, test, type Page } from "./fixtures";

import { rollTo, showFeature, toggleSuppressed } from "./partBrowser";
import { createFeature, seedAllEdgeFillet, seedCube } from "./partSeed";
import { createPartViaApi, seedSession } from "./support";

/**
 * ONE CHANGE, ONE REBUILD. Every way a part's tree changes asks for its rebuild
 * as soon as the save is answered, and asks once. The page used to read the
 * tree, start the rebuild, then cancel it and start it again, which on a large
 * part cost seconds after every edit.
 *
 * Each rebuild is held back here, as it is on a large part: one that is started
 * twice then shows as a cancelled request.
 */
const REBUILD_MS = 1_500;
/** Longer than it takes to make another edit, on a busy machine too. */
const SLOW_REBUILD_MS = 15_000;

/** What the page asked for since the log was last emptied, in order. */
interface Log {
  lines: string[];
  open: number;
}

const isRebuild = (url: string) => new URL(url).pathname.endsWith("/evaluate");

async function watch(page: Page, rebuildMs: number): Promise<Log> {
  const log: Log = { lines: [], open: 0 };
  const said = (url: string, method: string) => {
    const { pathname, search } = new URL(url);
    if (!/\/parts\/[^/]+/.test(pathname) || search.includes("before="))
      return null;
    if (isRebuild(url)) return "rebuild";
    if (method !== "GET") return "save";
    return pathname.endsWith("/features") ? "tree" : null;
  };
  page.on("request", (request) => {
    const what = said(request.url(), request.method());
    if (what === null) return;
    log.lines.push(what);
    if (what === "rebuild") log.open += 1;
  });
  const over =
    (how: string) => (request: { url(): string; method(): string }) => {
      const what = said(request.url(), request.method());
      if (what === "rebuild") log.open -= 1;
      if (what !== null) log.lines.push(`${what} ${how}`);
    };
  page.on("requestfinished", over("answered"));
  page.on("requestfailed", over("cancelled"));
  await page.route(
    (url) => isRebuild(url.href),
    async (route) => {
      await new Promise((next) => setTimeout(next, rebuildMs));
      // Cancelled meanwhile: there is nothing left to answer.
      await route.continue().catch(() => undefined);
    },
  );
  return log;
}

/** The page has asked for all it is going to. */
async function quiet(page: Page, log: Log): Promise<void> {
  let seen = -1;
  let same = 0;
  await expect
    .poll(
      () => {
        same = log.lines.length === seen && log.open === 0 ? same + 1 : 0;
        seen = log.lines.length;
        return same;
      },
      { timeout: 60_000, intervals: [250] },
    )
    .toBeGreaterThan(5);
  await expect(page.getByTestId("eval-status")).not.toHaveText("Solving…");
}

/** What *act* made the page ask for, until it is done. */
async function asked(
  page: Page,
  log: Log,
  act: () => Promise<void>,
): Promise<string[]> {
  await quiet(page, log);
  log.lines.length = 0;
  await act();
  await expect.poll(() => log.lines.includes("save")).toBe(true);
  await quiet(page, log);
  return [...log.lines];
}

const rebuilds = (lines: readonly string[]) =>
  lines.filter((line) => line === "rebuild" || line === "rebuild cancelled");

async function volume(page: Page): Promise<number> {
  const text = await page.getByTestId("prop-volume").innerText();
  const number = /[\d.]+/.exec(text.replace(/,/g, ""))?.[0];
  if (number === undefined) throw new Error(`no volume in "${text}"`);
  return Number.parseFloat(number);
}

async function editDepth(page: Page, depth: string): Promise<void> {
  await (await showFeature(page, 1)).dblclick();
  const field = page.getByTestId("extrude-distance");
  await expect(field).toBeVisible();
  await field.fill(depth);
  await field.press("Enter");
}

/** Sketch, a 20 mm cube, a plane nothing uses, and a fillet. */
async function open(page: Page, rebuildMs = REBUILD_MS) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "One rebuild");
  const cube = await seedCube(page, token, part.id);
  const plane = await createFeature(page, token, part.id, {
    name: "Plane1",
    feature: {
      type: "datum",
      version: 1,
      params: { kind: "offset", base: "XY", offset_mm: 5 },
    },
    expected_tree_version: cube,
  });
  await seedAllEdgeFillet(page, token, part.id, 2, plane.tree_version);
  const log = await watch(page, rebuildMs);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  return { token, partId: part.id, log };
}

test("every change of the tree asks for one rebuild, and a rename for none", async ({
  page,
}) => {
  test.slow();
  const { log } = await open(page);
  const found: Record<string, string[]> = {};
  const record = async (name: string, act: () => Promise<void>) => {
    found[name] = await asked(page, log, act);
    console.log(`${name}: ${found[name]!.join(", ")}`);
  };

  await record("edit a size", () => editDepth(page, "30"));
  await record("drag a handle", async () => {
    await (await showFeature(page, 1)).dblclick();
    const grip = page.getByTestId("extrude-depth-handle");
    await expect(grip).toBeVisible();
    const box = (await grip.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 5; step += 1)
      await page.mouse.move(x, y - step * 8);
    await page.mouse.up();
    const field = page.getByTestId("extrude-distance");
    await expect(field).not.toHaveValue("30");
    await field.press("Enter");
  });
  await record("suppress", () => toggleSuppressed(page, 3));
  await record("unsuppress", () => toggleSuppressed(page, 3));
  await record("reorder", async () => {
    await (await showFeature(page, 3)).click();
    await page.keyboard.press("Alt+ArrowUp");
  });
  await record("undo", () => page.getByTestId("undo-button").click());
  await record("redo", () => page.getByTestId("redo-button").click());
  await record("move the rollback bar", () => rollTo(page, 1));
  await record("move it back", () => page.keyboard.press("Control+z"));
  await record("delete", async () => {
    await (await showFeature(page, 3)).click(); // the plane, last by now
    await page.keyboard.press("Delete");
  });
  await record("add", async () => {
    await page.getByTestId("new-extrude").click();
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await page.getByTestId("extrude-distance").fill("40");
    await page.getByTestId("extrude-distance").press("Enter");
  });
  await page.getByTestId("parameters-tool").click();
  const panel = page.getByTestId("parameters-panel");
  await record("add a parameter", async () => {
    await panel.getByTestId("parameters-add").click();
    await panel.getByTestId("parameter-name").last().fill("H");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const expression = panel.getByTestId("parameter-expression").last();
    await expression.fill("20");
    await expression.press("Enter");
  });
  await record("change a parameter", async () => {
    const expression = panel.getByTestId("parameter-expression").last();
    await expression.fill("25");
    await expression.press("Enter");
  });
  await page.getByTestId("parameters-close").click();

  const built = await volume(page);
  const renames = {
    "rename a feature": async () => {
      await (await showFeature(page, 1)).click();
      await page.keyboard.press("F2");
      await page.getByTestId("feature-rename-1").fill("Block");
      await page.keyboard.press("Enter");
    },
    "rename a body": async () => {
      await page.getByTestId("body-select-0").click({ button: "right" });
      await page.getByTestId("body-ctx-rename").click();
      await page.getByTestId("body-rename-0").fill("Housing");
      await page.keyboard.press("Enter");
    },
    "rename the part": async () => {
      await page.getByTestId("document-menu").click();
      await page.getByTestId("document-rename").click();
      await page.getByTestId("document-name-input").fill("Renamed");
      await page.keyboard.press("Enter");
    },
  };
  for (const [name, act] of Object.entries(renames)) await record(name, act);

  for (const [name, lines] of Object.entries(found)) {
    expect
      .soft(rebuilds(lines), name)
      .toEqual(name in renames ? [] : ["rebuild"]);
    // Asked for on the save's answer, not once the tree has been read again.
    if (!(name in renames))
      expect
        .soft(lines.indexOf("rebuild"), name)
        .toBeLessThan(lines.lastIndexOf("tree answered"));
  }
  // A rename leaves the part as solved as it was.
  await expect(page.getByTestId("eval-status")).toHaveText("Solved");
  expect(await volume(page)).toBe(built);
});

test("a second edit made while the first rebuilds is the one that stays", async ({
  page,
}) => {
  test.slow();
  const { log } = await open(page, SLOW_REBUILD_MS);
  await toggleSuppressed(page, 3);
  const lines = await asked(page, log, async () => {
    await editDepth(page, "30");
    await expect.poll(() => rebuilds(log.lines).length).toBe(1);
    await editDepth(page, "35");
  });
  // Dropped as the second one is asked for: the browser tells of either first.
  expect(rebuilds(lines).sort()).toEqual([
    "rebuild",
    "rebuild",
    "rebuild cancelled",
  ]);
  await expect.poll(() => volume(page)).toBeCloseTo(20 * 20 * 35, 0);
});

test("a save that fails starts no rebuild", async ({ page }) => {
  const { log } = await open(page);
  await page.route("**/suppress", (route) =>
    route.fulfill({ status: 500, json: { error: { message: "No." } } }),
  );
  const before = await volume(page);
  const lines = await asked(page, log, () => toggleSuppressed(page, 3));
  expect(rebuilds(lines)).toEqual([]);
  expect(await volume(page)).toBe(before);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved");
});

test("a change over another window's loads that one first, and rebuilds once", async ({
  page,
}) => {
  const { log, token, partId } = await open(page);
  await quiet(page, log);
  const { tree_version, features } = (await (
    await page.request.get(`/api/v1/parts/${partId}/features`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as {
    tree_version: number;
    features: { id: string; feature: { params: object } }[];
  };
  const extrude = features[1]!;
  const other = await page.request.patch(
    `/api/v1/parts/${partId}/features/${extrude.id}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        expected_tree_version: tree_version,
        feature: {
          ...extrude.feature,
          params: { ...extrude.feature.params, distance_mm: 50 },
        },
      },
    },
  );
  expect(other.ok()).toBe(true);
  const lines = await asked(page, log, () => toggleSuppressed(page, 3));
  // Ours was stored on top of theirs.
  await expect.poll(() => volume(page)).toBeCloseTo(20 * 20 * 50, 0);
  expect(rebuilds(lines)).toEqual(["rebuild"]);
});
