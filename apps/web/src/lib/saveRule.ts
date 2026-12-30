/**
 * WHOSE IS WHAT IS STORED? The one rule behind every save that goes over an
 * object (`saveOver.ts`), as pure functions.
 *
 * The server takes a write only at the version it was sent for, and every write
 * makes the next version. So a save sent at version 7 and never answered is in
 * version 8 or nowhere, and that gives four rules:
 *
 * 1. Every save was answered: what is stored is UNCHANGED while it equals what
 *    the user was shown, and THEIRS otherwise.
 * 2. A save was not answered and the version has not moved: nothing was stored
 *    since, so UNCHANGED (the save may still arrive).
 * 3. Not answered, and exactly one version later: OURS if the object is what was
 *    sent. If not, the save is lost for good and rule 1 decides.
 * 4. Not answered, and more than one version later: THEIRS. Our save may have
 *    been stored and undone since, which looks just like never stored.
 *
 * Only versions that somebody else may have made count as later. One that this
 * window's own confirmed write made (`own`) is no other window's, and where it
 * is the very next version, the save is lost for good.
 *
 * A refusal is an answer: a refused save was never stored, so it is forgotten.
 *
 * A NEW object replaces nothing, but must not be added twice. The same version
 * guard decides (`judgeNew`): sent again for the same version it can be stored
 * only once; one version later it is there, among the objects that are new since,
 * or it is lost for good; any later it may have been added and undone, so ask.
 */

/** What a form knows about the object it saves over. */
export interface Basis<T> {
  /** The object the user was shown; null for a new one. */
  opened: T | null;
  /** What was sent and never answered, oldest first. */
  sent: unknown[];
  /** The version those were sent for; null when every save was answered. */
  sentAt: number | null;
  /** For a new object: the ones of its kind that were there when it was sent. */
  known?: string[];
  /** A new object that turned out to be stored: its id. */
  id?: string;
}

export const basisOf = <T>(opened: T | null | undefined): Basis<T> => ({
  opened: opened ?? null,
  sent: [],
  sentAt: null,
});

/** The document at one version, and the object in it (null once it is gone). */
export interface StoredAt<T> {
  version: number;
  now: T | null;
  /** For a new object: all of its kind. */
  rows?: readonly Row<T>[];
  /** The versions this window's own confirmed writes made. */
  own?: ReadonlySet<number>;
}

export interface Row<T> {
  id: string;
  object: T;
}

/** What can have become of the unanswered saves: "open", nothing was stored
 * since; "one", they are in one version or nowhere; "lost", nowhere; "many",
 * there is no telling. */
function fate<T>(
  { sentAt }: Basis<T>,
  { version, own }: StoredAt<T>,
): "open" | "one" | "lost" | "many" {
  if (sentAt === null || version <= sentAt) return "open";
  if (own?.has(sentAt + 1)) return "lost";
  for (let later = sentAt + 2; later <= version; later += 1) {
    if (!own?.has(later)) return "many";
  }
  return "one";
}

export type Verdict = "unchanged" | "ours" | "theirs";

export function judge<T>(
  basis: Basis<T>,
  at: StoredAt<T>,
  changed: (opened: T, now: T) => boolean,
  /** Whether the stored object is one this window sent. */
  holds: (sent: unknown, now: T, opened: T) => boolean,
): Verdict {
  const { opened, sent } = basis;
  const { now } = at;
  // A new object replaces nothing, and a deleted one is the server's to refuse.
  if (opened === null || now === null) return "unchanged";
  const became = fate(basis, at);
  if (became === "many") return "theirs";
  if (became === "one" && sent.some((body) => holds(body, now, opened)))
    return "ours";
  return changed(opened, now) ? "theirs" : "unchanged";
}

/** Whether a new object is stored already: its row, "add" it, or "unsure". */
export function judgeNew<T>(
  basis: Basis<T>,
  at: StoredAt<T>,
  holds: (sent: unknown, now: T, opened: T) => boolean,
): Row<T> | "add" | "unsure" {
  const { sent, known = [] } = basis;
  const { rows = [] } = at;
  const became = fate(basis, at);
  if (became === "many") return "unsure";
  if (became !== "one") return "add";
  const row = rows.find(
    ({ id, object }) =>
      !known.includes(id) && sent.some((body) => holds(body, object, object)),
  );
  return row ?? "add";
}

/**
 * What a new press knows, with no form open in between. Once the document on
 * screen is newer than an unanswered save, the user has seen what became of it.
 */
export function pressedAgain<T>(
  basis: Basis<T>,
  opened: T | null,
  shownVersion: number,
): Basis<T> {
  return basis.sentAt === null || shownVersion > basis.sentAt
    ? basisOf(opened)
    : { ...basis, opened };
}

/** After a verdict that lets the save go on: what is known now. */
export function settled<T>(
  basis: Basis<T>,
  { version, now }: StoredAt<T>,
  verdict: Exclude<Verdict, "theirs">,
): Basis<T> {
  const open = basis.sentAt !== null && version <= basis.sentAt;
  return open ? basis : basisOf(verdict === "ours" ? now : basis.opened);
}

/** About to send *body* at *version*. */
export function sending<T>(
  basis: Basis<T>,
  { version, rows }: StoredAt<T>,
  body: unknown,
): Basis<T> {
  const text = JSON.stringify(body);
  const known = basis.sent.some((sent) => JSON.stringify(sent) === text);
  return {
    ...basis,
    sent: known ? basis.sent : [...basis.sent, body],
    sentAt: version,
    ...(basis.opened === null && rows !== undefined
      ? { known: rows.map((row) => row.id) }
      : {}),
  };
}
