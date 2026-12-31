/**
 * NOBODY ASKED, SO NOTHING IS DRAWN. Two callers used to render a settled
 * scene: the edge-mark seat pass (a frame per slice of its hit-tests) and r3f
 * itself (a `setSize` on every page re-render). Both are counted here through
 * the real demand loop, against a renderer that only counts.
 */
import {
  createRoot,
  extend,
  useThree,
  type RootState,
} from "@react-three/fiber";
import { createRoot as createDomRoot } from "react-dom/client";
import { act, useLayoutEffect, useState } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DrawOnRemoval } from "./DrawOnRemoval";
import { SteadySize } from "./SteadySize";
import {
  SEAT_REST_MS,
  useEdgeMarkAnchors,
  type EdgeMarkInput,
} from "./useEdgeMarkAnchors";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as in pickMarkLayer.test.tsx: `extend` takes r3f's Catalogue.
extend(THREE as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a React global with no published type.
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const SIZE = { width: 1280, height: 800, top: 0, left: 0 };
let renders = 0;
let state: RootState;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

function Probe() {
  state = useThree();
  return null;
}

/** What `<Canvas>` passes: the whole measured rect, not the four stored keys. */
const configure = () =>
  root.configure({
    frameloop: "demand",
    size: { ...SIZE, x: 0, y: 0, right: 1280, bottom: 800 } as typeof SIZE,
    gl: () =>
      ({
        domElement: host.firstChild,
        render: (_scene: THREE.Scene, camera: THREE.Camera) => {
          camera.updateMatrixWorld();
          renders += 1;
        },
        setSize: () => {},
        setPixelRatio: () => {},
        xr: { enabled: false, addEventListener: () => {} },
        shadowMap: {},
      }) as unknown as THREE.WebGLRenderer,
    camera: { position: [0, 0, 100], fov: 40 },
    onPointerMissed: () => {},
  });

beforeEach(async () => {
  renders = 0;
  host = document.createElement("div");
  host.dataset["testid"] = "viewport";
  host.appendChild(document.createElement("canvas"));
  document.body.appendChild(host);
  root = createRoot(host.firstChild as HTMLCanvasElement);
  await act(async () => {
    await configure();
  });
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
});

describe("DrawOnRemoval", () => {
  it("draws once for what leaves, however deep, and not for a page render", async () => {
    let hide = (): void => {};
    function Nested() {
      const [shown, setShown] = useState(true);
      hide = () => setShown(false);
      return <group>{shown && <mesh />}</group>;
    }
    const page = async (preview: boolean) => {
      await act(async () => {
        root.render(
          <>
            <group>
              {preview && <mesh />}
              <Nested />
            </group>
            <DrawOnRemoval />
          </>,
        );
      });
      await wait(60);
      return renders;
    };
    await page(false);
    // Added after the watch began, so its own parent is watched too.
    const shown = await page(true);
    expect(await page(true)).toBe(shown);
    const cancelled = await page(false);
    expect(cancelled).toBe(shown + 1);
    await act(async () => hide());
    await wait(60);
    expect(renders).toBe(cancelled + 1);
  });
});

describe("SteadySize", () => {
  const rerender = async () => {
    await act(async () => {
      await configure();
    });
    await wait(60);
  };

  it("a page re-render at the same size draws nothing; a resize still lands", async () => {
    await act(async () => {
      root.render(
        <>
          <SteadySize />
          <Probe />
        </>,
      );
    });
    await wait(60);
    const settled = renders;
    expect(settled).toBeGreaterThan(0);
    await rerender();
    expect(renders).toBe(settled);
    await act(async () => state.setSize(900, 700));
    await wait(60);
    expect(renders).toBeGreaterThan(settled);
    expect(state.size.width).toBe(900);
  });

  it("the canvas commits its pending state right behind the page, before other work", async () => {
    // A gauge's live value lives in the canvas root at pointer-move priority;
    // the page re-renders around it. See "What the redundant set was also doing".
    let setLive: (value: number) => void = () => {};
    let shown = 0;
    function Grip() {
      const [live, set] = useState(0);
      setLive = set;
      useLayoutEffect(() => {
        shown = live;
      }, [live]);
      return null;
    }
    await act(async () => {
      root.render(
        <>
          <SteadySize />
          <Probe />
          <Grip />
        </>,
      );
    });
    await wait(60);
    const settled = renders;
    // Outside `act`, which would flush every root and hide the difference.
    const flags = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    flags.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // Queued FIRST, at normal priority, in the page's own React scheduler:
      // it runs before the canvas's update unless that has been made urgent.
      let shownThen: number | null = null;
      const other = createDomRoot(document.createElement("div"));
      function Other() {
        useLayoutEffect(() => {
          shownThen = shown;
        }, []);
        return null;
      }
      other.render(<Other />);
      await Promise.resolve();
      setLive(5);
      void configure();
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(shownThen).toBe(5);
      other.unmount();
    } finally {
      flags.IS_REACT_ACT_ENVIRONMENT = true;
    }
    await wait(60);
    expect(renders).toBe(settled);
  });

  it("without it the same re-render draws (r3f still needs the guard)", async () => {
    await act(async () => {
      root.render(<Probe />);
    });
    await wait(60);
    const settled = renders;
    await rerender();
    expect(renders).toBeGreaterThan(settled);
  });
});

