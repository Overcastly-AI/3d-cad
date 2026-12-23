/**
 * LATEST ONLY: run an async job for the newest input, after the input has been
 * quiet for a moment, one job at a time.
 *
 * Made for the shaded blend preview, whose input is a live drag: a request per
 * pointer move would queue kernel work behind the hand, so nothing is asked
 * until the value rests, a job still running is never joined by a second one
 * (the newest input waits its turn, everything between is skipped), and a
 * superseded job is aborted, its answer dropped rather than drawn.
 */
export interface LatestOnly<Input> {
  /** Ask for `input`; supersedes every earlier ask. */
  submit: (input: Input) => void;
  /** Forget what was asked: a running job is aborted, its answer dropped. */
  cancel: () => void;
}

export function latestOnly<Input, Output>(options: {
  run: (input: Input, signal: AbortSignal) => Promise<Output>;
  onResult: (output: Output, input: Input) => void;
  onError: (error: unknown, input: Input) => void;
  quietMs: number;
}): LatestOnly<Input> {
  const { run, onResult, onError, quietMs } = options;
  /** Counts asks; an answer lands only while its ask is still the newest. */
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: AbortController | null = null;
  let waiting: { input: Input; ask: number } | null = null;

  const start = (input: Input, ask: number): void => {
    running = new AbortController();
    void run(input, running.signal)
      .then(
        (output) => {
          if (ask === asked) onResult(output, input);
        },
        (error: unknown) => {
          if (ask === asked) onError(error, input);
        },
      )
      .finally(() => {
        running = null;
        const next = waiting;
        waiting = null;
        if (next !== null && next.ask === asked) start(next.input, next.ask);
      });
  };

  return {
    submit: (input) => {
      asked += 1;
      const ask = asked;
      waiting = null;
      running?.abort();
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (running !== null) waiting = { input, ask };
        else start(input, ask);
      }, quietMs);
    },
    cancel: () => {
      asked += 1;
      waiting = null;
      running?.abort();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
