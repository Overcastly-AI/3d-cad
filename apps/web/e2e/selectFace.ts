/** A part on screen, and where its faces are. */
import { expect, type Page } from "./fixtures";
import { installSceneProbe } from "./invariants";

export const SETTLE = { timeout: 60_000 };

export const subject = (page: Page) => page.getByTestId("panel-subject");
export const card = (page: Page, of: string) =>
  page.getByTestId(`selected-${of}`);
export const view = (page: Page) => page.getByTestId("viewport");

export interface Spot {
  x: number;
  y: number;
}

export async function openPart(page: Page, id: string): Promise<void> {
  await installSceneProbe(page);
  await page.goto(`/parts/${id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", SETTLE);
  await expect(page.getByTestId("body-inspector")).toBeVisible(SETTLE);
  await expect(view(page)).toHaveAttribute("data-total-faces", /[1-9]/, SETTLE);
}

/**
 * A point well inside each face in view, by the face's number: the viewport
 * says what the pointer is on, so nothing here guesses at the camera.
 */
export async function facesInView(page: Page): Promise<Spot[]> {
  const box = (await view(page).boundingBox())!;
  const spots = new Map<string, Spot[]>();
  for (let dy = -168; dy <= 168; dy += 24) {
    for (let dx = -216; dx <= 216; dx += 24) {
      const at = {
        x: box.x + box.width / 2 + dx,
        y: box.y + box.height / 2 + dy,
      };
      await page.mouse.move(at.x, at.y);
      const face = await view(page).getAttribute("data-hovered-face");
      if (face !== null) spots.set(face, [...(spots.get(face) ?? []), at]);
    }
  }
  return [...spots.values()].map((all) => {
    const mid = {
      x: all.reduce((sum, at) => sum + at.x, 0) / all.length,
      y: all.reduce((sum, at) => sum + at.y, 0) / all.length,
    };
    const from = (at: Spot) => Math.hypot(at.x - mid.x, at.y - mid.y);
    return all.reduce((best, at) => (from(at) < from(best) ? at : best));
  });
}
