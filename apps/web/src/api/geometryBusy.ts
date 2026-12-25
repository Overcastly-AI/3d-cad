/**
 * Geometry's backpressure, honoured (CONC-2). A geometry worker admits one
 * rebuild at a time and queues a few; past that it answers 503
 * `service_overloaded` with a `Retry-After` it derives from its own measured
 * rebuild time, and the gateway relays both. A burst of edits (B7's 28 ft
 * edit is five writes, each a new tree version to evaluate) fills that queue
 * with rebuilds of versions nobody shows any more, so the CURRENT version's
 * evaluate is refused while they drain.
 *
 * React Query's default retry (three tries 1, 2 and 4 s apart) gave up inside
 * 7 s, long before the 10-20 s the worker asked for, and the workspace was
 * left with no body and SOLVE "—" until the next edit. The evaluation now
 * keeps asking a busy server, a bounded number of times, and keeps the default
 * policy for every other failure. It asks again after 2, 4, 8... seconds and
 * never waits longer than `Retry-After`: that is when the server expects to be
 * free, but the jobs ahead may be dropped or finish early, and a refusal costs
 * it nothing. Superseded
 * evaluates are aborted (the query's `signal`), so a refused request is not
 * also queued behind stale ones.
 */

/** A 503 `service_overloaded`: geometry is up and asks to be asked again. */
export class GeometryBusyError extends Error {
  readonly retryAfterMs: number;
  /**
   * The service took the question and gave no answer in time (504) or at all
   * (502): asking again may cost just as long, so few tries are worth it.
   */
  readonly noAnswer: boolean;

  constructor(message: string, retryAfterMs: number, noAnswer = false) {
    super(message);
    this.name = "GeometryBusyError";
    this.retryAfterMs = retryAfterMs;
    this.noAnswer = noAnswer;
  }
}

/** When geometry names no `Retry-After`: about one rebuild. */
const DEFAULT_RETRY_AFTER_MS = 5_000;

/**
 * Busy answers waited out per evaluation: at the worker's 10-20 s
 * `Retry-After` this is about two minutes of patience, and still a bound, so a
 * permanently saturated worker ends in an error the user can read.
 */
export const MAX_BUSY_RETRIES = 11;

/** React Query's own default, for every other failure. */
const DEFAULT_RETRIES = 3;

/** The busy error a 503 *response* is, or null for any other status. */
export function geometryBusy(
  response: Response,
  message: string,
): GeometryBusyError | null {
  if (response.status !== 503) return null;
  const seconds = Number(response.headers.get("Retry-After"));
  const retryAfterMs =
    Number.isFinite(seconds) && seconds > 0
      ? seconds * 1000
      : DEFAULT_RETRY_AFTER_MS;
  return new GeometryBusyError(message, retryAfterMs);
}

/**
 * {@link geometryBusy} for a PREVIEW, which nobody asked for by name: any
 * answer that is about the service and not the question (rate limited 429,
 * unreachable 502, busy 503, out of time 504) means ask again, never a
 * verdict on the feature. An answer that never came is worth
 * {@link PREVIEW_NO_ANSWER_TRIES} tries, a refusal as many as it takes.
 */
export function previewBusy(
  response: Response,
  message: string,
): GeometryBusyError | null {
  if (![429, 502, 503, 504].includes(response.status)) return null;
  const seconds = Number(response.headers.get("Retry-After"));
  const text: Partial<Record<number, string>> = {
    502: PREVIEW_UNREACHABLE,
    504: PREVIEW_TOO_SLOW,
  };
  const noAnswer = text[response.status];
  return new GeometryBusyError(
    noAnswer ?? message,
    seconds > 0 ? seconds * 1000 : 0,
    noAnswer !== undefined,
  );
}

/** Asks of a preview the service never answers, before giving it up. */
export const PREVIEW_NO_ANSWER_TRIES = 2;
const PREVIEW_TOO_SLOW = "This preview takes too long. Create still works.";
/** Create needs the same service, so this promises nothing about it. */
const PREVIEW_UNREACHABLE = "The preview got no answer. Try again in a moment.";

/** Longest wait between two asks of a busy preview. */
const PREVIEW_BACKOFF_MAX_MS = 60_000;

/**
 * How long a preview waits before ask `attempt + 1`: doubling from a second,
 * and never sooner than the server asked for.
 */
export function busyBackoffMs(attempt: number, error: GeometryBusyError) {
  return Math.min(
    Math.max(1000 * 2 ** attempt, error.retryAfterMs),
    PREVIEW_BACKOFF_MAX_MS,
  );
}

/** `retry` for a geometry query: busy answers longer, others as default. */
export function geometryRetry(failureCount: number, error: Error): boolean {
  return error instanceof GeometryBusyError
    ? failureCount < MAX_BUSY_RETRIES
    : failureCount < DEFAULT_RETRIES;
}

/** First wait before asking a busy server again; doubles up to `Retry-After`. */
const BUSY_FIRST_WAIT_MS = 2_000;

/** `retryDelay` for a geometry query: soon, then at most `Retry-After` apart. */
export function geometryRetryDelay(failureCount: number, error: Error): number {
  return error instanceof GeometryBusyError
    ? Math.min(BUSY_FIRST_WAIT_MS * 2 ** failureCount, error.retryAfterMs)
    : Math.min(1000 * 2 ** failureCount, 30_000);
}
