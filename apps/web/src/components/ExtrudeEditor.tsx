/**
 * The extrude editor — a title-block strip docked in the left chrome rail, the
 * same seat the sketch strip uses (you author a sketch OR a feature, never
 * both, so they share one "authoring lives here" anchor and the viewport keeps
 * the pixels). Keyboard-first: the distance field autofocuses, Enter commits,
 * Escape cancels — the sketcher's dimension grammar. Distance wears brass
 * because it is THE parametric handle of the feature, matching the sketcher's
 * driving dimensions.
 *
 * DENSITY (FB-19, founder photo 2026-08-01: "chrome is too sparse"). This card
 * spent six full-width rows on five short values — every caption stacked over
 * its control, the two 2-state toggles a caption line each, and a helper
 * sentence permanently resident under Direction. The anatomy is now the title
 * block's own: caption BESIDE control (`FieldRow`), the two toggles sharing one
 * label-less row (their segments name themselves), and the sweep note behind a
 * balloon affordance — except when it warns, which is never hidden.
 *
 * Nothing was compacted below the product's floor: every control on the card is
 * a 24px target (`target.dense`, WCAG 2.2 SC 2.5.8) and Distance keeps the 32px
 * comfortable target it earns as the one thing the modeller came to type.
 */
import {
  Checkbox,
  FieldRow,
  formatLength,
  Panel,
  PanelActionCell,
  SegmentedControl,
  type SegmentOption,
  SelectField,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect, useRef } from "react";

import { useCommandBridge } from "../features/commandActions";
import { lengthInputValue } from "../units/length";
import { useDocumentLengthUnit } from "../units/documentUnit";
import type { ExtrudeParams } from "../api/parts";
import {
  type DatumFacePick,
  type DatumFaceSlot,
  type DatumRef,
  EMPTY_MIDPLANE_SIDE,
  faceMidplaneSide,
  midplaneSideOptions,
  refMidplaneSide,
} from "../features/datum";
import {
  extrudeSubmitBlocker,
  describeExtrudeDirection,
  distanceError,
  type ExtrudeDirection,
  type ExtrudeExtent,
  type ExtrudeForm,
  type ExtrudeOperation,
  type ExtrudePreviewState,
  extrudeParamsFromForm,
  extrudePreviewState,
  legacyExtrudeTwist,
  optionProvenance,
  extrudeDistanceMm,
  extentHasDirection,
  extentOptions,
  type PlaneProvenance,
  UNTIL_EXTENTS,
  type ProfileOption,
  withDirection,
  withOperation,
  withProfile,
} from "../features/extrude";
import { MidplaneSideField } from "./DatumEditor";
import { EditorCard } from "./EditorCard";
import { type CutBodiesContext, ObjectsToCut } from "./ObjectsToCut";
import { ValueField } from "./ValueField";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";

export interface ExtrudeEditorProps {
  mode: "create" | "edit";
  /** Sketch features the extrude may consume, in build order. */
  profiles: readonly ProfileOption[];
  /** The seed form (new-extrude defaults, or an existing extrude's params). */
  initial: ExtrudeForm;
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: ExtrudeParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /**
   * Live preview projection of the form as the user types (UI-REVIEW #8) — the
   * viewport draws a ghost of the result before Save. Fired null on any
   * incomplete form and once on unmount (the ghost never lingers past close).
   */
  onPreviewChange?: (preview: ExtrudePreviewState | null) => void;
  /**
   * A distance set by DIRECT MANIPULATION — the viewport's depth gauge (T-23).
   *
   * The drag and the field are ONE value, and this is the seam that makes that
   * true rather than approximately true: the handle reports millimetres, the
   * form takes them, and the ghost redraws from the form. There is no second
   * copy of the depth anywhere, so the two controls cannot disagree.
   *
   * Boxed (`{ mm }`) so dragging back to a number the field already holds still
   * arrives — a bare number would compare equal and the update would be
   * swallowed.
   */
  depthOverride?: { mm: number } | null;
  /**
   * The part's bodies and the ones this cut met on its last rebuild, for
   * the Objects To Cut list (CUT-OBJECTS-TO-CUT). Absent: no list.
   */
  objectsToCut?: CutBodiesContext;
  /**
   * The To Face picker (EXTRUDE-EXTENTS): earlier datums for its dropdown, and
   * the datum editor's face pick, slot `extrude-to-face` (the same overlay,
   * anchor and nonce guard). Absent: origin planes only, no face pick.
   */
  datumRefs?: readonly DatumRef[];
  canPickFace?: boolean;
  activeFacePickSlot?: DatumFaceSlot | null;
  onToggleFacePick?: (slot: DatumFaceSlot) => void;
  facePick?: DatumFacePick | null;
  facePickError?: string | null;
}

