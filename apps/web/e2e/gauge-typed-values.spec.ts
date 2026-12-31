import { expect, type Locator, test, type Page } from "./fixtures";
import { MOUNTS, type GaugeId } from "./gaugeMounts";
import { installSceneProbe, waitForCameraRest } from "./invariants";
import { createFeature, seedCube, SQUARE_20 } from "./partSeed";
import { seedSession } from "./support";

/**
 * A value typed on a gauge is the panel's: saved as the panel would save it,
 * or refused in the panel's words. The gauge used to hold typed values to its
 * drag limits, so a 0.003 in chamfer was saved as 0.0039 in.
 */

const VALUES = [
  "7",
  "0.003",
  "0.003 in",
  "0",
  "0.05",
  "0.5",
  "-5",
  "-10",
  "400",
  "5000",
  "22 1/2",
  "1/2-1/4",
  "1-10/3",
  "nope",
];

/** What came of a value: the parameters sent to be saved, or the refusal. */
type Outcome = { saved: unknown } | { refused: string | null };

/** Answer every save with a refusal, so the editor stays open for the next. */
async function holdSaves(page: Page): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route(/\/parts\/[^/]+\/features$/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as {
      feature: { params: unknown };
    };
    sent.push(body.feature.params);
    await route.fulfill({
      status: 422,
      json: { error: { code: "held", message: "Held by the test." } },
    });
  });
  return sent;
}

const okButton = (page: Page) => page.getByTestId("in-command-ok");
const cellOf = (page: Page, id: GaugeId) =>
  page.getByTestId(`${id}-readout`).getByRole("textbox");

/** Press Enter, and say what came of it. */
async function enter(
  page: Page,
  field: Locator,
  sent: unknown[],
  why: () => Promise<string | null>,
): Promise<Outcome> {
  const before = sent.length;
  // A formula reaches OK a moment after its last key.
  await expect
    .poll(async () => {
      const marked = (await field.getAttribute("aria-invalid")) === "true";
      return marked !== (await okButton(page).isEnabled());
    })
    .toBe(true);
  const ready = await okButton(page).isEnabled();
  await page.keyboard.press("Enter");
  if (ready) {
    // A refused save is sent once more; OK is back when that is over.
    await expect.poll(() => sent.length).toBeGreaterThan(before);
    await expect(okButton(page)).toBeEnabled();
    return { saved: sent[sent.length - 1] };
  }
  const refused = await why();
  expect(sent.length).toBe(before);
  return { refused };
}

async function table(
  page: Page,
  gauge: { speaker: GaugeId; tabs: number; field: string },
  opening: string,
) {
  const sent = await holdSaves(page);
  const field = page.getByTestId(gauge.field);
  const cell = cellOf(page, gauge.speaker);
  const panel: Record<string, Outcome> = {};
  const typed: Record<string, Outcome> = {};
  for (const value of VALUES) {
    await field.fill(value);
    panel[value] = await enter(page, field, sent, async () => {
      const id = await field.getAttribute("aria-describedby");
      return id === null ? null : page.locator(`[id="${id}"]`).textContent();
    });

    await field.fill(opening);
    await expect(okButton(page)).toBeEnabled();
    const grip = page.getByTestId(`${gauge.speaker}-handle`);
    // It is out of view while the value is a very long one.
    await expect(grip).toBeInViewport();
    await grip.focus();
    await expect(grip).toBeFocused();
    for (let n = 0; n < gauge.tabs; n += 1) {
      await page.keyboard.press("Tab");
      await expect(cell).toBeFocused();
    }
    await expect(cell).toHaveValue(opening);
    await cell.press("ControlOrMeta+a");
    await page.keyboard.type(value);
    await expect(cell).toHaveValue(value);
    typed[value] = await enter(page, field, sent, async () => {
      await expect(cell).toHaveValue(value);
      await expect(cell).toHaveAttribute("aria-invalid", "true");
      return cell.getAttribute("title");
    });
    await field.fill(opening);
    await expect(cell).toHaveCount(0);
  }
  expect(typed).toEqual(panel);
  // Both kinds of answer were compared.
  const kinds = new Set(Object.values(panel).flatMap(Object.keys));
  expect([...kinds].sort()).toEqual(["refused", "saved"]);
  return panel;
}

