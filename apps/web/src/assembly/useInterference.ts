/**
 * The interference (clash) check: the same solve as evaluate, scanned for
 * overlapping pairs. Held by the workspace so one result drives the Clash
 * panel, the tree badges and the viewport.
 */
import { useCallback, useEffect, useState } from "react";

import {
  checkInterference,
  type EvaluateAssemblyRequest,
  type InterferenceResult,
} from "../api/assemblies";

export function useInterference(
  evaluateRequest: EvaluateAssemblyRequest | null,
  docVersion: number,
  /** The check starts: show where its result will appear. */
  show: (view: "clash") => void,
) {
  const [result, setResult] = useState<InterferenceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Any graph edit re-solves the assembly, so a prior report (and its
  // highlight) is stale: drop it on every doc_version change.
  useEffect(() => {
    setResult(null);
    setError(null);
  }, [docVersion]);

  const run = useCallback(() => {
    if (evaluateRequest === null || busy) return;
    show("clash");
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        setResult(await checkInterference(evaluateRequest));
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : "The interference check could not be run.",
        );
      } finally {
        setBusy(false);
      }
    })();
  }, [evaluateRequest, busy, show]);

  return { result, busy, error, run };
}
