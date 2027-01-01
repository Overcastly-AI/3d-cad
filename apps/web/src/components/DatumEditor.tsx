/**
 * The datum-plane editor — the pattern/revolve editor's twin in the same
 * title-block seat top-left of the viewport. A datum plane is a construction
 * plane that produces no body, only a plane later sketches sit on
 * (docs/design/datum-planes.md §3/§7). Its structural choice is the KIND
 * (a ruled Type select): an OFFSET from an origin datum, an offset FROM another
 * datum (chaining), a MIDPLANE midway between two references (each an origin
 * datum, an earlier datum, or a picked model FACE), or ON a picked model FACE.
 * Each kind wears one parametric handle in brass focus — the offset distance for
 * the offset kinds, the first reference for a midplane, the picked face for
 * on-face. The face references are authored by clicking the highlighted face in
 * the viewport (the parent renders the `FacePickOverlay`); the editor arms the
 * pick and folds the clicked face into the armed slot. Keyboard-first: the
 * handle autofocuses, Enter commits, Escape cancels — the sketcher's dimension
 * grammar (Escape disarms an armed pick first, handled by the parent).
 */
import {
  cx,
  type LengthUnit,
  Panel,
  PanelActionCell,
  SegmentedControl,
  type SegmentOption,
  SelectField,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect, useRef } from "react";

import { useCommandBridge } from "../features/commandActions";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { lengthInputValue } from "../units/length";
import type { DatumAngleParams, DatumParams } from "../api/parts";
import type { DatumGaugeSeed } from "../viewport/faceAnchor";
import {
  applyFacePick,
  buildDatumParams,
  datumSubmitBlocker,
  DATUM_BASES,
  type DatumFace,
  type DatumFacePick,
  type DatumFaceSlot,
  type DatumForm,
  type DatumKind,
  type DatumRef,
  type MidplaneSideForm,
  datumRefOptions,
  defaultFormForKind,
  faceReadout,
  midplaneSideOptions,
  offsetError,
  parseOffsetMm,
  refMidplaneSide,
} from "../features/datum";
import {
  angleLineOptions,
  datumAngleError,
  type DatumEdge,
  edgeReadout,
  EMPTY_ANGLE_LINE,
  type SketchLineOption,
} from "../features/datumAngle";
import type { DatumPlaneName } from "../sketch/plane";
import { curveLabel, type PipeCurveOption } from "../features/pipe";
import { pathPositionError } from "../features/datumPath";
import { EditorCard } from "./EditorCard";
import { ValueField } from "./ValueField";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";

