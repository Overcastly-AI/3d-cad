/**
 * A dialog that saves a WHOLE object must not save over a change it never
 * showed. The version check alone does not catch one: a page re-reads its
 * document when its window gets the focus back, so by the time the user presses
 * OK the version is fresh while the form still holds what it was opened with.
 *
 * So a dialog keeps the object it opened from, and compares before it writes.
 * When it differs, nothing is written and the user is told; a second OK, from
 * what they now know, replaces the other change.
 */

/** Said when an OK would have replaced a change the user has not seen. */
export function changedElsewhereMessage(what: string): string {
  return `${what} was changed after you opened it, so nothing was saved. Press OK again to replace that change with yours, or Cancel to keep it.`;
}

/** Whether what is stored now is what the dialog opened from. A missing side
 * is not a change: a create has no object, and a deleted one is the server's
 * to refuse. */
export function sameStored(opened: unknown, now: unknown): boolean {
  if (opened == null || now == null) return true;
  return JSON.stringify(opened) === JSON.stringify(now);
}