describe("the edge-mark seat pass", () => {
  const edges: EdgeMarkInput[] = Array.from({ length: 12 }, (_, index) => ({
    index,
    polyline: [
      { x: -20, y: 0, z: 5 * index - 30 },
      { x: 20, y: 0, z: 5 * index - 30 },
    ],
  }));
  let asked = 0;
  /** Nothing answers at the mid-span, so every mark walks its whole edge. */
  let answers = (x: number) => Math.abs(x) > 1;
  const oracle = (point: readonly [number, number, number]) => {
    asked += 1;
    return answers(point[0]);
  };
  let seats: ReturnType<typeof useEdgeMarkAnchors> = [];
  function Seats() {
    seats = useEdgeMarkAnchors(edges, oracle);
    return null;
  }
  const settled = async () => {
    // Past the rest, so a `settled` from before the move cannot answer.
    await wait(SEAT_REST_MS);
    for (let i = 0; i < 100; i += 1) {
      if (host.dataset["edgeMarkSeats"] === "settled") return;
      await wait(20);
    }
  };
  const mount = async () => {
    asked = 0;
    answers = (x) => Math.abs(x) > 1;
    await act(async () => {
      root.render(
        <>
          <Probe />
          <Seats />
        </>,
      );
    });
    await settled();
  };
  /** One frame of a camera on the move. */
  const step = async () => {
    state.camera.position.x += 2;
    await act(async () => {
      state.invalidate();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
  };

  it("seats every mark at rest and says so", async () => {
    await mount();
    expect(asked).toBeGreaterThanOrEqual(edges.length);
    expect(seats.every((seat) => !seat.buried && seat.position[0] !== 0)).toBe(
      true,
    );
    expect(host.dataset["edgeMarkSeats"]).toBe("settled");
  });

  it("a moving camera asks no hit-test, and coming to rest draws no frame", async () => {
    await mount();
    // A busy machine can hold two frames further apart than the rest itself,
    // and then the camera HAS stopped. Only such a run may be moved again.
    let stalled = true;
    for (let run = 0; run < 20 && stalled; run += 1) {
      asked = 0;
      let slowest = 0;
      let last = performance.now();
      for (let i = 0; i < 10; i += 1) {
        await step();
        const now = performance.now();
        slowest = Math.max(slowest, now - last);
        last = now;
      }
      stalled = asked > 0 && slowest >= SEAT_REST_MS / 2;
    }
    expect(asked).toBe(0);
    expect(host.dataset["edgeMarkSeats"]).toBe("pending");
    const stopped = renders;
    await settled();
    await wait(60);
    expect(asked).toBeGreaterThanOrEqual(edges.length);
    expect(host.dataset["edgeMarkSeats"]).toBe("settled");
    expect(renders - stopped).toBeLessThanOrEqual(1);
  });

  it("reads the oracle as it is after the move, not before it", async () => {
    await mount();
    answers = () => false;
    await step();
    await settled();
    expect(seats.every((seat) => seat.buried)).toBe(true);
  });
});
