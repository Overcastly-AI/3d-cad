/**
 * THE DISPLAY STYLE: `realistic` draws a body as what it is made of, `shaded` is
 * the plain studio gray with colors laid on, as SolidWorks has RealView on and
 * off. The choice is the user's and is kept in their preferences; until they
 * make one (`auto`) the graphics card decides: realistic, but shaded where
 * frames are drawn by the processor or come too slowly.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { create } from "zustand";
import type { WebGLRenderer } from "three";

import {
  type DisplayStylePreference,
  usePreferencesStore,
} from "../../settings/preferences";
import { useLookTextures } from "./lookTextures";

export type DisplayStyle = "realistic" | "shaded";

/** Why `auto` is not realistic here, or null when it is (or not known yet). */
export type StyleLimit = "software" | "slow" | null;

const SOFTWARE =
  /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i;

/** Whether *renderer* draws on the processor, with no graphics card at work. */
export function drawsInSoftware(rendererName: string): boolean {
  return SOFTWARE.test(rendererName);
}

function rendererName(gl: WebGLRenderer): string {
  const context = gl.getContext();
  const info = context.getExtension("WEBGL_debug_renderer_info");
  const name: unknown = context.getParameter(
    info === null ? context.RENDERER : info.UNMASKED_RENDERER_WEBGL,
  );
  return typeof name === "string" ? name : "";
}

interface GraphicsState {
  /** Null until a canvas has said what draws it. */
  known: boolean;
  limit: StyleLimit;
}
export const useGraphics = create<GraphicsState>(() => ({
  known: false,
  limit: null,
}));

/** The style in effect. Shaded until the graphics card is known, so a weak one
 * is never asked for a realistic frame first. */
export function styleInEffect(
  preference: DisplayStylePreference,
  graphics: GraphicsState,
): DisplayStyle {
  if (preference !== "auto") return preference;
  return graphics.known && graphics.limit === null ? "realistic" : "shaded";
}

export function useDisplayStyle(): DisplayStyle {
  const preference = usePreferencesStore((state) => state.displayStyle);
  const graphics = useGraphics();
  return styleInEffect(preference, graphics);
}

/** Below this many frames a second, over a whole second of motion, orbiting is
 * no longer smooth. */
const SLOW_MS = 1000 / 18;
const SAMPLES = 24;
/** A longer gap than this is a pause between frames asked for, not a frame. */
const PAUSE_MS = 400;

/** Middle frame time of *gaps* when it is too slow to orbit by. */
export function tooSlow(gaps: readonly number[]): boolean {
  if (gaps.length < SAMPLES) return false;
  const sorted = [...gaps].sort((a, b) => a - b);
  return (sorted[sorted.length >> 1] ?? 0) > SLOW_MS;
}

/**
 * In the canvas: says what draws it, watches the frames of a moving view, and
 * asks for a frame when the style or a texture changes.
 */
export function DisplayStyleWatch() {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const style = useDisplayStyle();
  const layers = useLookTextures((state) => state.layers);
  const auto = usePreferencesStore((state) => state.displayStyle === "auto");
  useEffect(() => {
    if (useGraphics.getState().known) return;
    useGraphics.setState({
      known: true,
      limit: drawsInSoftware(rendererName(gl)) ? "software" : null,
    });
  }, [gl]);
  useEffect(() => invalidate(), [style, layers, invalidate]);
  // For tests and bug reports: what this viewport is drawn in.
  useEffect(() => {
    gl.domElement
      .closest("[data-testid=viewport]")
      ?.setAttribute("data-display-style", style);
  }, [gl, style]);

  const watching = auto && style === "realistic";
  useFrame(({ gl: renderer }) => {
    if (!watching) return;
    const now = performance.now();
    const gaps = frames.get(renderer) ?? { last: now, gaps: [] };
    frames.set(renderer, gaps);
    const gap = now - gaps.last;
    gaps.last = now;
    if (gap <= 0) return;
    if (gap > PAUSE_MS) {
      gaps.gaps.length = 0;
      return;
    }
    gaps.gaps.push(gap);
    if (gaps.gaps.length > SAMPLES) gaps.gaps.shift();
    if (tooSlow(gaps.gaps)) useGraphics.setState({ limit: "slow" });
  });
  return null;
}
const frames = new WeakMap<WebGLRenderer, { last: number; gaps: number[] }>();
