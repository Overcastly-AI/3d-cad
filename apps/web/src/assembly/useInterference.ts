/**
 * The interference (clash) check: the same solve as evaluate, scanned for
 * overlapping pairs. Held by the workspace so one result drives the Clash
 * panel, the tree badges and the viewport.
 *
 * It tests what is ON SCREEN: the stored assembly, or, while a Joint is
 * pending, the joint's preview (ASM-CLASH-PREVIEW). A result belongs to the
 * world it was measured in, so it is dropped the moment that world changes,
 * including one still on its way.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  checkInterference,
  type EvaluateAssemblyRequest,
  type InterferenceResult,
} from "../api/assemblies";

export function useInterference(
  /** The assembly drawn now. */
  shown: EvaluateAssemblyRequest | null,
  /** Changes whenever `shown` describes a different world. */
  shownKey: string,
  /** The check starts: show where its result will appear. */
  show: (view: "clash") => void,
) {
  const [result, setResult] = useState<InterferenceResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const world = useRef(shownKey);
  useEffect(() => {
    world.current = shownKey;
    setResult(null);
    setError(null);
  }, [shownKey]);

  const run = useCallback(() => {
    if (shown === null || busy) return;
    const measured = world.current;
    show("clash");
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const found = await checkInterference(shown);
        if (world.current === measured) setResult(found);
      } catch (failure) {
        if (world.current !== measured) return;
        setError(
          failure instanceof Error
            ? failure.message
            : "The interference check could not be run.",
        );
      } finally {
        setBusy(false);
      }
    })();
  }, [shown, busy, show]);

  return { result, busy, error, run };
}
