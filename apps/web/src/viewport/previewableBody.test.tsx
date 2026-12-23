/**
 * EVERY STATE OF THE SHADED PREVIEW REACHES THE SCREEN. The canvas draws on
 * demand and a page re-render no longer draws it (`SteadySize`), so each change
 * here has to ask for its own frame. The real demand loop runs against a
 * renderer that writes down what each frame would show.
 */
import { createRoot, extend } from "@react-three/fiber";
import { act } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { viewport } from "@loft/design/tokens";

import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { PreviewableBody } from "./PreviewableBody";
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

const mount = (glb: ArrayBuffer | undefined) =>
  act(async () =>
    root.render(
      <>
        <SteadySize />
        <PreviewableBody glb={glb} />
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
    useBlendPreviewStore
      .getState()
      .show({ glb: new ArrayBuffer(2), faces: new Map([[0, corner]]) }),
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
    useBlendPreviewStore.getState().land();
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
