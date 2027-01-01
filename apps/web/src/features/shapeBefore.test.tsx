import { act, renderHook } from "@testing-library/react";
import { BufferGeometry } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GeometryBusyError } from "../api/geometryBusy";
import type { StepShape } from "../api/stepShape";
import {
  forgetShapes,
  type PointedStep,
  SHAPE_REST_MS,
  type ShapeSource,
  SHAPES_KEPT,
  useForgetMovedShapes,
  useShapeBefore,
  useStepShapeStore,
} from "./shapeBefore";

const answer = (over: Partial<StepShape> = {}): StepShape => ({
  tree_version: 1,
  status: "ok",
  before_mesh_id: "before",
  added_mesh_id: null,
  removed_mesh_id: "cut",
  added_mm3: 0,
  removed_mm3: 12,
  faces_mesh_id: null,
  solids: "ready",
  ...over,
});

/** A server whose answers are given by hand; a mesh is named by its id. */
function server() {
  const asked: {
    id: string;
    solids: boolean;
    signal: AbortSignal;
    answer: (shape: StepShape) => Promise<void>;
    fail: (error: Error) => Promise<void>;
  }[] = [];
  const source: ShapeSource = {
    ask: ({ featureId }, solids, signal) =>
      new Promise((resolve, reject) => {
        asked.push({
          id: featureId,
          solids,
          signal,
          answer: (shape) => act(async () => resolve(shape)),
          fail: (error) => act(async () => reject(error)),
        });
      }),
    mesh: vi.fn(async (id: string) => {
      const mesh = new BufferGeometry();
      mesh.name = id;
      return mesh;
    }),
  };
  return { asked, source };
}

