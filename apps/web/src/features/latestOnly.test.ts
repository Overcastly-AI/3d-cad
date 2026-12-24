import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { latestOnly } from "./latestOnly";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function harness() {
  const answers: {
    input: number;
    answer: (fail?: boolean) => Promise<void>;
  }[] = [];
  const results: number[] = [];
  const errors: number[] = [];
  const job = latestOnly<number, number>({
    quietMs: 200,
    run: (input) =>
      new Promise((resolve, reject) => {
        answers.push({
          input,
          answer: async (fail = false) => {
            if (fail) reject(new Error("no"));
            else resolve(input);
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
    onResult: (output) => results.push(output),
    onError: (_, input) => errors.push(input),
  });
  return { job, answers, results, errors };
}

describe("latestOnly", () => {
  it("asks once, for the value a drag came to rest on", async () => {
    const { job, answers, results } = harness();
    for (const value of [1, 2, 3]) {
      job.submit(value);
      vi.advanceTimersByTime(100);
    }
    expect(answers).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(answers.map((a) => a.input)).toEqual([3]);
    await answers[0]?.answer();
    expect(results).toEqual([3]);
  });

  it("runs one job at a time and drops the superseded answer", async () => {
    const { job, answers, results } = harness();
    job.submit(1);
    vi.advanceTimersByTime(200);
    job.submit(2);
    vi.advanceTimersByTime(200);
    job.submit(3);
    vi.advanceTimersByTime(200);
    expect(answers.map((a) => a.input)).toEqual([1]);
    await answers[0]?.answer();
    expect(results).toEqual([]);
    expect(answers.map((a) => a.input)).toEqual([1, 3]);
    await answers[1]?.answer();
    expect(results).toEqual([3]);
  });

  it("drops a superseded failure, and reports the newest one", async () => {
    const { job, answers, errors } = harness();
    job.submit(1);
    vi.advanceTimersByTime(200);
    job.submit(2);
    await answers[0]?.answer(true);
    expect(errors).toEqual([]);
    vi.advanceTimersByTime(200);
    await answers[1]?.answer(true);
    expect(errors).toEqual([2]);
  });

  it("forgets everything on cancel", async () => {
    const { job, answers, results } = harness();
    job.submit(1);
    vi.advanceTimersByTime(200);
    job.submit(2);
    job.cancel();
    vi.advanceTimersByTime(500);
    await answers[0]?.answer();
    expect(answers).toHaveLength(1);
    expect(results).toEqual([]);
  });
});
