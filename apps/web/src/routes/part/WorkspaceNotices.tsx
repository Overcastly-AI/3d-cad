/**
 * The part workspace's status notices and alerts. Split out of
 * `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { RailDock } from "../../components/ChromeRail";
import { HudSeat } from "../../components/HudLane";
import { HistoryErrorAlert } from "../../components/HistoryErrorAlert";
import { useLoftImportNotice } from "../../features/loftImport";
import { useSketchStore } from "../../sketch/store";
import { draftAge } from "../sketchDraft";
import type { Appearances } from "./useAppearances";
import type { ActionFlags } from "./useActionFlags";
import type { TimelineHistory } from "./useTimelineHistory";
import type { PartBody } from "./usePartBody";
import type { SketchPersistence } from "./useSketchPersistence";
import type { TreeActions } from "./useTreeActions";

/**
 * The discrete actions' HUD notices: STEP import, flat pattern, and the
 * undo/redo failure alert.
 */
export function ActionNotices({
  actionFlags,
  timelineHistory,
}: {
  actionFlags: Pick<
    ActionFlags,
    | "importing"
    | "importError"
    | "setImportError"
    | "flatPatternBusy"
    | "flatPatternError"
    | "setFlatPatternError"
    | "drawingError"
    | "setDrawingError"
  >;
  timelineHistory: Pick<TimelineHistory, "historyError" | "setHistoryError">;
}) {
  const {
    importing,
    importError,
    setImportError,
    flatPatternBusy,
    flatPatternError,
    setFlatPatternError,
    drawingError,
    setDrawingError,
  } = actionFlags;
  const { historyError, setHistoryError } = timelineHistory;
  return (
    <>
      {importing ? (
        <div
          role="status"
          data-testid="import-step-status"
          className="absolute bottom-3 left-3 rounded-sm border border-hairline bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            Importing STEP
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            Reading the solid and building the base body.
          </span>
        </div>
      ) : importError !== null ? (
        <div
          role="alert"
          data-testid="import-step-error"
          className="absolute bottom-3 left-3 max-w-sm rounded-sm border border-flag bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
            Import failed
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            {importError}
          </span>
          <button
            type="button"
            onClick={() => setImportError(null)}
            data-testid="import-step-dismiss"
            className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {flatPatternBusy ? (
        <div
          role="status"
          data-testid="flat-pattern-status"
          className="absolute bottom-3 left-3 rounded-sm border border-hairline bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            Unfolding flat pattern
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            Laying the blank onto a drawing sheet.
          </span>
        </div>
      ) : flatPatternError !== null ? (
        <div
          role="alert"
          data-testid="flat-pattern-error"
          className="absolute bottom-3 left-3 max-w-sm rounded-sm border border-flag bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
            Flat pattern failed
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            {flatPatternError}
          </span>
          <button
            type="button"
            onClick={() => setFlatPatternError(null)}
            data-testid="flat-pattern-dismiss"
            className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          >
            Dismiss
          </button>
        </div>
      ) : null}
      {drawingError !== null ? (
        <div
          role="alert"
          data-testid="part-drawing-error"
          className="absolute bottom-3 left-3 max-w-sm rounded-sm border border-flag bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
            Drawing not created
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            {drawingError}
          </span>
          <button
            type="button"
            onClick={() => setDrawingError(null)}
            className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          >
            Dismiss
          </button>
        </div>
      ) : null}
      <HistoryErrorAlert
        error={historyError}
        onDismiss={() => setHistoryError(null)}
      />
    </>
  );
}

/**
 * The body's notices at the editor seat: regenerating, and unavailable. A
 * feature that failed is pinned above the browser instead (`BuildFailure`).
 */
export function BodyNotices({
  partBody,
}: {
  partBody: Pick<PartBody, "regenerating" | "regenFailed" | "retryBody">;
}) {
  const { regenerating, regenFailed, retryBody } = partBody;
  return (
    <>
      <RailDock side="left">
        {regenerating ? (
          <div
            role="status"
            data-testid="body-regenerating"
            className="rounded-sm border border-hairline bg-anvil px-3 py-2"
          >
            <span className="block font-display text-2xs uppercase tracking-[0.18em] text-gauge">
              Regenerating body
            </span>
            <span className="mt-1 block font-body text-xs text-mist">
              The mesh expired from the cache — re-evaluating the tree.
            </span>
          </div>
        ) : regenFailed ? (
          <div
            role="alert"
            data-testid="body-regen-failed"
            className="rounded-sm border border-flag bg-anvil px-3 py-2"
          >
            <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
              Body unavailable
            </span>
            <span className="mt-1 block font-body text-xs text-mist">
              The body mesh could not be regenerated.
            </span>
            <button
              type="button"
              onClick={retryBody}
              className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              Re-evaluate
            </button>
          </div>
        ) : null}
      </RailDock>
    </>
  );
}

/**
 * FLOW-A2's restored-draft note.
 */
export function DraftRestoredNote({
  sketchPersistence,
}: {
  sketchPersistence: Pick<
    SketchPersistence,
    "restoredDraft" | "setRestoredDraft"
  >;
}) {
  const { restoredDraft, setRestoredDraft } = sketchPersistence;
  // Once the sketch is saved or left, there is nothing for it to say.
  const sketching = useSketchStore((state) => state.mode !== "off");
  return (
    <>
      {restoredDraft !== null && sketching ? (
        <HudSeat
          at="draft"
          role="status"
          data-testid="sketch-draft-restored"
          className="flex items-center gap-3 border border-hairline bg-anvil/90 px-3 py-1.5 shadow-float backdrop-blur-sm"
        >
          <span className="shrink-0 font-display text-2xs uppercase tracking-[0.16em] text-brass">
            Draft restored
          </span>
          <span aria-hidden className="h-3 w-px shrink-0 bg-hairline" />
          <span className="min-w-0 font-body text-2xs text-gauge">
            <span className="font-data text-mist">
              {restoredDraft.entities}
            </span>{" "}
            {restoredDraft.entities === 1 ? "entity" : "entities"} from{" "}
            {draftAge(restoredDraft.savedAt)}, kept in this browser — Save
            sketch puts them in the part.
          </span>
          <button
            type="button"
            onClick={() => setRestoredDraft(null)}
            data-testid="sketch-draft-restored-dismiss"
            className="shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none hover:text-brass focus-visible:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          >
            Dismiss
          </button>
        </HudSeat>
      ) : null}
    </>
  );
}

/**
 * A failed tree action (rename/delete), or a look that was not saved once its
 * panel is closed; honest and dismissible.
 */
export function TreeActionErrorNote({
  treeActions,
  appearances,
}: {
  treeActions: Pick<TreeActions, "treeActionError" | "setTreeActionError">;
  appearances: Pick<Appearances, "open" | "error" | "clearError">;
}) {
  const message =
    treeActions.treeActionError ??
    (appearances.open ? null : appearances.error);
  const dismiss =
    treeActions.treeActionError === null
      ? appearances.clearError
      : () => treeActions.setTreeActionError(null);
  return (
    <>
      {message !== null ? (
        <div
          role="alert"
          data-testid="tree-action-error"
          className="absolute bottom-3 left-3 z-hud max-w-sm rounded-sm border border-flag bg-anvil px-3 py-2"
        >
          <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
            Action failed
          </span>
          <span className="mt-1 block font-body text-xs text-mist">
            {message}
          </span>
          <button
            type="button"
            onClick={dismiss}
            data-testid="tree-action-error-dismiss"
            className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </>
  );
}

/**
 * What a `.loft` import noticed without refusing (docs/FILE-FORMAT.md): a
 * hand-edited tree, a rebuilt volume that differs from the file's, features
 * that failed to rebuild. Shown on the part the import CREATED — the store
 * carries the warnings across the navigation — until dismissed.
 */
export function LoftImportNotice({ partId }: { partId: string }) {
  const notice = useLoftImportNotice();
  if (notice.partId !== partId || notice.warnings.length === 0) return null;
  return (
    <div
      role="alert"
      data-testid="loft-import-warnings"
      className="absolute bottom-3 left-3 max-w-sm rounded-sm border border-flag bg-anvil px-3 py-2"
    >
      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
        Imported with warnings
      </span>
      {notice.warnings.map((warning) => (
        <span
          key={warning.code}
          data-warning-code={warning.code}
          className="mt-1 block font-body text-xs text-mist"
        >
          {warning.message}
        </span>
      ))}
      <button
        type="button"
        onClick={notice.dismiss}
        data-testid="loft-import-dismiss"
        className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
      >
        Dismiss
      </button>
    </div>
  );
}
