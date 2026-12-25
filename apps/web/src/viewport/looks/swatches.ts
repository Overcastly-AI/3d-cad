/**
 * The picker's preview balls: every look on a 60 mm ball, lit by the same studio
 * and drawn by the same material as the model, so a swatch cannot promise a look
 * the model does not have. Drawn once, the first time the picker opens, on a
 * canvas of their own that is given back at once.
 */
import { type LookKey, looks, surfaces } from "@loft/design/looks";
import {
  BufferAttribute,
  Color,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  WebGLRenderer,
} from "three";
import { create } from "zustand";

import { LookMaterial } from "./lookMaterial";
import { applyLooks } from "./lookSurface";
import { loadLookTextures } from "./lookTextures";

/** Drawn at twice the size it is shown. */
const PIXELS = 96;
const RADIUS = 30;
/** Balls drawn between two frames of the page. */
const BATCH = 6;

/** Each look's picture, as a data URL, once drawn. */
export const useSwatches = create<{
  urls: Partial<Record<LookKey, string>>;
}>(() => ({ urls: {} }));

function ball(): SphereGeometry {
  const geometry = new SphereGeometry(RADIUS, 48, 32);
  geometry.addGroup(0, geometry.getIndex()?.count ?? 0, 0);
  return geometry;
}

/** Glass is seen by what is behind it. */
function backdrop(): Mesh[] {
  return ["#c9ced4", "#3a424c", "#c9ced4", "#3a424c"].map((color, i) => {
    const bar = new Mesh(
      new PlaneGeometry(22, 110),
      new MeshBasicMaterial({ color: new Color(color), toneMapped: false }),
    );
    bar.position.set(-33 + i * 22, 0, -RADIUS - 6);
    return bar;
  });
}

async function draw(): Promise<void> {
  const keys = Object.keys(looks) as LookKey[];
  await loadLookTextures(
    keys.flatMap((key) => surfaces[looks[key].surface].texture ?? []),
  );
  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  const geometry = ball();
  const [solid, clear] = [new LookMaterial(false), new LookMaterial(true)];
  const bars = backdrop();
  try {
    renderer.setSize(PIXELS, PIXELS, false);
    const camera = new PerspectiveCamera(24, 1, 10, 1000);
    camera.position.set(0, 55, 142);
    camera.lookAt(0, 0, 0);
    const scene = new Scene();
    const mesh = new Mesh(geometry, solid);
    scene.add(mesh, ...bars);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    for (const [i, key] of keys.entries()) {
      const look = looks[key];
      applyLooks(geometry, {
        kind: "whole",
        body: {
          id: key,
          look: { look: key, color: look.color, turned: false },
        },
      });
      // A ball has no length of its own: lay the grain level across it.
      const where = new Float32Array(position.count * 3);
      const facing = new Float32Array(position.count * 4);
      for (let v = 0; v < position.count; v += 1) {
        where.set(
          [
            position.getX(v) + 200,
            position.getY(v) + RADIUS,
            position.getZ(v) + RADIUS,
          ],
          v * 3,
        );
        facing.set([normal.getX(v), normal.getY(v), normal.getZ(v), 0], v * 4);
      }
      geometry.setAttribute("lookPosition", new BufferAttribute(where, 3));
      geometry.setAttribute("lookNormal", new BufferAttribute(facing, 4));
      const seeThrough = (look.opacity ?? 1) < 1;
      mesh.material = seeThrough ? clear : solid;
      for (const bar of bars) bar.visible = seeThrough;
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL();
      useSwatches.setState(({ urls }) => ({ urls: { ...urls, [key]: url } }));
      if (i % BATCH === BATCH - 1) {
        await new Promise((next) => setTimeout(next, 0));
      }
    }
  } finally {
    geometry.dispose();
    solid.dispose();
    clear.dispose();
    for (const bar of bars) {
      bar.geometry.dispose();
      (bar.material as MeshBasicMaterial).dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

let drawing: Promise<void> | null = null;
/** Draw the balls, once. Without WebGL the picker shows each look's color. */
export function drawSwatches(): void {
  drawing ??= draw().catch(() => undefined);
}
