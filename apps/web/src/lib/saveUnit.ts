/**
 * Saving a document's length unit under the save rule (`saveRule.ts`): one that
 * another window chose since is not replaced unseen, and a choice whose reply
 * was lost is this window's own.
 */
import type { LengthUnit } from "@loft/design";

import { isRefusal, isStale } from "../api/envelope";
import { changedMeanwhile } from "./saveEdit";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  saveOver,
} from "./saveOver";
import { pressedAgain } from "./saveRule";

/** The unit of a document at one version. */
export interface UnitAt {
  version: number;
  unit: LengthUnit;
}

/** What the last choice knew, in case it was never answered. */
export interface LastUnit {
  current: Basis<LengthUnit> | null;
}

export async function saveUnit({
  doc,
  last,
  shown,
  next,
  fetch,
  send,
}: {
  /** The id of the document. */
  doc: string;
  last: LastUnit;
  /** The unit on screen, and the version it was read at. */
  shown: UnitAt;
  next: LengthUnit;
  fetch: () => Promise<UnitAt>;
  send: (unit: LengthUnit, version: number) => Promise<unknown>;
}): Promise<void> {
  const basis = pressedAgain(
    last.current ?? basisOf(shown.unit),
    shown.unit,
    shown.version,
  );
  last.current = basis;
  try {
    await saveOver<LengthUnit, LengthUnit, unknown>({
      doc,
      basis,
      cached: undefined,
      fetch: async () => {
        const { version, unit } = await fetch();
        return { version, now: unit };
      },
      changed: (opened, now) => opened !== now,
      holds: (sent, now) => sent === now,
      payload: () => next,
      send: (version, unit) => send(unit, version),
      landed: () => null,
      refusal: (now) =>
        new ChangedElsewhereError(
          "The unit",
          now,
          changedMeanwhile("The unit"),
        ),
      retry: (error) => isStale(error) || !isRefusal(error),
    });
  } catch (error) {
    // Told, so the next choice is from a user who has looked.
    if (error instanceof ChangedElsewhereError) last.current = null;
    throw error;
  }
}
