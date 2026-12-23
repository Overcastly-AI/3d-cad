/**
 * EVERY STATE OF THE SHADED PREVIEW REACHES THE SCREEN. The canvas draws on
 * demand and a page re-render no longer draws it (`SteadySize`), so each change
 * here has to ask for its own frame. The real demand loop runs against a
 * renderer that writes down what each frame would show.
 */
import {
  createRoot,
  extend,
  type RootState,
  useThree,
} from "@react-three/fiber";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { act, type ReactNode } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { viewport } from "@loft/design/tokens";

import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { useBlendPreview } from "../routes/part/useBlendPreview";
import { PreviewableBody } from "./PreviewableBody";
import { usePartViewStore } from "./partView";
import { useSectionStore } from "./sectionView";
import { SteadySize } from "./SteadySize";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- `extend` takes r3f's Catalogue.
extend(THREE as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a React global with no published type.
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("./glbGeometry", async (original) => ({
  ...(await original<typeof import("./glbGeometry")>()),
  loadGlbGeometry: (
    _glb: ArrayBuffer,
    { onGeometry }: { onGeometry: (geometry: THREE.BufferGeometry) => void },
  ) => {
    const box = new THREE.BoxGeometry(20, 20, 20);
    box.userData["loftFaceStarts"] = Uint32Array.from([
      0, 6, 12, 18, 24, 30, 36,
    ]);
    onGeometry(box);
    return Promise.resolve();
  },
}));
vi.mock("./studioMatcap", async (original) => ({
  ...(await original<object>()),
  studioMatcap: () => new THREE.Texture(),
}));

/** What the last frame drew: each visible body, with its first face's tint. */
let drawn: { body: string; tint: string | null }[];
let frames: number;
let state: RootState;
function Probe() {
  state = useThree();
  return null;
}
let root: ReturnType<typeof createRoot>;
let canvas: HTMLCanvasElement;

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

function look(scene: THREE.Scene): typeof drawn {
  const out: typeof drawn = [];
  scene.traverseVisible((node) => {
    if (!(node instanceof THREE.Mesh) || !node.name.endsWith("body")) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    const color = geometry.getAttribute("color") as
      THREE.BufferAttribute | undefined;
    const first = geometry.getIndex()?.getX(0) ?? 0;
    out.push({
      body: node.name,
      tint:
        color === undefined
          ? null
          : `#${new THREE.Color().fromBufferAttribute(color, first).getHexString()}`,
    });
  });
  return out;
}

const mount = (
  glb: ArrayBuffer | undefined,
  partId: string | undefined = "a",
) =>
  act(async () =>
    root.render(
      <>
        <SteadySize />
        <Probe />
        <PreviewableBody glb={glb} partId={partId} />
      </>,
    ),
  );

beforeEach(async () => {
  drawn = [];
  frames = 0;
  canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  root = createRoot(canvas);
  await act(async () => {
    await root.configure({
      frameloop: "demand",
      size: { width: 800, height: 600, top: 0, left: 0 },
      gl: () =>
        ({
          domElement: canvas,
          render: (scene: THREE.Scene) => {
            frames += 1;
            drawn = look(scene);
          },
          setSize: () => {},
          setPixelRatio: () => {},
          xr: { enabled: false, addEventListener: () => {} },
          shadowMap: {},
        }) as unknown as THREE.WebGLRenderer,
    });
  });
  await mount(new ArrayBuffer(1));
  await settle();
});

afterEach(async () => {
  await act(async () => {
    useBlendPreviewStore.setState({
      shown: null,
      updating: false,
      landing: null,
    });
    root.unmount();
  });
  canvas.remove();
});

const show = async (corner: "concave" | "convex") => {
  await act(async () =>
    useBlendPreviewStore.getState().show({
      partId: "a",
      glb: new ArrayBuffer(2),
      faces: new Map([[0, corner]]),
    }),
  );
  await settle();
};

it("draws a preview that arrives, its new tint, and the body when it clears", async () => {
  expect(drawn).toEqual([{ body: "model-body", tint: null }]);

  await show("concave");
  const { concave, convex } = viewport.blendPreview;
  expect(drawn).toEqual([
    { body: "blend-preview-body", tint: concave.toLowerCase() },
  ]);
  await show("convex");
  expect(drawn).toEqual([
    { body: "blend-preview-body", tint: convex.toLowerCase() },
  ]);

  await act(async () => useBlendPreviewStore.getState().clear());
  await settle();
  expect(drawn).toEqual([{ body: "model-body", tint: null }]);

  // And at rest nothing keeps drawing.
  const settled = frames;
  await settle();
  expect(frames).toBe(settled);
});

it("holds a saved preview while the part has no mesh, then shows the rebuilt one", async () => {
  await show("convex");
  const preview = drawn;
  await act(async () => {
    useBlendPreviewStore.getState().land("a");
    useBlendPreviewStore.getState().clear(); // the dialog closed
  });
  await mount(undefined); // the new version is evaluating
  await settle();
  expect(drawn).toEqual(preview);

  await act(async () => useBlendPreviewStore.getState().rebuilt());
  await mount(new ArrayBuffer(3));
  await settle();
  expect(drawn).toEqual([{ body: "model-body", tint: null }]);
  expect(useBlendPreviewStore.getState().shown).toBeNull();
});

it("draws no unsaved preview over a part that has no mesh", async () => {
  await show("convex");
  await mount(undefined);
  await settle();
  expect(drawn).toEqual([]);
});

/** A fillet of part `a` was just saved, and its rebuild has not landed. */
const holdOnPart = async () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>
      {children}
    </QueryClientProvider>
  );
  const page = renderHook(
    ({ id, tree, evaluated }: Shown) =>
      useBlendPreview(id, tree, null, evaluated),
    { initialProps: { id: "a", tree: 1, evaluated: 1 } as Shown, wrapper },
  );
  await show("convex");
  act(() => useBlendPreviewStore.getState().land("a"));
  page.rerender({ id: "a", tree: 2, evaluated: undefined });
  await mount(undefined);
  await settle();
  expect(drawn).toEqual([
    { body: "blend-preview-body", tint: expect.any(String) as string },
  ]);
  return page;
};
interface Shown {
  id: string;
  tree: number | undefined;
  evaluated: number | undefined;
}

