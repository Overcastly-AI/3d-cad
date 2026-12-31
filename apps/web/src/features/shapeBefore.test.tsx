import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type AskShapeBefore,
  FACES_FIRST_ABOVE,
  SHAPE_REST_MS,
  type ShapeBefore,
  useShapeBefore,
} from "./shapeBefore";

const SHAPE: ShapeBefore = {
  beforeMeshId: "before",
  addedMeshId: null,
  cutMeshId: "cut",
};

/** A server whose answers are given by hand. */
function server() {
  const asked: {
    id: string;
    signal: AbortSignal;
    answer: (shape: ShapeBefore) => void;
    fail: () => void;
  }[] = [];
  const ask: AskShapeBefore = (id, signal) =>
    new Promise((answer, reject) => {
      asked.push({ id, signal, answer, fail: () => reject(new Error("no")) });
    });
  return { asked, ask };
}

function rest(ask: AskShapeBefore | null, steps = 10) {
  return renderHook(
    ({ id, version }: { id: string | null; version: number }) =>
      useShapeBefore(id, { steps, version }, ask),
    {
      initialProps: { id: "a", version: 1 } as {
        id: string | null;
        version: number;
      },
    },
  );
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useShapeBefore", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("returns nothing while the server has no such request", async () => {
    const { result } = renderHook(() =>
      useShapeBefore("a", { steps: 500, version: 1 }),
    );
    await wait(5000);
    expect(result.current).toBeNull();
  });

  it("asks only once the pointer has rested, then gives the shape", async () => {
    const { asked, ask } = server();
    const { result } = rest(ask);
    await wait(SHAPE_REST_MS - 1);
    expect(asked).toHaveLength(0);
    await wait(1);
    expect(asked.map(({ id }) => id)).toEqual(["a"]);
    expect(result.current).toBeNull();
    await act(async () => asked[0]!.answer(SHAPE));
    expect(result.current).toMatchObject({ kind: "shape", shape: SHAPE });
  });

  it("asks for nothing when the pointer only passes over", async () => {
    const { asked, ask } = server();
    const { rerender } = rest(ask);
    await wait(100);
    rerender({ id: "b", version: 1 });
    await wait(100);
    rerender({ id: null, version: 1 });
    await wait(1000);
    expect(asked).toHaveLength(0);
  });

  it("stops the request on leaving, and drops an answer that comes late", async () => {
    const { asked, ask } = server();
    const { result, rerender } = rest(ask);
    await wait(SHAPE_REST_MS);
    rerender({ id: "b", version: 1 });
    expect(asked[0]!.signal.aborted).toBe(true);
    await act(async () => asked[0]!.answer(SHAPE));
    expect(result.current).toBeNull();
    await wait(SHAPE_REST_MS);
    await act(async () => asked[1]!.answer(SHAPE));
    expect(result.current).toMatchObject({ kind: "shape", featureId: "b" });
    rerender({ id: null, version: 1 });
    expect(result.current).toBeNull();
  });

  it("asks again when the part changes under the pointer", async () => {
    const { asked, ask } = server();
    const { result, rerender } = rest(ask);
    await wait(SHAPE_REST_MS);
    await act(async () => asked[0]!.answer(SHAPE));
    rerender({ id: "a", version: 2 });
    expect(result.current).toBeNull();
    await wait(SHAPE_REST_MS);
    expect(asked).toHaveLength(2);
  });

  it("tints the step's faces first on a part above 100 steps only", async () => {
    const { asked, ask } = server();
    const short = rest(ask, FACES_FIRST_ABOVE);
    await wait(SHAPE_REST_MS);
    expect(short.result.current).toBeNull();
    const long = rest(ask, FACES_FIRST_ABOVE + 1);
    expect(long.result.current).toBeNull();
    await wait(SHAPE_REST_MS);
    expect(long.result.current).toMatchObject({
      kind: "faces",
      featureId: "a",
    });
    await act(async () => asked[1]!.answer(SHAPE));
    expect(long.result.current).toMatchObject({ kind: "shape" });
  });

  it("shows nothing when the shape cannot be made", async () => {
    const { asked, ask } = server();
    const { result } = rest(ask, FACES_FIRST_ABOVE + 1);
    await wait(SHAPE_REST_MS);
    await act(async () => asked[0]!.fail());
    expect(result.current).toBeNull();
  });
});