// The openers wait for the camera to rest, which the probe reads.
test.beforeEach(({ page }) => installSceneProbe(page));

for (const { id, tag, speaker, field, open } of MOUNTS) {
  // The count has no cell: its tag speaks only of the spacing.
  if (id === "pattern-count-gauge") continue;
  test(`${id}: typed on the gauge is typed in the panel`, async ({ page }) => {
    test.setTimeout(420_000);
    await open(page);
    const opening = await page.getByTestId(field).inputValue();
    await table(
      page,
      { speaker: speaker ?? id, tabs: tag === "none" ? 2 : 1, field },
      opening,
    );
  });
}

test("a 0.003 in chamfer in an inch part is 0.003 in", async ({ page }) => {
  test.setTimeout(420_000);
  const { token } = await seedSession(page);
  const made = await page.request.post("/api/v1/parts", {
    data: { name: "Inch chamfer", length_unit: "in" },
    headers: { Authorization: `Bearer ${token}` },
  });
  const { id } = (await made.json()) as { id: string };
  await seedCube(page, token, id);
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("prop-volume")).toContainText("0.488", {
    timeout: 60_000,
  });
  await page.getByTestId("new-chamfer").click();
  await page.getByTestId("chamfer-mode-pick").click();
  await page.getByTestId("view-iso").click();
  await waitForCameraRest(page);
  await page
    .locator('[data-testid^="edge-pick-"]')
    .first()
    .dispatchEvent("click");
  await page.getByTestId("chamfer-distance").fill("0.1");
  const panel = await table(
    page,
    { speaker: "chamfer-distance", tabs: 1, field: "chamfer-distance" },
    "0.1",
  );
  const { saved } = panel["0.003"] as { saved: { distance_mm: number } };
  expect(saved.distance_mm).toBeCloseTo(0.0762, 9);
});

test("a formula comes back on Escape, and OK refuses bad text", async ({
  page,
}) => {
  const { token } = await seedSession(page);
  const headers = { Authorization: `Bearer ${token}` };
  const made = await page.request.post("/api/v1/parts", {
    data: { name: "Formula gauge", length_unit: "mm" },
    headers,
  });
  const { id } = (await made.json()) as { id: string };
  const put = await page.request.put(`/api/v1/parts/${id}/parameters`, {
    data: {
      expected_tree_version: 0,
      parameters: [
        {
          id: crypto.randomUUID(),
          name: "wall",
          expression: "60 mm",
          unit: "length",
        },
      ],
    },
    headers,
  });
  const { tree_version } = (await put.json()) as { tree_version: number };
  await createFeature(page, token, id, {
    name: "Sketch1",
    feature: { type: "sketch", version: 1, params: SQUARE_20 },
    expected_tree_version: tree_version,
  });
  await page.goto(`/parts/${id}`);
  await page.getByTestId("new-extrude").click();
  const field = page.getByTestId("extrude-distance");
  await field.fill("wall/2");
  await expect(page.getByTestId("extrude-distance-hint")).toContainText("30");
  const sent = await holdSaves(page);
  const cell = cellOf(page, "extrude-depth");

  await page.getByTestId("extrude-depth-handle").focus();
  await page.keyboard.type("45");
  await expect(field).toHaveValue("45");
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("wall/2");
  await expect(okButton(page)).toBeEnabled();

  await page.keyboard.type("1-10/3");
  await expect(cell).toHaveAttribute("aria-invalid", "true");
  await okButton(page).click({ force: true });
  await expect(cell).toHaveValue("1-10/3");
  await expect(cell).toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([]);

  // Escape from there too, with the keyboard elsewhere.
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("wall/2");
  await expect(cell).toHaveCount(0);
  await expect(page.getByTestId("extrude-editor")).toBeVisible();
});
