/** Whether the model on screen is the one the user has asked for. The page that
 * holds the document says so; a picture waits for it. */
import { useEffect } from "react";
import { create } from "zustand";

export type ModelProgress = "ready" | "rebuilding" | "failed";

interface ModelState {
  progress: ModelProgress;
  /** Rebuild after a failure; settles when that has been answered. */
  retry: () => Promise<unknown>;
}

const AT_REST: ModelState = {
  progress: "ready",
  retry: () => Promise.resolve(),
};

export const useModelState = create<ModelState>(() => AT_REST);

/** *rebuilding* covers all of it, from the click that changes the model to the
 * frame that shows it; it outranks *failed*, which an answer may still change. */
export function usePublishModelState(
  { rebuilding, failed }: { rebuilding: boolean; failed: boolean },
  retry: () => Promise<unknown>,
): void {
  const progress = rebuilding ? "rebuilding" : failed ? "failed" : "ready";
  useEffect(() => {
    useModelState.setState({ progress, retry });
  }, [progress, retry]);
  useEffect(() => () => useModelState.setState(AT_REST), []);
}

const POLL_MS = 60;
/** A state is believed once it has held this many times in a row: a page takes
 * a moment from one request's answer to asking the next. */
const HOLDS = 5;

export type ModelAnswer = "ready" | "failed" | "late" | "stopped";

/** Settles when the model on screen is current, its rebuild has failed, it has
 * taken longer than *limit* ms, or *signal* says to stop. */
export async function modelSettled(
  signal: AbortSignal,
  limit: number,
  onWait: () => void,
): Promise<ModelAnswer> {
  const until = performance.now() + limit;
  let last: ModelProgress = "rebuilding";
  let held = 0;
  let told = false;
  for (;;) {
    if (signal.aborted) return "stopped";
    const { progress } = useModelState.getState();
    held = progress === last ? held + 1 : 1;
    last = progress;
    if (progress !== "rebuilding" && held >= HOLDS) return progress;
    if (progress === "rebuilding" && !told) {
      told = true;
      onWait();
    }
    if (performance.now() > until) return "late";
    await new Promise((next) => setTimeout(next, POLL_MS));
  }
}

/** Settles as `modelSettled` does, once the model is also *dressed*. A model
 * that keeps changing is waited for *limit* ms in all, a *retry* included. */
export async function modelDrawn(
  signal: AbortSignal,
  limit: number,
  {
    retry,
    onWait,
    dressed,
  }: { retry: boolean; onWait: () => void; dressed: () => Promise<void> },
): Promise<ModelAnswer> {
  const until = performance.now() + limit;
  const left = () => Math.max(until - performance.now(), 0);
  if (retry) {
    onWait();
    await Promise.race([
      useModelState.getState().retry(),
      new Promise((next) => setTimeout(next, left())),
    ]);
  }
  for (;;) {
    const answer = await modelSettled(signal, left(), onWait);
    if (answer !== "ready") return answer;
    await dressed();
    if (signal.aborted) return "stopped";
    if (useModelState.getState().progress === "ready") return "ready";
  }
}