const step = (
  featureId: string,
  version = 1,
  links: string | null = null,
): PointedStep => ({
  partId: "part",
  featureId,
  version,
  links,
  cuts: true,
});
const point = (source: ShapeSource, at: PointedStep | null = step("a")) =>
  renderHook(
    ({ at }: { at: PointedStep | null }) => useShapeBefore(at, source),
    { initialProps: { at } },
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () => useStepShapeStore.getState().shown;

describe("useShapeBefore", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    forgetShapes();
    useStepShapeStore.setState({ shown: null });
  });

  it("asks only once the pointer has rested, then draws the shape", async () => {
    const { asked, source } = server();
    point(source);
    await wait(SHAPE_REST_MS - 1);
    expect(asked).toHaveLength(0);
    await wait(1);
    expect(asked).toMatchObject([{ id: "a", solids: false }]);
    expect(shown()).toBeNull();
    await asked[0]!.answer(answer());
    expect(shown()?.before?.name).toBe("before");
    expect(shown()?.removed?.name).toBe("cut");
    expect(shown()?.added).toBeNull();
  });

  it("asks for nothing when the pointer only passes over", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(100);
    rerender({ at: step("b") });
    await wait(100);
    rerender({ at: null });
    await wait(1000);
    expect(asked).toHaveLength(0);
  });

  it("gives the request up on leaving, and drops an answer that comes late", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(SHAPE_REST_MS);
    rerender({ at: step("b") });
    expect(asked[0]!.signal.aborted).toBe(true);
    await asked[0]!.answer(answer());
    expect(shown()).toBeNull();
    await wait(SHAPE_REST_MS);
    await asked[1]!.answer(answer());
    expect(shown()?.featureId).toBe("b");
    rerender({ at: null });
    expect(shown()).toBeNull();
  });

  it("asks again for a changed part, and never draws another version", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(SHAPE_REST_MS);
    await asked[0]!.answer(answer());
    rerender({ at: step("a", 2) });
    expect(shown()).toBeNull();
    await wait(SHAPE_REST_MS);
    await asked[1]!.answer(answer({ tree_version: 1 }));
    expect(shown()).toBeNull();
    expect(source.mesh).toHaveBeenCalledTimes(2);
  });

  it("asks again when a link moved, and when it moves back", async () => {
    const { asked, source } = server();
    const at = (links: string) => ({ at: step("a", 1, links) });
    const { rerender } = renderHook(
      ({ at }: { at: PointedStep }) => {
        useForgetMovedShapes(at.partId, at.links);
        useShapeBefore(at, source);
      },
      { initialProps: at("10") },
    );
    await wait(SHAPE_REST_MS);
    await asked[0]!.answer(answer());
    expect(shown()).not.toBeNull();
    for (const [turn, links] of ["12", "10"].entries()) {
      rerender(at(links));
      expect(shown()).toBeNull();
      await wait(SHAPE_REST_MS);
      expect(asked).toHaveLength(turn + 2);
      await asked[turn + 1]!.answer(answer());
      expect(shown()).not.toBeNull();
    }
  });

  it("draws a shape it has again without asking, and keeps the last ones", async () => {
    const { asked, source } = server();
    const { rerender } = point(source, null);
    const visit = async (id: string) => {
      const before = asked.length;
      rerender({ at: step(id) });
      await wait(SHAPE_REST_MS);
      if (asked.length > before) await asked[before]!.answer(answer());
      expect(shown()?.featureId).toBe(id);
      return asked.length > before;
    };
    expect(await visit("first")).toBe(true);
    expect(await visit("second")).toBe(true);
    expect(await visit("first")).toBe(false);
    for (let at = 0; at < SHAPES_KEPT - 1; at += 1) await visit(`more-${at}`);
    expect(await visit("first")).toBe(false);
    expect(await visit("second")).toBe(true);
  });

  it("shows the faces first where the solids come later", async () => {
    const { asked, source } = server();
    point(source);
    await wait(SHAPE_REST_MS);
    await asked[0]!.answer(
      answer({
        solids: "later",
        removed_mesh_id: null,
        faces_mesh_id: "faces",
      }),
    );
    expect(shown()).toMatchObject({ faces: { name: "faces" }, removed: null });
    expect(asked[1]).toMatchObject({ id: "a", solids: true });
    await asked[1]!.answer(answer());
    expect(shown()).toMatchObject({ faces: null, removed: { name: "cut" } });
  });

  it("leaves the faces where the solids cannot be made", async () => {
    const { asked, source } = server();
    point(source);
    await wait(SHAPE_REST_MS);
    await asked[0]!.answer(
      answer({ solids: "failed", removed_mesh_id: null, faces_mesh_id: "f" }),
    );
    expect(shown()?.faces?.name).toBe("f");
    expect(asked).toHaveLength(1);
  });

  it("asks a busy server once more, when it said, if the pointer is still there", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(SHAPE_REST_MS);
    await asked[0]!.fail(new GeometryBusyError("busy", 2000));
    await wait(1999);
    expect(asked).toHaveLength(1);
    await wait(1);
    expect(asked).toHaveLength(2);
    await asked[1]!.fail(new GeometryBusyError("busy", 2000));
    await wait(60_000);
    expect(asked).toHaveLength(2);
    expect(shown()).toBeNull();

    rerender({ at: step("b") });
    await wait(SHAPE_REST_MS);
    await asked[2]!.fail(new GeometryBusyError("busy", 2000));
    rerender({ at: null });
    await wait(60_000);
    expect(asked).toHaveLength(3);
  });

  it.each(["error", "skipped", "suppressed"] as const)(
    "draws only the earlier part for a step that is %s",
    async (status) => {
      const { asked, source } = server();
      point(source);
      await wait(SHAPE_REST_MS);
      await asked[0]!.answer(answer({ status, removed_mesh_id: null }));
      expect(shown()).toMatchObject({
        before: { name: "before" },
        added: null,
        removed: null,
      });
    },
  );

  it("draws only what the first step added, and nothing where there is nothing", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(SHAPE_REST_MS);
    const first = answer({ before_mesh_id: null, removed_mesh_id: null });
    await asked[0]!.answer({ ...first, added_mesh_id: "all" });
    expect(shown()).toMatchObject({ before: null, added: { name: "all" } });
    rerender({ at: step("b") });
    await wait(SHAPE_REST_MS);
    await asked[1]!.answer(first);
    expect(shown()).toBeNull();
  });

  it("draws nothing for a step that was deleted, or a mesh that is gone", async () => {
    const { asked, source } = server();
    const { rerender } = point(source);
    await wait(SHAPE_REST_MS);
    await asked[0]!.fail(new Error("There is no such feature."));
    expect(shown()).toBeNull();
    vi.mocked(source.mesh).mockRejectedValue(new Error("gone"));
    rerender({ at: step("b") });
    await wait(SHAPE_REST_MS);
    await asked[1]!.answer(answer());
    expect(shown()).toBeNull();
    expect(asked).toHaveLength(2);
  });
});
