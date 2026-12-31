/**
 * The shell editor — a title-block strip anchored top-left of the viewport, the
 * same authoring seat the fillet/chamfer editors use. Keyboard-first: the
 * thickness field autofocuses, Enter commits, Escape cancels — the sketcher's
 * dimension grammar. Thickness wears brass because it is THE parametric handle
 * of the feature.
 *
 * A shell always picks faces to open: the body's planar faces light up in the
 * viewport and clicking toggles which ones are left open. The honest copy names
 * the meaningful default — no faces open is a fully SEALED hollow (a closed
 * cavity), not an incomplete selection — so an engineer knows Create is valid
 * with zero picks. The picked-open set lives in the face-pick store (shared with
 * the overlay); this editor reads its count and builds the params on submit.
 */
import {
  Panel,
  PanelActionCell,
  SegmentedControl,
  type SegmentOption,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect } from "react";

import type { ShellParams } from "../api/parts";
import { useCommandBridge } from "../features/commandActions";
import { type Unpicked, useFacePickStore } from "../features/facePickStore";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { lengthInputValue } from "../units/length";
import {
  buildShellParams,
  parseThicknessMm,
  shellSubmitBlocker,
  type ShellForm,
  type ShellType,
  thicknessError,
} from "../features/shell";
import { EditorCard } from "./EditorCard";
import { ValueField } from "./ValueField";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";

export interface ShellEditorProps {
  mode: "create" | "edit";
  /** The seed form (new-shell defaults, or an existing shell's params). */
  initial: ShellForm;
  /** The anchor for picked-open face refs — the last body-affecting feature. */
  bodyFeatureId: string | null;
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: ShellParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /**
   * A thickness asserted by the viewport gauge (CRAFT-9b).
   *
   * Boxed (`{ mm }`) so dragging back to a number the field already holds still
   * arrives — a bare number would compare equal and React would swallow the
   * update, which is the difference between "drag out to 8 and back to 2"
   * leaving the field at 2 and leaving it at whatever it was before the
   * gesture.
   */
  thicknessOverride?: { mm: number } | null;
  /**
   * The live thickness in canonical mm, published on every keystroke so the
   * viewport can seat its gauge and draw the wall the shell will leave. Null
   * while the field is empty or unparseable — there is no honest preview of
   * "2q".
   *
   * The FIELD IS NOT REPLACED by the gauge and must not be: the panel's number
   * is the exact path, the gauge is the fast one, and they are one value read
   * twice.
   */
  onThicknessChange?: (mm: number | null) => void;
}

/**
 * Inside corners: sharp (the walls extended until they meet, the mainstream
 * default) or rounded at the wall thickness. Only a concave edge differs.
 */
const CORNER_OPTIONS: ReadonlyArray<SegmentOption<ShellType>> = [
  {
    value: "sharp",
    label: "Sharp",
    "data-testid": "shell-corners-sharp",
    "aria-label": "Inside corners: sharp",
  },
  {
    value: "rounded",
    label: "Rounded",
    "data-testid": "shell-corners-rounded",
    "aria-label": "Inside corners: rounded",
  },
];

/** The live open-count line — names the sealed-vs-open default honestly. */
function openCountText(count: number): string {
  if (count === 0) return "No faces open — a sealed hollow";
  if (count === 1) return "1 face open";
  return `${count} faces open`;
}

/** What became of the face clicked before the command opened. */
const UNPICKED_TEXT: Record<Unpicked, string> = {
  changed: "The part changed. Click the face again.",
  unread: "The face could not be read. Click it again.",
  curved: "The selected face is curved. Only flat faces can be opened.",
};

