import { expect, test, type Page } from "./fixtures";

import { calibratePlane, enterSketch } from "./planeMap";
import { createPartViaApi, seedSession } from "./support";

/**
 * TYPED SKETCH INPUT, POINT AFTER POINT (REFERENCE-RUN 2026-09-30, found
 * modelling the helical gear).
 *
 * TYPED-COORD-HIJACK: with the Line tool live, `10 Tab 0 Enter`,
 * `10 Tab 20 Enter` draws the line (10,0)-(10,20) exactly (G2 typed
 * placement). The engineer types on, `-10 Tab 20 Enter` (then the line tool
 * did not chain, so this was the next line's first point; since LINE-CHAIN it
 * is the next segment's end). The finished line had armed its
 * draw-time length cell (FB-16), and a digit focused that cell: the keystrokes
 * meant for the next point became the previous line's LENGTH. Measured on
 * 9767a90: the stored line was (10,0)-(10,1020) and the next line was never
 * drawn.
 *
 * TYPED-POINT-RACE: spline fit points typed at about 300 ms per point were
 * merged or dropped. Eight typed involute points stored a 2-point straight
 * spline plus a separate 8-point one.
 *
 * One rule covers both, and it is the one Fusion's and SolidWorks' typed
 * sketch input keep: after a commit, the next keystrokes go to the NEXT
 * entity's input. A size strip on a shape whose points were typed does not
 * take typing (the size is already exact), and a typed point is placed in the
 * keydown that presses its Enter, not when React gets round to drawing cells.
 *
 * BENCH-12 (shaft note 1): the line's next entity is its next SEGMENT, so
 * after the chain's first point (X / Y) every segment is typed as length and
 * angle, in one vocabulary. The angle is from the X axis for the first segment
 * and from the segment before it afterwards, toward the pointer's side.
 *
 * The burst tests queue every keystroke on one CDP session with NO await
 * between them (see draw-dimension-arming.spec.ts for why that, and not
 * `page.keyboard`, is the fastest a user can possibly be).
 */

interface PersistedEntity {
  kind: string;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  center?: { x: number; y: number };
  points?: Array<{ x: number; y: number }>;
}

/** `length Tab angle Enter`: the next segment of a line chain. */
const typeSegment = typePoint;

/** One key at a time, as a hand types a number it already knows. */
async function typePoint(page: Page, x: string, y: string): Promise<void> {
  for (const key of x) await page.keyboard.press(key);
  await page.keyboard.press("Tab");
  for (const key of y) await page.keyboard.press(key);
  await page.keyboard.press("Enter");
}

interface Cdp {
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  detach: () => Promise<void>;
}

const CODES: Readonly<Record<string, { code: string; vk: number }>> = {
  "-": { code: "Minus", vk: 189 },
  ".": { code: "Period", vk: 190 },
  Tab: { code: "Tab", vk: 9 },
  Enter: { code: "Enter", vk: 13 },
};

