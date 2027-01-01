/**
 * The shared tree-write plumbing (fresh version, refresh, the in-flight
 * write facts of QA-R4) and the document settings.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useCallback, useEffect, useState } from "react";

import {
  type FeatureTreeResponse,
  fetchFeatureTree,
  fetchPart,
  updatePartSettings,
  type PartResponse,
} from "../../api/parts";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  type DocumentSettings,
  type SettingsAt,
  useDocumentSettings,
} from "../../lib/useDocumentSettings";
import { refreshTree, startRebuild } from "./rebuild";
import type { PartDocument } from "./usePartDocument";

type TreeWritesParams = Pick<
  PartDocument,
  "partId" | "queryClient" | "part" | "tree"
>;

const settingsAt = (part: PartResponse): SettingsAt => ({
  version: part.tree_version,
  settings: part,
});

export function useTreeWrites({
  partId,
  queryClient,
  part,
  tree,
}: TreeWritesParams) {
  /** Latest tree version, refetched if the query has none yet. */
  const freshTreeVersion = useCallback(async (): Promise<number> => {
    if (tree.data !== undefined) return tree.data.tree_version;
    return (await fetchFeatureTree(partId)).tree_version;
  }, [partId, tree.data]);

  const refreshTreeAndBody = useCallback(
    () => refreshTree(queryClient, partId),
    [partId, queryClient],
  );

  // ---------------------------------------------------------------------
  // WHAT THE WORKSPACE KNOWS BEFORE ITS CACHES DO (QA-R4).
  //
  // Every tree write ends in `refreshTreeAndBody`, and until those refetches
  // land, the part row and the feature tree still hold the PRE-write version —
  // which is the denominator `derivePartBuild` compares the evaluation against.
  // So for the whole length of a write the provenance test came out "current"
  // and every readout in the app confidently reported a superseded body:
  // measured at ~600-840 ms, the panel showing the PREVIOUS part's mass with
  // both status cells claiming to be up to date (QA-REVIEW 2026-08-27).
  //
  // Two facts close it, and they are independent on purpose:
  //  - `pending` — a write is in flight. True from the click, before any reply
  //    exists, because from the moment the app issues the write it KNOWS the
  //    body on screen is superseded; it is holding the mutation.
  //  - `version` — the `tree_version` a write RESPONSE reported. A provenance
  //    fact rather than a request state, so it keeps the derivation honest even
  //    where a caller forgets the flag, and it is the earliest the new
  //    denominator exists anywhere in the client.
  // Reset per part: a version from one part is not a fact about another.
  // ---------------------------------------------------------------------
  const [treeWrite, setTreeWrite] = useState<{
    pending: number;
    version: number | null;
  }>({ pending: 0, version: null });
  useEffect(() => {
    setTreeWrite({ pending: 0, version: null });
  }, [partId]);
  const beginTreeWrite = useCallback(() => {
    setTreeWrite((state) => ({ ...state, pending: state.pending + 1 }));
  }, []);
  /** Pair with `beginTreeWrite` in a `finally` — never on the success path. */
  const endTreeWrite = useCallback(() => {
    setTreeWrite((state) => ({
      ...state,
      pending: Math.max(0, state.pending - 1),
    }));
  }, []);
  /**
   * Call as soon as a write is answered: the rebuild starts here, and the tree
   * is read beside it. *features*: what the part has after the write, when that
   * may be another set than this window last read.
   * Monotonic, like the counter itself: a later write can only move it up.
   */
  const noteWrittenTreeVersion = useCallback(
    (version: number, features?: FeatureTreeResponse["features"]) => {
      startRebuild(queryClient, partId, version, features);
      setTreeWrite((state) => ({
        ...state,
        version: Math.max(state.version ?? version, version),
      }));
    },
    [partId, queryClient],
  );

  // The document's units and decimals. Nothing is rebuilt: every readout
  // formats again from what the DocumentUnitProvider then gives it.
  const cached = useCallback(() => {
    const part = queryClient.getQueryData<PartResponse>(["part", partId]);
    return part === undefined
      ? { version: 0, settings: DEFAULT_DOCUMENT_SETTINGS }
      : settingsAt(part);
  }, [partId, queryClient]);
  const fetchSettings = useCallback(
    async () => settingsAt(await fetchPart(partId)),
    [partId],
  );
  const send = useCallback(
    (change: Partial<DocumentSettings>, version: number) =>
      updatePartSettings(partId, change, version),
    [partId],
  );
  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["part", partId] });
    await queryClient.invalidateQueries({ queryKey: ["features", partId] });
  }, [partId, queryClient]);
  const settings = useDocumentSettings(part.data ?? DEFAULT_DOCUMENT_SETTINGS, {
    id: partId,
    cached,
    fetch: fetchSettings,
    send,
    refresh,
  });
  return {
    freshTreeVersion,
    refreshTreeAndBody,
    treeWrite,
    beginTreeWrite,
    endTreeWrite,
    noteWrittenTreeVersion,
    settings,
  };
}

export type TreeWrites = ReturnType<typeof useTreeWrites>;
