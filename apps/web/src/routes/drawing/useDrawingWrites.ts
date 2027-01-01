/**
 * Every edit of a laid-out drawing goes through one queue. Two edits made one
 * straight after the other are sent in order, each against the version the one
 * before it made, so the second is never refused as out of date.
 */
import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import {
  type DrawingTreeResponse,
  fetchDrawing,
  type SheetResponse,
} from "../../api/drawings";
import { addNew, type EditOf, type NewOf, saveEdit } from "../../lib/saveEdit";
import type { Basis } from "../../lib/saveOver";

/** The drawing as it stands when an edit's turn comes. */
export interface DrawingNow {
  version: number;
  /** A sheet by id, or null once it is gone. */
  sheet: (id: string) => SheetResponse | null;
  /** The drawing as last read. */
  tree: DrawingTreeResponse | undefined;
}

/** A drawing just read, as {@link DrawingNow}. */
export const drawingNow = (tree: DrawingTreeResponse): DrawingNow => ({
  version: tree.doc_version,
  sheet: (id) => tree.sheets.find((s) => s.sheet.id === id)?.sheet ?? null,
  tree,
});

/** What a write answers: the version it made, and the sheet if it edited one. */
interface Saved {
  doc_version: number;
  sheet?: SheetResponse;
}

/** Something a drawing does not have yet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each has its own kind
export type NewInDrawing = NewOf<DrawingTreeResponse, any>;

/** Queue an edit. `send` answers null when there is nothing to change. Resolves to
 * the version the edit made, or null when none was made. `edit` says what it
 * replaces, so that another window's change to that is never written over, or what
 * it adds, so that it is not added twice when only the reply was lost. Without it, the edit is sent once as it is.
 * `waited`: the edit was made before this call, and a message that came up since is
 * about another one, so it stays. */
export type DrawingWrite = (
  send: (now: DrawingNow) => Promise<Saved | null | void>,
  failure: string,
  edit?: EditOf<DrawingTreeResponse> | NewInDrawing,
  waited?: boolean,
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
  const lastAdd = useRef<Basis<unknown> | null>(null);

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
          tree,
        });
      });
      // A task that fails is its caller's to report; the next one still runs.
      queue.current = turn.catch(() => undefined);
      return turn;
    },
    [drawingId, read],
  );
  const write = useCallback<DrawingWrite>(
    (send, failure, edit, waited = false) => {
      // Cleared by the edit, not by its turn: by then the message may be about
      // another edit that was refused just now.
      if (!waited) setActionError(null);
      return inTurn(async (now) => {
        try {
          // Sent again, it is from the drawing as read then.
          let at = now;
          const newest = async () => {
            const tree = await fetchDrawing(drawingId);
            at = drawingNow(tree);
            return tree;
          };
          const saved =
            edit === undefined || now.tree === undefined
              ? await send(now)
              : "rows" in edit
                ? await addNew<
                    DrawingTreeResponse,
                    unknown,
                    Awaited<ReturnType<typeof send>>
                  >({
                    doc: drawingId,
                    last: lastAdd,
                    add: edit,
                    // Behind our own last write, it does not say what is there.
                    shown:
                      now.version === now.tree.doc_version
                        ? now.tree
                        : undefined,
                    versionOf: (tree) => tree.doc_version,
                    fetch: newest,
                    send: () => send(at),
                    landed: (_, tree) => ({ doc_version: tree.doc_version }),
                  })
                : await saveEdit<
                    DrawingTreeResponse,
                    Awaited<ReturnType<typeof send>>
                  >({
                    doc: drawingId,
                    edit,
                    shown: now.tree,
                    version: now.version,
                    // As for something new: behind our own last write, the
                    // drawing here does not say what is there.
                    readFirst:
                      edit.was !== undefined &&
                      now.version !== now.tree.doc_version,
                    versionOf: (tree) => tree.doc_version,
                    fetch: newest,
                    send: () => send(at),
                    landed: (tree) => ({ doc_version: tree.doc_version }),
                  });
          if (saved === null) return null;
          if (saved) last.current = { ...saved, drawingId };
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          return saved ? saved.doc_version : (read()?.doc_version ?? null);
        } catch (error) {
          setActionError(error instanceof Error ? error.message : failure);
          // Show what it was refused over, or the next edit is refused too.
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          return null;
        }
      });
    },
    [drawingId, queryClient, setActionError, inTurn, read],
  );
  return { write, inTurn };
}
