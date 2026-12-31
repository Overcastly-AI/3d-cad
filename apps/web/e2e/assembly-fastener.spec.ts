import { expect, test } from "./fixtures";

import { pickDispatch, waitForSolved } from "./assemblyFlow";
import { installSceneProbe } from "./invariants";
import { HOLES, insert, pickRim, plate, post, previewed } from "./fastenerFlow";
import { gap, hoverUntil, readJoint } from "./jointFlow";
import { SCREENSHOT_DIR, seedSession } from "./support";
import { screenOfOcct } from "./worldScreen";

/**
 * FASTENER-LIBRARY, end to end: bolt two plates together through clearance
 * holes, as the December benchmark's two-part bolted assembly wants it.
 *
 * Two 60 x 30 x 10 plates, three Ø6.6 holes each, one on the other.
 *  1. One hole clicked with the real pointer: M6 and 30 mm come from it
 *     (20 mm clamped, a 5.2 mm nut and two threads), and a preview is drawn.
 *  2. Two holes, one insert, one undo step; the third reuses the same part.
 *  3. Nuts from underneath: each engagement is listed apart, nothing clashes.
 *  4. The parts list bills three screws and three nuts under their
 *     designations.
 *  5. An M8 in an M6 hole says so in the preview, and is a real clash.
 */

test.use({ deviceScaleFactor: process.env.UPDATE_SCREENSHOTS ? 2 : 1 });

const SHOTS = `${SCREENSHOT_DIR}/fasteners`;

