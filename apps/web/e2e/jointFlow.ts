import { expect, type Page } from "./fixtures";

import { pickDispatch, waitForSolved } from "./assemblyFlow";

/**
 * Shared joint e2e plumbing (extracted from `assembly-joint-hinge.spec.ts`
 * when `assembly-joint-motions.spec.ts` became its second consumer): the
 * drive stamp a spec projects through, the joint readout off a tree row, and
 * the two hole-centre picks that open the Joint dialog.
 *
 * WebGL is invisible to the DOM, so a spec reads the joint's axis and the
 * camera from the `data-joint-drag` QA stamp and projects points of B to the
 * screen itself, then makes the real pointer gesture.
 */

export type V3 = [number, number, number];

export interface DriveStamp {
  canvas: [number, number, number, number];
  viewProj: number[];
  mateId: string;
  motion: string;
  point: V3;
  dir: V3;
  value: number;
  atLimit: boolean;
}

/** World (scene) point → page pixels through the stamp's view-projection. */
export function toScreen(t: DriveStamp, p: V3): { x: number; y: number } {
  const [left, top, width, height] = t.canvas;
  const e = t.viewProj;
  const at = (i: number) => e[i] as number;
  const [x, y, z] = p;
  const cx = at(0) * x + at(4) * y + at(8) * z + at(12);
  const cy = at(1) * x + at(5) * y + at(9) * z + at(13);
  const cw = at(3) * x + at(7) * y + at(11) * z + at(15);
  return {
    x: left + ((cx / cw + 1) / 2) * width,
    y: top + ((1 - cy / cw) / 2) * height,
  };
}

/** Kernel (Z-up) → scene (Y-up): (x, y, z) → (x, z, −y). */
export const scene = (x: number, y: number, z: number): V3 => [x, z, -y];

/** The drive stamp once it has held still (camera at rest). */
export async function settledStamp(page: Page): Promise<DriveStamp> {
  let last = "";
  await expect
    .poll(
      async () => {
        const raw =
          (await page
            .getByTestId("viewport")
            .getAttribute("data-joint-drag")) ?? "";
        const still = raw !== "" && raw === last;
        last = raw;
        return still;
      },
      {
        timeout: 20_000,
        intervals: [300],
        message: "the joint drive stamp never appeared / settled",
      },
    )
    .toBe(true);
  return JSON.parse(last) as DriveStamp;
}

export interface JointReadout {
  rot: number;
  /** NaN when the motion has no slide. */
  lin: number;
  atLimit: boolean;
  originA: V3;
  originB: V3;
  axis: V3;
}

/** The settled solve's joint readout off its tree row (the first, or `nth`). */
export async function readJoint(page: Page, nth = 0): Promise<JointReadout> {
  await waitForSolved(page);
  const row = page.getByTestId("mate-row").nth(nth);
  await expect(row).toHaveAttribute("data-joint-rot", /.+/);
  const attr = async (name: string) => (await row.getAttribute(name)) ?? "";
  const lin = await attr("data-joint-lin");
  return {
    rot: Number(await attr("data-joint-rot")),
    lin: lin === "" ? Number.NaN : Number(lin),
    atLimit: (await attr("data-joint-at-limit")) === "true",
    originA: JSON.parse(await attr("data-joint-origin-a")) as V3,
    originB: JSON.parse(await attr("data-joint-origin-b")) as V3,
    axis: JSON.parse(await attr("data-joint-axis")) as V3,
  };
}

export const gap = (a: V3, b: V3) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Move the real pointer around a pick mark until the viewport's stamp reads
 * `wanted`, and leave it there. The mark itself is a DOM node above the canvas,
 * so its own pixels are skipped.
 */
export async function hoverUntil(
  page: Page,
  mark: string,
  stamp: "data-joint-pick-hover" | "data-mate-pick-hover",
  wanted: RegExp,
): Promise<{ x: number; y: number }> {
  const node = page.locator(mark).first();
  await expect(node).toHaveCount(1, { timeout: 20_000 });
  const box = await node.boundingBox();
  if (box === null) throw new Error(`no box for ${mark}`);
  const viewport = page.getByTestId("viewport");
  const seen = new Set<string>();
  for (let radius = 14; radius <= 60; radius += 4) {
    for (let turn = 0; turn < 24; turn += 1) {
      const angle = (turn / 24) * 2 * Math.PI;
      const point = {
        x: box.x + box.width / 2 + radius * Math.cos(angle),
        y: box.y + box.height / 2 + radius * Math.sin(angle),
      };
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(40);
      const got = (await viewport.getAttribute(stamp)) ?? "none";
      seen.add(got);
      if (!wanted.test(got)) continue;
      // Hold: the stamp follows a move by a frame.
      await page.waitForTimeout(200);
      if (wanted.test((await viewport.getAttribute(stamp)) ?? "")) return point;
    }
  }
  throw new Error(`never hovered ${wanted}; saw ${[...seen].join(" ")}`);
}

export async function openEditor(page: Page) {
  await page.getByTestId("mate-row").first().dblclick();
  await expect(page.getByTestId("joint-dialog")).toHaveAttribute(
    "data-joint-mode",
    "edit",
  );
}

/**
 * Arm Joint (J) and pick A's top hole rim then B's bottom one: the dialog
 * opens on the two hole centres (both on world +Z through (20, 12.5)).
 */
export async function pickHoleCentres(page: Page, idA: string, idB: string) {
  await page.keyboard.press("j");
  await expect(page.getByTestId("mate-joint")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("mate-hud")).toBeVisible();
  await pickDispatch(
    page,
    `[data-testid^="joint-origin-${idA}-circle-"][aria-label$="at 20, 12.5, 10 millimeters"]`,
  );
  await pickDispatch(
    page,
    `[data-testid^="joint-origin-${idB}-circle-"][aria-label$="at 20, 12.5, 0 millimeters"]`,
  );
  await expect(page.getByTestId("joint-dialog")).toBeVisible();
}
