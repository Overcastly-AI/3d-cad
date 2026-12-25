/**
 * A MARK NEVER TAKES A CLICK THAT LANDS ON AN EDGE (benchmark 2026-12b, gap 1):
 * on the shaft, a click exactly on the Ø30 shoulder edge took the Ø25 root,
 * because the root's 24 px mark lay over the shoulder. The edge under the
 * pointer wins; Alt+click still lists the rest.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { expect, test, type Page } from "./fixtures";
import { installSceneProbe, waitForCameraStill } from "./invariants";
import { circles, solidViaApi } from "./patternFlow";
import { expectSeatsSettled, seedSession, waitForFrames } from "./support";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
test.describe.configure({ timeout: 180_000 });

interface Spot {
  x: number;
  y: number;
}

/** Points of a horizontal circle (kernel mm) on the page, in CSS px. */
async function circleOnScreen(
  page: Page,
  radius: number,
  z: number,
): Promise<Spot[]> {
  return page.evaluate(
    ([r, height]) => {
      interface Cam {
        position: { x: number; y: number; z: number };
        matrixWorldInverse: { elements: number[] };
        projectionMatrix: { elements: number[] };
      }
      const w = window as unknown as Record<string, unknown>;
      const cameras = w["__loftCameras"] as Record<string, Cam>;
      const order = w["__loftSceneOrder"] as string[];
      const viewport = document.querySelector('[data-testid="viewport"]')!;
      const stamp = viewport.getAttribute("data-camera-pos")!.split(",");
      const camera = order
        .map((id) => cameras[id])
        .find(
          (c) => c && Math.abs(c.position.x - Number(stamp[0])) < 0.2,
        ) as Cam;
      const box = viewport.querySelector("canvas")!.getBoundingClientRect();
      const apply = (m: number[], v: number[]) =>
        [0, 1, 2, 3].map((i) =>
          [0, 1, 2, 3].reduce((sum, j) => sum + m[i + 4 * j]! * v[j]!, 0),
        );
      return Array.from({ length: 720 }, (_, k) => {
        const a = (k * Math.PI) / 360;
        const [x, y, , q] = apply(
          camera.projectionMatrix.elements,
          apply(camera.matrixWorldInverse.elements, [
            r! * Math.cos(a),
            height!,
            -r! * Math.sin(a),
            1,
          ]),
        ) as [number, number, number, number];
        return {
          x: box.x + ((x / q + 1) / 2) * box.width,
          y: box.y + ((1 - y / q) / 2) * box.height,
        };
      });
    },
    [radius, z],
  );
}

const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** The edge mark of the circle of this radius at z = 0. */
async function rimIndex(page: Page, radius: number): Promise<number> {
  const marks = page.locator('[data-testid^="edge-pick-"]');
  for (let i = 0; i < (await marks.count()); i += 1) {
    const label = (await marks.nth(i).getAttribute("aria-label")) ?? "";
    const [x = 9, y = 9, z = 9] = (label.split("centered at")[1] ?? "")
      .match(/-?\d+(\.\d+)?/g)!
      .map(Number);
    if (Math.abs(z) < 0.1 && Math.abs(Math.hypot(x, y) - radius) < 0.1)
      return Number(
        (await marks.nth(i).getAttribute("data-testid"))!.replace(/\D+/g, ""),
      );
  }
  throw new Error(`no rim of radius ${radius}`);
}

test("a click exactly on the Ø30 shoulder takes the shoulder, not the Ø25 root's mark", async ({
  page,
}) => {
  await installSceneProbe(page);
  const { token } = await seedSession(page);
  const partId = await solidViaApi(page, token, "Shaft", [
    { entities: circles(15, [{ x: 0, y: 0 }]), depth: -20 },
    { entities: circles(12.5, [{ x: 0, y: 0 }]), depth: 140 },
  ]);
  await page.goto(`/parts/${partId}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 45_000,
  });
  await page.keyboard.press("Home");
  await page.keyboard.press("f");
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await expect(
    page.locator('[data-testid^="edge-pick-"]').first(),
  ).toBeAttached({ timeout: 20_000 });
  await waitForCameraStill(page);
  await expectSeatsSettled(page, "fillet armed on the shaft");

  const root = await rimIndex(page, 12.5);
  const shoulder = await rimIndex(page, 15);
  const disc = (await page.getByTestId(`edge-pick-${root}`).boundingBox())!;
  const centre = { x: disc.x + disc.width / 2, y: disc.y + disc.height / 2 };
  const rootPath = await circleOnScreen(page, 12.5, 0);
  const spot = (await circleOnScreen(page, 15, 0))
    .filter(
      (p) =>
        gap(p, centre) < 11 &&
        Math.min(...rootPath.map((q) => gap(p, q))) > 3.5,
    )
    .sort((a, b) => gap(a, centre) - gap(b, centre))[0];
  // The defect needs the root's mark to lie over the shoulder edge.
  expect(spot, "the shoulder runs under the root's mark").toBeDefined();
  const { x, y } = spot!;

  await page.mouse.move(x - 60, y + 40);
  await page.mouse.move(x, y);
  await waitForFrames(page, 3);
  const shot = process.env["MARK_SHOT"];
  if (shot !== undefined && shot !== "") {
    mkdirSync(dirname(shot), { recursive: true });
    await page.screenshot({
      path: shot,
      clip: { x: x - 160, y: y - 120, width: 320, height: 240 },
    });
  }
  // The pre-highlight names what the click takes, and the click takes it.
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "data-edge-pick-hover",
    String(shoulder),
  );
  await page.mouse.click(x, y);
  await expect(page.getByTestId("selected-count")).toHaveText("1 edge picked");
  await expect(page.getByTestId(`edge-pick-${shoulder}`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId(`edge-pick-${root}`)).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // The mark's own centre is still the root.
  await page.mouse.click(centre.x, centre.y);
  await expect(page.getByTestId(`edge-pick-${root}`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Alt+click lists both, also from on top of the mark.
  await page.mouse.move(centre.x + 60, centre.y + 40);
  await page.keyboard.down("Alt");
  await page.mouse.click(centre.x, centre.y);
  await page.keyboard.up("Alt");
  const list = page.getByTestId("select-other");
  await expect(list.locator(`[data-edge="${root}"]`)).toBeVisible();
  await expect(list.locator(`[data-edge="${shoulder}"]`)).toBeVisible();
});
