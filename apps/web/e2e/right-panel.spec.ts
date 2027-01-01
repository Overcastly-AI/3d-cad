import { expect, test, type Page } from "./fixtures";
import { buildBracket, PartWriter, seedMotorMount } from "./materialParts";
import { openGroup, showFeature } from "./partBrowser";
import { rectangleSketch, seedCube } from "./partSeed";
import { chooseMaterial, setFold } from "./rightPanel";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * The right panel is about what is selected, and about the whole part or
 * assembly when nothing is (docs/design/workspace-redesign, slice 5).
 */
const SETTLE = { timeout: 60_000 };

const subject = (page: Page) => page.getByTestId("panel-subject");
const card = (page: Page, of: string) => page.getByTestId(`selected-${of}`);
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${SCREENSHOT_DIR}/right-panel-${name}.png` });

async function openPart(page: Page, id: string): Promise<void> {
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  await expect(page.getByTestId("body-inspector")).toBeVisible(SETTLE);
}

test.describe("the right panel of a part", () => {
  test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
  test.setTimeout(180_000);

  test("is the part, then the feature picked, by mouse and by keyboard", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Shelf bracket");
    await buildBracket(new PartWriter(page, token, id));
    await openPart(page, id);

    // Nothing is selected: the numbers people check are in view.
    await expect(subject(page)).toHaveText("Shelf bracket");
    await chooseMaterial(page, "aluminium_6061");
    await expect(page.getByTestId("prop-mass")).toContainText("g", SETTLE);
    await expect(page.getByTestId("prop-extents")).toContainText(
      "80 × 50 × 65",
    );
    await expect(page.getByTestId("prop-volume")).toContainText("mm³");
    // The rest is one click away.
    await expect(page.getByTestId("prop-faces")).toHaveCount(0);
    await setFold(page, "part-details", true);
    for (const id of [
      "center-of-mass",
      "centroid",
      "bbox-min",
      "bbox-max",
      "faces",
      "edges",
      "shells",
    ]) {
      await expect(page.getByTestId(`prop-${id}`)).toContainText(/\d/);
    }
    await setFold(page, "part-details", false);
    await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
    await shot(page, "part-1440");
    const mass = await page.getByTestId("prop-mass").innerText();

    // A feature: the whole part folds under it, with its mass in view.
    const row = await showFeature(page, 3);
    await row.click();
    await expect(card(page, "feature")).toBeVisible();
    const name = await subject(page).innerText();
    await expect(row).toContainText(name);
    await expect(page.getByTestId("prop-volume")).toHaveCount(0);
    const whole = page.getByTestId("whole-part");
    expect(mass).toContain((await whole.innerText()).match(/[\d.]+/)![0]);
    await shot(page, "feature-1440");

    // The keyboard opens the fold, follows a link, edits, and lets go.
    await whole.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("prop-volume")).toBeVisible();
    await expect(card(page, "feature")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("prop-volume")).toHaveCount(0);
    await page.getByTestId("uses").first().focus();
    await page.keyboard.press("Enter");
    await expect(subject(page)).not.toHaveText(name);
    await page.getByTestId("used-by").first().click();
    await expect(subject(page)).toHaveText(name);
    await card(page, "edit").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    // While a value is changed, what is watched is the whole part.
    await expect(subject(page)).toHaveText("Shelf bracket");
    await expect(page.getByTestId("prop-volume")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-editor")).toHaveCount(0);
    await row.click();
    await expect(subject(page)).toHaveText(name);
    await page.keyboard.press("Escape");
    await expect(subject(page)).toHaveText("Shelf bracket");

    // The panel is as it was left after a reload.
    await row.click();
    await setFold(page, "whole-part", true);
    await page.reload();
    await (await showFeature(page, 3)).click();
    await expect(whole).toHaveAttribute("aria-expanded", "true", SETTLE);
    await expect(page.getByTestId("prop-volume")).toBeVisible();
  });

  test("is a body, with its own material, mass and look", async ({ page }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Two blocks");
    const part = new PartWriter(page, token, id);
    await part.extrude("Left", rectangleSketch(0, 0, 20, 20), 20);
    await part.extrude("Right", rectangleSketch(40, 0, 20, 20), 20, {
      merge: false,
    });
    await openPart(page, id);
    await openGroup(page, "bodies");
    await page.getByTestId("body-select-1").click();
    await expect(card(page, "body")).toBeVisible();
    await expect(card(page, "material")).toContainText("No material");

    // Its material row opens the picker on that body alone.
    await card(page, "material").click();
    await page.getByTestId("material-option-steel_1018").click();
    await expect(card(page, "material")).toContainText(
      "Steel (AISI 1018)",
      SETTLE,
    );
    await expect(card(page, "mass")).toContainText("62.96 g", SETTLE);
    await page.getByTestId("appearance-close").click();
    await setFold(page, "whole-part", true);
    await expect(page.getByTestId("material-unassigned")).toContainText(
      "Body 1 has no material",
    );
    await setFold(page, "whole-part", false);

    // Drawn as asked, and the browser's eye agrees.
    await page.getByTestId("show-as-hidden").click();
    await expect(page.getByTestId("show-as-hidden")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("show-as-solid").click();

    await page.getByTestId("made-by").click();
    await expect(card(page, "feature")).toBeVisible();
    await page.getByTestId("clear-selection").click();
    await expect(subject(page)).toHaveText("Two blocks");
  });

  test("is the face a saved plane left selected", async ({ page }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Face block");
    await seedCube(page, token, id);
    await openPart(page, id);
    await chooseMaterial(page, "aluminium_6061");
    await page.getByTestId("tool-datum").click();
    await page.getByTestId("datum-kind").selectOption("on_face");
    await page.getByTestId("datum-on-face-pick").click();
    await page.locator('[data-testid^="plane-pick-face-"]').first().click();
    await page.getByTestId("datum-submit").click();
    await expect(card(page, "feature")).toBeVisible(SETTLE);
    // A command that is opened and cancelled selects no feature.
    await page.getByTestId("new-extrude").click();
    await expect(page.getByTestId("extrude-editor")).toBeVisible();
    await page.keyboard.press("Escape");

    await expect(card(page, "face")).toBeVisible(SETTLE);
    await expect(subject(page)).toHaveText("Flat face");
    await expect(card(page, "area")).toContainText("400");
    await expect(page.getByTestId("made-by")).toHaveText("Extrude1");
    await expect(card(page, "look")).toContainText("Aluminum 6061");
    await shot(page, "face-1440");
    await card(page, "look").click();
    await expect(page.getByTestId("appearance-scope-faces")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByTestId("appearance-close").click();
    await card(page, "hole").click();
    await expect(page.getByTestId("hole-editor")).toBeVisible();
    await page.keyboard.press("Escape");
    await card(page, "sketch").click();
    await expect(page.getByTestId("sketch-strip")).toBeVisible(SETTLE);
  });
});

test.describe("the right panel by touch at 1280", () => {
  test.use({
    panelFolds: "closed",
    hasTouch: true,
    viewport: { width: 1280, height: 720 },
  });
  test.setTimeout(180_000);

  test("every number of a part is a tap away, and nothing runs over", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const { id } = await createPartViaApi(page, token, "Touch block");
    await seedCube(page, token, id);
    await openPart(page, id);
    // A tap opens the feature, and its Cancel leaves it selected.
    await (await showFeature(page, 1)).tap();
    await page.getByTestId("extrude-cancel").tap();
    await expect(card(page, "feature")).toBeVisible();
    const panel = page.locator('[data-viewport-chrome="panel-inspector"]');
    const inside = await panel.evaluate((node) =>
      [...node.querySelectorAll("button")].map((button) => {
        const at = button.getBoundingClientRect();
        const frame = node.getBoundingClientRect();
        return {
          name: button.textContent,
          fits: at.left >= frame.left && at.right <= frame.right + 0.5,
          tall: at.height >= 24,
        };
      }),
    );
    expect(inside.filter((one) => !one.fits || !one.tall)).toEqual([]);
    await page.getByTestId("whole-part").tap();
    await expect(page.getByTestId("prop-volume")).toContainText("8,000");
    await page.getByTestId("part-details").tap();
    await page.getByTestId("prop-shells").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("prop-shells")).toContainText("1");
    // Nothing is wrong with the part, so its state takes no room.
    await expect(page.getByTestId("body-status")).toHaveText("Up to date");
    await expect(page.getByTestId("body-status")).not.toBeInViewport();
    await page.getByTestId("clear-selection").tap();
    await expect(subject(page)).toHaveText("Touch block");
  });
});

test.describe("the right panel of an assembly", () => {
  test.use({ panelFolds: "closed", viewport: { width: 1440, height: 900 } });
  test.setTimeout(240_000);

  test("is the component picked, then the assembly again", async ({ page }) => {
    const { token } = await seedSession(page);
    const id = await seedMotorMount(page, token);
    await page.goto(`/assemblies/${id}`);
    await expect(page.getByTestId("assembly-mass")).toContainText("kg", {
      timeout: 120_000,
    });
    await expect(subject(page)).toHaveText("Motor mount");
    await expect(page.getByTestId("assembly-centroid")).toHaveCount(0);
    await setFold(page, "assembly-details", true);
    await expect(page.getByTestId("assembly-centroid")).toContainText(/\d/);
    await setFold(page, "assembly-details", false);

    const housing = page
      .locator('[data-testid^="instance-select-"]')
      .filter({ hasText: "Housing" });
    await housing.click();
    await expect(card(page, "component")).toBeVisible();
    await expect(subject(page)).toContainText("Housing");
    await expect(card(page, "mass")).toContainText(/\d/);
    await expect(card(page, "material")).toContainText("Aluminum 6061");
    await expect(card(page, "size")).toContainText("76 × 76 × 60");
    await expect(card(page, "position")).toContainText("0, 0, 10");
    // What the solver says, and the whole mass, stay in view.
    await expect(page.getByTestId("assembly-solve-status")).toBeVisible();
    await expect(page.getByTestId("whole-assembly")).toContainText("kg");
    await shot(page, "component-1440");
    await page.getByTestId("whole-assembly").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("assembly-volume")).toBeVisible();
    await page.keyboard.press("Enter");

    await page.getByTestId("show-as-ghost").click();
    await expect(page.getByTestId("show-as-ghost")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(subject(page)).toHaveText("Motor mount");

    await housing.click();
    await card(page, "open").click();
    await expect(page).toHaveURL(/\/parts\/[0-9a-f-]+/);
    await expect(subject(page)).toHaveText("Housing", SETTLE);
  });

  test("says what a mass is without, and lists what bodies are made of", async ({
    page,
  }) => {
    const { token } = await seedSession(page);
    const send = async (path: string, data: object) => {
      const response = await page.request.post(`/api/v1/assemblies${path}`, {
        data,
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string };
    };
    const part = async (name: string) =>
      new PartWriter(
        page,
        token,
        (await createPartViaApi(page, token, name)).id,
      );
    const assembly = async (
      name: string,
      placed: { name: string; id: string; kind: "part" | "assembly" }[],
    ) => {
      const { id } = await send("", { name });
      for (const [at, one] of placed.entries()) {
        await send(`/${id}/instances`, {
          name: one.name,
          ref_document_id: one.id,
          ref_document_kind: one.kind,
          grounded: true,
          placement: {
            position: { x: at * 40, y: 0, z: 0 },
            orientation: { x: 0, y: 0, z: 0, w: 1 },
          },
          expected_version: at,
        });
      }
      return id;
    };

    // Its one body is steel; the part's own aluminum is used by none.
    const cube = await part("Cube");
    const body = await cube.extrude("Block", rectangleSketch(0, 0, 20, 20), 20);
    await cube.dress({
      materials: {
        default_material: "aluminium_6061",
        bodies: [{ base_feature_id: body, material: "steel_1018" }],
      },
    });
    // Nothing to cut from: no body.
    const cut = await part("Cut only");
    await cut.extrude("Cut", rectangleSketch(0, 0, 10, 10), 10, {
      operation: "cut",
    });
    await cut.dress({
      materials: { default_material: "steel_1018", bodies: [] },
    });
    // The kernel cannot round a 20 mm cube by 50 mm.
    const failed = await part("Failed fillet");
    await failed.extrude("Block", rectangleSketch(0, 0, 20, 20), 20);
    await failed.add("Fillet", {
      type: "fillet",
      version: 1,
      params: { edges: { kind: "all_edges" }, radius_mm: 50 },
    });
    await failed.dress({
      materials: { default_material: "steel_1018", bodies: [] },
    });
    const pair = await assembly("Pair", [
      { name: "Cube", id: cube.partId, kind: "part" },
      { name: "Cut only", id: cut.partId, kind: "part" },
    ]);
    const top = await assembly("Top", [
      { name: "Pair", id: pair, kind: "assembly" },
      { name: "Failed fillet", id: failed.partId, kind: "part" },
      { name: "Cube", id: cube.partId, kind: "part" },
    ]);

    await page.goto(`/assemblies/${top}`);
    const whole =
      "Without the part that did not build, or the features that did not build in one part.";
    await expect(page.getByTestId("assembly-without")).toHaveText(whole, {
      timeout: 120_000,
    });
    const pick = (name: string) =>
      page
        .locator('[data-testid^="instance-select-"]')
        .filter({ hasText: name })
        .click();

    await pick("Pair");
    await expect(subject(page)).toContainText("Pair");
    await expect(card(page, "mass")).toContainText("62.96");
    await expect(card(page, "without")).toHaveText(
      "Without the part that did not build.",
    );
    // The folded row gives the whole mass, so it says it too.
    await expect(page.getByTestId("assembly-without")).toHaveText(whole);

    await pick("Failed fillet");
    await expect(card(page, "mass")).toContainText("62.96");
    await expect(card(page, "without")).toHaveText(
      "Without the features that did not build.",
    );

    await pick("Cube");
    await expect(card(page, "material")).toHaveText(
      "MaterialSteel (AISI 1018)",
    );
    await expect(card(page, "without")).toHaveCount(0);
  });

  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
  ] as const)
    test(`keeps its words and its view tabs whole at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const { token } = await seedSession(page);
      const headers = { Authorization: `Bearer ${token}` };
      const { id } = await createPartViaApi(page, token, "Block");
      await new PartWriter(page, token, id).extrude(
        "Block",
        rectangleSketch(0, 0, 20, 20),
        20,
      );
      const top = await page.request.post("/api/v1/assemblies", {
        data: { name: "Top" },
        headers,
      });
      const assembly = ((await top.json()) as { id: string }).id;
      const placed = await page.request.post(
        `/api/v1/assemblies/${assembly}/instances`,
        {
          data: {
            name: "Block",
            ref_document_id: id,
            ref_document_kind: "part",
            grounded: true,
            placement: {
              position: { x: 0, y: 0, z: 0 },
              orientation: { x: 0, y: 0, z: 0, w: 1 },
            },
            expected_version: 0,
          },
          headers,
        },
      );
      expect(placed.ok(), await placed.text()).toBe(true);
      await page.goto(`/assemblies/${assembly}`);
      await page.locator('[data-testid^="instance-select-"]').first().click();
      const material = card(page, "material");
      await expect(material).toContainText("None. Set it in the part.", {
        timeout: 120_000,
      });
      await shot(page, `whole-${width}`);

      // No line of the note starts or ends inside a word.
      const broken = await material.evaluate((row) => {
        const text = row.lastElementChild!.firstChild as Text;
        const top = (at: number) => {
          const range = document.createRange();
          range.setStart(text, at);
          range.setEnd(text, at + 1);
          return range.getBoundingClientRect().top;
        };
        return [...text.data].flatMap((letter, at) =>
          at > 0 &&
          letter !== " " &&
          text.data[at - 1] !== " " &&
          Math.abs(top(at) - top(at - 1)) > 2
            ? [text.data.slice(0, at)]
            : [],
        );
      });
      expect(broken).toEqual([]);

      const clash = page.getByTestId("inspector-view-clash");
      const fold = (await page
        .getByTestId("panel-collapse-inspector")
        .boundingBox())!;
      expect((await clash.boundingBox())!.y).toBeGreaterThanOrEqual(
        fold.y + fold.height,
      );

      // A short window gives the panel its scroll bar.
      await page.setViewportSize({ width, height: 480 });
      const bar = page.getByTestId("scroll-travel").filter({ visible: true });
      await expect(bar).toHaveCount(1);
      await shot(page, `whole-scrolls-${width}`);
      const group = (await clash.locator("..").boundingBox())!;
      expect(group.x + group.width).toBeLessThanOrEqual(
        (await bar.boundingBox())!.x,
      );
      const cut = await clash.evaluate((last) =>
        [...last.parentElement!.children]
          .map((tab) => tab.querySelector("span")!)
          .filter((word) => word.scrollWidth > word.clientWidth)
          .map((word) => word.textContent),
      );
      expect(cut).toEqual([]);
    });
});
