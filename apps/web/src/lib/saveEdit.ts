/**
 * A one-click edit of something in a document: a menu's verb, a rename, a drag.
 * No form is open to press OK in again, so when another window changed the thing
 * this would replace, nothing is written and the user is told to look again.
 * The rule is `saveOver`'s; here "the object" is the part of the document the
 * edit replaces, and "ours" is a document in which the edit is already done.
 */
import { isStale } from "../api/envelope";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  saveOver,
} from "./saveOver";

export interface EditOf<D> {
  /** The thing in the refusal: "This component". */
  what: string;
  /** What the edit replaces or removes, in a document. */
  of: (doc: D) => unknown;
  /** Whether the edit is already in a document. */
  done: (doc: D) => boolean;
  /** Said instead of {@link changedMeanwhile}. */
  message?: string;
}

export function changedMeanwhile(what: string): string {
  return `${what} was changed in another window, so nothing was done here. Look at it as it is now, then try again.`;
}

/** Equal as stored, where nothing and null are the same. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A write refused because the document moved on, or one whose reply never came (fetch's TypeError): it may be stored. */
export const isStaleOrLost = (error: unknown): boolean =>
  isStale(error) || error instanceof TypeError;

/** Whether the user should be shown the document again after a failed edit. */
export const movedOn = (error: unknown): boolean =>
  isStaleOrLost(error) || error instanceof ChangedElsewhereError;

/**
 * Save *edit*, once more from a fresh read if it is refused. Throws
 * `ChangedElsewhereError`, writing nothing, when what it replaces is no longer
 * what the user was shown.
 */
export function saveEdit<D, R>({
  edit,
  shown,
  current = shown,
  basis = basisOf(shown),
  readFirst = false,
  version,
  versionOf,
  fetch,
  send,
  landed,
}: {
  edit: EditOf<D>;
  /** The document the user was looking at. */
  shown: D;
  /** The document as this window has it now, when that may be newer. */
  current?: D;
  /** What a dialog that can save again knows; it holds what was shown. */
  basis?: Basis<D>;
  /** Ask the server first: *current* is not all it says. */
  readFirst?: boolean;
  /** The version to write at first: this window's newest. */
  version: number;
  versionOf: (doc: D) => number;
  fetch: () => Promise<D>;
  send: (version: number) => Promise<R>;
  /** The answer when the edit turns out to be stored already. */
  landed: (doc: D) => R;
}): Promise<R> {
  return saveOver<D, null, R>({
    basis,
    cached: readFirst ? undefined : { version, now: current },
    fetch: async () => {
      const doc = await fetch();
      return { version: versionOf(doc), now: doc };
    },
    changed: (opened, now) => !sameValue(edit.of(opened), edit.of(now)),
    holds: (_, now) => edit.done(now),
    payload: () => null,
    send,
    landed: ({ now }) => landed(now as D),
    refusal: (now) =>
      new ChangedElsewhereError(
        edit.what,
        now,
        edit.message ?? changedMeanwhile(edit.what),
      ),
  });
}

/** Add something new, which replaces nothing: at the newest version if this
 * window was behind. A lost reply is not sent again, or it could be added twice. */
export async function addAtNewest<R>(
  version: number,
  newest: () => Promise<number>,
  send: (version: number) => Promise<R>,
): Promise<R> {
  try {
    return await send(version);
  } catch (error) {
    if (!isStale(error)) throw error;
    return send(await newest());
  }
}
