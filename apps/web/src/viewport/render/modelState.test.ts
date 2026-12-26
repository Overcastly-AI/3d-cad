import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { type ModelProgress, modelSettled, useModelState } from "./modelState";

const say = (progress: ModelProgress) => useModelState.setState({ progress });
const ask = (onWait = vi.fn(), signal = new AbortController().signal) => {
  const answer = vi.fn();
  void modelSettled(signal, 10_000, onWait).then(answer);
  return { answer, onWait };
};

beforeEach(() => {
  vi.useFakeTimers();
  say("ready");
});
afterEach(() => vi.useRealTimers());

it("goes on at once, unasked for patience, when the model is current", async () => {
  const { answer, onWait } = ask();
  await vi.advanceTimersByTimeAsync(400);
  expect(answer).toHaveBeenCalledWith("ready");
  expect(onWait).not.toHaveBeenCalled();
});

it("waits for a rebuild, through the moment between two requests", async () => {
  say("rebuilding");
  const { answer, onWait } = ask();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(onWait).toHaveBeenCalledOnce();
  say("ready");
  await vi.advanceTimersByTimeAsync(120);
  say("rebuilding");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(answer).not.toHaveBeenCalled();
  say("ready");
  await vi.advanceTimersByTimeAsync(400);
  expect(answer).toHaveBeenCalledWith("ready");
});

it("says that a rebuild failed, and never waits forever", async () => {
  say("failed");
  const failed = ask();
  await vi.advanceTimersByTimeAsync(400);
  expect(failed.answer).toHaveBeenCalledWith("failed");
  say("rebuilding");
  const late = ask();
  await vi.advanceTimersByTimeAsync(11_000);
  expect(late.answer).toHaveBeenCalledWith("late");
});
