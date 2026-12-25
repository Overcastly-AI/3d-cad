import { describe, expect, it } from "vitest";

import {
  busyBackoffMs,
  GeometryBusyError,
  geometryBusy,
  geometryRetry,
  geometryRetryDelay,
  MAX_BUSY_RETRIES,
  previewBusy,
} from "./geometryBusy";

function response(status: number, retryAfter?: string): Response {
  return new Response(null, {
    status,
    headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  });
}

describe("geometry's backpressure (CONC-2)", () => {
  it("reads a 503 as busy, with the worker's own Retry-After", () => {
    const busy = geometryBusy(response(503, "21"), "Busy.");
    expect(busy).toBeInstanceOf(GeometryBusyError);
    expect(busy?.retryAfterMs).toBe(21_000);
    expect(busy?.message).toBe("Busy.");
    expect(geometryBusy(response(503), "Busy.")?.retryAfterMs).toBe(5_000);
    expect(geometryBusy(response(422, "21"), "Refused.")).toBeNull();
  });

  it("waits out a busy worker longer than React Query's 7 s default", () => {
    const busy = new GeometryBusyError("Busy.", 15_000);
    expect(geometryRetry(MAX_BUSY_RETRIES - 1, busy)).toBe(true);
    expect(geometryRetry(MAX_BUSY_RETRIES, busy)).toBe(false);
    // Total patience: minutes, not the 1 + 2 + 4 s that gave up before.
    let patience = 0;
    for (let n = 0; geometryRetry(n, busy); n += 1) {
      patience += geometryRetryDelay(n, busy);
    }
    expect(patience).toBeGreaterThan(120_000);
  });

  it("asks again soon, in case the server frees up before it expected to", () => {
    const at = (retryAfterMs: number) =>
      [0, 1, 2, 3, 4].map((n) =>
        geometryRetryDelay(n, new GeometryBusyError("Busy.", retryAfterMs)),
      );
    expect(at(25_000)).toEqual([2_000, 4_000, 8_000, 16_000, 25_000]);
    expect(at(1_000)).toEqual([1_000, 1_000, 1_000, 1_000, 1_000]);
  });

  it("keeps the default policy for every other failure", () => {
    const other = new Error("The part could not be evaluated.");
    expect(geometryRetry(2, other)).toBe(true);
    expect(geometryRetry(3, other)).toBe(false);
    expect([0, 1, 2].map((n) => geometryRetryDelay(n, other))).toEqual([
      1_000, 2_000, 4_000,
    ]);
  });
});

describe("a busy preview", () => {
  it("takes a rate limit or a timeout for busy, not for an answer", () => {
    for (const status of [429, 502, 503, 504]) {
      expect(previewBusy(response(status), "x")).toBeInstanceOf(
        GeometryBusyError,
      );
    }
    expect(previewBusy(response(422), "x")).toBeNull();
  });

  it("tells a question that ran out of time from one that was refused", () => {
    expect(previewBusy(response(429), "x")?.noAnswer).toBe(false);
    expect(previewBusy(response(503), "x")?.message).toBe("x");
    const late = previewBusy(response(504), "x");
    expect(late?.noAnswer).toBe(true);
    expect(late?.message).toBe(
      "This preview takes too long. Create still works.",
    );
    const gone = previewBusy(response(502), "x");
    expect(gone?.noAnswer).toBe(true);
    expect(gone?.message).toBe(
      "The preview got no answer. Try again in a moment.",
    );
  });

  it("backs off, never sooner than asked and never past a minute", () => {
    const at = (retryAfterMs: number) =>
      new GeometryBusyError("x", retryAfterMs);
    expect([0, 1, 2].map((n) => busyBackoffMs(n, at(0)))).toEqual([
      1_000, 2_000, 4_000,
    ]);
    expect(busyBackoffMs(0, at(20_000))).toBe(20_000);
    expect(busyBackoffMs(12, at(0))).toBe(60_000);
  });
});