/** Queue one key's keydown/keyup on an open CDP session, unawaited. */
function queueKey(cdp: Cdp, key: string): void {
  const known = CODES[key];
  const code = known?.code ?? `Digit${key}`;
  const vk = known?.vk ?? key.charCodeAt(0);
  const text = key.length === 1 ? key : key === "Enter" ? "\r" : undefined;
  for (const type of ["keyDown", "keyUp"] as const) {
    void cdp.send("Input.dispatchKeyEvent", {
      type,
      ...(type === "keyDown" && text !== undefined ? { text } : {}),
      key,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
  }
}

/** The keys that type `points`, each as `x Tab y Enter`. */
function pointKeys(points: ReadonlyArray<readonly [string, string]>): string[] {
  return points.flatMap(([x, y]) => [...x, "Tab", ...y, "Enter"]);
}

/**
 * Every key in one burst: nothing awaited between two keystrokes. With
 * `gapMs`, a steady hand instead: that long between keys (the reference run
 * typed about 300 ms per point, 4 keys, so about 75 ms a key).
 */
async function burst(
  page: Page,
  keys: readonly string[],
  gapMs = 0,
): Promise<void> {
  const cdp = (await page.context().newCDPSession(page)) as unknown as Cdp;
  for (const key of keys) {
    queueKey(cdp, key);
    if (gapMs > 0) await page.waitForTimeout(gapMs);
  }
  await cdp.send("Runtime.evaluate", { expression: "1" }); // flush the queue
  await cdp.detach();
}

async function openSketch(page: Page, name: string) {
  const { token } = await seedSession(page);
  const part = await createPartViaApi(page, token, name);
  await page.goto(`/parts/${part.id}`);
  await enterSketch(page, "XY");
  return { token, partId: part.id };
}

async function saveAndRead(
  page: Page,
  token: string,
  partId: string,
): Promise<PersistedEntity[]> {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  const response = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    features: Array<{ feature: { params: { entities: PersistedEntity[] } } }>;
  };
  return body.features[0]?.feature.params.entities ?? [];
}

const asPoint = ([x, y]: readonly [string, string]) => ({
  x: Number(x),
  y: Number(y),
});

test.use({ viewport: { width: 1280, height: 800 } });

interface PersistedConstraint {
  kind: string;
}

test("after the first point, every segment is typed as length and angle (BENCH-12)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, partId } = await openSketch(page, "Typed line sequence");
  const at = await calibratePlane(page, { x: 600, y: 400 }, { x: 900, y: 600 });
  /** Rest the pointer on plane point `p`: the side the next segment turns to. */
  const toward = async (p: { x: number; y: number }) => {
    const s = at(p);
    await page.mouse.move(s.x + 2, s.y);
    await page.mouse.move(s.x, s.y);
  };
  await page.keyboard.press("l");
  await page.mouse.move(1000, 250);

  // The chain's first point is a position.
  await typePoint(page, "10", "0");
  await expect(page.getByTestId("point-entry")).toHaveCount(0);
  // 20 at 90° to the X axis, the pointer above: straight up.
  await toward({ x: 14, y: 12 });
  await typeSegment(page, "20", "90");
  // The same keys for the next segment mean the same thing: 20 at 90° to the
  // segment before, toward the pointer on the left. They used to be X / Y.
  await toward({ x: 0, y: 24 });
  await typeSegment(page, "20", "90");
  await expect(page.getByTestId("point-entry")).toHaveCount(0);
  await toward({ x: -14, y: 8 });
  await typeSegment(page, "20", "90");

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  const response = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    features: Array<{
      feature: {
        params: {
          entities: PersistedEntity[];
          constraints?: PersistedConstraint[];
        };
      };
    }>;
  };
  const params = body.features[0]?.feature.params;
  const lines = (params?.entities ?? []).filter((e) => e.kind === "line");
  expect(lines, JSON.stringify(lines)).toHaveLength(3);
  const ends = [
    [10, 0, 10, 20],
    [10, 20, -10, 20],
    [-10, 20, -10, 0],
  ];
  lines.forEach((line, i) => {
    const [sx, sy, ex, ey] = ends[i] as number[];
    expect(line.start?.x).toBeCloseTo(sx as number, 6);
    expect(line.start?.y).toBeCloseTo(sy as number, 6);
    expect(line.end?.x).toBeCloseTo(ex as number, 6);
    expect(line.end?.y).toBeCloseTo(ey as number, 6);
  });
  // Typed along an axis, each says so (shaft note 2): V, H, V, and no angle.
  const kinds = (params?.constraints ?? []).map((c) => c.kind);
  expect(kinds.filter((k) => k === "vertical")).toHaveLength(2);
  expect(kinds.filter((k) => k === "horizontal")).toHaveLength(1);
  expect(kinds.filter((k) => k === "angle")).toHaveLength(0);
  expect(kinds.filter((k) => k === "distance")).toHaveLength(3);
});

for (const gapMs of [0, 20, 75]) {
  test(`eight spline fit points typed ${gapMs} ms apart all land, in order`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { token, partId } = await openSketch(page, "Typed spline burst");
    await page.keyboard.press("s");
    await page.mouse.move(1000, 250);

    // An involute-like flank: decimals, a negative, eight points.
    const fit = [
      ["20", "-1.5"],
      ["20.25", "0.5"],
      ["20.75", "2.25"],
      ["21.5", "3.75"],
      ["22.5", "5"],
      ["23.75", "6"],
      ["25.25", "6.75"],
      ["27", "7.25"],
    ] as const;
    // The last Enter, with no cells open, finishes the spline.
    await burst(page, [...pointKeys(fit), "Enter"], gapMs);
    await expect(page.getByTestId("point-entry")).toHaveCount(0);

    const entities = await saveAndRead(page, token, partId);
    const splines = entities.filter((e) => e.kind === "spline");
    expect(splines, JSON.stringify(entities)).toHaveLength(1);
    expect(splines[0]?.points).toEqual(fit.map(asPoint));
  });
}

