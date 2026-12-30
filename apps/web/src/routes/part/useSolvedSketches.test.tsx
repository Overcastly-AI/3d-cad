/** WHERE THE OPEN SKETCH'S FACE IS: each rebuild says, or says it is not found. */
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { originSnapOf } from "../../sketch/originName";
import { resolveSpecBasis } from "../../sketch/plane";
import { useSketchStore } from "../../sketch/store";
import { useSolvedSketches } from "./useSolvedSketches";

type Params = Parameters<typeof useSolvedSketches>[0];

const at = (x: number, z: number) => ({ x, y: 30, z });
const up = { x: 0, y: 0, z: 1 };
const seated = {
  feature_id: "d",
  status: "ok",
  seated_face: { origin: at(50, 30), normal: up, center: at(30, 30) },
};
const plane = () => useSketchStore.getState().plane!;

/** The page, with these results for the part: none while a rebuild runs. */
const page = (features: object[] | null) =>
  ({
    mode: "draw",
    featureId: null,
    tree: { data: { features: [] } },
    evaluation: { data: features === null ? undefined : { features } },
  }) as unknown as Params;

afterEach(() =>
  useSketchStore.setState(useSketchStore.getInitialState(), true),
);

it("offers the face's center until a rebuild does not find the face", () => {
  useSketchStore.setState({
    plane: {
      kind: "on_face",
      datumFeatureId: "d",
      offsetMm: 0,
      signature: {
        subshape_type: "face",
        surface: "plane",
        normal: up,
        centroid: at(50, 20),
        area_mm2: 6000,
      },
    },
  });
  const { rerender } = renderHook(useSolvedSketches, {
    initialProps: page([seated]),
  });
  const offered = () => originSnapOf(plane()).faceCenter?.x;
  expect(offered()).toBeCloseTo(-20, 9);
  const placed = resolveSpecBasis(plane());

  const mark = () => useSketchStore.getState().snapCandidate?.label;
  useSketchStore.setState({ tool: "circle", snapEnabled: false });
  useSketchStore
    .getState()
    .aim({ x: -19.9, y: 0.1 }, 1, { suppressed: false, axisLock: false });
  expect(mark()).toBe("Face center");

  // Still rebuilding, and a result from before the plane was there.
  rerender(page(null));
  rerender(page([]));
  expect(offered()).toBeCloseTo(-20, 9);

  rerender(page([{ feature_id: "d", status: "error" }]));
  expect(originSnapOf(plane())).toEqual({ label: "Origin", faceCenter: null });
  expect(mark()).not.toBe("Face center");
  // The sheet does not jump under what is drawn on it.
  expect(resolveSpecBasis(plane())).toEqual(placed);

  rerender(page([seated]));
  expect(offered()).toBeCloseTo(-20, 9);
});
