/**
 * Every edit of a laid-out drawing goes through one queue. Two edits made one
 * straight after the other are sent in order, each against the version the one
 * before it made, so the second is never refused as out of date.
 */
import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import type { DrawingTreeResponse, SheetResponse } from "../../api/drawings";

/** The drawing as it stands when an edit's turn comes. */
export interface DrawingNow {
  version: number;
  /** A sheet by id, or null once it is gone. */
  sheet: (id: string) => SheetResponse | null;
}

/** What a write answers: the version it made, and the sheet if it edited one. */
interface Saved {
  doc_version: number;
  sheet?: SheetResponse;
}

/** Queue an edit. `send` answers null when there is nothing to change. Resolves to
 * the version the edit made, or null when none was made. */
export type DrawingWrite = (
  send: (now: DrawingNow) => Promise<Saved | null | void>,
  failure: string,
) => Promise<number | null>;

/** Do something once every edit made so far has been saved or refused. */
export type InTurn = <T>(
  task: (now: DrawingNow) => Promise<T> | T,
) => Promise<T>;

export function useDrawingWrites(
  drawingId: string,
  queryClient: QueryClient,
  setActionError: (message: string | null) => void,
): { write: DrawingWrite; inTurn: InTurn } {
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The answer to our last write, for as long as the read of it is on its way.
  const last = useRef<(Saved & { drawingId: string }) | null>(null);

  const read = useCallback(
    () => queryClient.getQueryData<DrawingTreeResponse>(["drawing", drawingId]),
    [drawingId, queryClient],
  );
  const inTurn = useCallback<InTurn>(
    (task) => {
      const turn = queue.current.then(() => {
        const tree = read();
        const saved =
          last.current?.drawingId === drawingId ? last.current : null;
        const ahead =
          saved !== null && saved.doc_version > (tree?.doc_version ?? 0)
            ? saved
            : null;
        return task({
          version: ahead?.doc_version ?? tree?.doc_version ?? 0,
          sheet: (id) =>
            ahead?.sheet?.id === id
              ? ahead.sheet
              : (tree?.sheets.find((s) => s.sheet.id === id)?.sheet ?? null),
        });
      });
      // A task that fails is its caller's to report; the next one still runs.
      queue.current = turn.catch(() => undefined);
      return turn;
    },
    [drawingId, read],
  );
  const write = useCallback<DrawingWrite>(
    (send, failure) => {
      // Cleared by the edit, not by its turn: by then the message may be about
      // another edit that was refused just now.
      setActionError(null);
      return inTurn(async (now) => {
        try {
          const saved = await send(now);
          if (saved === null) return null;
          if (saved) last.current = { ...saved, drawingId };
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          return saved ? saved.doc_version : (read()?.doc_version ?? null);
        } catch (error) {
          setActionError(error instanceof Error ? error.message : failure);
          return null;
        }
      });
    },
    [drawingId, queryClient, setActionError, inTurn, read],
  );
  return { write, inTurn };
}
