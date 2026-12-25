/**
 * Saving a list that lives on the part's row (its materials, its colors). A
 * write replaces the whole list, so it is planned from the part as it is now:
 * what another window set elsewhere in the list stays, and where it set the very
 * thing this edit sets, nothing is written and the user is told
 * (`lib/saveRule.ts`).
 */
import { fetchPart, type PartResponse } from "../../api/parts";
import { changedMeanwhile } from "../../lib/saveEdit";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  saveOver,
} from "../../lib/saveOver";
import { pressedAgain } from "../../lib/saveRule";

/** An edit, made to one state of the part. */
export interface Planned<C> {
  /** What to store, or null when the part is that already. */
  change: C | null;
  /** It would replace something the user was not shown. */
  unseen: boolean;
}

/** What the last such save knew, in case it was never answered. */
export interface LastSave<C> {
  current: Basis<Planned<C> & { part: PartResponse }> | null;
}

/** An edit that cannot be made, for a reason the user can act on. */
export class EditRefusedError extends Error {}

/** Whether going from *now* to *next* replaces what differs from *shown*: each a
 * list by what it sets, and what that is set to. */
export function setsUnseen(
  shown: ReadonlyMap<string, string>,
  now: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
): boolean {
  return [...now.keys(), ...next.keys(), ...shown.keys()].some(
    (key) => next.get(key) !== now.get(key) && now.get(key) !== shown.get(key),
  );
}

/** Plan and save, once more if the part changed in between. Resolves to whether
 * anything was stored. */
export async function savePart<C>({
  partId,
  what,
  shown,
  last,
  plan,
  has,
  send,
}: {
  partId: string;
  /** The thing in the refusal: "This material". */
  what: string;
  /** The part on screen. */
  shown: PartResponse | undefined;
  last: LastSave<C>;
  /** Make the edit to *part*. *seen* is what this window last knew the part to
   * be: what it shows, or what it stored itself since. */
  plan: (
    part: PartResponse,
    seen: PartResponse | undefined,
  ) => Planned<C> | Promise<Planned<C>>;
  /** Whether *part* holds *change*, as this window sent it. */
  has: (change: C, part: PartResponse) => boolean;
  /** Answers the part as stored. */
  send: (change: C, version: number) => Promise<PartResponse>;
}): Promise<boolean> {
  type State = Planned<C> & { part: PartResponse };
  const known = last.current?.opened?.part;
  const onScreen = shown ?? ({ tree_version: 0 } as PartResponse);
  const opened = {
    part:
      known !== undefined && known.tree_version > onScreen.tree_version
        ? known
        : onScreen,
    change: null,
    unseen: false,
  };
  const basis = pressedAgain<State>(
    last.current ?? basisOf<State>(opened),
    opened,
    onScreen.tree_version,
  );
  last.current = basis;
  const seen = () => {
    const part = basis.opened?.part;
    return part === undefined || part.tree_version === 0 ? undefined : part;
  };
  let stored: PartResponse | undefined;
  let waiting: Pick<Basis<State>, "sent" | "sentAt"> | undefined;
  try {
    const saved = await saveOver<State, C | null, boolean>({
      doc: partId,
      basis,
      cached: undefined,
      fetch: async () => {
        const part = await fetchPart(partId);
        return {
          version: part.tree_version,
          now: { part, ...(await plan(part, seen())) },
        };
      },
      changed: (_, now) => now.unseen,
      holds: (sent, now) =>
        sent === null ? now.change === null : has(sent, now.part),
      payload: (now) => now?.change ?? null,
      send: async (version, change) => {
        if (change === null) {
          // Nothing is sent, so a save still on its way stays unanswered.
          const sent = basis.sent.filter((body) => body !== null);
          if (sent.length > 0) waiting = { sent, sentAt: version };
          return false;
        }
        stored = await send(change, version);
        return true;
      },
      landed: () => true,
      refusal: (now) =>
        new ChangedElsewhereError(what, now, changedMeanwhile(what)),
      retry: (error) => !(error instanceof EditRefusedError),
    });
    if (stored !== undefined && basis.opened !== null) {
      basis.opened = { ...basis.opened, part: stored };
    }
    if (waiting !== undefined) Object.assign(basis, waiting);
    return saved;
  } catch (error) {
    // Told, so the next press is from a user who has looked.
    if (error instanceof ChangedElsewhereError) last.current = null;
    throw error;
  }
}
