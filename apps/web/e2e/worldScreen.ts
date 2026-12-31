/**
 * WHERE AN OCCT-SPACE POINT IS ON SCREEN — so a spec can hover or click a FACE
 * or a stretch of EDGE with the real pointer, which has no DOM node to aim at.
 *
 * Reads the live part camera through the scene probe (`installSceneProbe`
 * before `page.goto`). The part scene is the one whose canvas sits in the
 * `viewport` test id: of the scenes drawn in that canvas' proportions, the
 * largest graph.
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
      if (canvas === null) return null;
      const view3d = canvas.getBoundingClientRect();
      const shape = view3d.width / view3d.height;
      let best: { camera: Cam; size: number } | null = null;
      for (const uuid of order) {
        const scene = scenes[uuid];
        const camera = cameras[uuid];
        if (scene === undefined || camera === undefined) continue;
        // Its picture has the view's own shape: a scene drawn on another
        // canvas (the cube, a material's sample) can be the larger graph.
        const m = camera.projectionMatrix.elements;
        if (Math.abs((m[5] as number) / (m[0] as number) - shape) > 0.02)
          continue;
        let size = 0;
        scene.traverse(() => {
          size += 1;
        });
        if (best === null || size > best.size) best = { camera, size };
      }
      if (best === null) return null;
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
      const rect = view3d;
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
