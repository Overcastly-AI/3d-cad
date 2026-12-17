/**
 * The fillet editor — a title-block strip anchored top-left of the viewport,
 * the same authoring seat the extrude/revolve/pattern editors use. Keyboard-
 * first: the radius field autofocuses, Enter commits, Escape cancels — the
 * sketcher's dimension grammar. Radius wears brass because it is THE parametric
 * handle of the feature.
 *
 * Edges are chosen one of two ways (the "Selection" toggle): "By rule" — the
 * geometric predicate cell (round everything / an axis), the fast path — or
 * "Pick edges", where the body's edges light up in the viewport and clicking
 * toggles which ones round. The picked set lives in the edge-pick store (shared
 * with the overlay); this editor reads its count and builds the ref-based
 * selector on submit. A picked-edge fillet is best-effort: a drastic upstream
 * change can move a picked edge (topological naming §10) — the copy says so.
 */
import {
  Panel,
  PanelActionCell,
  SegmentedControl,
  SelectField,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect } from "react";

import type { FilletParams } from "../api/parts";
import { useCommandBridge } from "../features/commandActions";
import { useEdgePickStore } from "../features/edgePickStore";
import { lengthInputValue } from "../units/length";
import { useDocumentLengthUnit } from "../units/documentUnit";
import {
  buildFilletParams,
  filletSubmitBlocker,
  EDGE_SELECTORS,
  type FilletForm,
  parseSizeMm,
  radiusError,
  type SelectionMode,
} from "../features/modify";
import { EdgePickChips } from "./EdgePickChips";
import { EditorCard } from "./EditorCard";
import { ValueField } from "./ValueField";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";
import type { MovedEdgeWarning } from "../features/subshapeResolution";
import { MovedEdgeNotice } from "./MovedEdgeNotice";

export interface FilletEditorProps {
  mode: "create" | "edit";
  /** The seed form (new-fillet defaults, or an existing fillet's params). */
  initial: FilletForm;
  /** The anchor for picked-edge refs — the last body-affecting feature's id. */
  bodyFeatureId: string | null;
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: FilletParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /**
   * The radius the viewport gauge is asserting, canonical mm (CRAFT-9a).
   *
   * CONTRACT beta, and both halves of it are here for a reason: the gauge draws
   * `live ?? value` and clears `live` on pointer-up, so an editor that takes
   * the gauge's `onChange` WITHOUT echoing the result back through this prop
   * leaves the arrow springing back to its starting length the instant you let
   * go, while this field shows the number you dragged to. The drag looks
   * perfect for its whole duration and breaks after every screenshot anybody
   * would take.
   */
  radiusOverride?: { mm: number } | null;
  /**
   * The live radius this form is carrying, canonical mm, or null when the field
   * does not parse. Feeds the viewport's rolling-ball preview — the same one
   * value, flowing out to the scene as `onChange` flows in from it.
   */
  onPreviewChange?: (mm: number | null) => void;
  /**
   * "Edge moved" (EDGE-RESOLVE-WARN-1): this feature's picked edge was
   * re-found only by adjacency on its last rebuild. Shown at the top of the
   * card with the re-pick action; null (or absent) says nothing.
   */
  movedEdge?: MovedEdgeWarning | null;
}

