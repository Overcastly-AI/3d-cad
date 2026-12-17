/**
 * WHERE AN OCCT-SPACE POINT IS ON SCREEN — so a spec can hover or click a FACE
 * or a stretch of EDGE with the real pointer, which has no DOM node to aim at.
 *
 * Reads the live part camera through the scene probe (`installSceneProbe`
 * before `page.goto`). The part scene is the one whose canvas sits in the
 * `viewport` test id, and of the scenes the probe saw it is the largest graph
 * (the view cube is its own, smaller scene, on its own smaller canvas).
 */
import type { Page } from "./fixtures";

export interface ScreenPoint {
  x: number;
  y: number;
}

export async function screenOfOcct(
  page: Page,
  point: readonly [number, number, number],
): Promise<ScreenPoint> {
  const seen = await page.evaluate(
    (p: [number, number, number]) => {
      interface Mat {
        elements: number[];
      }
      interface Obj3D {
        traverse: (fn: (child: Obj3D) => void) => void;
      }
      interface Cam {
        matrixWorldInverse: Mat;
        projectionMatrix: Mat;
      }
      const w = window as unknown as Record<string, unknown>;
      const scenes = (w["__loftScenes"] ?? {}) as Record<string, Obj3D>;
      const cameras = (w["__loftCameras"] ?? {}) as Record<string, Cam>;
      const order = (w["__loftSceneOrder"] ?? []) as string[];
      let best: { camera: Cam; size: number } | null = null;
      for (const uuid of order) {
        const scene = scenes[uuid];
        const camera = cameras[uuid];
        if (scene === undefined || camera === undefined) continue;
        let size = 0;
        scene.traverse(() => {
          size += 1;
        });
        if (best === null || size > best.size) best = { camera, size };
      }
      // The largest canvas: in sketch mode the authoring view cube adds its
      // own, and it can come first in the DOM.
      let canvas: Element | null = null;
      let area = 0;
      for (const node of document.querySelectorAll(
        '[data-testid="viewport"] canvas',
      )) {
        const r = node.getBoundingClientRect();
        if (r.width * r.height > area) {
          area = r.width * r.height;
          canvas = node;
        }
      }
      if (best === null || canvas === null) return null;
      const apply = (m: number[], v: number[]): number[] =>
        [0, 1, 2, 3].map(
          (r) =>
            (m[r] as number) * (v[0] as number) +
            (m[r + 4] as number) * (v[1] as number) +
            (m[r + 8] as number) * (v[2] as number) +
            (m[r + 12] as number) * (v[3] as number),
        );
      // OCCT (x, y, z) -> scene (x, z, -y).
      const view = apply(best.camera.matrixWorldInverse.elements, [
        p[0],
        p[2],
        -p[1],
        1,
      ]);
      const clip = apply(best.camera.projectionMatrix.elements, view);
      const rect = canvas.getBoundingClientRect();
      const cw = clip[3] as number;
      return {
        x: rect.left + (((clip[0] as number) / cw + 1) / 2) * rect.width,
        y: rect.top + ((1 - (clip[1] as number) / cw) / 2) * rect.height,
      };
    },
    point as [number, number, number],
  );
  if (seen === null) throw new Error("screenOfOcct: no part camera seen yet");
  return seen;
}
