/** Face tints as vertex colours, on geometry the instances of a part share. */
import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { expect, it } from "vitest";

import { faceCount } from "./glbGeometry";
import { colouredSurface } from "./faceColours";

/** Two faces of one triangle each, as groups. */
function twoFaces(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(18), 3),
  );
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 0);
  return geometry;
}

it("tints one face, shares the rest, and is made once per part", () => {
  const surface = twoFaces();
  expect(faceCount(surface)).toBe(2);
  const tints = new Map([[1, "#c0392b"]]);
  const made = colouredSurface(surface, tints);
  expect(colouredSurface(surface, tints)).toBe(made);
  expect(made.getAttribute("position")).toBe(surface.getAttribute("position"));
  expect(surface.getAttribute("color")).toBeUndefined();
  const color = made.getAttribute("color");
  const red = new Color("#c0392b");
  expect([0, 1, 2].map((v) => color.getX(v))).toEqual([1, 1, 1]);
  expect(color.getX(3)).toBeCloseTo(red.r, 5);
  expect(color.getZ(5)).toBeCloseTo(red.b, 5);
  // Two parts of one shape keep their own colours.
  expect(colouredSurface(surface, new Map([[0, "#1f6feb"]]))).not.toBe(made);
});

it("goes when the part's mesh does", () => {
  const surface = twoFaces();
  const tints = new Map([[0, "#c0392b"]]);
  const made = colouredSurface(surface, tints);
  let disposed = 0;
  made.addEventListener("dispose", () => (disposed += 1));
  surface.dispose();
  expect(disposed).toBe(1);
  expect(colouredSurface(surface, tints)).not.toBe(made);
});
