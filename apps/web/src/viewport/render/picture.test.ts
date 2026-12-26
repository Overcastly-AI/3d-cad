import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  duration,
  pictureCamera,
  pictureName,
  pixelSize,
  pixelsOf,
  slowDraft,
  timeLeft,
} from "./picture";

const HD = { width: 1920, height: 1080 };

/** Where *camera* puts a point, from -1 to 1 across the picture. */
const seen = (camera: PerspectiveCamera | OrthographicCamera, at: Vector3) =>
  at
    .clone()
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix);

const views = () => {
  const free = (aspect: number) => new PerspectiveCamera(40, aspect, 1, 1000);
  const parallel = (aspect: number) =>
    new OrthographicCamera(-50 * aspect, 50 * aspect, 50, -50, 1, 1000);
  return [free(2.4), free(1), parallel(2.4), parallel(1)].map((view) => {
    view.position.set(80, 60, 200);
    view.lookAt(0, 0, 0);
    view.zoom = 1.3;
    view.updateMatrixWorld();
    view.updateProjectionMatrix();
    return view;
  });
};

describe("the camera of a picture", () => {
  it("keeps all of the screen in, undistorted, whatever its shape", () => {
    for (const view of views()) {
      const camera = pictureCamera(view, HD);
      for (const [x, y] of [
        [-1, -1],
        [1, 1],
        [1, -1],
      ] as const) {
        const corner = new Vector3(x, y, 0)
          .applyMatrix4(view.projectionMatrixInverse)
          .applyMatrix4(view.matrixWorld);
        const at = seen(camera, corner);
        expect(Math.abs(at.x)).toBeLessThan(1.0001);
        expect(Math.abs(at.y)).toBeLessThan(1.0001);
        // One of the two sides fits exactly.
        expect(Math.max(Math.abs(at.x), Math.abs(at.y))).toBeCloseTo(1, 4);
      }
      const { elements } = camera.projectionMatrix;
      expect(elements[5]! / elements[0]!).toBeCloseTo(1920 / 1080, 5);
    }
  });

  it("is the view itself for a picture of the screen", () => {
    for (const view of views()) {
      const aspect =
        view instanceof PerspectiveCamera ? view.aspect : view.right / view.top;
      const camera = pictureCamera(view, {
        width: 1000 * aspect,
        height: 1000,
      });
      camera.projectionMatrix.elements.forEach((value, i) =>
        expect(value).toBeCloseTo(view.projectionMatrix.elements[i]!, 5),
      );
    }
  });

  it("knows how much of the model a pixel covers", () => {
    const free = new PerspectiveCamera(90, 1, 1, 10);
    expect(pixelSize(free, 500, 1000)).toBeCloseTo(1);
    const parallel = new OrthographicCamera(-50, 50, 50, -50);
    expect(pixelSize(parallel, 9999, 1000)).toBeCloseTo(0.1);
  });
});

describe("what a picture says", () => {
  it("has the size that was asked for", () => {
    const screen = { width: 1234, height: 777 };
    expect(pixelsOf("screen", screen)).toEqual(screen);
    expect(pixelsOf("hd", screen)).toEqual(HD);
    expect(pixelsOf("uhd", screen)).toEqual({ width: 3840, height: 2160 });
  });

  it("tells the time left once it can", () => {
    expect(timeLeft(0.9, 100, 1)).toBeNull();
    expect(timeLeft(10, 100, 5)).toBe("less than a minute left");
    expect(timeLeft(10, 100, 20)).toBe("about 3 minutes left");
    expect(timeLeft(10, 1000, 600)).toBe("about 17 hours left");
  });

  it("asks whether to go on when a draft would take over five minutes", () => {
    expect(slowDraft(0.9, 100)).toBeNull();
    expect(slowDraft(1, 9)).toBeNull();
    expect(slowDraft(2, 26)).toBe(416);
    expect(duration(416)).toBe("about 7 minutes");
  });

  it("is saved under the document's name, as a file can be called", () => {
    expect(pictureName("Motor mount")).toBe("Motor mount.png");
    expect(pictureName('A/B: "1:2"')).toBe("A B 1 2.png");
    expect(pictureName(undefined)).toBe("Picture.png");
  });
});
