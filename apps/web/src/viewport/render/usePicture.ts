/** Making one picture: the view as it was when asked, worked out until it is as
 * good as wanted, stopped, or failed. */
import { useQueryClient } from "@tanstack/react-query";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { useGraphics } from "../looks/displayStyle";
import { loadLookTextures } from "../looks/lookTextures";
import { buildTree, LOST, PathTracer } from "./pathTracer";
import {
  type PictureBackground,
  pictureCamera,
  type PictureQuality,
  type PictureSize,
  pixelsOf,
  SAMPLES,
} from "./picture";
import { currentView, type PictureView } from "./pictureSource";
import { PictureError, type TracedScene, traceScene } from "./tracedScene";

export type PicturePhase =
  "preparing" | "rendering" | "stopped" | "done" | "failed";

/** What a part's look is asked with; a picture waits for the answers. */
const LOOKS = new Set(["appearance", "appearance-faces", "part-looks"]);
const LOOKS_WAIT_MS = 20_000;
/** How often the canvas shows what is new. */
const SHOW_MS = 250;

const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));

/** Only the tracer knows that the card is at fault; anything else is ours. */
function explain(failure: unknown): string {
  if (failure instanceof PictureError) return failure.message;
  console.error(failure);
  return "The picture could not be made. Your model is not affected. Close this and try again.";
}

export interface Picture {
  phase: PicturePhase;
  /** The model is ready; the graphics card is still getting its program. */
  warming: boolean;
  /** Whole looks at every pixel, and how many there will be. */
  samples: number;
  wanted: number;
  /** Seconds spent on them. */
  seconds: number;
  error: string | null;
  stop: () => void;
  goOn: () => void;
  png: () => Promise<Blob>;
}

export function usePicture(
  host: RefObject<HTMLElement | null>,
  {
    size,
    quality,
    background,
  }: {
    size: PictureSize;
    quality: PictureQuality;
    background: PictureBackground;
  },
): Picture {
  const queries = useQueryClient();
  const [tracer, setTracer] = useState<PathTracer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [warming, setWarming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const spent = useRef(0);
  const latest = useRef(background);
  /** The view is the one on screen when the picture was asked for. */
  const taken = useRef<{
    view: PictureView;
    scene: TracedScene;
    tree: NonNullable<Awaited<ReturnType<typeof buildTree>>>;
  } | null>(null);
  const wanted = SAMPLES[quality];

  useEffect(() => {
    useGraphics.setState({ picture: true });
    return () => useGraphics.setState({ picture: false });
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    let own: PathTracer | null = null;
    spent.current = 0;
    setTracer(null);
    setError(null);
    setStopped(false);
    setWarming(false);
    setProgress(0);
    setSeconds(0);
    const fail = (failure: unknown) => {
      own?.dispose();
      own?.canvas.remove();
      if (signal.aborted) return;
      setTracer(null);
      setError(explain(failure));
    };
    /** The bodies' looks are here, and drawn. */
    const dressed = async () => {
      const until = performance.now() + LOOKS_WAIT_MS;
      for (let quiet = 0; quiet < 3 && performance.now() < until;) {
        await pause(60);
        if (signal.aborted) return;
        const asking = queries.isFetching({
          predicate: ({ queryKey }) => LOOKS.has(String(queryKey[0])),
        });
        quiet = asking === 0 ? quiet + 1 : 0;
      }
      await loadLookTextures([]);
    };
    const make = async () => {
      if (taken.current === null) {
        await dressed();
        const view = currentView();
        if (signal.aborted) return;
        if (view === null) throw new Error("no viewport to render");
        const held = { ...view, camera: view.camera.clone() };
        held.camera.matrixWorld.copy(view.camera.matrixWorld);
        const scene = await traceScene(view.scene, signal);
        if (scene === null) return;
        const tree = await buildTree(scene, signal);
        if (tree === null || signal.aborted) return;
        taken.current = { view: held, scene, tree };
      }
      const { view, scene, tree } = taken.current;
      const pixels = pixelsOf(size, view.pixels);
      own = new PathTracer(
        pixels,
        pictureCamera(view.camera, pixels),
        scene,
        tree,
        () => fail(new PictureError(LOST)),
      );
      setWarming(true);
      await own.ready(signal);
      if (signal.aborted) return;
      host.current?.replaceChildren(own.canvas);
      setTracer(own);
    };
    void make().catch(fail);
    return () => {
      abort.abort();
      own?.dispose();
      own?.canvas.remove();
    };
  }, [size, queries, host]);

  const running = tracer !== null && !stopped && error === null;
  useEffect(() => {
    if (tracer === null || !running) return;
    const abort = new AbortController();
    const run = async () => {
      let shown = 0;
      while (!abort.signal.aborted && tracer.samples < wanted) {
        const start = performance.now();
        await tracer.step(abort.signal);
        const now = performance.now();
        spent.current += now - start;
        if (abort.signal.aborted) return;
        if (now - shown > SHOW_MS || tracer.samples >= wanted) {
          shown = now;
          tracer.show(latest.current);
          setProgress(tracer.progress);
          setSeconds(spent.current / 1000);
        }
      }
      setProgress(tracer.progress);
    };
    void run().catch((failure: unknown) => {
      if (abort.signal.aborted) return;
      setError(explain(failure));
    });
    return () => abort.abort();
  }, [tracer, running, wanted]);

  useEffect(() => {
    latest.current = background;
    tracer?.show(background);
  }, [tracer, background]);

  const png = useCallback(async () => {
    if (tracer === null) throw new PictureError(LOST);
    return tracer.png(latest.current);
  }, [tracer]);
  return {
    phase:
      error !== null
        ? "failed"
        : tracer === null
          ? "preparing"
          : progress >= wanted
            ? "done"
            : stopped
              ? "stopped"
              : "rendering",
    warming: warming && tracer === null && error === null,
    samples: progress,
    wanted,
    seconds,
    error,
    stop: useCallback(() => setStopped(true), []),
    goOn: useCallback(() => setStopped(false), []),
    png,
  };
}
