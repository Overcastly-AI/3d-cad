/**
 * Entering a sketch, importing a STEP body and toggling Measure.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { useMeasureStore } from "../../measure/store";
import { importStep } from "../../api/parts";
import { precheckStepFile, stepFeatureName } from "../../features/import";
import { withSaved } from "./rebuild";
import type { PartDocument } from "./usePartDocument";
import type { SketchPersistence } from "./useSketchPersistence";
import type { EditorSeat } from "./useEditorSeat";
import type { ActionFlags } from "./useActionFlags";
import type { TreeWrites } from "./useTreeWrites";

type WorkspaceActionsParams = Pick<PartDocument, "partId" | "begin"> &
  Pick<SketchPersistence, "setSyncError" | "lastSynced" | "failedRevision"> &
  Pick<EditorSeat, "setSelectedFeatureId" | "setEditor"> &
  Pick<ActionFlags, "setImporting" | "setImportError"> &
  Pick<
    TreeWrites,
    | "freshTreeVersion"
    | "refreshTreeAndBody"
    | "beginTreeWrite"
    | "endTreeWrite"
    | "noteWrittenTreeVersion"
  >;

export function useWorkspaceActions({
  partId,
  begin,
  setSyncError,
  lastSynced,
  failedRevision,
  setSelectedFeatureId,
  setEditor,
  setImporting,
  setImportError,
  freshTreeVersion,
  refreshTreeAndBody,
  beginTreeWrite,
  endTreeWrite,
  noteWrittenTreeVersion,
}: WorkspaceActionsParams) {
  const queryClient = useQueryClient();
  /** Enter sketch mode: reset the sync bookkeeping, drop any open editor. */
  const handleNewSketch = useCallback(() => {
    lastSynced.current = 0;
    failedRevision.current = null;
    setSyncError(null);
    setEditor(null);
    setSelectedFeatureId(null);
    setImportError(null);
    useMeasureStore.getState().deactivate();
    begin();
  }, [begin]);

  // STEP import: read the chosen file's bytes and POST them to the import route
  // as the base body (§2b). Client-side size/extension pre-checks give instant
  // feedback, but the server is the source of truth — its envelope message
  // (import_too_large / import_empty / import_not_step / import_with_prior_body)
  // is surfaced verbatim. On success the tree + evaluate + mesh refetch so the
  // imported body appears in BOTH the feature tree and the viewport (the #2
  // render path every other feature creation uses).
  const handleImportStep = useCallback(
    (file: File) => {
      useMeasureStore.getState().deactivate();
      setEditor(null);
      setSelectedFeatureId(null);
      setImportError(null);
      const preError = precheckStepFile(file);
      if (preError !== null) {
        setImportError(preError);
        return;
      }
      setImporting(true);
      beginTreeWrite();
      void (async () => {
        try {
          const bytes = await file.arrayBuffer();
          const response = await importStep(
            partId,
            bytes,
            stepFeatureName(file.name),
            await freshTreeVersion(),
          );
          noteWrittenTreeVersion(
            response.tree_version,
            withSaved(queryClient, partId, response.feature),
          );
          setSelectedFeatureId(response.feature.id);
          await refreshTreeAndBody();
        } catch (error) {
          setImportError(
            error instanceof Error
              ? error.message
              : "The STEP file could not be imported.",
          );
        } finally {
          setImporting(false);
          endTreeWrite();
        }
      })();
    },
    [
      partId,
      queryClient,
      freshTreeVersion,
      refreshTreeAndBody,
      beginTreeWrite,
      endTreeWrite,
      noteWrittenTreeVersion,
    ],
  );

  /** Toggle the Measure tool; arming it drops any open feature editor. */
  const toggleMeasure = useCallback(() => {
    const store = useMeasureStore.getState();
    if (store.active) {
      store.deactivate();
      return;
    }
    setEditor(null);
    setSelectedFeatureId(null);
    store.activate();
  }, []);
  return { handleNewSketch, handleImportStep, toggleMeasure };
}

export type WorkspaceActions = ReturnType<typeof useWorkspaceActions>;
