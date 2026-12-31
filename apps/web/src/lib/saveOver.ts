/**
 * Saving a whole object over the one a form was opened from.
 *
 * One rule for every form that does it (`saveRule.ts`): what is stored must still
 * be what the user was shown, or what this window sent itself.
 */
import { isRefusal, isStale } from "../api/envelope";
import { noteOwnVersion, ownVersions } from "../api/ownWrites";
import { changedElsewhereMessage } from "./changedElsewhere";
import {
  type Basis,
  basisOf,
  judge,
  judgeNew,
  sending,
  settled,
  type StoredAt,
} from "./saveRule";

export { type Basis, basisOf, type Row, type StoredAt } from "./saveRule";

/** Another window changed the object; `now` is what it holds. */
export class ChangedElsewhereError<T = unknown> extends Error {
  constructor(
    what: string,
    readonly now: T,
    message = changedElsewhereMessage(what),
  ) {
    super(message);
    this.name = "ChangedElsewhereError";
  }
}

/** A new object was sent, no answer came, and the document has moved on: it may
 * be there, or have been there and been undone. */
export class MaybeAddedError extends ChangedElsewhereError<null> {
  constructor() {
    super(
      "",
      null,
      "The last try got no answer, and there have been other changes since, so this may have been added already. Look before you try again.",
    );
    this.name = "MaybeAddedError";
  }
}

export interface SaveOver<T, P, R> {
  /** The id of the document the object is in. */
  doc: string;
  basis: Basis<T>;
  /** What this window has read, or undefined for "read it first". */
  cached: StoredAt<T> | undefined;
  fetch: () => Promise<StoredAt<T>>;
  changed: (opened: T, now: T) => boolean;
  /** Whether the stored object is one this window sent. */
  holds: (sent: P, now: T, opened: T) => boolean;
  /** What to store, built on the object as it is now. A new object found stored
   * after all is one to change from then on: `basis.id` names it. */
  payload: (now: T | null) => P;
  send: (version: number, payload: P) => Promise<R>;
  /** The answer when the payload turns out to be stored already. */
  landed: (at: StoredAt<T>) => R;
  refusal: (now: T) => ChangedElsewhereError<T>;
  /** Whether a failed write is worth one more try from a fresh read. By default
   * one the server refused for another reason than its version is not. */
  retry?: (error: unknown) => boolean;
  /** The basis changed: called before a save is sent, as the tab may die waiting
   * for the reply, and when it is refused. */
  noted?: () => void;
}

/** The user was told, and saves all the same: *now* is what they save over. */
export function acknowledge<T>(basis: Basis<T>, now: T | null): void {
  Object.assign(basis, basisOf(now));
}

/**
 * Save, once more from a fresh read if the first try is refused. Throws
 * `refusal`, writing nothing, when another window changed the object.
 */
export async function saveOver<T, P, R>({
  doc,
  basis,
  cached,
  fetch,
  changed,
  holds,
  payload,
  send,
  landed,
  refusal,
  retry = (error) => isStale(error) || !isRefusal(error),
  noted,
}: SaveOver<T, P, R>): Promise<R> {
  const set = (next: Basis<T>) => {
    Object.assign(basis, next);
  };
  /** The unanswered save is there: the version after it is this window's own, for
   * every other edit to know too. */
  const isOurs = () => {
    if (basis.sentAt !== null) noteOwnVersion(doc, basis.sentAt + 1);
  };
  const attempt = async (found: StoredAt<T>, fresh: boolean): Promise<R> => {
    let at: StoredAt<T> = { ...found, own: ownVersions(doc) };
    let added = false;
    if (basis.opened === null) {
      const row = judgeNew(basis, at, (sent, now, was) =>
        holds(sent as P, now, was),
      );
      if (row === "unsure") throw new MaybeAddedError();
      if (row !== "add") {
        isOurs();
        set({ ...basisOf(row.object), id: row.id });
        at = { ...at, now: row.object };
        added = true;
      } else if (basis.sentAt !== null && at.version > basis.sentAt) {
        set(basisOf<T>(null));
      }
    }
    const body = payload(at.now);
    const { opened } = basis;
    const { now } = at;
    const verdict = judge(basis, at, changed, (sent, stored, was) =>
      holds(sent as P, stored, was),
    );
    if (verdict === "ours") isOurs();
    // Already stored as it is to be: nothing is replaced, whoever stored it.
    if (
      now !== null &&
      opened !== null &&
      (added || verdict === "ours" || changed(opened, now)) &&
      holds(body, now, opened)
    ) {
      // Only the server can say that: an older read this window still has may
      // hold what the user put back since.
      if (!fresh) return attempt(await fetch(), true);
      set(basisOf(now));
      return landed(at);
    }
    if (verdict === "theirs") throw refusal(now as T);
    set(settled(basis, at, verdict));
    const before = { ...basis };
    set(sending(basis, at, body));
    noted?.();
    let reply: R;
    try {
      reply = await send(at.version, body);
    } catch (error) {
      if (isRefusal(error)) {
        set(before);
        noted?.();
      }
      throw error;
    }
    set({ ...basis, sent: [], sentAt: null });
    return reply;
  };
  // With a save unanswered, only the server knows what is stored.
  // A new object is told from the ones that were there, so those are read too.
  const enough = basis.opened !== null || cached?.rows !== undefined;
  const known = basis.sentAt === null && enough ? cached : undefined;
  try {
    return await attempt(known ?? (await fetch()), known === undefined);
  } catch (error) {
    // What this window had read may itself be behind: ask before refusing.
    const again =
      error instanceof ChangedElsewhereError
        ? known !== undefined
        : retry(error);
    if (!again) throw error;
    return attempt(await fetch(), true);
  }
}

