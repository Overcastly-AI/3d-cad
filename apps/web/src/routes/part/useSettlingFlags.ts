/**
 * VERB GATES THAT HOLD STILL WHILE A WRITE SETTLES (benchmark 2026-12, item 13:
 * "the shortcut missed once after a create, for O and for E").
 *
 * The Create/Modify verbs are gated on facts read from the evaluation and the
 * body mesh: `hasBody` is "the GLB is loaded", `hasSolvedSketch` is "the
 * evaluation reports a solved sketch". Both queries are keyed by content (the
 * tree version, the mesh id), so every write starts NEW queries with no data,
 * and for the second or so the part re-evaluates both facts read false. O
 * pressed in that window found Hole disabled and did nothing, and the digits
 * typed next went to the view shortcuts. The band's buttons greyed out for the
 * same window.
 *
 * A verb that was available stays available while the write settles, and
 * the gates return to the live facts once nothing is in flight. A flag only
 * ever HOLDS a true; it never invents one, so a part that has no body never
 * offers Hole.
 */
import { useRef } from "react";

/** `current`, with every flag that was true in `held` kept true while settling. */
export function settleFlags<T extends Record<string, boolean>>(
  current: T,
  held: T | null,
  settling: boolean,
): T {
  if (!settling || held === null) return current;
  const out = { ...current };
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (held[key] === true) out[key] = true as T[keyof T];
  }
  return out;
}

function sameFlags<T extends Record<string, boolean>>(a: T, b: T): boolean {
  return (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
}

export function useSettlingFlags<T extends Record<string, boolean>>(
  current: T,
  settling: boolean,
): T {
  const held = useRef<T | null>(null);
  const next = settleFlags(current, held.current, settling);
  // The same object while nothing changed, so it is safe in effect deps.
  if (held.current === null || !sameFlags(held.current, next)) {
    held.current = next;
  }
  return held.current;
}