export function ShellEditor({
  mode,
  initial,
  bodyFeatureId,
  onSubmit,
  onCancel,
  saving,
  error,
  thicknessOverride = null,
  onThicknessChange,
}: ShellEditorProps) {
  const unit = useDocumentLengthUnit();
  // THE ECHO (direction contract β). The gauge renders `live ?? value` and drops
  // `live` on pointer-up, so unless this field is fed back into the gauge's
  // `value` the arrow springs to its old length the instant you let go — while
  // the panel shows the number you dragged to. The drag is correct for its
  // whole duration and the defect fires after every screenshot anyone would
  // take, which is why it has its own named contract.
  //
  // Written in the DOCUMENT unit through the formatter the seed uses, so a
  // dragged value and a typed one are indistinguishable afterwards — including
  // on an inch part, where the stored millimetres are not what the field shows.
  // Re-seeded on retarget, and both writes land during render
  // (`useGaugeFedForm`), so the field commits WITH the override that carries
  // it — never a commit behind the drawn gauge.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(
      thicknessOverride,
      (f: ShellForm, o) => ({
        ...f,
        thicknessInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
  );

  // Feed the gauge and its preview; the cleanup clears them, so closing the
  // editor (unmount) never leaves an instrument standing on the model.
  useEffect(() => {
    onThicknessChange?.(parseThicknessMm(form.thicknessInput, unit));
    return () => onThicknessChange?.(null);
  }, [form.thicknessInput, unit, onThicknessChange]);

  const picked = useFacePickStore((s) => s.picked);
  const awaited = useFacePickStore((s) => s.awaited !== null);
  const unpicked = useFacePickStore((s) => s.unpicked);
  const overlayError = useFacePickStore((s) => s.overlayError);
  const clearPicks = useFacePickStore((s) => s.clearPicks);

  // The user asked for this face open: a sealed hollow is not what they get
  // until they say so.
  const unanswered = awaited
    ? "Reading the selected face."
    : unpicked === "changed" || unpicked === "unread"
      ? UNPICKED_TEXT[unpicked]
      : null;

  const submit = useCallback(() => {
    const params = buildShellParams(form, picked, bodyFeatureId, unit);
    if (params === null || unanswered !== null) return;
    onSubmit(params);
  }, [form, picked, unanswered, bodyFeatureId, onSubmit, unit]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!saving) submit();
      }
    },
    [saving, submit],
  );

  // ONE computation, two readings (REASON-GATE-1): `canSubmit` is DEFINED as
  // "nothing is blocking", so a grey Save with an empty reason line is
  // unreachable rather than merely absent. Null while saving — the label says
  // that already.
  const blocker = saving
    ? null
    : (unanswered ?? shellSubmitBlocker(form, picked, bodyFeatureId, unit));
  const canSubmit = blocker === null && !saving;
  useCommandBridge(submit, canSubmit);

  return (
    <EditorCard
      onKeyDown={onKeyDown}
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
              data-testid="shell-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="shell-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              caption="Enter"
              data-testid="shell-submit"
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
      <Panel aria-label="Shell" data-testid="shell-editor">
        <div>
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New shell" : "Edit shell"}
          </h2>
          <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
            <ValueField
              label="Thickness"
              unit={unit}
              kind="length"
              pointer="/thickness_mm"
              data-testid="shell-thickness"
              gauge="shell-thickness"
              autoFocus
              value={form.thicknessInput}
              error={thicknessError(form.thicknessInput, unit)}
              onValueChange={(value) =>
                setForm((f) => ({ ...f, thicknessInput: value }))
              }
              onFocus={(e) => e.currentTarget.select()}
            />

            <SegmentedControl
              label="Inside corners"
              value={form.shellType}
              options={CORNER_OPTIONS}
              onChange={(shellType) => setForm((f) => ({ ...f, shellType }))}
            />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between">
                <span className="font-body text-xs text-gauge">
                  Faces to open
                </span>
                <button
                  type="button"
                  data-testid="shell-pick-clear"
                  disabled={picked.length === 0 && unanswered === null}
                  onClick={clearPicks}
                  className="font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:text-gauge disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
              <p
                data-testid="shell-open-count"
                aria-live="polite"
                className="font-data text-base text-mist"
              >
                {awaited
                  ? "Reading the face…"
                  : (unanswered ?? openCountText(picked.length))}
              </p>
              {unpicked === "curved" ? (
                <p
                  role="status"
                  data-testid="shell-curved"
                  className="font-body text-xs text-mist"
                >
                  {UNPICKED_TEXT.curved}
                </p>
              ) : null}
              <p className="font-body text-xs text-gauge">
                Click faces in the view to leave those sides open. Pick none for
                a fully enclosed hollow.
              </p>
              {overlayError ? (
                <p
                  role="alert"
                  data-testid="shell-pick-error"
                  className="font-body text-xs text-flag"
                >
                  {overlayError}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