export interface DatumEditorProps {
  mode: "create" | "edit";
  /** The seed form (new-datum defaults, or an existing datum's params). */
  initial: DatumForm;
  /** Earlier datum features — the references offset-from + midplane draw on. */
  datumRefs: readonly DatumRef[];
  /** Lines of earlier sketches — what a plane at an angle can turn about. */
  sketchLines?: readonly SketchLineOption[];
  /** Curves of earlier sketches — what a plane along a path is normal to. */
  pathCurves?: readonly PipeCurveOption[];
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: DatumParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /** A body with pickable planar faces exists — gates the face-pick affordances. */
  canPickFace: boolean;
  /** The slot whose face pick is currently armed (the parent highlights faces). */
  activeFacePickSlot: DatumFaceSlot | null;
  /** Arm/disarm face picking for a slot (the parent renders the overlay). */
  onToggleFacePick: (slot: DatumFaceSlot) => void;
  /** The latest picked face for a slot, delivered once per pick (nonce-guarded). */
  facePick: DatumFacePick | null;
  /** Why a face can't be picked right now (no body / no anchor), or null. */
  facePickError: string | null;
  /**
   * An offset asserted by the viewport gauge (CRAFT-9b), in canonical mm and
   * SIGNED as the form holds it.
   *
   * Boxed (`{ mm }`) so dragging back to a number the field already holds still
   * arrives — a bare number compares equal and the update is swallowed.
   */
  offsetOverride?: { mm: number } | null;
  /**
   * WHICH PLANE this datum is offset from, and by how much — published on every
   * form change so the viewport can seat a gauge on it and draw the sheet at
   * the current distance.
   *
   * Deliberately the QUESTION ("offset from what?") rather than a resolved
   * basis: the page owns the datum-resolution table and already walks it for
   * every other datum on screen, so resolving here would be a second copy of
   * that walk which could disagree with the first. Null for a midplane (no
   * offset to pull) and while a reference or a face is still unchosen.
   */
  onPlaneChange?: (seed: DatumGaugeSeed | null) => void;
  /**
   * The plane at an angle the form currently builds (null for any other kind,
   * or while the form is incomplete), so the viewport can draw it before Save.
   */
  onAnglePlaneChange?: (params: DatumAngleParams | null) => void;
  /** A plane at an angle's edge pick is armed (the parent offers the edges). */
  edgePickArmed?: boolean;
  /** Arm/disarm the edge pick for a plane at an angle's line. */
  onToggleEdgePick?: () => void;
  /** The latest picked straight edge, delivered once per pick (nonce-guarded). */
  edgePick?: { nonce: number; edge: DatumEdge } | null;
  /** Why the last edge pick was refused (a curved edge, no body), or null. */
  edgePickError?: string | null;
}

/**
 * The form's plane + distance, as the viewport gauge needs it — or null when
 * there is nothing to stand on.
 *
 * A midplane has no offset at all (it is defined by its two sides), so it is
 * the one kind that never grows a gauge. That is a statement about the feature
 * rather than a gap: pulling a midplane would have to move one of its
 * references, which is a different gesture with a different meaning.
 */
function datumGaugeSeed(
  form: DatumForm,
  unit: LengthUnit,
): DatumGaugeSeed | null {
  // A plane at an angle has no offset either: its handle is an angle.
  if (
    form.kind === "midplane" ||
    form.kind === "angle" ||
    form.kind === "along_path"
  ) {
    return null;
  }
  const offsetMm = parseOffsetMm(form.offsetInput, unit);
  if (offsetMm === null) return null;
  switch (form.kind) {
    case "offset":
      return { plane: "origin", base: form.base, offsetMm };
    case "offset_from":
      return form.baseFeatureId === ""
        ? null
        : { plane: "datum", baseFeatureId: form.baseFeatureId, offsetMm };
    case "on_face":
      return form.face === null
        ? null
        : { plane: "face", signature: form.face.signature, offsetMm };
  }
}

const KIND_OPTIONS: ReadonlyArray<{ value: DatumKind; label: string }> = [
  { value: "offset", label: "Offset from origin plane" },
  { value: "offset_from", label: "Offset from a datum" },
  { value: "midplane", label: "Midplane between two references" },
  { value: "on_face", label: "On a model face" },
  { value: "angle", label: "Plane at angle (about a line or edge)" },
  { value: "along_path", label: "Plane along path (normal to a curve)" },
];

const BASE_OPTIONS: ReadonlyArray<SegmentOption<DatumPlaneName>> =
  DATUM_BASES.map((b) => ({
    value: b.id,
    label: b.label,
    "data-testid": `datum-base-${b.id}`,
    "aria-label": `Parallel to the ${b.label} datum`,
  }));

const FLIP_OPTIONS: ReadonlyArray<SegmentOption<"keep" | "flip">> = [
  {
    value: "keep",
    label: "Normal",
    "data-testid": "datum-flip-keep",
    "aria-label": "Keep the plane normal",
  },
  {
    value: "flip",
    label: "Flipped",
    "data-testid": "datum-flip-flip",
    "aria-label": "Reverse the plane normal",
  },
];

