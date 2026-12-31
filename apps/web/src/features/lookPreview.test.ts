/**
 * A look tried on the model is never stored and never outlives its reason: taken
 * back, undone under it, or refused by the server, the model is as it was.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { BodyAppearance, ResolvedAppearances } from "../api/parts";
import { appearanceTint } from "./appearances";
import {
  type LookPreview,
  previewAppearances,
  previewFaces,
  previewMaterials,
  previewOf,
  previewTints,
  useLookPreview,
} from "./lookPreview";

const steel: LookPreview = {
  kind: "material",
  bodies: new Map([["a", "steel_1018"]]),
  copies: [],
};
const red = { finish: "custom" as const, color: "#c00000" };
const blue = { finish: "custom" as const, color: "#0000c0" };
const drawnAt = (version: number) =>
  previewOf(useLookPreview.getState().shown, version);
const { tryOn, putBack, apply, clear } = useLookPreview.getState();

beforeEach(clear);

describe("trying a look", () => {
  it("shows it until it is put back", () => {
    tryOn(steel, 4);
    expect(drawnAt(4)).toBe(steel);
    expect(putBack()).toBe(true);
    expect(drawnAt(4)).toBeNull();
    expect(putBack()).toBe(false);
  });

  it("draws nothing once the part changes under it, as an undo does", () => {
    tryOn(steel, 4);
    expect(drawnAt(5)).toBeNull();
  });

  it("holds an applied look over the save, whatever the pointer does", async () => {
    let settle: (ok: boolean) => void = () => undefined;
    const saved = apply(steel, 4, new Promise((done) => (settle = done)));
    tryOn({ kind: "bodies", bodyIds: ["a"], choice: red }, 4);
    expect(putBack()).toBe(false);
    expect(drawnAt(4)).toBe(steel);
    settle(true);
    expect(await saved).toBe(true);
    // The part is at its next version; the old look must not flash back.
    expect(drawnAt(5)).toBe(steel);
    clear();
    expect(drawnAt(5)).toBeNull();
  });

  it("leaves no look behind a save that fails", async () => {
    expect(await apply(steel, 4, Promise.resolve(false))).toBe(false);
    expect(drawnAt(4)).toBeNull();
    await expect(
      apply(steel, 4, Promise.reject(new Error("offline"))),
    ).rejects.toThrow("offline");
    expect(drawnAt(4)).toBeNull();
  });
});

describe("what is drawn with it", () => {
  const stored: BodyAppearance[] = [{ base_feature_id: "b", ...blue }];
  const placed = {
    mesh_glb_id: "m",
    entries: [{ state: "shown", faces: [2] }],
    palette: ["#0000c0", "#00c000"],
    // Faces 0 and 1 on body a, 2 and 3 on body b; 2 has a color of its own.
    face_colors: [null, null, 1, 0],
    bodies: [
      { base_feature_id: "a", material: null },
      { base_feature_id: "b", material: null },
    ],
    face_bodies: [0, 0, 1, 1],
  } as unknown as ResolvedAppearances;
  const tints = (preview: LookPreview | null) =>
    Object.fromEntries(previewTints(placed, placed, stored, preview));
  const [r, g, b] = ["#c00000", "#00c000", "#0000c0"].map(appearanceTint);

  it("lays bodies under their faces' own colors", () => {
    expect(tints(null)).toEqual({ 2: g, 3: b });
    expect(tints({ kind: "bodies", bodyIds: ["a", "b"], choice: red })).toEqual(
      { 0: r, 1: r, 2: g, 3: r },
    );
    expect(tints({ kind: "bodies", bodyIds: ["b"], choice: null })).toEqual({
      2: g,
    });
  });

  it("colors faces of its own mesh only, and clears one to its body's", () => {
    const on = (mesh: string, choice: typeof red | null): LookPreview => ({
      kind: "faces",
      mesh,
      faces: [2],
      choice,
    });
    expect(tints(on("m", red))).toEqual({ 2: r, 3: b });
    expect(tints(on("m", null))).toEqual({ 2: b, 3: b });
    expect(tints(on("other", red))).toEqual({ 2: g, 3: b });
  });

  it("leaves what is stored alone", () => {
    const before = JSON.stringify(stored);
    const bodies = [{ base_feature_id: "a", material: null }];
    expect(previewMaterials(bodies, steel)[0]?.material).toBe("steel_1018");
    expect(bodies[0]?.material).toBeNull();
    previewAppearances(stored, { kind: "bodies", bodyIds: ["b"], choice: red });
    expect(JSON.stringify(stored)).toBe(before);
  });

  it("puts a look on faces in the realistic style", () => {
    const looks = {
      kind: "faces" as const,
      bodies: [],
      faceBodies: [],
      own: new Map(),
    };
    const seen = previewFaces(looks, "m", {
      kind: "faces",
      mesh: "m",
      faces: [1],
      choice: red,
    });
    expect(seen.kind === "faces" && seen.own.get(1)?.color).toBe("#c00000");
    expect(looks.own.size).toBe(0);
  });
});
