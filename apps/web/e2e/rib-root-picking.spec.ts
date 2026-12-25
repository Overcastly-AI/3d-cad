/**
 * THE BENCHMARK'S WORST 15 MINUTES, AS A NUMBER — the enclosure's eight
 * rib-root fillet edges (docs/reference-parts/benchmark-2026-12.md, enclosure
 * notes 2, 10 and 11; bracket note 11).
 *
 * The spec plays a modeller who looks, then clicks: at the start of each pass
 * it finds, from the picture as it stands, where each remaining root edge can
 * be hit (the pre-highlight under the cursor names it), then clicks those
 * points one after another without looking again. That is what a person does,
 * and it is exactly what a re-frame after the first pick or an orbit that is
 * still coasting punishes: the second click lands where the first framing put
 * the edge. A wrong pick costs a corrective click (its chip); an edge no point
 * of which can be hit from this side costs an orbit, or, where Select Other
 * exists, an Alt-click and a row.
 *
 * Every gesture is counted the way the benchmark counted them (a click, a key,
 * a typed field, a drag). The test asserts the eight edges are picked and the
 * fillet builds; the count is printed and attached for the report.
 */
import { expect, test, type Page } from "./fixtures";

import { installSceneProbe, waitForCameraStill } from "./invariants";
import { ribRootEdges, seedRibEnclosure, BOX } from "./ribEnclosure";
import {
  createPartViaApi,
  SCREENSHOT_DIR,
  seedSession,
  waitForFrames,
} from "./support";
import { screenOfOcct } from "./worldScreen";

test.use({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });

const SHOTS = `${SCREENSHOT_DIR}/picking-2026-12`;

/** An overlay edge, read from its mark's accessible name. */
interface OfferedEdge {
  index: number;
  centre: [number, number, number];
  pressed: boolean;
}

async function offeredEdges(page: Page): Promise<OfferedEdge[]> {
  return page.locator('[data-testid^="edge-pick-"]').evaluateAll((nodes) =>
    nodes.flatMap((n) => {
      const label = n.getAttribute("aria-label") ?? "";
      const m =
        /^Edge (\d+), .*centered at (-?[\d.]+), (-?[\d.]+), (-?[\d.]+) millimeters/.exec(
          label,
        );
      if (m === null) return [];
      return [
        {
          index: Number(m[1]) - 1,
          centre: [Number(m[2]), Number(m[3]), Number(m[4])] as [
            number,
            number,
            number,
          ],
          pressed: n.getAttribute("aria-pressed") === "true",
        },
      ];
    }),
  );
}

function near(a: readonly number[], b: readonly number[]): boolean {
  return a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 0.11);
}

/** Which edge the pre-highlight names at a screen point (no gesture). */
async function hoverAt(
  page: Page,
  x: number,
  y: number,
): Promise<number | null> {
  await page.mouse.move(x, y);
  // Two animation frames: the hover handler runs on the event, the stamp is
  // written in the commit after it.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const raw = await page
    .getByTestId("viewport")
    .getAttribute("data-edge-pick-hover");
  return raw === null || raw === "" ? null : Number(raw);
}

interface Tally {
  setup: number;
  clicks: number;
  corrections: number;
  orbits: number;
  selectOther: number;
}

const total = (t: Tally) =>
  t.setup + t.clicks + t.corrections + t.orbits + t.selectOther;

