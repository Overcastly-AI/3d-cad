/**
 * Undo and redo on the drawing (DRAW-NO-UNDO), the way the part and the
 * assembly do it: history is server-side snapshots, `can_undo` / `can_redo` on
 * the drawing gate the buttons, and a step is a document edit under the same
 * version guard as every other write.
 */
import { useCallback, useRef, useState } from "react";

import {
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
  const [hold, setHold] = useState<HistoryStep | null>(null);
  const inFlight = useRef(false);
  const [historyError, setHistoryError] = useState<HistoryStepError | null>(
    null,
  );

  const run = useCallback(
    (step: HistoryStep) => {
      if (inFlight.current || writing || tree === undefined) return;
      inFlight.current = true;
      setHold(step);
      setHistoryError(null);
      const key = ["drawing", drawingId];
      // In the queue with every other edit: one made while the step is on its way
      // is sent against the version the step makes.
      void inTurn(async (now) => {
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
          if (outcome.kind === "failed") {
            setHistoryError({ step, message: outcome.message });
          } else if (outcome.kind === "stale") {
            setHistoryError(historyResyncNotice(step, "drawing"));
          }
        } finally {
          inFlight.current = false;
          setHold(null);
        }
      });
    },
    [writing, tree, drawingId, queryClient, inTurn, onRestored],
  );

  const undo = useCallback(() => {
    if (canUndo) run("undo");
  }, [canUndo, run]);
  const redo = useCallback(() => {
    if (canRedo) run("redo");
  }, [canRedo, run]);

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
      hold,
      holdReason: writing ? "Saving…" : null,
      ...(lockReason !== null ? { lockReason } : {}),
      onUndo: undo,
      onRedo: redo,
    },
  };
}
