import { readFile } from "node:fs/promises";

import { dim, layOutPlate, openDimension, sideEdge } from "./drawingBench";
import { expect, test } from "./fixtures";
import { seedSession } from "./support";

/** What is issued is the drawing as it is, and a refused edit is never hidden by
 * the export that was asked for after it. */

test("an SVG asked for while the changed part is being drawn is of the new part", async ({
  page,
}) => {
  const account = await seedSession(page);
  const part = await layOutPlate(page, account.token);
  const headers = { Authorization: `Bearer ${account.token}` };
  const issued = async () => {
    const answer = await page.request.post(
      `/api/v1/drawings/${page.url().split("/").pop()}/export?format=svg`,
      { headers },
    );
    expect(answer.ok()).toBe(true);
    return answer.text();
  };
  const old = await issued();

  const tree = (await (
    await page.request.get(`/api/v1/parts/${part.id}/features`, { headers })
  ).json()) as {
    tree_version: number;
    features: {
      id: string;
      feature: { type: string; params: Record<string, unknown> };
    }[];
  };
  const extrude = tree.features.find((f) => f.feature.type === "extrude")!;
  const { feature } = extrude;
  const edited = await page.request.patch(
    `/api/v1/parts/${part.id}/features/${extrude.id}`,
    {
      headers,
      data: {
        feature: { ...feature, params: { ...feature.params, distance_mm: 40 } },
        expected_tree_version: tree.tree_version,
      },
    },
  );
  expect(edited.ok()).toBe(true);

  // The new sheet is on its way and the old one still on screen.
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/sheet(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest(/\/sheet(\?|$)/);
  await page.keyboard.press("l");
  await asked;
  const download = page.waitForEvent("download");
  await page.keyboard.press("e");
  const text = await readFile(await (await download).path(), "utf8");
  release();
  expect(text).not.toBe(old);
  expect(text).toBe(await issued());
});

test("a refused edit is still on screen after the PDF asked for behind it", async ({
  page,
}) => {
  const account = await seedSession(page);
  await layOutPlate(page, account.token);
  await (await sideEdge(page, "left")).click();
  await page.getByTestId("dimension-type-start_edge_to_edge").click();
  await (await sideEdge(page, "right")).click();
  await page.getByTestId("dimension-type-edge_to_edge").click();
  await page.keyboard.press("Enter");
  await expect(dim(page, "100")).toHaveCount(1, { timeout: 30_000 });

  let refuse = () => undefined as void;
  const held = new Promise<void>((resolve) => (refuse = resolve));
  await page.route("**/dimensions/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await held;
    return route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "x", message: "Save refused" } }),
    });
  });
  await openDimension(page, "100");
  await page.getByTestId("dimension-tolerance-type").selectOption("symmetric");
  await page.getByTestId("dimension-plusMinus").fill("0.1");
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByTestId("dimension-properties-ok").click();
  await sent;
  const download = page.waitForEvent("download");
  await page.keyboard.press("p");
  refuse();
  await download;
  await expect(page.getByTestId("drawing-action-error")).toContainText(
    "Save refused",
  );
});
