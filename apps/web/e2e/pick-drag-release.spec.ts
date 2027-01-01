import { expect, test, type Page } from "./fixtures";

import { handClick } from "./hand";
import {
  cameraPose,
  installSceneProbe,
  waitForCameraStill,
} from "./invariants";
import { createPartViaApi, seedSession, waitForFrames } from "./support";
import { screenOfOcct } from "./worldScreen";

/**
 * PICK-DRAG-RELEASE — A DRAG IS NEVER A PICK.
 *
 * With Fillet open the view turns by dragging on the part, and the browser
 * sends a click at the release, so every orbit let go over a face added that
 * face's edges to the fillet. The user turns the part to reach a hidden edge,
 * which is exactly when that hurts.
 */

const SIDE = 40;

async function filletOnBlock(page: Page): Promise<void> {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, "Drag is not a pick");
  const corners = [
    [0, 0],
    [SIDE, 0],
    [SIDE, SIDE],
    [0, SIDE],
  ].map(([x = 0, y = 0]) => ({ x, y }));
  const add = async (version: number, name: string, feature: unknown) => {
    const response = await page.request.post(
      `/api/v1/parts/${part.id}/features`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { name, feature, expected_tree_version: version },
      },
    );
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()) as {
      feature: { id: string };
      tree_version: number;
    };
  };
  const sketch = await add(0, "Sketch1", {
    type: "sketch",
    version: 1,
    params: {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: corners.map((start, i) => ({
        id: `e${i + 1}`,
        kind: "line",
        start,
        end: corners[(i + 1) % 4],
      })),
      constraints: [],
    },
  });
  await add(sketch.tree_version, "Extrude1", {
    type: "extrude",
    version: 1,
    params: {
      profile: { kind: "feature", feature_id: sketch.feature.id },
      distance_mm: SIDE,
      operation: "add",
      direction: "normal",
    },
  });
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 60_000,
  });
  await waitForCameraStill(page);
  await page.getByTestId("new-fillet").click();
  await expect(
    page.locator('[data-testid^="edge-pick-"]').first(),
  ).toBeAttached({ timeout: 30_000 });
  await waitForCameraStill(page);
}

const picked = (page: Page) =>
  page.locator('[data-testid^="edge-pick-"][aria-pressed="true"]');

/** Press, go through each offset from the press, let go at the last. */
async function drag(
  page: Page,
  from: { x: number; y: number },
  path: [number, number][],
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const [dx, dy] of path) {
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  }
  await page.mouse.up();
}

test("turning the view by the part picks nothing, wherever it is let go", async ({
  page,
}) => {
  test.slow();
  await filletOnBlock(page);
  const top = () => screenOfOcct(page, [SIDE / 2, SIDE / 2, SIDE]);

  // On the face, let go on a face: the view turned, nothing was picked.
  const before = await cameraPose(page);
  await drag(page, await top(), [[70, 15]]);
  await waitForCameraStill(page);
  expect(await cameraPose(page)).not.toEqual(before);
  await expect(picked(page)).toHaveCount(0);

  // Out and back to where it began is an orbit too.
  await drag(page, await top(), [
    [90, 10],
    [1, 1],
  ]);
  await waitForFrames(page, 4);
  await expect(picked(page)).toHaveCount(0);

  // So is one that begins on an edge's mark and brings the mark along.
  const mark = page.locator('[data-testid^="edge-pick-"]:visible').first();
  const box = await mark.boundingBox();
  if (box === null) throw new Error("no mark");
  await drag(page, { x: box.x + 12, y: box.y + 12 }, [
    [60, 8],
    [1, 0],
  ]);
  await waitForFrames(page, 4);
  await expect(picked(page)).toHaveCount(0);

  // An ordinary click, tremble and all, still takes the face's four edges. The
  // tremble is one move: on a slow runner each costs ~165 ms, and four held the
  // button for 650 ms, which is a hold (450 ms) and opens Select Other instead.
  const at = await top();
  await handClick(page, at.x, at.y, { steps: 1 });
  await expect(picked(page)).toHaveCount(4);
});

test("on a busy page a quick click picks, and a real hold opens Select Other", async ({
  page,
}) => {
  test.slow();
  await filletOnBlock(page);
  const at = await screenOfOcct(page, [SIDE / 2, SIDE / 2, SIDE]);
  const list = page.getByTestId("select-other");
  await page.mouse.move(at.x, at.y);
  await waitForFrames(page, 2);

  // A whole click in one task, with its own times: the page stops for longer
  // than a hold after the press, and then the overdue hold timer runs before the
  // release that is waiting. The browser may do it in either order, so a real
  // mouse would show this only now and then.
  const timers = await page.evaluate(({ x, y }) => {
    const canvas = document.elementFromPoint(x, y)!;
    const t0 = performance.now();
    const send = (type: string, after: number, buttons: number) => {
      const Kind = type === "click" ? MouseEvent : PointerEvent;
      const event = new Kind(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        button: 0,
        buttons,
        detail: 1,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      } as PointerEventInit);
      Object.defineProperty(event, "timeStamp", { value: t0 + after });
      canvas.dispatchEvent(event);
    };
    const real = window.setTimeout;
    const late: { id: number; run: () => void }[] = [];
    window.setTimeout = ((run: () => void, ms = 0) => {
      const id = real(run, ms);
      if (ms >= 300 && ms <= 500) late.push({ id, run });
      return id;
    }) as typeof window.setTimeout;
    send("pointerdown", 0, 1);
    window.setTimeout = real;
    while (performance.now() < t0 + 900);
    for (const { id, run } of late) {
      clearTimeout(id);
      run();
    }
    send("pointerup", 90, 0);
    send("click", 90, 0);
    return late.length;
  }, at);
  expect(timers).toBeGreaterThan(0);
  await expect(picked(page)).toHaveCount(4);
  await expect(list).toHaveCount(0);

  // Held for real, the list opens with the button still down.
  await page.mouse.down();
  await expect(list).toBeVisible({ timeout: 15_000 });
  await page.mouse.up();
  await expect(list).toBeVisible();
  await expect(picked(page)).toHaveCount(4);
});