/** The Normal / Flipped toggle every kind shares. */
function FlipControl({
  flip,
  onChange,
}: {
  flip: boolean;
  onChange: (flip: boolean) => void;
}) {
  return (
    <SegmentedControl
      label="Normal"
      value={flip ? "flip" : "keep"}
      options={FLIP_OPTIONS}
      onChange={(v) => onChange(v === "flip")}
    />
  );
}

/** A quiet, brass-when-armed toggle to arm a viewport face pick for a slot. */
export function FacePickButton({
  armed,
  onClick,
  testId,
  label,
  ariaLabel,
  armedLabel = "Picking… (click a face)",
}: {
  armed: boolean;
  onClick: () => void;
  testId: string;
  label: string;
  ariaLabel: string;
  armedLabel?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={armed}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cx(
        "self-start rounded-sm border px-2 py-1 font-display text-2xs uppercase tracking-[0.14em] transition-colors duration-fast",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
        armed
          ? "border-brass text-brass"
          : "border-etch text-gauge hover:border-gauge hover:text-mist",
      )}
    >
      {armed ? armedLabel : label}
    </button>
  );
}

/** A picked-face readout (labelled, brass-bordered) with a Clear back-out — the
 * shared chip both the midplane FACE-sides and the on_face base wear. */
function PickedFaceChip({
  label,
  face,
  readoutTestId,
  clearTestId,
  onClear,
}: {
  label: string;
  face: DatumFace;
  readoutTestId: string;
  clearTestId: string;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-body text-xs text-gauge">{label}</span>
      <div className="flex items-center justify-between gap-2 rounded-sm border border-brass/60 bg-carbide px-2 py-1">
        <span
          data-testid={readoutTestId}
          className="min-w-0 truncate font-data text-md text-mist"
        >
          {faceReadout(face)}
        </span>
        <button
          type="button"
          data-testid={clearTestId}
          onClick={onClear}
          className="shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** One midplane side: a reference dropdown OR a picked-face chip, with a pick
 * affordance. Wearing a face swaps the dropdown for a readout the engineer can
 * clear back to a reference. */
export function MidplaneSideField({
  slot,
  label,
  testIdBase,
  side,
  refOptions,
  armed,
  canPickFace,
  autoFocus,
  onSelectRef,
  onClearFace,
  onToggleFacePick,
  selectAriaLabel,
}: {
  slot: DatumFaceSlot;
  label: string;
  testIdBase: string;
  side: MidplaneSideForm;
  refOptions: { value: string; label: string }[];
  armed: boolean;
  canPickFace: boolean;
  autoFocus: boolean;
  onSelectRef: (value: string) => void;
  onClearFace: () => void;
  onToggleFacePick: (slot: DatumFaceSlot) => void;
  /** The dropdown's accessible name; a midplane side's by default. */
  selectAriaLabel?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      {side.source === "face" ? (
        <PickedFaceChip
          label={label}
          face={side.face}
          readoutTestId={`${testIdBase}-face`}
          clearTestId={`${testIdBase}-face-clear`}
          onClear={onClearFace}
        />
      ) : (
        <SelectField
          label={label}
          data-testid={testIdBase}
          autoFocus={autoFocus}
          value={side.value}
          options={refOptions}
          onChange={(e) => onSelectRef(e.target.value)}
          aria-label={
            selectAriaLabel ??
            `${label.replace(/ reference$/, "")} midplane reference`
          }
        />
      )}
      {canPickFace ? (
        <FacePickButton
          armed={armed}
          testId={`${testIdBase}-pick`}
          label={side.source === "face" ? "Pick another face" : "Pick a face"}
          ariaLabel={`Pick a model face for the ${label.toLowerCase()}`}
          onClick={() => onToggleFacePick(slot)}
        />
      ) : null}
    </div>
  );
}

export function DatumEditor({
  mode,
  initial,
  datumRefs,
  sketchLines = [],
  pathCurves = [],
  onSubmit,
  onCancel,
  saving,
  error,
  canPickFace,
  activeFacePickSlot,
  onToggleFacePick,
  facePick,
  facePickError,
  offsetOverride = null,
  onPlaneChange,
  onAnglePlaneChange,
  edgePickArmed = false,
  onToggleEdgePick,
  edgePick = null,
  edgePickError = null,
}: DatumEditorProps) {
  const unit = useDocumentLengthUnit();
  // THE ECHO (direction contract β). Without it the arrow springs back to its
  // pre-drag length on pointer-up while the panel shows the number you dragged
  // to — a defect that fires AFTER every screenshot anyone would take. The
  // gauge drives a distance and the anchor carries the side, so the sign the
  // form already holds is untouched here; a midplane has no offset field and
  // never receives one. Re-seeded when the editor is retargeted at a different
  // feature; both writes land during render (`useGaugeFedForm`), so the field
  // commits WITH the override that carries it, never a commit behind the gauge.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(
      offsetOverride,
      (f: DatumForm, o) =>
        f.kind === "midplane" || f.kind === "angle" || f.kind === "along_path"
          ? f
          : { ...f, offsetInput: lengthInputValue(o.mm, unit) },
      unit,
    ),
  );

  // Feed the gauge + the drawn sheet; the cleanup clears them, so closing the
  // editor (unmount) never leaves a plane floating in the scene.
  useEffect(() => {
    onPlaneChange?.(datumGaugeSeed(form, unit));
    return () => onPlaneChange?.(null);
  }, [form, unit, onPlaneChange]);
  useEffect(() => {
    const params = form.kind === "angle" ? buildDatumParams(form, unit) : null;
    onAnglePlaneChange?.(params?.kind === "angle" ? params : null);
    return () => onAnglePlaneChange?.(null);
  }, [form, unit, onAnglePlaneChange]);

  // Fold each delivered viewport face pick into its slot exactly once — the
  // nonce guards against a re-render re-applying the same pick.
  const lastPickNonce = useRef(0);
  useEffect(() => {
    if (facePick === null || facePick.nonce === lastPickNonce.current) return;
    lastPickNonce.current = facePick.nonce;
    setForm((f) => applyFacePick(f, facePick.slot, facePick.face));
  }, [facePick]);
  // The same for a picked edge: it becomes a plane at an angle's line.
  const lastEdgeNonce = useRef(0);
  useEffect(() => {
    if (edgePick === null || edgePick.nonce === lastEdgeNonce.current) return;
    lastEdgeNonce.current = edgePick.nonce;
    setForm((f) =>
      f.kind === "angle"
        ? { ...f, line: { source: "edge", edge: edgePick.edge } }
        : f,
    );
  }, [edgePick]);

  const submit = useCallback(() => {
    const params = buildDatumParams(form, unit);
    if (params === null) return;
    onSubmit(params);
  }, [form, onSubmit, unit]);

  // Enter commits — except when a button (the footer / a segment) has focus:
  // Enter must fire that control's own action. Escape (cancel) is owned by the
  // parent's window handler, the one cancel path for every editor (FINDINGS
  // #11); while a face pick is armed the parent's pick handler takes Escape
  // first to disarm the pick.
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
  const blocker = saving ? null : datumSubmitBlocker(form, unit);
  const canSubmit = blocker === null && !saving;
  useCommandBridge(submit, canSubmit);

  const noDatums = datumRefs.length === 0;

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
              data-testid="datum-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="datum-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              caption="Enter"
              data-testid="datum-submit"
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
      <Panel aria-label="Datum plane" data-testid="datum-editor">
        <div>
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New datum plane" : "Edit datum plane"}
          </h2>
          <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
            <SelectField
              label="Type"
              data-testid="datum-kind"
              value={form.kind}
              options={KIND_OPTIONS}
              onChange={(e) =>
                setForm((f) =>
                  defaultFormForKind(
                    e.target.value as DatumKind,
                    f.kind === "on_face" ? false : f.flip,
                  ),
                )
              }
              aria-label="Datum plane type"
            />

            {form.kind === "offset" ? (
              <>
                <SegmentedControl
                  label="Parallel to"
                  value={form.base}
                  options={BASE_OPTIONS}
                  onChange={(base) => setForm((f) => ({ ...f, base }))}
                />
                <ValueField
                  label="Offset"
                  unit={unit}
                  kind="length"
                  pointer="/offset_mm"
                  data-testid="datum-offset"
                  gauge="datum-offset"
                  autoFocus
                  value={form.offsetInput}
                  error={offsetError(form.offsetInput, unit)}
                  onValueChange={(value) =>
                    setForm((f) => ({ ...f, offsetInput: value }))
                  }
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Offset distance (signed)"
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  Distance along the {form.base} normal. 0 sits on the datum;
                  negative offsets the other side.
                </p>
                <FlipControl
                  flip={form.flip}
                  onChange={(flip) => setForm((f) => ({ ...f, flip }))}
                />
              </>
            ) : null}

            {form.kind === "offset_from" ? (
              <>
                <SelectField
                  label="Base plane"
                  data-testid="datum-base-plane"
                  autoFocus
                  value={form.baseFeatureId}
                  options={datumRefOptions(datumRefs)}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, baseFeatureId: e.target.value }))
                  }
                  aria-label="Datum plane to offset from"
                />
                <ValueField
                  label="Offset"
                  unit={unit}
                  kind="length"
                  pointer="/offset_mm"
                  data-testid="datum-offset"
                  gauge="datum-offset"
                  value={form.offsetInput}
                  error={offsetError(form.offsetInput, unit)}
                  onValueChange={(value) =>
                    setForm((f) => ({ ...f, offsetInput: value }))
                  }
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Offset distance (signed)"
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  {noDatums
                    ? "Create a datum plane first — this offsets from one."
                    : "Distance along the base datum's normal. 0 sits on it."}
                </p>
                <FlipControl
                  flip={form.flip}
                  onChange={(flip) => setForm((f) => ({ ...f, flip }))}
                />
              </>
            ) : null}

            {form.kind === "midplane" ? (
              <>
                <MidplaneSideField
                  slot="midplane-a"
                  label="First reference"
                  testIdBase="datum-side-a"
                  side={form.a}
                  refOptions={midplaneSideOptions(datumRefs)}
                  armed={activeFacePickSlot === "midplane-a"}
                  canPickFace={canPickFace}
                  autoFocus
                  onSelectRef={(value) =>
                    setForm((f) => ({ ...f, a: refMidplaneSide(value) }))
                  }
                  onClearFace={() =>
                    setForm((f) => ({ ...f, a: refMidplaneSide("") }))
                  }
                  onToggleFacePick={onToggleFacePick}
                />
                <MidplaneSideField
                  slot="midplane-b"
                  label="Second reference"
                  testIdBase="datum-side-b"
                  side={form.b}
                  refOptions={midplaneSideOptions(datumRefs)}
                  armed={activeFacePickSlot === "midplane-b"}
                  canPickFace={canPickFace}
                  autoFocus={false}
                  onSelectRef={(value) =>
                    setForm((f) => ({ ...f, b: refMidplaneSide(value) }))
                  }
                  onClearFace={() =>
                    setForm((f) => ({ ...f, b: refMidplaneSide("") }))
                  }
                  onToggleFacePick={onToggleFacePick}
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  The plane midway between the two references. Parallel
                  references give a plane halfway between them; angled ones give
                  their bisector. A reference can be an origin datum, an earlier
                  datum, or a picked model face.
                </p>
                <FlipControl
                  flip={form.flip}
                  onChange={(flip) => setForm((f) => ({ ...f, flip }))}
                />
              </>
            ) : null}

            {form.kind === "on_face" ? (
              <>
                <div className="flex flex-col gap-1">
                  {form.face !== null ? (
                    <PickedFaceChip
                      label="Model face"
                      face={form.face}
                      readoutTestId="datum-on-face"
                      clearTestId="datum-on-face-clear"
                      onClear={() =>
                        setForm((f) =>
                          f.kind === "on_face" ? { ...f, face: null } : f,
                        )
                      }
                    />
                  ) : (
                    <div className="flex flex-col gap-0.5">
                      <span className="font-body text-xs text-gauge">
                        Model face
                      </span>
                      <p
                        data-testid="datum-on-face-empty"
                        className="font-data text-md text-gauge"
                      >
                        {canPickFace
                          ? "No face chosen"
                          : "Add a body to pick a face"}
                      </p>
                    </div>
                  )}
                  {canPickFace ? (
                    <FacePickButton
                      armed={activeFacePickSlot === "on_face"}
                      testId="datum-on-face-pick"
                      label={
                        form.face !== null ? "Pick another face" : "Pick a face"
                      }
                      ariaLabel="Pick a model face for this datum"
                      onClick={() => onToggleFacePick("on_face")}
                    />
                  ) : null}
                </div>
                <ValueField
                  label="Offset"
                  unit={unit}
                  kind="length"
                  pointer="/offset_mm"
                  data-testid="datum-offset"
                  gauge="datum-offset"
                  value={form.offsetInput}
                  error={offsetError(form.offsetInput, unit)}
                  onValueChange={(value) =>
                    setForm((f) =>
                      f.kind === "on_face" ? { ...f, offsetInput: value } : f,
                    )
                  }
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Offset distance along the face normal (signed)"
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  The plane of the picked face. 0 sits on it; a signed offset
                  slides along the face normal.
                </p>
              </>
            ) : null}

            {form.kind === "angle" ? (
              <>
                {form.line.source === "edge" ? (
                  <div className="flex flex-col gap-0.5">
                    <span className="font-body text-xs text-gauge">Line</span>
                    <div className="flex items-center justify-between gap-2 rounded-sm border border-brass/60 bg-carbide px-2 py-1">
                      <span
                        data-testid="datum-angle-edge"
                        className="min-w-0 truncate font-data text-md text-mist"
                      >
                        {edgeReadout(form.line.edge)}
                      </span>
                      <button
                        type="button"
                        data-testid="datum-angle-edge-clear"
                        onClick={() =>
                          setForm((f) =>
                            f.kind === "angle"
                              ? { ...f, line: EMPTY_ANGLE_LINE }
                              : f,
                          )
                        }
                        className="shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                ) : (
                  <SelectField
                    label="Line"
                    data-testid="datum-angle-line"
                    autoFocus
                    value={form.line.value}
                    options={angleLineOptions(sketchLines)}
                    onChange={(e) => {
                      const value = e.target.value;
                      setForm((f) =>
                        f.kind === "angle"
                          ? { ...f, line: { source: "ref", value } }
                          : f,
                      );
                    }}
                    aria-label="Line the plane turns about"
                  />
                )}
                {canPickFace && onToggleEdgePick ? (
                  <FacePickButton
                    armed={edgePickArmed}
                    testId="datum-angle-edge-pick"
                    label={
                      form.line.source === "edge"
                        ? "Pick another edge"
                        : "Pick an edge"
                    }
                    armedLabel="Picking… (click a straight edge)"
                    ariaLabel="Pick a straight model edge for the line"
                    onClick={onToggleEdgePick}
                  />
                ) : null}
                {edgePickError ? (
                  <p
                    role="alert"
                    data-testid="datum-angle-edge-error"
                    className="font-body text-xs text-flag"
                  >
                    {edgePickError}
                  </p>
                ) : null}
                <MidplaneSideField
                  slot="angle-reference"
                  label="Reference plane"
                  testIdBase="datum-angle-reference"
                  side={form.reference}
                  refOptions={midplaneSideOptions(datumRefs)}
                  armed={activeFacePickSlot === "angle-reference"}
                  canPickFace={canPickFace}
                  autoFocus={false}
                  onSelectRef={(value) =>
                    setForm((f) =>
                      f.kind === "angle"
                        ? { ...f, reference: refMidplaneSide(value) }
                        : f,
                    )
                  }
                  onClearFace={() =>
                    setForm((f) =>
                      f.kind === "angle"
                        ? { ...f, reference: refMidplaneSide("") }
                        : f,
                    )
                  }
                  onToggleFacePick={onToggleFacePick}
                />
                <ValueField
                  label="Angle"
                  unit="°"
                  kind="angle"
                  pointer="/angle_deg"
                  data-testid="datum-angle"
                  value={form.angleInput}
                  error={datumAngleError(form.angleInput)}
                  onValueChange={(value) => {
                    const angleInput = value;
                    setForm((f) =>
                      f.kind === "angle" ? { ...f, angleInput } : f,
                    );
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Angle from the reference plane (degrees)"
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  The plane through the line, turned from the reference. 0 is
                  parallel to it; positive turns right-handed about the line.
                  The line must be parallel to the reference.
                </p>
                <FlipControl
                  flip={form.flip}
                  onChange={(flip) => setForm((f) => ({ ...f, flip }))}
                />
              </>
            ) : null}

            {form.kind === "along_path" ? (
              <>
                <SelectField
                  label="Path"
                  data-testid="datum-path-curve"
                  autoFocus
                  value={form.curve}
                  options={[
                    { value: "", label: "Choose a curve…" },
                    ...pathCurves
                      .filter(
                        (c) =>
                          c.kind === "line" ||
                          c.kind === "arc" ||
                          c.kind === "circle",
                      )
                      .map((c) => ({
                        value: c.key,
                        label: `${c.sketchName} · ${curveLabel(c)}`,
                      })),
                  ]}
                  onChange={(e) => {
                    const curve = e.target.value;
                    setForm((f) =>
                      f.kind === "along_path" ? { ...f, curve } : f,
                    );
                  }}
                  aria-label="Curve the plane is normal to"
                />
                <SegmentedControl
                  label="Position"
                  value={form.measure}
                  options={[
                    {
                      value: "ratio",
                      label: "Ratio",
                      "data-testid": "datum-path-ratio",
                    },
                    {
                      value: "distance",
                      label: "Distance",
                      "data-testid": "datum-path-distance",
                    },
                  ]}
                  onChange={(measure) =>
                    setForm((f) =>
                      f.kind === "along_path"
                        ? {
                            ...f,
                            measure,
                            positionInput: measure === "ratio" ? "0.5" : "0",
                          }
                        : f,
                    )
                  }
                />
                <ValueField
                  label={form.measure === "ratio" ? "Ratio" : "Distance"}
                  unit={form.measure === "ratio" ? "" : unit}
                  kind={form.measure === "ratio" ? "unitless" : "length"}
                  pointer={form.measure === "ratio" ? "/ratio" : "/distance_mm"}
                  data-testid="datum-path-position"
                  value={form.positionInput}
                  error={pathPositionError(form, unit)}
                  onValueChange={(positionInput) =>
                    setForm((f) =>
                      f.kind === "along_path" ? { ...f, positionInput } : f,
                    )
                  }
                  onFocus={(e) => e.currentTarget.select()}
                />
                <p className="-mt-1 font-body text-xs text-gauge">
                  The plane through that point of the curve, normal to it,
                  measured from the curve&apos;s start. It follows the sketch.
                </p>
                <FlipControl
                  flip={form.flip}
                  onChange={(flip) => setForm((f) => ({ ...f, flip }))}
                />
              </>
            ) : null}

            {facePickError ? (
              <p
                role="alert"
                data-testid="datum-face-pick-error"
                className="-mt-1 font-body text-xs text-flag"
              >
                {facePickError}
              </p>
            ) : null}
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
