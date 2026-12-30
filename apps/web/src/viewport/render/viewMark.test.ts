import { BoxGeometry, Group, Mesh, Plane, Vector3 } from "three";
import { expect, it } from "vitest";

import { LookMaterial } from "../looks/lookMaterial";
import { applyLooks } from "../looks/lookSurface";
import { materialLook } from "../looks/lookTypes";
import { viewMark } from "./viewMark";

type Look = Parameters<typeof materialLook>[0];

function wear(mesh: Mesh, look: Look) {
  applyLooks(mesh.geometry, {
    kind: "whole",
    body: { id: "b", look: materialLook(look) },
  });
}
function model(size = 20) {
  const mesh = new Mesh(new BoxGeometry(10, size, 30), new LookMaterial(false));
  wear(mesh, "steel_1018");
  const scene = new Group();
  scene.add(mesh);
  return { scene, mesh, material: mesh.material };
}

it("is the same for the same model, however it was made or highlighted", () => {
  const { scene, mesh, material } = model();
  const mark = viewMark(scene);
  expect(viewMark(model().scene)).toBe(mark);
  material.setMark("#ffcc00", 1);
  const picked = new LookMaterial(false);
  Object.assign(mesh, { material: [material, picked] });
  mesh.geometry.clearGroups();
  mesh.geometry.addGroup(0, 6, 1);
  mesh.geometry.addGroup(6, 30, 0);
  expect(viewMark(scene)).toBe(mark);
});

it("tells every change of the picture", () => {
  const mark = viewMark(model().scene);
  const changes: Record<string, (one: ReturnType<typeof model>) => void> = {
    shape: ({ mesh }) => mesh.geometry.getAttribute("position").setX(0, 6),
    hidden: ({ mesh }) => (mesh.visible = false),
    material: ({ mesh }) => wear(mesh, "white_oak"),
    moved: ({ mesh }) => mesh.position.setX(1),
    section: ({ material }) =>
      (material.clippingPlanes = [new Plane(new Vector3(0, 1, 0), 2)]),
    ghost: ({ material }) => (material.opacity = 0.3),
  };
  for (const [name, change] of Object.entries(changes)) {
    const one = model();
    viewMark(one.scene);
    change(one);
    one.mesh.geometry.getAttribute("position").needsUpdate = true;
    expect(viewMark(one.scene), name).not.toBe(mark);
  }
});
