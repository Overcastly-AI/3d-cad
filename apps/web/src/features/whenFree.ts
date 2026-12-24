/**
 * Ask a preview of a busy service, patiently: shared by the fillet/chamfer and
 * the rib previews.
 */
import {
  busyBackoffMs,
  GeometryBusyError,
  PREVIEW_NO_ANSWER_TRIES,
} from "../api/geometryBusy";

/** Resolve after `ms`; reject at once when `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException("Superseded.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}

/**
 * `ask`, again and again while the server is too busy to answer: that says
 * nothing about the feature, so the dialog may say "busy" (`onBusy`) and the last good
 * preview stays. Ends with the draft it is for (`signal`), or when the server
 * keeps running out of time on it.
 */
export async function whenFree<T>(
  ask: () => Promise<T>,
  signal: AbortSignal,
  onBusy: () => void = () => {},
): Promise<T> {
  let noAnswers = 0;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof GeometryBusyError) || signal.aborted) throw error;
      if (error.noAnswer && (noAnswers += 1) >= PREVIEW_NO_ANSWER_TRIES) {
        throw error;
      }
      onBusy();
      await pause(busyBackoffMs(attempt, error), signal);
    }
  }
}
