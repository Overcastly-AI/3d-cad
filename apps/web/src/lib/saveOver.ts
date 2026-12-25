/**
 * Saving a whole object over the one a form was opened from.
 *
 * One rule for every form that does it: what is stored must still be what the
 * form was opened from, or something this window sent itself. A reply can be
 * lost after the server saved, so a write counts as this window's own until a
 * reply, or a stored object that matches it, settles the matter.
 */
import { changedElsewhereMessage } from "./changedElsewhere";

/** What a form knows about the object it saves over. */
export interface Basis<T> {
  /** The object the form was opened from; null for a new one. */
  opened: T | null;
  /** What was sent since and never confirmed, oldest first. */
  sent: unknown[];
}

export const basisOf = <T>(opened: T | null | undefined): Basis<T> => ({
  opened: opened ?? null,
  sent: [],
});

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

/** The document at one version, and the object in it (null once it is gone). */
export interface StoredAt<T> {
  version: number;
  now: T | null;
}

export interface SaveOver<T, P, R> {
  basis: Basis<T>;
  /** What this window has read, or undefined for "read it first". */
  cached: StoredAt<T> | undefined;
  fetch: () => Promise<StoredAt<T>>;
  changed: (opened: T, now: T) => boolean;
  /** Whether the stored object is one this window sent. */
  holds: (sent: P, now: T, opened: T) => boolean;
  /** What to store, built on the object as it is now. */
  payload: (now: T | null) => P;
  send: (version: number, payload: P) => Promise<R>;
  /** The answer when the payload turns out to be stored already. */
  landed: (at: StoredAt<T>) => R;
  refusal: (now: T) => ChangedElsewhereError<T>;
  /** Whether a failed write is worth one more try from a fresh read. */
  retry?: (error: unknown) => boolean;
}

/**
 * Save, once more from a fresh read if the first try is refused. Throws
 * `refusal`, writing nothing, when another window changed the object.
 */
export async function saveOver<T, P, R>({
  basis,
  cached,
  fetch,
  changed,
  holds,
  payload,
  send,
  landed,
  refusal,
  retry = () => true,
}: SaveOver<T, P, R>): Promise<R> {
  const attempt = async (at: StoredAt<T>): Promise<R> => {
    const body = payload(at.now);
    const { opened } = basis;
    if (opened !== null && at.now !== null && changed(opened, at.now)) {
      const { now } = at;
      if (holds(body, now, opened)) {
        basis.opened = now;
        basis.sent = [];
        return landed(at);
      }
      if (!basis.sent.some((sent) => holds(sent as P, now, opened))) {
        throw refusal(now);
      }
      basis.opened = now;
    }
    // Noted before it is sent: the tab may die waiting for the reply.
    const text = JSON.stringify(body);
    if (!basis.sent.some((sent) => JSON.stringify(sent) === text)) {
      basis.sent = [...basis.sent, body];
    }
    const reply = await send(at.version, body);
    basis.sent = [];
    return reply;
  };
  // With a write unaccounted for, only the server knows what is stored.
  const known = basis.sent.length === 0 ? cached : undefined;
  try {
    return await attempt(known ?? (await fetch()));
  } catch (error) {
    // What this window had read may itself be behind: ask before refusing.
    const again =
      error instanceof ChangedElsewhereError
        ? known !== undefined
        : retry(error);
    if (!again) throw error;
    return attempt(await fetch());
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
