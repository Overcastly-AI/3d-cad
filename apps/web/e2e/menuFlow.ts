/** Opening and reading a right-click menu, shared by the menu specs. */
import type { Locator, Page } from "./fixtures";
import { SCREENSHOT_DIR } from "./support";

export interface Point {
  x: number;
  y: number;
}

export const rightClick = (page: Page, at: Point) =>
  page.mouse.click(at.x, at.y, { button: "right" });

/** One finger, down at `at`, held for `ms`, then lifted. */
export async function hold(page: Page, at: Point, ms: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [at],
  });
  await page.waitForTimeout(ms);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

/** The menu with this test id, its heading and its rows. */
export function menuAt(page: Page, testId: string) {
  const menu: Locator = page.getByTestId(testId);
  return {
    menu,
    heading: page.getByTestId(`${testId}-heading`),
    rows: menu.getByRole("menuitem"),
  };
}

/** The middle of an element, in page pixels. */
export async function middleOf(target: Locator): Promise<Point> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("nothing on screen to point at");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The real menu, for docs (kept only on a deliberate refresh: `fixtures`). */
export const shoot = (page: Page, name: string) =>
  page.screenshot({ path: `${SCREENSHOT_DIR}/right-click/${name}.png` });

/** Fingers on the glass, in page pixels: put down, moved together, then lifted, or
 * taken away as the browser does when something else claims the touch. */
export async function touch(
  page: Page,
  steps: readonly (readonly Point[])[],
  end: "lift" | "cancel" = "lift",
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  let down = 0;
  for (const fingers of steps) {
    const touchPoints = fingers.map((at, id) => ({ ...at, id }));
    await cdp.send("Input.dispatchTouchEvent", {
      type: fingers.length > down ? "touchStart" : "touchMove",
      touchPoints,
    });
    down = fingers.length;
    // A frame per step, as a finger is: quicker than the half-second hold.
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: end === "lift" ? "touchEnd" : "touchCancel",
    touchPoints: [],
  });
  await cdp.detach();
}

/** One finger's way from `from` to `to`. It sets off briskly, as a finger does:
 * creeping under the hold's 8 px while the page is busy is a hold, not a drag. */
export const swipe = (from: Point, to: Point): Point[][] =>
  [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((part) => [
    {
      x: from.x + (to.x - from.x) * part,
      y: from.y + (to.y - from.y) * part,
    },
  ]);