/** Keys the server fills in on its own: point ids, a plugin's expanded members. */
const SERVER_KEYS = new Set(["id", "expansion"]);

/** The numbers a sketch dimension's `expression` supersedes. */
const DRIVEN_KEYS = new Set(["value_mm", "value_deg"]);

/** Whether a stored formula is *sent*. The server writes the part's unit after
 * a bare number (`w + 1` is stored as `w + 1 in`). */
export function formulaHolds(sent: string, stored: unknown): boolean {
  if (typeof stored !== "string") return false;
  if (sent === stored) return true;
  const pattern = sent
    .split(/(\d+(?:\.\d+)?)/)
    .map((part, index) =>
      index % 2 === 1
        ? `${part.replace(".", "\\.")}(?: ?(?:mm|cm|m|in|ft|deg))?`
        : part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${pattern}$`).test(stored);
}

function empty(value: unknown): boolean {
  if (value == null || value === false || value === 0 || value === "") {
    return true;
  }
  return typeof value === "object" && Object.keys(value).length === 0;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Whether *stored* is what the server makes of *sent*. It stores every field,
 * so one the client left out may hold its empty default, a value the server
 * gives, or what it already held in *opened*. *resolved* names the paths whose
 * number the server works out from a formula.
 */
export function holdsSent(
  sent: unknown,
  stored: unknown,
  opened?: unknown,
  resolved: ReadonlySet<string> = new Set(),
  path = "",
): boolean {
  if (resolved.has(path)) return typeof sent === typeof stored;
  if (sent === stored || (sent == null && stored == null)) return true;
  // A turn is normalized as it is stored.
  if (typeof sent === "number" && typeof stored === "number") {
    return Math.abs(sent - stored) <= 1e-9 * Math.max(1, Math.abs(sent));
  }
  if (Array.isArray(sent)) {
    return (
      Array.isArray(stored) &&
      sent.length === stored.length &&
      sent.every((item, index) =>
        holdsSent(
          item,
          stored[index],
          Array.isArray(opened) ? opened[index] : undefined,
          resolved,
          `${path}/${index}`,
        ),
      )
    );
  }
  if (!isRecord(sent) || !isRecord(stored)) return false;
  const before = isRecord(opened) ? opened : {};
  const formula = typeof sent.expression === "string" ? sent.expression : null;
  return [...new Set([...Object.keys(sent), ...Object.keys(stored)])].every(
    (key) =>
      formula !== null && key === "expression"
        ? formulaHolds(formula, stored[key])
        : formula !== null && DRIVEN_KEYS.has(key)
          ? true
          : sent[key] === undefined
            ? empty(stored[key]) ||
              SERVER_KEYS.has(key) ||
              JSON.stringify(stored[key]) === JSON.stringify(before[key])
            : holdsSent(
                sent[key],
                stored[key],
                before[key],
                resolved,
                `${path}/${key}`,
              ),
  );
}
