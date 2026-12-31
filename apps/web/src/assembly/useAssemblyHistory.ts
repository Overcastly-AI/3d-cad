/**
 * Undo and redo for an assembly. A step waits its turn: pressed while an edit
 * is still being saved, or an earlier step is on its way, it runs once that is
 * done. Dropping it would leave the user with an edit they took back. It is for
 * what was on screen, and what this window made of that since: once another
 * window's edit is on top, it is dropped and the user is told.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  type AssemblyGraphResponse,
  redoAssembly,
  StaleAssemblyVersionError,
  undoAssembly,
} from "../api/assemblies";
import { onlyOwnSince } from "../api/ownWrites";
import {
  historyResyncNotice,
  type HistoryStepError,
} from "../components/HistoryErrorAlert";
import { executeHistoryStep, signedInUserId } from "../lib/historyStep";
import type { HistoryStep } from "../lib/undoRedoShortcut";

interface Waiting {
  step: HistoryStep;
  /** The version it was pressed for. */
  version: number;
}
const NONE: readonly Waiting[] = [];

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
      // What an earlier step had to leave is still news: pressing on for it is
      // not reading it.
      setHistoryError((now) => (now?.tone === "kept" ? now : null));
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
          onRestored: async (g) => {
            onRestored();
            // The steps behind it are for what it made.
            setWaiting((now) =>
              now.map((next) => ({
                ...next,
                version: Math.max(next.version, g.doc_version),
              })),
            );
            if (g.notice != null)
              setHistoryError({ step, tone: "kept", message: g.notice });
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
    const [next, ...rest] = waiting;
    if (next === undefined || historyStep !== null) return;
    if (refused || graph === undefined) {
      dropWaiting();
      return;
    }
    const { step } = next;
    if (!onlyOwnSince(assemblyId, next.version, graph.doc_version)) {
      dropWaiting();
      setHistoryError(historyResyncNotice(step, "assembly"));
      return;
    }
    setWaiting(rest);
    if (step === "undo" ? graph.can_undo : graph.can_redo)
      void run(step, graph.doc_version);
  }, [
    assemblyId,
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
    (step: HistoryStep) => {
      if (version === undefined) return;
      setWaiting((now) => [...now, { step, version }]);
    },
    [version],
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
