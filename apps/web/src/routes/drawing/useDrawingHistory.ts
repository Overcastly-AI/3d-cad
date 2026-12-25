/**
 * Undo and redo on the drawing (DRAW-NO-UNDO), the way the part and the
 * assembly do it: history is server-side snapshots, `can_undo` / `can_redo` on
 * the drawing gate the buttons, and a step is a document edit under the same
 * version guard as every other write.
 */
import { useCallback, useRef, useState } from "react";

import {
  type DrawingTreeResponse,
  StaleDrawingVersionError,
  stepDrawingHistory,
} from "../../api/drawings";
import {
  type HistoryStepError,
  historyResyncNotice,
} from "../../components/HistoryErrorAlert";
import { executeHistoryStep, signedInUserId } from "../../lib/historyStep";
import { useGlobalKeys } from "../../lib/modalGate";
import { type HistoryStep, undoRedoStep } from "../../lib/undoRedoShortcut";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useDrawingHistory(
  { tree }: Pick<DrawingData, "tree">,
  { drawingId, queryClient, inTurn }: DrawingActionContext,
  {
    writing,
    lockReason,
    onRestored,
  }: {
    /** Another drawing write is in flight; history must not race its version. */
    writing: boolean;
    /** What owns the sheet right now (a dimension being placed), or null. */
    lockReason: string | null;
    /** The drawing changed under any pick in progress: put it down. */
    onRestored: () => void;
  },
) {
  const canUndo = tree?.can_undo ?? false;
  const canRedo = tree?.can_redo ?? false;
  // Steps pressed and not done yet. One that fails takes the rest with it: they
  // were meant for the drawing it would have made.
  const waiting = useRef(new Set<object>());
  const [historyError, setHistoryError] = useState<HistoryStepError | null>(
    null,
  );

  const run = useCallback(
    (step: HistoryStep) => {
      if (tree === undefined) return;
      // The buttons and `writing` tell of the drawing before the steps in flight.
      if (
        waiting.current.size === 0 &&
        (writing || !(step === "undo" ? canUndo : canRedo))
      ) {
        return;
      }
      const press = {};
      waiting.current.add(press);
      setHistoryError(null);
      const key = ["drawing", drawingId];
      // In the queue with every other edit: one made while the step is on its way
      // is sent against the version the step makes.
      void inTurn(async (now) => {
        const doc = queryClient.getQueryData<DrawingTreeResponse>(key);
        const possible = step === "undo" ? doc?.can_undo : doc?.can_redo;
        if (!waiting.current.has(press) || possible === false) {
          waiting.current.delete(press);
          return;
        }
        try {
          const outcome = await executeHistoryStep(step, {
            version: () => now.version,
            run: (s, expected) => stepDrawingHistory(drawingId, s, expected),
            versionOf: (doc) => doc.doc_version,
            adoptNoOp: (doc) => queryClient.setQueryData(key, doc),
            // The answer IS the restored drawing; the sheet re-composes off its
            // new version.
            onRestored: (doc) => {
              onRestored();
              queryClient.setQueryData(key, doc);
            },
            isStale: (error) => error instanceof StaleDrawingVersionError,
            resync: () => queryClient.invalidateQueries({ queryKey: key }),
            owner: signedInUserId,
          });
          if (outcome.kind !== "restored" && outcome.kind !== "noop") {
            waiting.current.clear();
          }
          if (outcome.kind === "failed") {
            setHistoryError({ step, message: outcome.message });
          } else if (outcome.kind === "stale") {
            setHistoryError(historyResyncNotice(step, "drawing"));
          }
        } finally {
          waiting.current.delete(press);
        }
      });
    },
    [
      writing,
      tree,
      canUndo,
      canRedo,
      drawingId,
      queryClient,
      inTurn,
      onRestored,
    ],
  );

  const undo = useCallback(() => run("undo"), [run]);
  const redo = useCallback(() => run("redo"), [run]);

  // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y. A focused text field keeps its own
  // undo, and a pick or placement in progress owns the keys, as the band says.
  useGlobalKeys(
    "drawing-history",
    lockReason !== null
      ? null
      : (event) => {
          const step = undoRedoStep(event, false);
          if (step === null) return;
          event.preventDefault();
          if (step === "undo") undo();
          else redo();
        },
  );

  return {
    historyError,
    dismissHistoryError: useCallback(() => setHistoryError(null), []),
    history: {
      canUndo,
      canRedo,
      // The buttons take presses while a step is in flight.
      hold: null,
      holdReason: writing ? "Saving…" : null,
      ...(lockReason !== null ? { lockReason } : {}),
      onUndo: undo,
      onRedo: redo,
    },
  };
}
