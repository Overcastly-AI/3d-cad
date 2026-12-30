/**
 * What the last settled solve said, kept while the next one runs: the tree must
 * not jump on every edit, and nothing has said yet that the fault is gone.
 */
import { useState } from "react";

export function useLastSettled<T>(
  /** Null while the solve on screen is superseded. */
  now: T | null,
  /** Another document starts afresh. */
  subject: string,
): T | null {
  const [held, setHeld] = useState<{ subject: string; value: T } | null>(null);
  const next =
    now !== null
      ? held?.subject === subject && held.value === now
        ? held
        : { subject, value: now }
      : held?.subject === subject
        ? held
        : null;
  if (next !== held) setHeld(next);
  return next?.value ?? null;
}
