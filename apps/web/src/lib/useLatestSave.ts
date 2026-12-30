/**
 * A choice that is saved as it is made. One save runs at a time; a choice made
 * meanwhile is saved next, and only the last one is, so a quick run through a
 * list ends on what was chosen last.
 */
import { useCallback, useRef, useState } from "react";

import { notSaved } from "./notSaved";

export function useLatestSave<T>({
  id,
  stored,
  save,
  what,
}: {
  /** The document it belongs to: a choice never follows you to another. */
  id: string;
  stored: T;
  /** Resolves once the stored value on screen is the saved one. */
  save: (value: T) => Promise<void>;
  /** What was not saved, if it fails: "The unit". */
  what: string;
}) {
  const [state, setState] = useState<{
    id: string;
    /** Chosen and not stored yet. */
    chosen?: { value: T };
    error?: string;
  }>({ id });
  const run = useRef<{ id: string; next: { value: T } | null } | null>(null);
  const choose = useCallback(
    (value: T) => {
      const running = run.current;
      if (running?.id === id) {
        running.next = { value };
        setState({ id, chosen: { value } });
        return;
      }
      if (value === stored) {
        setState({ id });
        return;
      }
      const own: { id: string; next: { value: T } | null } = {
        id,
        next: { value },
      };
      run.current = own;
      setState({ id, chosen: { value } });
      void (async () => {
        let error: string | undefined;
        let saved = stored;
        while (own.next !== null) {
          const { value: next } = own.next;
          own.next = null;
          if (next === saved) continue;
          error = undefined;
          try {
            await save(next);
            saved = next;
          } catch (failure) {
            error = notSaved(what, failure);
          }
        }
        // Another document may be open by now, with a choice of its own.
        if (run.current !== own) return;
        run.current = null;
        setState(error === undefined ? { id } : { id, error });
      })();
    },
    [id, stored, save, what],
  );
  const mine = state.id === id ? state : { id };
  return {
    /** What the control shows: the choice, before it is stored. */
    value: mine.chosen === undefined ? stored : mine.chosen.value,
    busy: mine.chosen !== undefined,
    error: mine.error ?? null,
    choose,
  };
}