test("rib-root fillet: eight edges, counted gestures", async ({ page }) => {
  test.setTimeout(1_200_000);
  await installSceneProbe(page);
  const account = await seedSession(page);
  const part = await createPartViaApi(page, account.token, "Rib enclosure");
  await seedRibEnclosure(page, account.token, part.id);
  await page.goto(`/parts/${part.id}`);
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 120_000,
  });
  await waitForCameraStill(page, { timeoutMs: 90_000 });

  const tally: Tally = {
    setup: 0,
    clicks: 0,
    corrections: 0,
    orbits: 0,
    selectOther: 0,
  };

  // Fillet, radius, Pick edges (if the dialog does not open on it).
  await page.getByTestId("new-fillet").click();
  tally.setup += 1;
  await expect(page.getByTestId("fillet-editor")).toBeVisible();
  await page.getByTestId("fillet-radius").fill("0.5");
  tally.setup += 1;
  const pickMode = page.getByTestId("fillet-mode-pick");
  if ((await pickMode.getAttribute("aria-pressed")) !== "true") {
    await pickMode.click();
    tally.setup += 1;
  }
  await expect(
    page.locator('[data-testid^="edge-pick-"]').first(),
  ).toBeAttached({ timeout: 60_000 });
  await waitForCameraStill(page, { timeoutMs: 90_000 });
  await waitForFrames(page, 4);
  await page.screenshot({ path: `${SHOTS}/rib-roots-armed.png` });

  const offered = await offeredEdges(page);
  const targets = ribRootEdges().map((centre) => {
    const hit = offered.find((e) =>
      near(e.centre, [centre.x, centre.y, centre.z]),
    );
    if (hit === undefined)
      throw new Error(`no offered edge centred at ${JSON.stringify(centre)}`);
    return { index: hit.index, x: centre.x, z: centre.z };
  });
  const targetSet = new Set(targets.map((t) => t.index));
  const selectOther = page.getByTestId("select-other");
  // Select Other is tried once; a build without it never shows the list.
  let hasSelectOther = true;

  const pickedNow = async () =>
    new Set(
      (await offeredEdges(page)).filter((e) => e.pressed).map((e) => e.index),
    );

  const MAX_PASSES = 8;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const picked = await pickedNow();
    const remaining = targets.filter((t) => !picked.has(t.index));
    if (remaining.length === 0) break;

    // LOOK: from the picture as it stands, where can each one be hit?
    const plan: { index: number; x: number; y: number }[] = [];
    const unreachable: typeof remaining = [];
    for (const target of remaining) {
      let found: { x: number; y: number } | null = null;
      for (const t of [0.5, 0.3, 0.7]) {
        const at = await screenOfOcct(page, [
          target.x,
          2 + t * (BOX.d - 4),
          target.z,
        ]);
        if ((await hoverAt(page, at.x, at.y)) === target.index) {
          found = at;
          break;
        }
      }
      if (found === null) unreachable.push(target);
      else plan.push({ index: target.index, ...found });
    }

    console.log(
      `pass ${pass}: ${plan.length} reachable, ${unreachable.length} not`,
    );
    // CLICK: one after another, at the points the look found.
    for (const step of plan) {
      await page.mouse.click(step.x, step.y);
      tally.clicks += 1;
    }

    // SELECT OTHER for what no point of this view reaches, where it exists.
    // A modeller orbits when most of the job is round the back, and reaches
    // for Select Other for the last one or two (an orbit costs one drag for
    // many edges; Select Other costs two clicks for one).
    if (hasSelectOther && unreachable.length <= 2) {
      for (const target of unreachable) {
        const at = await screenOfOcct(page, [target.x, BOX.d / 2, target.z]);
        await page.keyboard.down("Alt");
        await page.mouse.click(at.x, at.y);
        await page.keyboard.up("Alt");
        tally.selectOther += 1;
        const shown = await selectOther
          .waitFor({ timeout: 3_000 })
          .then(() => true)
          .catch(() => false);
        if (!shown) {
          hasSelectOther = false;
          tally.selectOther -= 1;
          break;
        }
        const row = selectOther.locator(`[data-edge="${target.index}"]`);
        if ((await row.count()) === 0) {
          await page.keyboard.press("Escape");
          tally.selectOther += 1;
          continue;
        }
        if (pass === 0 && target === unreachable[0]) {
          await row.hover();
          await page.screenshot({
            path: `${SHOTS}/rib-roots-select-other.png`,
          });
        }
        await row.click();
        tally.selectOther += 1;
      }
    }

    await waitForFrames(page, 2);
    // CHECK: drop anything that is not a rib root (its chip, one click each).
    const after = await offeredEdges(page);
    const wrong = after.filter((e) => e.pressed && !targetSet.has(e.index));
    for (const edge of wrong) {
      await page
        .locator(`[data-testid="edge-pick-${edge.index}"]`)
        .evaluate((n) => (n as HTMLElement).click());
      tally.corrections += 1;
    }
    if (
      targets.every((t) => after.some((e) => e.index === t.index && e.pressed))
    )
      break;

    // ORBIT to see the other side of the ribs, then look again at once.
    const box = await page.getByTestId("viewport").boundingBox();
    if (box === null) throw new Error("no viewport");
    const cx = box.x + box.width * 0.5;
    const cy = box.y + box.height * 0.75;
    // The first orbit tips the view down into the box; then swing to the
    // other side of the ribs and back.
    const dx = pass === 0 ? 200 : pass % 2 === 1 ? -400 : 400;
    const dy = pass === 0 ? 120 : 0;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 6 });
    await page.mouse.move(cx + dx, cy + dy, { steps: 6 });
    await page.mouse.up();
    tally.orbits += 1;
  }

  const final = await pickedNow();
  const gestures = total(tally);
  const report = `rib-root fillet: ${gestures} gestures ${JSON.stringify(tally)}; picked ${final.size}, roots ${targets.filter((t) => final.has(t.index)).length}/8`;
  console.log(report);
  test.info().annotations.push({ type: "gestures", description: report });
  await page.screenshot({ path: `${SHOTS}/rib-roots-picked.png` });

  expect(targets.every((t) => final.has(t.index))).toBe(true);
  expect(final.size).toBe(8);
  // Every click it aimed landed on the edge it aimed at: no re-frame moved
  // the target and no coasting orbit moved the model (17 gestures, two missed
  // clicks and a wrong pick before; benchmark 2026-12, enclosure notes 2, 10).
  expect(tally.corrections).toBe(0);
  expect(tally.clicks).toBe(8 - tally.selectOther / 2);

  await page.getByTestId("fillet-submit").click();
  await expect(page.getByTestId("fillet-editor")).toBeHidden({
    timeout: 60_000,
  });
  await expect(page.getByTestId("eval-status")).toHaveText("Solved", {
    timeout: 120_000,
  });
});