test("lines and an arc typed with no waits land exactly as typed", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, partId } = await openSketch(page, "Typed burst");
  const at = await calibratePlane(page, { x: 600, y: 400 }, { x: 900, y: 600 });
  await page.keyboard.press("l");
  // The pointer rests inside the profile, so each typed segment turns toward
  // it off its reference: up, then right, then down.
  const inside = at({ x: 20, y: 10 });
  await page.mouse.move(inside.x + 2, inside.y);
  await page.mouse.move(inside.x, inside.y);
  // The first point, then three segments typed as length and angle.
  await burst(
    page,
    pointKeys([
      ["10", "0"],
      ["20", "90"],
      ["20", "90"],
      ["20", "90"],
    ]),
  );
  await expect(page.getByTestId("point-entry")).toHaveCount(0);

  // Arc: centre, start, end (the end lies on the start's radius).
  await page.keyboard.press("a");
  await burst(
    page,
    pointKeys([
      ["30", "5"],
      ["40", "5"],
      ["30", "15"],
    ]),
  );
  await expect(page.getByTestId("point-entry")).toHaveCount(0);

  const entities = await saveAndRead(page, token, partId);
  const lines = entities.filter((e) => e.kind === "line");
  // A typed point and three typed segments are one chain (LINE-CHAIN).
  expect(lines, JSON.stringify(entities)).toHaveLength(3);
  const ends = [
    [10, 0, 10, 20],
    [10, 20, 30, 20],
    [30, 20, 30, 0],
  ];
  lines.forEach((line, i) => {
    const [sx, sy, ex, ey] = ends[i] as number[];
    expect(line.start?.x).toBeCloseTo(sx as number, 6);
    expect(line.start?.y).toBeCloseTo(sy as number, 6);
    expect(line.end?.x).toBeCloseTo(ex as number, 6);
    expect(line.end?.y).toBeCloseTo(ey as number, 6);
  });
  const arcs = entities.filter((e) => e.kind === "arc");
  expect(arcs, JSON.stringify(entities)).toHaveLength(1);
  expect(arcs[0]?.center).toEqual({ x: 30, y: 5 });
  expect(arcs[0]?.start).toEqual({ x: 40, y: 5 });
  expect(arcs[0]?.end?.x).toBeCloseTo(30, 9);
  expect(arcs[0]?.end?.y).toBeCloseTo(15, 9);
});

test("a closed profile typed point by point is joined at every corner (TYPED-POLYLINE-UNJOINED)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, partId } = await openSketch(page, "Typed closed profile");
  const at = await calibratePlane(page, { x: 600, y: 400 }, { x: 900, y: 600 });
  await page.keyboard.press("l");
  // The pointer rests inside the square, so every side turns toward it.
  const inside = at({ x: 20, y: 10 });
  await page.mouse.move(inside.x + 2, inside.y);
  await page.mouse.move(inside.x, inside.y);
  // The line tool chains (LINE-CHAIN): a typed point, then four sides typed
  // as length and angle, the last landing back on the first corner, which
  // closes the loop onto the first line's start.
  await typePoint(page, "10", "0");
  for (let side = 0; side < 4; side++) await typeSegment(page, "20", "90");
  await expect(page.getByTestId("point-entry")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByTestId("sketch-save").click();
  await expect(page.getByTestId("sketch-strip")).toHaveCount(0);
  const response = await page.request.get(`/api/v1/parts/${partId}/features`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    features: Array<{
      feature: { params: { constraints?: Array<{ kind: string }> } };
    }>;
  };
  const constraints = body.features[0]?.feature.params.constraints ?? [];
  // One coincident per corner, as four snapped clicks would have authored.
  expect(
    constraints.filter((c) => c.kind === "coincident"),
    JSON.stringify(constraints),
  ).toHaveLength(4);
  // ...and the closing side's length is not said twice: the coincident fixes
  // it (TYPED-RECT-OVERCONSTRAINED), so three lengths, not four.
  expect(
    constraints.filter((c) => c.kind === "distance"),
    JSON.stringify(constraints),
  ).toHaveLength(3);
});

/**
 * TYPED-ZERO: `0` is the sketcher's Fit (F-11), and it used to be Fit even
 * with a draw tool armed, so no typed coordinate could start with 0: "0 Tab
 * 25" fitted the view and then opened X on "25". With a draw tool armed, or a
 * value cell open or mounting, `0` is a digit like the others; at rest it is
 * still Fit, as in Fusion.
 */
test("a typed point and a typed length may start with 0, and 0 is Fit at rest", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, partId } = await openSketch(page, "Typed zero");
  const viewport = page.getByTestId("viewport");
  await page.keyboard.press("l");
  await page.mouse.move(1000, 250);

  await typePoint(page, "0", "25");
  await expect(page.getByTestId("point-entry")).toHaveCount(0);
  // The end is clicked, so its length cell arms and takes the typing.
  await page.mouse.move(1060, 320);
  await page.mouse.click(1060, 320);
  await expect(page.getByTestId("draw-dimensions")).toHaveAttribute(
    "data-state",
    "armed",
  );
  for (const key of "0.5") await page.keyboard.press(key);
  await page.keyboard.press("Enter");
  await expect(viewport).not.toHaveAttribute("data-view", "fit-sketch");

  // Back at rest (no tool armed, nothing typed), Shift+0 is Fit.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("draw-dimensions")).toHaveCount(0);
  await page.keyboard.press("Shift+0");
  await expect(viewport).toHaveAttribute("data-view", "fit-sketch", {
    timeout: 10_000,
  });
  await expect(page.getByTestId("point-entry")).toHaveCount(0);

  const entities = await saveAndRead(page, token, partId);
  const lines = entities.filter((e) => e.kind === "line");
  expect(lines, JSON.stringify(entities)).toHaveLength(1);
  const line = lines[0];
  expect(line?.start).toEqual({ x: 0, y: 25 });
  const end = line?.end ?? { x: Number.NaN, y: Number.NaN };
  expect(Math.hypot(end.x, end.y - 25)).toBeCloseTo(0.5, 6);
});