it("ends the hold when the part page goes, and an assembly draws none of it", async () => {
  const page = await holdOnPart();
  page.unmount();
  expect(useBlendPreviewStore.getState().landing).toBeNull();
  await act(async () =>
    root.render(
      <>
        <SteadySize />
        <PreviewableBody glb={undefined} partId={undefined} />
      </>,
    ),
  );
  await settle();
  expect(drawn).toEqual([]);
});

it("ends the hold on a switch to another part, empty or not", async () => {
  for (const glb of [undefined, new ArrayBuffer(4)]) {
    const page = await holdOnPart();
    page.rerender({ id: "b", tree: undefined, evaluated: undefined });
    expect(useBlendPreviewStore.getState().landing).toBeNull();
    await mount(glb, "b");
    await settle();
    expect(drawn).toEqual(
      glb === undefined ? [] : [{ body: "model-body", tint: null }],
    );
    page.unmount();
  }
});

it("refuses a held preview of another document, whatever the store says", async () => {
  await show("convex");
  act(() => useBlendPreviewStore.getState().land("a"));
  await mount(undefined, "b");
  await settle();
  expect(drawn).toEqual([]);
});

it("a section clips and caps the preview, and picks stay the part's", async () => {
  const cutAt = async (x: number) => {
    await act(async () =>
      useSectionStore.setState({
        active: true,
        resolved: { point: [x, 0, 0], normal: [1, 0, 0] },
      }),
    );
    await settle();
  };
  const before = state.events.compute;
  try {
    await cutAt(2);
    await show("convex");
    const part = usePartViewStore.getState().pickGeometry;
    expect(part).not.toBeNull();
    const cut = () => {
      const planes: number[] = [];
      let caps = 0;
      state.scene.traverseVisible((node) => {
        if (node.name === "section-cap") caps += 1;
        if (!(node instanceof THREE.Mesh)) return;
        if (node.name !== "blend-preview-body") return;
        for (const plane of (node.material as THREE.Material).clippingPlanes ??
          [])
          planes.push(plane.constant);
      });
      return { planes, caps };
    };
    expect(drawn.map(({ body }) => body)).toEqual(["blend-preview-body"]);
    expect(cut()).toEqual({ planes: [2], caps: 1 });

    // The plane moves under an open preview: both follow, and a pick ray is
    // narrowed by where the plane IS, once.
    await cutAt(6);
    expect(cut()).toEqual({ planes: [6], caps: 1 });
    state.camera.position.set(100, 0, 0);
    state.camera.lookAt(0, 0, 0);
    state.camera.updateMatrixWorld();
    state.events.compute?.(
      { offsetX: 400, offsetY: 300 } as unknown as Parameters<
        NonNullable<typeof state.events.compute>
      >[0],
      state,
    );
    expect(state.raycaster.near).toBeCloseTo(94, 3);

    // The preview takes no part in what picks read.
    await act(async () => useBlendPreviewStore.getState().clear());
    await settle();
    expect(usePartViewStore.getState().pickGeometry).toBe(part);
    expect(drawn.map(({ body }) => body)).toEqual(["model-body"]);
  } finally {
    await act(async () =>
      useSectionStore.setState({ active: false, resolved: null }),
    );
  }
  expect(state.events.compute).toBe(before);
});
