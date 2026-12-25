/**
 * RE-PICK WHEN EDITING (scorecard: "a fillet edit could not re-pick"). Editing
 * a chamfer rolls the view back to its input body with its stored picks drawn
 * picked, and the edit takes the same gestures a new one does: a face click
 * adds that face's edges, a click on a picked edge removes it. Save stores the
 * new set as signature refs. `fillet-edit-repick.spec.ts` covers the fillet,
 * the rollback and Cancel; this covers the chamfer and the face gesture.
 */
import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { seedCube } from "./partSeed";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";
import { showFeature } from "./partBrowser";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

function mark(page: Page, at: string) {
  return page.locator(
    `[data-testid^="edge-pick-"][aria-label*="centered at ${at} millimeters"]`,
  );
}

async function storedRefs(
  page: Page,
  token: string,
  partId: string,
): Promise<string[]> {
  const response = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBe(true);
  const tree = (await response.json()) as {
    features: {
      feature: {
        type: string;
        params: {
          edges?: {
            refs?: {
              kind: string;
              selector: {
                signature: { midpoint: { x: number; y: number; z: number } };
              };
            }[];
          };
        };
      };
    }[];
  };
  const chamfer = tree.features.find((f) => f.feature.type === "chamfer");
  return (chamfer?.feature.params.edges?.refs ?? [])
    .map((ref) => {
      expect(ref.kind).toBe("subshape");
      const m = ref.selector.signature.midpoint;
      return [m.x, m.y, m.z].map((v) => Math.round(v)).join(", ");
    })
    .sort();
}

test("a chamfer edit shows its picks and re-picks with a face click", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Re-pick cube");
  await seedCube(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });

  // A chamfer on one top edge, made through the UI.
  await page.getByTestId("new-chamfer").click();
  await page.getByTestId("chamfer-distance").fill("1");
  await page.getByTestId("chamfer-mode-pick").click();
  await mark(page, "10, 0, 20").click({ timeout: 30_000 });
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await page.getByTestId("chamfer-submit").click();
  await expect(page.getByTestId("chamfer-editor")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  expect(await storedRefs(page, account.token, part.id)).toEqual(["10, 0, 20"]);

  // EDIT: the stored pick is drawn picked on the input body.
  await (await showFeature(page, 2)).dblclick();
  await expect(page.getByTestId("chamfer-editor")).toBeVisible();
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await expect(mark(page, "10, 0, 20")).toHaveAttribute(
    "aria-pressed",
    "true",
    {
      timeout: 30_000,
    },
  );
  await waitForCameraStill(page);
  await waitForFrames(page, 4);

  // A click on the top face adds its other three edges. Aimed clear of the
  // chamfer's gauge tag, which stands over the picked edge's near end.
  const top = await screenOfOcct(page, [15, 12, 20]);
  await page.mouse.move(top.x, top.y);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-edge-pick-face-hover",
    /\d+/,
  );
  await page.mouse.click(top.x, top.y);
  await expect(page.getByTestId("selected-count")).toHaveText("4 edges picked");
  // A click on the first pick takes it back out.
  await mark(page, "10, 0, 20").click();
  await expect(page.getByTestId("selected-count")).toHaveText("3 edges picked");
  await page.mouse.move(4, 4);
  await page.screenshot({
    path: `${SCREENSHOT_DIR}/selection-edit-repick.png`,
  });

  await page.getByTestId("chamfer-submit").click();
  await expect(page.getByTestId("chamfer-editor")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 90_000,
  });
  expect(await storedRefs(page, account.token, part.id)).toEqual(
    ["0, 10, 20", "10, 20, 20", "20, 10, 20"].sort(),
  );
});