// No `icon` on these four: they render in a DENSE segmented control, which
// spends the glyph's width on the word instead (see `SegmentedControl`, and the
// 46.1px-in-45.5px measurement that decided it). Passing one anyway would be
// configuration nothing reads.
const OPERATIONS: ReadonlyArray<SegmentOption<ExtrudeOperation>> = [
  {
    value: "add",
    label: "Add",
    "data-testid": "extrude-op-add",
    "aria-label": "Operation: Add",
  },
  {
    value: "cut",
    label: "Cut",
    "data-testid": "extrude-op-cut",
    "aria-label": "Operation: Cut",
  },
];

const DIRECTIONS: ReadonlyArray<SegmentOption<ExtrudeDirection>> = [
  {
    value: "normal",
    label: "Normal",
    "data-testid": "extrude-dir-normal",
    "aria-label": "Direction: Normal",
  },
  {
    value: "reverse",
    label: "Reverse",
    "data-testid": "extrude-dir-reverse",
    "aria-label": "Direction: Reverse",
  },
];

/**
 * The one sweep state that is a WARNING rather than a description: a CUT
 * running along a face-seated sketch's normal leaves the solid immediately and
 * removes nothing (FB-4 — "I select a sketch do a cut it somehow misses
 * everything going a different way"). A warning is never hidden behind the note
 * affordance, so the row has to be able to tell the two apart.
 *
 * Derived from the same three inputs as {@link describeExtrudeDirection} rather
 * than by sniffing its sentence, and pinned to it by
 * `ExtrudeEditor.test.tsx` over all eight combinations — so the day the wording
 * changes, the test says so instead of the warning silently going quiet.
 */
export function sweepRemovesNothing(
  operation: ExtrudeOperation,
  direction: ExtrudeDirection,
  provenance: PlaneProvenance,
  extent: ExtrudeExtent = "one_side",
): boolean {
  // A symmetric cut always reaches half its depth into the face's material,
  // and the both-ways and to-a-face extents have no side to get wrong.
  if (!extentHasDirection(extent)) return false;
  return provenance === "face" && operation === "cut" && direction === "normal";
}