test.describe("Assemblies — insert fastener", () => {
  test("bolts two plates through clearance holes and bills the hardware", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    await installSceneProbe(page);
    const { token } = await seedSession(page);
    const cover = await plate(page, token, "Cover plate");
    const base = await plate(page, token, "Base plate");
    const { id: assemblyId } = (await post(page, token, "/api/v1/assemblies", {
      name: "Bolted joint",
    })) as unknown as { id: string };
    const ids: string[] = [];
    for (const [index, [ref, name, z]] of (
      [
        [base, "Base plate <1>", 0],
        [cover, "Cover plate <1>", 10],
      ] as const
    ).entries()) {
      const added = (await post(
        page,
        token,
        `/api/v1/assemblies/${assemblyId}/instances`,
        {
          expected_version: index,
          ref_document_id: ref,
          ref_document_kind: "part",
          name,
          grounded: true,
          placement: {
            position: { x: 0, y: 0, z },
            orientation: { w: 1, x: 0, y: 0, z: 0 },
          },
        },
      )) as unknown as { instance: { id: string } };
      ids.push(added.instance.id);
    }
    const [baseId, coverId] = ids as [string, string];
    await page.goto(`/assemblies/${assemblyId}`);
    await waitForSolved(page);

    // ——— 1. Click a rim: size, length and a seated preview ————————————
    await page.getByTestId("insert-fastener").click();
    await expect(page.getByTestId("fastener-pick-hint")).toBeVisible();
    await expect(
      page.locator(`[data-testid^="mate-axis-${coverId}-"]`).first(),
    ).toBeAttached({ timeout: 20_000 });
    // The near side of the first hole's rim, with the real pointer.
    const rim = await screenOfOcct(page, [HOLES[0] as number, 11.7, 20]);
    await page.mouse.move(rim.x, rim.y);
    await page.mouse.click(rim.x, rim.y);
    await expect(page.getByTestId("fastener-hole")).toHaveCount(1);
    await previewed(page, 1);
    await expect(page.getByTestId("fastener-designation")).toHaveText(
      "ISO 4762 M6 x 30",
    );
    await expect(page.getByTestId("fastener-length-note")).toContainText(
      "Clamps 20",
    );
    await expect(page.getByTestId("fastener-clash")).toHaveCount(0);

    // ——— 2. A second hole joins it; the third is a separate insert —————
    await pickRim(page, coverId, HOLES[1] as number, 10);
    await previewed(page, 2);
    await page.screenshot({ path: `${SHOTS}/insert-dialog-preview.png` });
    await insert(page, 4);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("instance-row")).toHaveCount(2, {
      timeout: 30_000,
    });
    await waitForSolved(page);
    await page.keyboard.press("Control+Shift+z");
    await expect(page.getByTestId("instance-row")).toHaveCount(4, {
      timeout: 30_000,
    });
    await waitForSolved(page);

    await page.getByTestId("insert-fastener").click();
    await pickRim(page, coverId, HOLES[2] as number, 10);
    await previewed(page, 1);
    await insert(page, 5);

    // ——— 3. Nuts from underneath ——————————————————————————————————————
    await page.getByTestId("insert-fastener").click();
    await page.getByTestId("fastener-kind-hex_nut").click();
    for (const x of HOLES) await pickRim(page, baseId, x, 0);
    await previewed(page, 3);
    await expect(page.getByTestId("fastener-designation")).toContainText(
      "ISO 4032 M6",
    );
    await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
    await insert(page, 8);

    await page.getByTestId("check-interference").click();
    await expect(page.getByTestId("engagement-row")).toHaveCount(3, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("clash-empty")).toBeVisible();
    await expect(page.locator('[data-clashing="true"]')).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/bolted-joint.png` });

    // ——— 4. The parts list ——————————————————————————————————————————
    await page.getByTestId("inspector-view-bom").click();
    const bom = page.getByTestId("bom-row");
    await expect(bom).toHaveCount(4);
    for (const [name, quantity] of [
      ["ISO 4762 M6 x 30", "3"],
      ["ISO 4032 M6", "3"],
      ["Cover plate", "1"],
      ["Base plate", "1"],
    ] as const) {
      const row = bom.filter({
        has: page.getByTestId("bom-name").getByText(name, { exact: true }),
      });
      await expect(row.getByTestId("bom-quantity")).toHaveText(quantity);
    }
    await expect(page.getByTestId("bom-total")).toHaveText("8");
    await page.screenshot({ path: `${SHOTS}/parts-list.png` });

    // ——— 5. The wrong size is still a clash ———————————————————————————
    await page.getByTestId("insert-fastener").click();
    await page.getByTestId("fastener-kind-hex_bolt").click();
    await page.getByTestId("fastener-size").selectOption("m8");
    await pickRim(page, coverId, HOLES[0] as number, 10);
    await previewed(page, 1);
    await expect(page.getByTestId("fastener-hole")).toHaveAttribute(
      "data-takes",
      "tight",
    );
    await expect(page.getByTestId("fastener-clash")).toContainText(
      "Cover plate <1>",
      { timeout: 30_000 },
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("fastener-dialog")).toBeHidden();
    await expect(page.getByTestId("instance-row")).toHaveCount(8);

    // One part per size, however many inserts used it, and it is the design's: the
    // parts list has the two plates and nothing else.
    const parts = await page.request.get("/api/v1/parts", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listed = ((await parts.json()) as { parts: { name: string }[] })
      .parts;
    expect(listed.map((p) => p.name).sort()).toEqual([
      "Base plate",
      "Cover plate",
    ]);
    const design = (await (
      await page.request.get(`/api/v1/assemblies/${assemblyId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { own_parts: { name: string }[] };
    expect(design.own_parts.map((p) => p.name)).toEqual([
      "ISO 4032 M6",
      "ISO 4762 M6 x 30",
    ]);
  });

  test("warns of a screw too big for the washer it is seated on", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await installSceneProbe(page);
    const { token } = await seedSession(page);
    const ref = await plate(page, token, "Plate");
    const { id: assemblyId } = (await post(page, token, "/api/v1/assemblies", {
      name: "Washer",
    })) as unknown as { id: string };
    const { instance } = (await post(
      page,
      token,
      `/api/v1/assemblies/${assemblyId}/instances`,
      {
        expected_version: 0,
        ref_document_id: ref,
        ref_document_kind: "part",
        name: "Plate <1>",
        grounded: true,
      },
    )) as unknown as { instance: { id: string } };
    await page.goto(`/assemblies/${assemblyId}`);
    await waitForSolved(page);

    await page.getByTestId("insert-fastener").click();
    await page.getByTestId("fastener-kind-plain_washer").click();
    await pickRim(page, instance.id, HOLES[0] as number, 10);
    await page.getByTestId("fastener-size").selectOption("m4");
    await previewed(page, 1);
    await insert(page, 2);

    const response = await page.request.get(
      `/api/v1/assemblies/${assemblyId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const { instances } = (await response.json()) as {
      instances: { id: string; name: string }[];
    };
    const washer = instances.find((row) => row.id !== instance.id);
    if (washer === undefined) throw new Error("no washer was inserted");

    // Its Ø4.3 bore is within reach of an M5 tap drill, but a washer has no
    // thread: the preview says so before anything is stored.
    await page.getByTestId("insert-fastener").click();
    await page.getByTestId("fastener-kind-socket_head_cap_screw").click();
    await pickRim(page, washer.id, 0, 0.8);
    await previewed(page, 1);
    await expect(page.getByTestId("fastener-designation")).toContainText("M4");
    await expect(page.getByTestId("fastener-clash")).toHaveCount(0);
    await page.getByTestId("fastener-size").selectOption("m5");
    await previewed(page, 1);
    await expect(page.getByTestId("fastener-clash")).toContainText(
      washer.name,
      { timeout: 30_000 },
    );
  });

  test("picks rims for a screw, then its round shank for a joint", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    await installSceneProbe(page);
    const { token } = await seedSession(page);
    const ref = await plate(page, token, "Plate");
    const { id: assemblyId } = (await post(page, token, "/api/v1/assemblies", {
      name: "Stud",
    })) as unknown as { id: string };
    const ids: string[] = [];
    for (const [index, x] of [0, 90].entries()) {
      const added = (await post(
        page,
        token,
        `/api/v1/assemblies/${assemblyId}/instances`,
        {
          expected_version: index,
          ref_document_id: ref,
          ref_document_kind: "part",
          name: `Plate <${index + 1}>`,
          grounded: index === 0,
          placement: {
            position: { x, y: 0, z: 0 },
            orientation: { w: 1, x: 0, y: 0, z: 0 },
          },
        },
      )) as unknown as { instance: { id: string } };
      ids.push(added.instance.id);
    }
    const [fixedId, looseId] = ids as [string, string];
    await page.goto(`/assemblies/${assemblyId}`);
    await waitForSolved(page);
    const viewport = page.getByTestId("viewport");

    // ——— Fastener armed: a bore offers its rims, never its axis ————————
    await page.getByTestId("insert-fastener").click();
    await expect(
      page.locator(`[data-testid^="mate-axis-${fixedId}-"]`).first(),
    ).toBeAttached({ timeout: 20_000 });
    await expect(page.locator('[data-testid^="mate-cylinder-"]')).toHaveCount(
      0,
    );
    const seen: string[] = [];
    // Down the bore's far wall, from its rim to its floor.
    for (const z of [10, 8, 6, 4, 2]) {
      const at = await screenOfOcct(page, [HOLES[0] as number, 18.3, z]);
      await page.mouse.move(at.x, at.y);
      await page.waitForTimeout(150);
      seen.push((await viewport.getAttribute("data-mate-pick-hover")) ?? "");
    }
    expect(seen[0]).toMatch(new RegExp(`^${fixedId}:\\d+$`));
    expect(seen.join(" ")).not.toContain("face-");

    // From underneath, so the shank stands 10 mm out of the top.
    await pickRim(page, fixedId, HOLES[0] as number, 0);
    await previewed(page, 1);
    await expect(page.getByTestId("fastener-designation")).toHaveText(
      "ISO 4762 M6 x 20",
    );
    await insert(page, 3);
    const response = await page.request.get(
      `/api/v1/assemblies/${assemblyId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const { instances } = (await response.json()) as {
      instances: { id: string }[];
    };
    const screw = instances.find((row) => !ids.includes(row.id));
    if (screw === undefined) throw new Error("no screw was inserted");

    // ——— Concentric armed: the library screw's shank is a pick —————————
    await page.keyboard.press("n");
    await hoverUntil(
      page,
      `[data-testid^="mate-cylinder-${screw.id}-"][aria-label^="Shaft Ø6"]`,
      "data-mate-pick-hover",
      new RegExp(`^${screw.id}:face-\\d+$`),
    );
    await page.keyboard.press("Escape");

    // ——— Joint armed: the shank's tip end, by its wall ——————————————————
    await page.keyboard.press("j");
    await expect(page.getByTestId("mate-hud")).toContainText("bore or shaft");
    const shank = await hoverUntil(
      page,
      `[data-testid^="joint-origin-${screw.id}-cylinder-"][aria-label^="Shaft Ø6"]`,
      "data-joint-pick-hover",
      new RegExp(`^${screw.id}:cylinder-\\d+-(start|end)$`),
    );
    await page.mouse.click(shank.x, shank.y);
    await expect(page.getByTestId("mate-hud")).toContainText("origin B");
    await pickDispatch(
      page,
      `[data-testid^="joint-origin-${looseId}-circle-"][aria-label$="at 12, 15, 0 millimeters"]`,
    );
    await expect(page.getByTestId("joint-dialog")).toBeVisible();
    await expect(page.getByTestId("joint-origin-A")).toContainText(
      "Cylinder axis",
    );
    await page.getByTestId("joint-motion-revolute").click();
    await page.getByTestId("joint-ok").click();
    await expect(page.getByTestId("joint-dialog")).toBeHidden({
      timeout: 30_000,
    });
    await expect(page.getByTestId("mate-row")).toHaveCount(2);
    const joint = await readJoint(page, 1);
    expect(gap(joint.originA, [12, 15, 20])).toBeLessThan(1e-6);
    expect(gap(joint.originB, joint.originA)).toBeLessThan(1e-6);
    await expect(page.getByTestId("assembly-dof")).toHaveText(/1$/);
  });
});
