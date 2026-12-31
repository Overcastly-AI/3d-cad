/**
 * THE DISPLAY STYLE: `realistic` draws a body as what it is made of, `shaded` is
 * the plain studio gray with colors laid on, as SolidWorks has RealView on and
 * off. The choice is the user's and is kept in their preferences; until they
 * make one (`auto`) the graphics card decides: realistic, but shaded where
 * frames are drawn by the processor or come too slowly.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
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
  /** A picture is being made, which is always of the realistic materials. */
  picture: boolean;
}
export const useGraphics = create<GraphicsState>(() => ({
  known: false,
  limit: null,
  picture: false,
}));

/** The style in effect. Shaded until the graphics card is known, so a weak one
 * is never asked for a realistic frame first. */
export function styleInEffect(
  preference: DisplayStylePreference,
  graphics: Pick<GraphicsState, "known" | "limit"> & { picture?: boolean },
): DisplayStyle {
  if (graphics.picture === true) return "realistic";
  if (preference !== "auto") return preference;
  return graphics.known && graphics.limit === null ? "realistic" : "shaded";
}

export function useDisplayStyle(): DisplayStyle {
  const preference = usePreferencesStore((state) => state.display_style);
  const graphics = useGraphics();
  return styleInEffect(preference, graphics);
}

/** Below this many frames a second orbiting is no longer smooth. */
const SLOW_MS = 1000 / 18;
const SAMPLES = 24;
/** Fewer frames say it too, once they have taken this long between them. */
const FEW = 6;
const LONG_MS = 3000;

/** Whether the middle one of *costs*, the ms each frame took, is too slow to
 * orbit by. */
export function tooSlow(costs: readonly number[]): boolean {
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  if (costs.length < SAMPLES && (costs.length < FEW || total < LONG_MS)) {
    return false;
  }
  const sorted = [...costs].sort((a, b) => a - b);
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
  const auto = usePreferencesStore((state) => state.display_style === "auto");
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

  const picture = useGraphics((state) => state.picture);
  const watching = auto && style === "realistic" && !picture;
  const costs = useRef<number[]>([]);
  const timing = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timing.current !== null) cancelAnimationFrame(timing.current);
      timing.current = null;
    },
    [],
  );
  // What a frame costs is how long until the browser can take the next one. The
  // time until the next is ASKED for says nothing: a view at rest asks for none,
  // and a pointer crossing faces for a few a second.
  useFrame(() => {
    if (!watching || timing.current !== null) return;
    const start = performance.now();
    timing.current = requestAnimationFrame(() => {
      timing.current = null;
      // A hidden page is given no frames at all.
      if (document.hidden) return;
      const taken = costs.current;
      taken.push(performance.now() - start);
      if (taken.length > SAMPLES) taken.shift();
      if (tooSlow(taken)) useGraphics.setState({ limit: "slow" });
    });
  });
  return null;
}
