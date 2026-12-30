/**
 * A one-click edit of something in a document: a menu's verb, a rename, a drag.
 * No form is open to press OK in again, so when another window changed the thing
 * this would replace, nothing is written and the user is told to look again.
 * The rule is `saveOver`'s; here "the object" is the part of the document the
 * edit replaces, and "ours" is a document in which the edit is already done.
 */
import { isRefusal, isStale } from "../api/envelope";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  type Row,
  saveOver,
  type StoredAt,
} from "./saveOver";
import { pressedAgain } from "./saveRule";

export interface EditOf<D> {
  /** The thing in the refusal: "This component". */
  what: string;
  /** What the edit replaces or removes, in a document. */
  of: (doc: D) => unknown;
  /** What the user was shown of that, when it is not what the document in this
   * window says by the time the edit is sent. */
  was?: (now: D) => unknown;
  /** Whether the edit is already in a document. */
  done: (doc: D) => boolean;
  /** Said instead of {@link changedMeanwhile}. */
  message?: string | ((now: D) => string);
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
  doc: id,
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
  /** The id of the document. */
  doc: string;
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
  /** Send it, to be made on *doc*, which has that version. */
  send: (version: number, doc: D) => Promise<R>;
  /** The answer when the edit turns out to be stored already. */
  landed: (doc: D) => R;
}): Promise<R> {
  let made = current;
  return saveOver<D, null, R>({
    doc: id,
    basis,
    cached: readFirst ? undefined : { version, now: current },
    fetch: async () => {
      const doc = await fetch();
      return { version: versionOf(doc), now: doc };
    },
    changed: (opened, now) =>
      !sameValue(
        edit.was === undefined ? edit.of(opened) : edit.was(now),
        edit.of(now),
      ),
    holds: (_, now) => edit.done(now),
    payload: (now) => {
      made = now ?? made;
      return null;
    },
    send: (version) => send(version, made),
    landed: ({ now }) => landed(now as D),
    refusal: (now) =>
      new ChangedElsewhereError(
        edit.what,
        now,
        (typeof edit.message === "function"
          ? edit.message(now)
          : edit.message) ?? changedMeanwhile(edit.what),
      ),
  });
}

/** Something new to add with one press, which replaces nothing. */
export interface NewOf<D, T> {
  /** All of its kind in a document. */
  rows: (doc: D) => readonly Row<T>[];
  /** What is added, to tell it from other presses. */
  body: unknown;
  /** Whether *row* is it, as the server stores it. */
  is: (row: T) => boolean;
}

/** Where a caller keeps its last add, in case it was never answered. */
export interface LastAdd {
  current: Basis<unknown> | null;
}

/** Add something, at the newest version if this window was behind, and never
 * twice when only the reply was lost. */
export function addNew<D, T, R>({
  doc: id,
  last,
  add,
  shown,
  versionOf,
  fetch,
  send,
  landed,
}: {
  /** The id of the document. */
  doc: string;
  last: LastAdd;
  add: NewOf<D, T>;
  /** The document as this window has it, or undefined for "read it first". */
  shown: D | undefined;
  versionOf: (doc: D) => number;
  fetch: () => Promise<D>;
  /** Add it to *doc*, which has that version. */
  send: (version: number, doc: D) => Promise<R>;
  /** The answer when it turns out to be there already. */
  landed: (row: Row<T>, doc: D) => R;
}): Promise<R> {
  const before = last.current as Basis<T> | null;
  const again =
    before !== null && before.sent.some((sent) => sameValue(sent, add.body));
  const basis = !again
    ? basisOf<T>(null)
    : shown === undefined
      ? before
      : pressedAgain(before, null, versionOf(shown));
  last.current = basis;
  let doc: D;
  const at = (read: D): StoredAt<T> => {
    doc = read;
    return { version: versionOf(read), now: null, rows: add.rows(read) };
  };
  return saveOver<T, unknown, R>({
    doc: id,
    basis,
    cached: shown === undefined ? undefined : at(shown),
    fetch: async () => at(await fetch()),
    changed: () => false,
    holds: (_, row) => add.is(row),
    payload: () => add.body,
    send: (version) => send(version, doc),
    landed: ({ now }) => landed({ id: basis.id ?? "", object: now as T }, doc),
    refusal: (now) => new ChangedElsewhereError("This", now),
    retry: (error) => isStale(error) || !isRefusal(error),
  }).catch((error: unknown) => {
    // Told, so the next press is from a user who has looked.
    if (error instanceof ChangedElsewhereError) last.current = null;
    throw error;
  });
}
