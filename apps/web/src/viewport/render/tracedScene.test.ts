import {
  BoxGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";

import { LookMaterial } from "../looks/lookMaterial";
import { applyLooks } from "../looks/lookSurface";
import { materialLook } from "../looks/lookTypes";
import { GHOST, GLASS, PictureError, SOLID, traceScene } from "./tracedScene";

type Look = Parameters<typeof materialLook>[0];

function body(
  look: Look,
  material: Material | Material[] = new LookMaterial(false),
) {
  const geometry = new BoxGeometry(10, 20, 30);
  applyLooks(geometry, {
    kind: "whole",
    body: { id: "b", look: materialLook(look) },
  });
  return new Mesh(geometry, material);
}

const hidden = () => {
  const material = new LookMaterial(false);
  material.visible = false;
  return material;
};

const traced = async (...objects: (Mesh | Group)[]) => {
  const scene = new Group();
  scene.add(...objects);
  const out = await traceScene(scene);
  if (out === null) throw new Error("stopped");
  return out;
};
const triangles = ({ index }: { index: Uint32Array }) => index.length / 3;

describe("the scene handed to the path tracer", () => {
  it("has the bodies where they stand, and nothing else on screen", async () => {
    const group = new Group();
    group.position.set(100, 0, 0);
    group.rotation.z = Math.PI / 2;
    group.add(body("steel_1018"));
    // A sketch's fill, a mark, the ground: all drawn with other materials.
    const mark = new Mesh(new BoxGeometry(900, 900, 900));
    mark.material = new MeshBasicMaterial();
    const out = await traced(group, mark);
    expect(triangles(out)).toBe(12);
    expect(out.box.min.toArray().map(Math.round)).toEqual([90, -5, -15]);
    expect(out.box.max.toArray().map(Math.round)).toEqual([110, 5, 15]);
    // Its normals turn with it: the side that faced +X faces +Y.
    expect(out.normal[1]).toBeCloseTo(1);
    // The grain stays the body's own.
    expect(out.bodyPlace).not.toEqual(out.position);
  });

  it("mirrors an opposite-hand part, its sides still facing out", async () => {
    const hand = new Group();
    hand.scale.x = -1;
    const own = body("steel_1018");
    own.position.set(100, 0, 0);
    hand.add(own);
    const out = await traced(hand);
    expect(out.box.min.x).toBeCloseTo(-105);
    expect(out.box.max.x).toBeCloseTo(-95);
    for (let i = 0; i < out.position.length / 3; i += 1) {
      const outward = [100, 0, 0].reduce(
        (sum, shift, axis) =>
          sum +
          (out.position[i * 3 + axis]! + shift) * out.normal[i * 4 + axis]!,
        0,
      );
      expect(outward).toBeGreaterThan(0);
    }
  });

  it("leaves a hidden body out, and a hidden face of a shown one", async () => {
    const off = body("steel_1018");
    off.visible = false;
    const parent = new Group();
    parent.visible = false;
    parent.add(body("steel_1018"));
    const some = body("steel_1018", [new LookMaterial(false), hidden()]);
    some.geometry.clearGroups();
    some.geometry.addGroup(0, 6, 0);
    some.geometry.addGroup(6, 30, 1);
    const out = await traced(off, parent, some);
    expect(triangles(out)).toBe(2);
    expect(out.position).toHaveLength(4 * 3);
  });

  it("keeps a section's plane, and measures what is left", async () => {
    const material = new LookMaterial(false);
    material.clippingPlanes = [new Plane(new Vector3(0, 0, -1), 5)];
    const out = await traced(body("steel_1018", material));
    expect(out.clip?.constant).toBe(5);
    expect(out.box.max.z).toBeCloseTo(5);
    expect(out.box.min.z).toBeCloseTo(-15);

    material.clippingPlanes = [new Plane(new Vector3(0, 0, -1), -99)];
    await expect(traced(body("steel_1018", material))).rejects.toThrow(
      PictureError,
    );
  });

  it("says what each body is made of, without its highlight", async () => {
    const picked = new LookMaterial(false);
    picked.setMark("#ffcc00", 1);
    const [plain, marked] = [
      await traced(body("steel_1018")),
      await traced(body("steel_1018", picked)),
    ];
    expect(marked.color).toEqual(plain.color);
    expect(plain.normal[3]).toBeCloseTo(1);
    expect(plain.bodyNormal[3]).toBeGreaterThan(0.1);

    const ghost = new LookMaterial(true);
    ghost.opacity = 0.3;
    const out = await traced(
      body("steel_1018"),
      body("glass", new LookMaterial(true)),
      body("steel_1018", ghost),
    );
    expect([...new Set(out.kind)]).toEqual([SOLID, GLASS, GHOST]);
    expect(out.ghost).toBeCloseTo(0.3);
  });

  it("explains an empty view, and stops when told", async () => {
    await expect(traced(new Group())).rejects.toThrow(/Show a body first/);
    const stop = new AbortController();
    stop.abort();
    const scene = new Group();
    scene.add(body("steel_1018"));
    expect(await traceScene(scene, stop.signal)).toBeNull();
  });
});
