import { mkdirSync } from "node:fs";

import { expect, test } from "./fixtures";

import { createFeature } from "./partSeed";
import { createPartViaApi, SCREENSHOT_DIR, seedSession } from "./support";

/**
 * What the feature tree says when a feature fails: which one, the cause that
 * was found, and what to try. The error code is on the row for tests and
 * support, never in its text.
 */
const SHOTS = `${SCREENSHOT_DIR}/failure-messages`;

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

const at = (x: number, y: number) => ({ x, y });

/** Four lines between the corners, as a sketch on XY. */
function outline(corners: ReturnType<typeof at>[]) {
  return {
    type: "sketch",
    version: 1,
    params: {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: corners.map((start, i) => ({
        id: `e${i}`,
        kind: "line",
        start,
        end: corners[(i + 1) % corners.length],
      })),
      constraints: [],
    },
  };
}

test("a profile that crosses itself is named as the cause", async ({
  page,
}) => {
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Clip");
  const sketch = await createFeature(page, account.token, part.id, {
    name: "Clip outline",
    feature: outline([at(0, 0), at(20, 20), at(20, 0), at(0, 20)]),
    expected_tree_version: 0,
  });
  await createFeature(page, account.token, part.id, {
    name: "Clip body",
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketch.feature.id },
        distance_mm: 10,
        operation: "add",
        direction: "normal",
      },
    },
    expected_tree_version: sketch.tree_version,
  });

  await page.goto(`/parts/${part.id}`);
  const error = page.getByTestId("feature-error-1");
  await expect(error).toHaveAttribute("data-error-code", "invalid_body", {
    timeout: 30_000,
  });
  await expect(error).toHaveText(
    "The extrude failed because its profile crosses itself near (10, 10) in the sketch. Trim or move the lines that cross there.",
  );

  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/feature-tree-1280.png` });
});