export function ExtrudeEditor({
  mode,
  profiles,
  initial,
  onSubmit,
  onCancel,
  saving,
  error,
  onPreviewChange,
  depthOverride = null,
  objectsToCut,
  datumRefs = [],
  canPickFace = false,
  activeFacePickSlot = null,
  onToggleFacePick,
  facePick = null,
  facePickError = null,
}: ExtrudeEditorProps) {
  const unit = useDocumentLengthUnit();
  // The re-seed on retarget and the gauge's write both happen DURING RENDER
  // (`useGaugeFedForm`), so the field commits with the override that carries
  // its value rather than one commit behind the drawn rod. The gauge's write is
  // in the DOCUMENT unit through the same formatter the seed uses, so a dragged
  // value and a typed one are indistinguishable afterwards — including on an
  // inch part, where the stored millimetres are not what the field shows — and
  // is re-written on a unit change.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(
      depthOverride,
      (f: ExtrudeForm, o) => ({
        ...f,
        distanceInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
  );

  // Feed the live ghost: every form/unit change re-projects the preview; the
  // cleanup clears it so closing the editor (unmount) never leaves a ghost.
  useEffect(() => {
    onPreviewChange?.(extrudePreviewState(form, unit));
    return () => onPreviewChange?.(null);
  }, [form, unit, onPreviewChange]);

  // Fold each To Face pick in exactly once (the datum editor's nonce guard).
  const lastPickNonce = useRef<number | null>(null);
  useEffect(() => {
    if (facePick === null || facePick.slot !== "extrude-to-face") return;
    if (lastPickNonce.current === facePick.nonce) return;
    lastPickNonce.current = facePick.nonce;
    setForm((f) => ({ ...f, toFace: faceMidplaneSide(facePick.face) }));
  }, [facePick, setForm]);

  const submit = useCallback(() => {
    // The STORED distance, exactly, while the field is untouched (a no-op Save
    // round-trips every stored number; `storedNumber.ts`).
    const distance = extrudeDistanceMm(form, unit);
    if (distance === null || form.profileFeatureId === "") return;
    // Over the STORED params, never instead of them: a field this editor does
    // not show (a legacy twist) must survive an edit of one it does.
    onSubmit(extrudeParamsFromForm(form, distance));
  }, [form, onSubmit, unit]);

  // A stored LEGACY twist, said once, read-only (TWIST-TO-SWEEP). Its axis
  // point is read in the document's unit, never as the raw float the row
  // stores.
  const legacyTwist = legacyExtrudeTwist(form.stored);
  const legacyTwistText =
    legacyTwist === null
      ? null
      : `Twisted ${legacyTwist.deg}°${
          legacyTwist.centre === null
            ? ""
            : ` about (${formatLength(legacyTwist.centre.x, unit, {
                unitSuffix: false,
              })}, ${formatLength(legacyTwist.centre.y, unit, {
                unitSuffix: false,
              })}) ${unit}`
        } (legacy). Use Sweep for new twists.`;

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!saving) submit();
      }
    },
    [saving, submit],
  );

  // The seat of the CHOSEN profile — a sketch on a model face knows which side
  // the material is on, a datum plane does not (FB-4). Read from the offered
  // options so retargeting the profile re-reads it.
  const provenance = optionProvenance(profiles, form.profileFeatureId);
  const distanceMsg = distanceError(form.distanceInput, unit);
  // ONE computation, two readings (REASON-GATE-1): `canSubmit` is DEFINED as
  // "nothing is blocking", so a grey Save with an empty reason line is
  // unreachable rather than merely absent. Null while saving — the label says
  // that already.
  const blocker = saving ? null : extrudeSubmitBlocker(form, unit);
  const canSubmit = blocker === null && !saving;
  useCommandBridge(submit, canSubmit);
  const profileName =
    profiles.find((p) => p.id === form.profileFeatureId)?.name ?? "—";
  const sweepNote = describeExtrudeDirection(
    form.operation,
    form.direction,
    provenance,
    form.extent,
  );
  const sweepWarns = sweepRemovesNothing(
    form.operation,
    form.direction,
    provenance,
    form.extent,
  );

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
              data-testid="extrude-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="extrude-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              caption="Enter"
              data-testid="extrude-submit"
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
      <Panel aria-label="Extrude" data-testid="extrude-editor">
        <div>
          <h2 className="px-3 pb-1 pt-2 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New extrude" : "Edit extrude"}
          </h2>
          <div className="pb-1">
            {profiles.length > 1 ? (
              <SelectField
                label="Profile"
                layout="inline"
                data-testid="extrude-profile"
                value={form.profileFeatureId}
                options={profiles.map((p) => ({ value: p.id, label: p.name }))}
                onChange={(e) => {
                  const id = e.target.value;
                  setForm((f) =>
                    withProfile(f, id, optionProvenance(profiles, id)),
                  );
                }}
              />
            ) : (
              // One profile is not a choice, so it is not a control: a stamped
              // value cell in the same row shape the picker would take.
              <FieldRow label="Profile">
                <span
                  className="truncate font-data text-md text-mist"
                  data-testid="extrude-profile"
                >
                  {profileName}
                </span>
              </FieldRow>
            )}

            {UNTIL_EXTENTS.has(form.extent) ? null : (
              <ValueField
                label="Distance"
                layout="inline"
                emphasis="primary"
                unit={unit}
                kind="length"
                pointer="/distance_mm"
                data-testid="extrude-distance"
                gauge="extrude-depth"
                autoFocus
                value={form.distanceInput}
                error={distanceMsg}
                onValueChange={(distanceInput) =>
                  setForm((f) => ({ ...f, distanceInput }))
                }
                onFocus={(e) => e.currentTarget.select()}
              />
            )}

            {legacyTwistText !== null ? (
              // A stored LEGACY twist (TWIST-TO-SWEEP): read-only, quiet ink,
              // set as a FieldRow note is. Every save carries the twist and its
              // axis through unchanged (`extrudeParamsFromForm`); this says so,
              // and where new twists live now.
              <p
                className="px-3 pb-1 font-body text-xs text-gauge"
                data-testid="extrude-legacy-twist"
                role="note"
              >
                {legacyTwistText}
              </p>
            ) : null}

            {/*
              THE SWEEP ROW. Operation and Direction are both 2-state and both
              name themselves in their segments, so they share one label-less
              row: four words instead of two captions and two control lines.
              Each group keeps its `aria-label`, and every segment's accessible
              name still carries the group ("Operation: Add"), which is also its
              tooltip — the caption is gone from the screen, not from the
              product.
            */}
            <FieldRow
              note={sweepNote}
              noteTone={sweepWarns ? "flag" : "quiet"}
              noteLabel="About the sweep direction"
              noteTestId="extrude-direction-hint"
            >
              <SegmentedControl
                label="Operation"
                hideLabel
                size="dense"
                value={form.operation}
                options={OPERATIONS}
                onChange={(operation) =>
                  setForm((f) => withOperation(f, operation, provenance))
                }
              />
              {extentHasDirection(form.extent) ? (
                // Symmetric, Through All - Both and To Face have no side to
                // flip (the kernel ignores it), so the control leaves rather
                // than sitting there doing nothing.
                <SegmentedControl
                  label="Direction"
                  hideLabel
                  size="dense"
                  value={form.direction}
                  options={DIRECTIONS}
                  onChange={(direction) =>
                    setForm((f) => withDirection(f, direction))
                  }
                />
              ) : null}
            </FieldRow>

            {legacyTwist === null ? (
              // EXTRUDE-SYMMETRIC and EXTRUDE-EXTENTS: Fusion's Extent list as
              // a dropdown. Through All and Through All - Both are offered on
              // a cut only (and cleared when it becomes an add). Not offered
              // over a stored legacy twist, which the wire refuses to combine
              // with any extent but one side.
              <SelectField
                label="Extent"
                layout="inline"
                data-testid="extrude-extent"
                value={form.extent}
                options={extentOptions(form.operation)}
                onChange={(e) => {
                  const extent = e.target.value as ExtrudeExtent;
                  setForm((f) => ({ ...f, extent }));
                }}
              />
            ) : null}

            {form.extent === "to_face" ? (
              <div className="px-3 pb-1">
                <MidplaneSideField
                  slot="extrude-to-face"
                  label="To face"
                  testIdBase="extrude-to-face"
                  side={form.toFace ?? EMPTY_MIDPLANE_SIDE}
                  refOptions={midplaneSideOptions(datumRefs).map((option) =>
                    option.value === ""
                      ? { ...option, label: "Choose a plane…" }
                      : option,
                  )}
                  armed={activeFacePickSlot === "extrude-to-face"}
                  canPickFace={canPickFace && onToggleFacePick !== undefined}
                  autoFocus={false}
                  selectAriaLabel="Extrude to this plane"
                  onSelectRef={(value) =>
                    setForm((f) => ({ ...f, toFace: refMidplaneSide(value) }))
                  }
                  onClearFace={() =>
                    setForm((f) => ({ ...f, toFace: EMPTY_MIDPLANE_SIDE }))
                  }
                  onToggleFacePick={(slot) => onToggleFacePick?.(slot)}
                />
                {facePickError !== null ? (
                  <p
                    role="alert"
                    className="pt-1 font-body text-xs text-flag"
                    data-testid="extrude-to-face-error"
                  >
                    {facePickError}
                  </p>
                ) : null}
              </div>
            ) : null}

            {form.operation === "cut" ? (
              <ObjectsToCut
                choice={form.cutBodies}
                context={objectsToCut}
                onChange={(cutBodies) => setForm((f) => ({ ...f, cutBodies }))}
              />
            ) : null}
            {form.operation === "add" ? (
              // The old cell was "Merge result" plus a permanently-resident
              // sentence saying what the current state means. One element, one
              // job: the checkbox's own label IS the outcome, so the sentence
              // has nowhere to be redundant from.
              <FieldRow label="Merge">
                <Checkbox
                  label={
                    form.merge
                      ? "Fuse into the touching body"
                      : "Start a new body"
                  }
                  data-testid="extrude-merge"
                  checked={form.merge}
                  onChange={(merge) => setForm((f) => ({ ...f, merge }))}
                />
              </FieldRow>
            ) : null}
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
