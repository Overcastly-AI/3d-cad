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
import { modelDrawn, useModelState } from "./modelState";
import { currentView, type PictureView, viewSettled } from "./pictureSource";
import { PictureError, type TracedScene, traceScene } from "./tracedScene";
import { viewMark } from "./viewMark";

export type PicturePhase =
  "preparing" | "rendering" | "stopped" | "done" | "failed";

/** What a part's look is asked with; a picture waits for the answers. */
const LOOKS = new Set(["appearance", "appearance-faces", "part-looks"]);
const LOOKS_WAIT_MS = 20_000;
/** A rebuild that takes longer is said to, and can be waited for again. */
const MODEL_WAIT_MS = 120_000;
/** How often the model on screen is compared with the one in the picture. */
const WATCH_MS = 500;
/** How often the canvas shows what is new. */
const SHOW_MS = 250;

const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));

export const NOT_REBUILT =
  "The model could not be rebuilt, so there is no picture of it. Try again, or close this and look at what went wrong.";
export const STILL_REBUILDING =
  "The model is still rebuilding. Try again when it has finished.";

/** Only the tracer knows that the card is at fault; anything else is ours. */
function explain(failure: unknown): string {
  if (failure instanceof PictureError) return failure.message;
  console.error(failure);
  return "The picture could not be made. Your model is not affected. Try again.";
}

export type PictureStep = "model" | "surfaces" | "card";

export interface Picture {
  phase: PicturePhase;
  /** What is being waited for while it is preparing: the model's rebuild, its
   * surfaces, or the graphics card, which is still getting its program. */
  step: PictureStep;
  /** The model on screen is no longer the one in the picture. */
  outdated: boolean;
  /** Whole looks at every pixel, and how many there will be. */
  samples: number;
  wanted: number;
  /** Seconds spent on them. */
  seconds: number;
  error: string | null;
  stop: () => void;
  goOn: () => void;
  /** Make it of the model as it is now. */
  again: () => void;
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
  const [step, setStep] = useState<PictureStep>("surfaces");
  const [outdated, setOutdated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** Asked to try again after a rebuild that failed. */
  const rebuild = useRef(false);
  const [progress, setProgress] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const spent = useRef(0);
  const latest = useRef(background);
  /** This picture has its first whole pass. Not state: the watch below must not
   * take the last picture's for this one's when it starts over. */
  const begun = useRef(false);
  /** The view is the one on screen when the picture was asked for, and is used
   * again for another size while the model is still the same. */
  const taken = useRef<{
    view: PictureView;
    mark: string;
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
    begun.current = false;
    spent.current = 0;
    setTracer(null);
    setError(null);
    setStopped(false);
    setStep("surfaces");
    setOutdated(false);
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
    /** The model on screen is the one asked for, and it is drawn. */
    const current = async () => {
      const retry = rebuild.current;
      rebuild.current = false;
      const answer = await modelDrawn(signal, MODEL_WAIT_MS, {
        retry,
        onWait: () => setStep("model"),
        dressed: () => {
          if (!signal.aborted) setStep("surfaces");
          return dressed();
        },
      });
      if (answer === "late") throw new PictureError(STILL_REBUILDING);
      if (answer === "failed") {
        rebuild.current = true;
        throw new PictureError(NOT_REBUILT);
      }
    };
    const make = async () => {
      // First, so that nothing comes between the model that is drawn and its
      // picture.
      await viewSettled(signal);
      if (signal.aborted) return;
      await current();
      if (signal.aborted) return;
      const now = currentView();
      if (now !== null && taken.current?.mark !== viewMark(now.scene)) {
        taken.current = null;
      }
      if (taken.current === null) {
        const view = now;
        if (signal.aborted) return;
        if (view === null) throw new Error("no viewport to render");
        const held = { ...view, camera: view.camera.clone() };
        held.camera.matrixWorld.copy(view.camera.matrixWorld);
        const mark = viewMark(view.scene);
        const scene = await traceScene(view.scene, signal);
        if (scene === null) return;
        const tree = await buildTree(scene, signal);
        if (tree === null || signal.aborted) return;
        taken.current = { view: held, mark, scene, tree };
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
      setStep("card");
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
  }, [size, queries, host, attempt]);

  const again = useCallback(() => setAttempt((count) => count + 1), []);

  // The page behind stays in use: an edit, an undo or another window can change
  // the model while its picture is made or looked at.
  // Before its first whole pass there is no picture to keep: it starts afresh.
  useEffect(() => {
    if (outdated || error !== null) return;
    let differs = 0;
    const timer = setInterval(() => {
      const view = currentView();
      const held = taken.current;
      if (
        held === null ||
        view === null ||
        useModelState.getState().progress === "rebuilding"
      ) {
        differs = 0;
        return;
      }
      differs = viewMark(view.scene) === held.mark ? 0 : differs + 1;
      // Twice: a new mesh gets its colors a moment after it is drawn.
      if (differs < 2) return;
      taken.current = null;
      if (begun.current) setOutdated(true);
      else again();
    }, WATCH_MS);
    return () => clearInterval(timer);
  }, [outdated, error, size, attempt, again]);

  const running = tracer !== null && !stopped && !outdated && error === null;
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
          begun.current = tracer.progress >= 1;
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
            : stopped || outdated
              ? "stopped"
              : "rendering",
    step,
    outdated,
    samples: progress,
    wanted,
    seconds,
    error,
    stop: useCallback(() => setStopped(true), []),
    goOn: useCallback(() => setStopped(false), []),
    again,
    png,
  };
}
