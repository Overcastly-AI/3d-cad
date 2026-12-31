import { looks, studio, surfaces } from "@loft/design/looks";
import {
  BoxGeometry,
  type BufferAttribute,
  type BufferGeometry,
  CylinderGeometry,
  Matrix4,
} from "three";
import { describe, expect, it } from "vitest";

import { bodyFrame, cutFrom } from "./bodyFrame";
import { drawsInSoftware, styleInEffect, tooSlow } from "./displayStyle";
import { lookOfFace, placedLooks } from "./faceLooks";
import { applyLooks, lookSurface } from "./lookSurface";
import { bodyLook, isClear, materialLook, storedLook } from "./lookTypes";
import { studioLight } from "./studio";

/** One face per side, as the kernel's meshes are numbered. */
function box(x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(x, y, z);
}
const SIX = [0, 1, 2, 3, 4, 5];
const near = (a: readonly number[], b: readonly number[]) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? NaN, 4));

describe("the look library", () => {
  it("is well formed: every look has a color, a surface and 0..1 numbers", () => {
    for (const [key, look] of Object.entries(looks)) {
      expect(look.color, key).toMatch(/^#[0-9a-f]{6}$/);
      expect(surfaces[look.surface], key).toBeDefined();
      for (const v of [look.metalness, look.roughness, look.opacity ?? 1]) {
        expect(v, key).toBeGreaterThanOrEqual(0);
        expect(v, key).toBeLessThanOrEqual(1);
      }
    }
  });

  it("speaks American English", () => {
    const labels = Object.values(looks).map((look) => look.label);
    expect(labels.join(" ")).not.toMatch(/alumini|colour|anodis|grey|fibre/i);
  });
});

describe("what a body is drawn as", () => {
  it("is its material until it has an appearance", () => {
    expect(materialLook("aluminium_6061").look).toBe("aluminum_machined");
    expect(bodyLook(null, "glass").look).toBe("glass_clear");
    expect(isClear(bodyLook(null, "glass"))).toBe(true);
    expect(
      bodyLook({ finish: "custom", color: "#FF0000", look: "rubber" }, "glass"),
    ).toEqual({ look: "rubber", color: "#ff0000", turned: false });
    expect(materialLook(null).look).toBe("unassigned");
  });

  it("falls back on the finish for old parts and looks it does not know", () => {
    const old = { finish: "steel", color: "#8a8f96" } as const;
    expect(storedLook(old).look).toBe("steel_machined");
    expect(storedLook({ ...old, look: "from_the_future" }).look).toBe(
      "steel_machined",
    );
  });

  it("takes each face's own look, else its body's, else none", () => {
    const placed = placedLooks(
      {
        mesh_glb_id: "m",
        entries: [{ state: "shown", faces: [2] }],
        bodies: [
          { base_feature_id: "a", material: "white_oak" },
          { base_feature_id: "b", material: "glass" },
        ],
        face_bodies: [0, 1, 0, null],
      } as unknown as Parameters<typeof placedLooks>[0],
      [],
      [{ finish: "rubber", color: "#222222" }] as unknown as Parameters<
        typeof placedLooks
      >[2],
      [],
    );
    expect([0, 1, 2, 3].map((face) => lookOfFace(placed, face).look)).toEqual([
      "wood_oak",
      "glass_clear",
      "rubber",
      "unassigned",
    ]);
  });
});

describe("a body's own axes", () => {
  it("run along a board and start at its corner", () => {
    const frame = bodyFrame(box(38, 89, 900), SIX);
    near(frame.length, [0, 0, 1]);
    near(frame.width, [0, 1, 0]);
    near(frame.corner, [-450, -44.5, -19]);
  });

  it("go with the body when it is moved and turned", () => {
    const still = box(38, 89, 900);
    const moved = box(38, 89, 900).applyMatrix4(
      new Matrix4().makeRotationX(0.6).setPosition(300, -40, 12),
    );
    const id = {
      kind: "whole",
      body: { id: "s", look: materialLook("spf_lumber") },
    } as const;
    applyLooks(still, id);
    applyLooks(moved, id);
    const [a, b] = [still, moved].map((g) => g.getAttribute("lookPosition"));
    for (let i = 0; i < a!.count; i += 1) {
      expect(a!.getX(i)).toBeCloseTo(b!.getX(i), 2);
      expect(a!.getY(i)).toBeCloseTo(b!.getY(i), 2);
      expect(a!.getZ(i)).toBeCloseTo(b!.getZ(i), 2);
    }
  });

  it("do not depend on the order of the faces", () => {
    const geometry = box(38, 89, 900);
    const [a, b] = [
      bodyFrame(geometry, [5, 3, 1, 0, 2, 4]),
      bodyFrame(geometry, SIX),
    ];
    near(a.length, b.length);
    near(a.width, b.width);
    near(a.corner, b.corner);
  });

  it("follow a dowel's axis", () => {
    const dowel = new CylinderGeometry(5, 5, 200, 48, 1, true);
    dowel.clearGroups();
    dowel.addGroup(0, dowel.getIndex()!.count, 0);
    near(bodyFrame(dowel, [0]).length, [0, 1, 0]);
  });

  it("cut each body from its own place, the same every time", () => {
    expect(cutFrom("stud-1")).toEqual(cutFrom("stud-1"));
    expect(cutFrom("stud-1")).not.toEqual(cutFrom("stud-2"));
  });

  it("are written over the last ones, in the same buffers", () => {
    const geometry = box(38, 89, 900);
    const wear = (look: ReturnType<typeof materialLook>) =>
      applyLooks(geometry, { kind: "whole", body: { id: "s", look } });
    const names = ["lookPosition", "lookNormal", "lookColor", "lookParams"];
    const buffers = () => names.map((name) => geometry.getAttribute(name));
    wear(materialLook("spf_lumber"));
    const before = buffers();
    const color = [...before[2]!.array];
    const { version } = before[2] as BufferAttribute;
    wear(materialLook("glass"));
    buffers().forEach((one, i) => expect(one).toBe(before[i]));
    expect([...before[2]!.array]).not.toEqual(color);
    expect((before[2] as BufferAttribute).version).toBeGreaterThan(version);
    // The same as on a mesh that wore nothing before.
    const fresh = box(38, 89, 900);
    applyLooks(fresh, {
      kind: "whole",
      body: { id: "s", look: materialLook("glass") },
    });
    for (const name of names) {
      expect([...geometry.getAttribute(name).array]).toEqual([
        ...fresh.getAttribute(name).array,
      ]);
    }
  });

  it("turn a quarter when asked", () => {
    const along = box(38, 89, 900);
    const across = box(38, 89, 900);
    const look = materialLook("spf_lumber");
    applyLooks(along, { kind: "whole", body: { id: "s", look } });
    applyLooks(across, {
      kind: "whole",
      body: { id: "s", look: { ...look, turned: true } },
    });
    const span = (g: BufferGeometry) => {
      const at = g.getAttribute("lookPosition");
      const xs = Array.from({ length: at.count }, (_, i) => at.getX(i));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(span(along)).toBeCloseTo(900, 2);
    expect(span(across)).toBeCloseTo(89, 2);
  });
});

describe("an assembly's meshes", () => {
  it("are one per part and look, and go with the part's mesh", () => {
    const part = box(10, 10, 10);
    const looks_ = {
      kind: "whole",
      body: { id: "a", look: materialLook("glass") },
    } as const;
    const one = lookSurface(part, looks_);
    expect(lookSurface(part, looks_)).toBe(one);
    expect(one.clear).toBe("all");
    expect(one.geometry.getAttribute("position")).toBe(
      part.getAttribute("position"),
    );
    let gone = false;
    one.geometry.addEventListener("dispose", () => (gone = true));
    part.dispose();
    expect(gone).toBe(true);
  });
});

describe("the display style", () => {
  const card = { known: true, limit: null } as const;
  it("is realistic on a graphics card and shaded without one", () => {
    expect(styleInEffect("auto", card)).toBe("realistic");
    expect(styleInEffect("auto", { known: false, limit: null })).toBe("shaded");
    expect(styleInEffect("auto", { known: true, limit: "software" })).toBe(
      "shaded",
    );
    expect(styleInEffect("auto", { known: true, limit: "slow" })).toBe(
      "shaded",
    );
  });
  it("is the user's when they chose", () => {
    expect(styleInEffect("realistic", { known: true, limit: "slow" })).toBe(
      "realistic",
    );
    expect(styleInEffect("shaded", card)).toBe("shaded");
  });
  it("knows a software renderer by name", () => {
    expect(
      drawsInSoftware("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))"),
    ).toBe(true);
    expect(drawsInSoftware("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(
      drawsInSoftware("ANGLE (Intel, Mesa Intel(R) UHD Graphics 620, OpenGL)"),
    ).toBe(false);
  });
  it("steps down on slow frames only", () => {
    expect(tooSlow(Array.from({ length: 24 }, () => 90))).toBe(true);
    expect(tooSlow(Array.from({ length: 24 }, () => 16))).toBe(false);
    expect(tooSlow([90, 90])).toBe(false);
  });
});

it("the studio's key light is over the viewer's left shoulder", () => {
  const key = studio.boxes[0]!;
  expect(key.azimuth).toBeLessThan(0);
  expect(studioLight(key.azimuth, key.elevation)).toBeGreaterThan(
    studioLight(-key.azimuth, key.elevation),
  );
});
