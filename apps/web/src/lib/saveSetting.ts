/**
 * Saving one of a document's settings under the save rule (`saveRule.ts`): a
 * value that another window chose since is not replaced unseen, and a choice
 * whose reply was lost is this window's own.
 */
import { isRefusal, isStale } from "../api/envelope";
import { changedMeanwhile } from "./saveEdit";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  saveOver,
} from "./saveOver";
import { pressedAgain } from "./saveRule";

/** A setting of a document at one version. */
export interface SettingAt<T> {
  version: number;
  value: T;
}

/** What the last choice knew, in case it was never answered. */
export interface LastChoice<T> {
  current: Basis<T> | null;
}

export async function saveSetting<T extends string | number>({
  doc,
  what,
  last,
  shown,
  next,
  fetch,
  send,
}: {
  /** The id of the document. */
  doc: string;
  /** What it is called in a message: "The unit". */
  what: string;
  last: LastChoice<T>;
  /** The value on screen, and the version it was read at. */
  shown: SettingAt<T>;
  next: T;
  fetch: () => Promise<SettingAt<T>>;
  send: (value: T, version: number) => Promise<unknown>;
}): Promise<void> {
  const basis = pressedAgain(
    last.current ?? basisOf(shown.value),
    shown.value,
    shown.version,
  );
  last.current = basis;
  try {
    await saveOver<T, T, unknown>({
      doc,
      basis,
      cached: undefined,
      fetch: async () => {
        const { version, value } = await fetch();
        return { version, now: value };
      },
      changed: (opened, now) => opened !== now,
      holds: (sent, now) => sent === now,
      payload: () => next,
      send: (version, value) => send(value, version),
      landed: () => null,
      refusal: (now) =>
        new ChangedElsewhereError(what, now, changedMeanwhile(what)),
      retry: (error) => isStale(error) || !isRefusal(error),
    });
  } catch (error) {
    // Told, so the next choice is from a user who has looked.
    if (error instanceof ChangedElsewhereError) last.current = null;
    throw error;
  }
}
