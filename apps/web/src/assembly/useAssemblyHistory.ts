/**
 * Undo and redo for an assembly. A step waits its turn: pressed while an edit
 * is still being saved, or an earlier step is on its way, it runs once that is
 * done. Dropping it would leave the user with an edit they took back.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  type AssemblyGraphResponse,
  redoAssembly,
  StaleAssemblyVersionError,
  undoAssembly,
} from "../api/assemblies";
import {
  historyResyncNotice,
  type HistoryStepError,
} from "../components/HistoryErrorAlert";
import { executeHistoryStep, signedInUserId } from "../lib/historyStep";
import type { HistoryStep } from "../lib/undoRedoShortcut";

const NONE: readonly HistoryStep[] = [];

export function useAssemblyHistory({
  assemblyId,
  graph,
  writing,
  writeError,
  refreshGraph,
  onRestored,
}: {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  /** Another edit is being saved, which holds until its result has been read. */
  writing: boolean;
  /** What the user was last told about an edit that failed. */
  writeError: string | null;
  refreshGraph: () => Promise<unknown>;
  /** The graph changed under whatever was picked or selected. */
  onRestored: () => void;
}) {
  const queryClient = useQueryClient();
  /** Which step is in flight (drives the honest hold caption), or null. */
  const [historyStep, setHistoryStep] = useState<HistoryStep | null>(null);
  const [historyError, setHistoryError] = useState<HistoryStepError | null>(
    null,
  );
  const [waiting, setWaiting] = useState(NONE);
  const dropWaiting = useCallback(() => setWaiting(NONE), []);
  const version = graph?.doc_version;

  const run = useCallback(
    async (step: HistoryStep, expected: number) => {
      setHistoryStep(step);
      setHistoryError(null);
      try {
        const outcome = await executeHistoryStep(step, {
          version: () => expected,
          run: (s, at) =>
            s === "undo"
              ? undoAssembly(assemblyId, at)
              : redoAssembly(assemblyId, at),
          versionOf: (g) => g.doc_version,
          // Nothing to step to: adopt the echoed graph (fresh can_undo and
          // can_redo). Its version is unchanged, so nothing is solved again.
          adoptNoOp: (g) =>
            queryClient.setQueryData(["assembly", assemblyId], g),
          onRestored: async () => {
            onRestored();
            await refreshGraph();
          },
          isStale: (error) => error instanceof StaleAssemblyVersionError,
          resync: () => refreshGraph().then(() => undefined),
          owner: signedInUserId,
        });
        // The steps after one that failed were meant for what it would have
        // made.
        if (outcome.kind !== "restored" && outcome.kind !== "noop")
          dropWaiting();
        if (outcome.kind === "failed")
          setHistoryError({ step, message: outcome.message });
        // The step never ran: the graph moved in another window. What is on
        // screen changes, so say that it was not the user's key.
        else if (outcome.kind === "stale")
          setHistoryError(historyResyncNotice(step, "assembly"));
      } finally {
        setHistoryStep(null);
      }
    },
    [assemblyId, queryClient, refreshGraph, onRestored, dropWaiting],
  );

  /** How things were when the edit in flight was sent. */
  const before = useRef<{ version?: number; error: string | null } | null>(
    null,
  );
  useEffect(() => {
    if (writing) {
      before.current ??= {
        error: writeError,
        ...(version === undefined ? {} : { version }),
      };
      return;
    }
    const sent = before.current;
    before.current = null;
    // Refused: the step was for an edit that never was, and would take back
    // the one before it.
    const refused =
      sent !== null &&
      (sent.version === version ||
        (writeError !== null && writeError !== sent.error));
    const [step, ...rest] = waiting;
    if (step === undefined || historyStep !== null) return;
    if (refused || graph === undefined) {
      dropWaiting();
      return;
    }
    setWaiting(rest);
    if (step === "undo" ? graph.can_undo : graph.can_redo)
      void run(step, graph.doc_version);
  }, [
    writing,
    writeError,
    version,
    graph,
    waiting,
    historyStep,
    run,
    dropWaiting,
  ]);
  useEffect(() => dropWaiting, [assemblyId, dropWaiting]);

  const press = useCallback(
    (step: HistoryStep) => setWaiting((now) => [...now, step]),
    [],
  );
  return {
    canUndo: graph?.can_undo ?? false,
    canRedo: graph?.can_redo ?? false,
    historyStep,
    historyError,
    dismissHistoryError: useCallback(() => setHistoryError(null), []),
    undo: useCallback(() => press("undo"), [press]),
    redo: useCallback(() => press("redo"), [press]),
    /** Something else has Ctrl+Z now. */
    dropWaiting,
  };
}