export function FilletEditor({
  movedEdge = null,
  mode,
  initial,
  bodyFeatureId,
  onSubmit,
  onCancel,
  saving,
  error,
  radiusOverride = null,
  onPreviewChange,
}: FilletEditorProps) {
  const unit = useDocumentLengthUnit();
  // Re-seeded on retarget; the viewport gauge writes the field. Both writes
  // land during render (`useGaugeFedForm`), so the field commits WITH the
  // override that carries it, never a commit behind the drawn gauge. Written in
  // the DOCUMENT unit through the same formatter the seed uses, so a dragged
  // radius and a typed one are indistinguishable afterwards — including on an
  // inch part, where the stored millimetres are not what the field shows.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(
      radiusOverride,
      (f: FilletForm, o) => ({
        ...f,
        radiusInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
  );

  // Feed the live preview; the cleanup clears it, so closing the editor
  // (unmount) never leaves line-work drawn on a body nothing is about to round.
  useEffect(() => {
    onPreviewChange?.(parseSizeMm(form.radiusInput, unit));
    return () => onPreviewChange?.(null);
  }, [form.radiusInput, unit, onPreviewChange]);

  const picked = useEdgePickStore((s) => s.picked);
  const overlayError = useEdgePickStore((s) => s.overlayError);
  const setPicking = useEdgePickStore((s) => s.setPicking);
  const clearPicks = useEdgePickStore((s) => s.clearPicks);

  const submit = useCallback(() => {
    const params = buildFilletParams(form, picked, bodyFeatureId, unit);
    if (params === null) return;
    onSubmit(params);
  }, [form, picked, bodyFeatureId, onSubmit, unit]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!saving) submit();
      }
    },
    [saving, submit],
  );

  const changeMode = useCallback(
    (next: SelectionMode) => {
      setForm((f) => ({ ...f, mode: next }));
      setPicking(next === "pick");
    },
    [setPicking],
  );

  // ONE computation, two readings (REASON-GATE-1): `canSubmit` is DEFINED as
  // "nothing is blocking", so a grey Save with an empty reason line is
  // unreachable rather than merely absent. Null while saving — the label says
  // that already.
  const blocker = saving
    ? null
    : filletSubmitBlocker(form, picked, bodyFeatureId, unit);
  const canSubmit = blocker === null && !saving;
  useCommandBridge(submit, canSubmit);

  // While EDGE PICKING is armed the card takes the right rail: at the left
  // editor seat it sits over the model, and its own footer then swallows
  // clicks aimed at a pick node underneath it — a gated `PanelActionCell`
  // keeps pointer events on purpose (it has to stay hoverable to explain
  // itself), so an overlapping card is now an unpickable edge, not just a
  // covered one. Measured 2026-07-30: the cube's top edge at (10, 0, 20) was
  // unclickable behind the greyed Apply cell.
  return (
    <EditorCard
      onKeyDown={onKeyDown}
      seat={form.mode === "pick" ? "right" : "left"}
      // THE ACTION ROW IS PINNED, not scrolled (REASON-GATE-1, the shape
      // `HoleEditor` has used since UI-REVIEW 2026-07-30 P1 and `HemEditor`
      // since HEM-1B). It used to ride inside the scrolling body, so at the
      // 1280x800 floor a tall form could put the commit action — and the
      // sentence explaining why it is grey — below the fold of its own card.
      // An explanation the stuck user has to scroll for is the defect wearing
      // a longer sentence.
      footer={
        <>
          {error ? (
            <p
              role="alert"
              data-testid="fillet-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="fillet-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              caption="Enter"
              data-testid="fillet-submit"
              aria-busy={saving}
              disabled={!canSubmit}
              // The reason takes the caption's line while gated and is wired as
              // the cell's `aria-describedby` — eye, pointer and screen reader
              // get the same sentence. `blocker` is null while SAVING: the
              // label already says so, and a second sentence saying it again
              // would be the one accessory to remove.
              disabledReason={blocker ?? undefined}
              onClick={submit}
            />
          </div>
        </>
      }
    >
      <Panel aria-label="Fillet" data-testid="fillet-editor">
        {movedEdge !== null ? (
          <MovedEdgeNotice
            warning={movedEdge}
            onRepick={() => useEdgePickStore.getState().repickMoved()}
            data-testid="edge-resolution-notice"
            repickTestId="edge-resolution-repick"
          />
        ) : null}
        <div>
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New fillet" : "Edit fillet"}
          </h2>
          <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
            <ValueField
              label="Radius"
              unit={unit}
              kind="length"
              pointer="/radius_mm"
              data-testid="fillet-radius"
              autoFocus
              value={form.radiusInput}
              error={radiusError(form.radiusInput, unit)}
              onValueChange={(value) =>
                setForm((f) => ({ ...f, radiusInput: value }))
              }
              onFocus={(e) => e.currentTarget.select()}
            />

            <SegmentedControl<SelectionMode>
              label="Selection"
              value={form.mode}
              onChange={changeMode}
              options={[
                {
                  value: "rule",
                  label: "By rule",
                  "data-testid": "fillet-mode-rule",
                },
                {
                  value: "pick",
                  label: "Pick edges",
                  "data-testid": "fillet-mode-pick",
                },
              ]}
            />

            {form.mode === "rule" ? (
              <SelectField
                label="Edges"
                data-testid="fillet-edges"
                value={form.edges}
                options={EDGE_SELECTORS.map((o) => ({
                  value: o.id,
                  label: o.label,
                }))}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    edges: e.target.value as FilletForm["edges"],
                  }))
                }
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between">
                  <span className="font-body text-xs text-gauge">Edges</span>
                  <button
                    type="button"
                    data-testid="fillet-pick-clear"
                    disabled={picked.length === 0}
                    onClick={clearPicks}
                    className="font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:text-gauge disabled:opacity-50"
                  >
                    Clear
                  </button>
                </div>
                <p
                  data-testid="selected-count"
                  aria-live="polite"
                  className="font-data text-base text-mist"
                >
                  {picked.length === 0
                    ? "No edges picked"
                    : picked.length === 1
                      ? "1 edge picked"
                      : `${picked.length} edges picked`}
                </p>
                <EdgePickChips unit={unit} data-testid="fillet-pick-chips" />
                <p className="font-body text-xs text-gauge">
                  Click an edge, or a face for all its edges. Double-click an
                  edge for its loop. A large upstream change can move a picked
                  edge.
                </p>
                {overlayError ? (
                  <p
                    role="alert"
                    data-testid="fillet-pick-error"
                    className="font-body text-xs text-flag"
                  >
                    {overlayError}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
