/**
 * The hole editor — references pinned, parameters scrolling (UI-W4), docked to
 * the right rail so the viewport keeps the middle (design mandate 3).
 *
 * A hole drills a cylinder into the current body at a point on a picked planar
 * face, through-all or blind (design §7.6, the shell/draft sibling).
 *
 * The structural truth this card is built on: a feature has REFERENCES (what it
 * is attached to) and PARAMETERS (numbers), and those deserve different
 * treatment. Losing sight of a reference was the actual reported defect — this
 * was 12 stacked rows in a scrolling body, so "C'sink angle" could be on screen
 * while the placement face had scrolled off the top. Now:
 *
 *   FACE / POINT   → a pinned anchor block that never scrolls (EditorCard
 *                    `header`), scribed in brass: the references this feature
 *                    hangs off, always in sight.
 *   Ø              → THE parametric handle, `NumberField emphasis="primary"`
 *                    (the hole's defining dimension, at DRO scale in brass).
 *   Depth / Type   → secondary parameters, in the scrolling body.
 *   Thread         → progressively disclosed; it was ~5 of the 12 rows and the
 *                    everyday hole is not tapped.
 *
 * And the behavioural half (UI-W3): the anchor block opens ALREADY FILLED from
 * whatever the cursor had selected (`features/preselect`), and when it is
 * empty the parent arms the face pick on open — so clicking a face just takes
 * it. Arming a pick is the way to CHANGE a reference, not the only way to set
 * one. Keyboard-first throughout: the diameter field autofocuses, Enter
 * commits, Escape cancels (the parent's window handler; while a pick is armed
 * Escape disarms it first).
 */
import {
  Checkbox,
  cx,
  Disclosure,
  FieldRow,
  formatLength,
  Panel,
  PanelActionCell,
  SegmentedControl,
  SelectField,
  type SegmentOption,
  type SelectFieldOption,
} from "@loft/design";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { useCommandBridge } from "../features/commandActions";
import { EditorCard } from "./EditorCard";
import { HoleEndFields } from "./HoleEndFields";
import { HoleFeatureScope } from "./HoleFeatureScope";
import type { BodyInfo } from "../features/bodies";
import { ValueField } from "./ValueField";
import { gaugeWrite, useGaugeFedForm } from "./useGaugeFedForm";
import { useDocumentLengthUnit } from "../units/documentUnit";
import type { HoleParams } from "../api/parts";
import type { OverlayEdge } from "../api/measure";
import {
  checkPlacement,
  describeDirection,
  facePlacement,
  type PlacementCheck,
} from "../features/facePlacement";
import {
  lengthInputValue,
  parsePositiveLengthMm,
  parseSignedLengthMm,
} from "../units/length";
import {
  type DatumFacePick,
  type DatumRef,
  faceMidplaneSide,
} from "../features/datum";
import {
  buildHoleTarget,
  parseIncludedAngleDeg,
  targetDepthMm,
} from "../features/holeEnd";
import {
  applyHoleCoordinate,
  applyHoleFace,
  applyHolePosition,
  addHolePosition,
  holePointLabel,
  removeHolePosition,
  applyTapDrill,
  applyTapped,
  applyThreadNominal,
  applyThreadPitch,
  boreIsTapDrill,
  buildHoleParams,
  canSubmitHole,
  coordinateError,
  coordinatesComplete,
  csinkAngleError,
  CSINK_STANDARD_ANGLES,
  depthError,
  diameterError,
  type HoleFacePick,
  type HoleForm,
  holeFaceReadout,
  holeFaceFrame,
  type HolePickTarget,
  type HolePointPick,
  type HolePreview,
  type HoleTypeKind,
  positionReadout,
  recessDiameterError,
  threadBoreError,
  threadDesignation,
  threadPitchError,
  threadSizeError,
  threadTapDrillMm,
} from "../features/hole";
import {
  formatThreadNumber,
  pitchesFor,
  THREAD_NOMINALS,
} from "../features/thread";

const TYPE_OPTIONS: ReadonlyArray<SegmentOption<HoleTypeKind>> = [
  {
    value: "simple",
    label: "Simple",
    "data-testid": "hole-type-simple",
    "aria-label": "Type: simple bore",
  },
  {
    value: "counterbore",
    label: "C'bore",
    "data-testid": "hole-type-counterbore",
    "aria-label": "Type: counterbore",
  },
  {
    value: "countersink",
    label: "C'sink",
    "data-testid": "hole-type-countersink",
    "aria-label": "Type: countersink",
  },
];

export interface HoleEditorProps {
  mode: "create" | "edit";
  /** The seed form (new-hole defaults — possibly pre-filled from the cursor
   *  selection — or an existing hole's params). */
  initial: HoleForm;
  /** Commit the built params (documents/geometry handle the rest). */
  onSubmit: (params: HoleParams) => void;
  onCancel: () => void;
  /** True while the create/update round-trip is in flight. */
  saving: boolean;
  /** Server-side failure envelope message, or null. */
  error: string | null;
  /** A body with pickable planar faces exists — gates the pick affordances. */
  canPickFace: boolean;
  /** The pick currently armed (the parent highlights faces / points), or null. */
  activePick: HolePickTarget | null;
  /** Arm/disarm a pick (the parent renders the overlay). */
  onTogglePick: (target: HolePickTarget) => void;
  /** The latest picked face, delivered once per pick (nonce-guarded). */
  facePick: HoleFacePick | null;
  /** The latest picked point, delivered once per pick (nonce-guarded). */
  pointPick: HolePointPick | null;
  /** Why a pick can't happen right now (no body / no anchor), or null. */
  pickError: string | null;
  /**
   * PICK-2 — why picking is unavailable AT ALL right now, or null when it is
   * available. Distinct from `pickError`, which reports a pick that was
   * attempted and went wrong; this is a standing condition of the part (the
   * build produced no body, so no overlay can populate) and it holds whether or
   * not anything has been attempted.
   *
   * The row keeps its `Pick` button and DISABLES it with this as the reason,
   * rather than hiding it: a control that vanishes teaches nothing, and the
   * dead end this fixes was precisely a pick affordance that said nothing about
   * why clicking the model did nothing. `canPickFace` still hides the button
   * outright on a part that has no body-affecting feature at all — there the
   * answer is "add one", which the value column already says.
   */
  pickBlockedReason: string | null;
  /**
   * The picked face's own body is switched OFF, so the viewport is withholding
   * the whole placement overlay (SEL-7 — `viewport/HolePointOverlay`).
   *
   * The editor's job here is to say WHY. Emptying the viewport mid-command
   * without a word is the "ambiguous exit" the design mandate treats as a defect
   * in its own right — and it is a VIEW state, not an error, so it reads in the
   * position row and a quiet note rather than in the `role="alert"` pick-error
   * slot. The pick stays armed and Create stays reachable: a hole is legitimate
   * geometry whose visibility is a view decision, and disarming would cost the
   * user a click they never asked for when they show the body again.
   */
  placementHidden: boolean;
  /**
   * The evaluated body's B-rep edges (from the overlay), or null before it
   * arrives. The ones lying in the picked face's plane are its outline and the
   * mouths of everything bored through it — which is what makes the live
   * material check and the concentric snaps possible (`../features/facePlacement`).
   */
  edges: readonly OverlayEdge[] | null;
  /** Mirror the live face + position up so the parent can draw the point overlay. */
  onPreviewChange: (preview: HolePreview | null) => void;
  /**
   * A bore diameter asserted by the viewport's Ø gauge (CRAFT-9c), canonical
   * mm. Boxed (`{ mm }`) so dragging back to a number the field already holds
   * still arrives — a bare number would compare equal and React would swallow
   * it, which is the difference between "drag out to 12 and back to 8" leaving
   * the field at 8 and leaving it at whatever it was before the gesture.
   */
  diameterOverride?: { mm: number } | null;
  /** A blind depth asserted by the viewport's depth gauge, boxed the same way. */
  depthOverride?: { mm: number } | null;
  /** The earlier datum planes a "To" hole can end at. */
  datumRefs?: readonly DatumRef[];
  /** The face pick for a "To" hole's end: the datum editor's own pick, slot
   *  `hole-to-face`, so the overlay and the anchor rules are the same. */
  targetFacePick?: DatumFacePick | null;
  targetFacePickArmed?: boolean;
  onToggleTargetFacePick?: () => void;
  targetPickError?: string | null;
  /** The part's bodies, for the Feature Scope list (HOLE-SCOPE-UI). */
  scopeBodies?: readonly BodyInfo[];
  /**
   * The live bore and depth in canonical mm, published on every keystroke so
   * the viewport can stand its gauges and draw the bore before Save. Null on
   * unmount. The FIELDS ARE NOT REPLACED by the gauges and must not be: the
   * panel's numbers are the exact path, the gauges the fast one, and they are
   * one value read twice.
   */
  onGaugeChange?: (state: HoleGaugeState | null) => void;
}

/**
 * The editor's two pullable numbers, projected up for the viewport's gauges
 * (the hole twin of `DraftGaugeState` / `RevolveGaugeState`).
 */
export interface HoleGaugeState {
  /** The bore, canonical mm — null while the field does not parse. */
  diameterMm: number | null;
  /**
   * The blind depth, canonical mm — null for a THROUGH-ALL hole, and while a
   * blind depth field does not parse. Either way there is no bottom to pull,
   * so the viewport mounts no depth gauge and draws no depth plane. A "To"
   * hole's is measured to what it ends at, for the picture only.
   */
  depthMm: number | null;
  /** The depth is the editor's to change: false for a "To" hole. */
  depthTyped: boolean;
  /** The drill point's angle; null for a flat bottom (or an unfinished field). */
  tipAngleDeg: number | null;
}

/**
 * One reference of the pinned anchor block: what it is, what it currently
 * points at, and the control that re-points it.
 *
 * The re-pick control is `aria-disabled` and stays hoverable, focusable and
 * self-explaining — never a disabled trap (the treatment `ToolButton` and
 * `PanelActionCell` carry): "Pick a point" is gated until a face exists, and
 * that is exactly when the user most needs to be told why.
 */
function AnchorRow({
  label,
  value,
  valueTestId,
  filled,
  armed,
  hint,
  hintTestId,
  pickTestId,
  pickAriaLabel,
  onPick,
  showPick,
  disabled = false,
  disabledReason,
  actionLabel,
}: {
  label: string;
  value: string;
  valueTestId: string;
  /** The reference is set — the row reads as confirmation, not a to-do. */
  filled: boolean;
  armed: boolean;
  /** A quiet line under the row (what a click will do now), or null. */
  hint: string | null;
  /** Test id of the hint line; defaults to `${pickTestId}-hint`. */
  hintTestId?: string;
  pickTestId: string;
  pickAriaLabel: string;
  onPick: () => void;
  showPick: boolean;
  disabled?: boolean;
  disabledReason?: string;
  /** The idle button's word, when "Pick" / "Change" is not what it does. */
  actionLabel?: string;
}) {
  const hasReason = disabled && disabledReason !== undefined;
  const note = hint ?? (hasReason ? disabledReason : null);
  return (
    <div className="flex flex-col">
      <div className="flex min-h-target-dense items-center gap-2">
        <span className="w-10 shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-gauge">
          {label}
        </span>
        <span
          data-testid={valueTestId}
          className={cx(
            "min-w-0 grow truncate font-data text-sm",
            filled ? "text-mist" : armed ? "text-brass" : "text-gauge",
          )}
        >
          {value}
        </span>
        {showPick ? (
          <button
            type="button"
            data-testid={pickTestId}
            aria-pressed={armed}
            aria-disabled={disabled || undefined}
            aria-label={
              hasReason ? `${pickAriaLabel} — ${disabledReason}` : pickAriaLabel
            }
            onClick={() => {
              if (disabled) return;
              onPick();
            }}
            className={cx(
              "min-h-target-dense shrink-0 rounded-sm border px-2 font-display text-2xs uppercase tracking-[0.14em] transition-colors duration-fast",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
              disabled
                ? "cursor-not-allowed border-etch text-gauge opacity-40"
                : armed
                  ? "border-brass text-brass"
                  : "border-etch text-gauge hover:border-gauge hover:text-mist",
            )}
          >
            {armed ? "Picking" : (actionLabel ?? (filled ? "Change" : "Pick"))}
          </button>
        ) : null}
      </div>
      {note !== null ? (
        <p
          data-testid={
            hint !== null
              ? (hintTestId ?? `${pickTestId}-hint`)
              : `${pickTestId}-reason`
          }
          className="pl-12 font-body text-xs text-gauge"
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A quiet SHOP-STANDARD preset chip that fills a field with a published value —
 * the countersink's 82°/90° fastener angles, and the tap drill of the chosen
 * thread. Brass when the field already carries that value, so the standard
 * you're on reads back and the chip doubles as "restore the derived value".
 */
function PresetChip({
  label,
  active,
  onClick,
  testId,
  ariaLabel,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  testId: string;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cx(
        "min-h-target-dense rounded-sm border px-2 font-data text-xs tabular-nums transition-colors duration-fast",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
        active
          ? "border-brass text-brass"
          : "border-etch text-gauge hover:border-gauge hover:text-mist",
      )}
    >
      {label}
    </button>
  );
}

export function HoleEditor({
  mode,
  initial,
  onSubmit,
  onCancel,
  saving,
  error,
  canPickFace,
  activePick,
  onTogglePick,
  facePick,
  pointPick,
  pickError,
  pickBlockedReason,
  placementHidden,
  edges,
  onPreviewChange,
  diameterOverride = null,
  depthOverride = null,
  onGaugeChange,
  datumRefs = [],
  targetFacePick = null,
  targetFacePickArmed = false,
  onToggleTargetFacePick,
  targetPickError = null,
  scopeBodies,
}: HoleEditorProps) {
  const unit = useDocumentLengthUnit();
  // THE ECHO (direction contract β). Each field must take the number its gauge
  // asked for, and the gauge's `value` is then fed from that field, so the
  // instrument and the panel end every gesture on ONE number. Measured with
  // the echo broken (`craft9c-hole-gauge.spec.ts`): an ask that never reaches
  // this form leaves the arrow at 16 and the field at 8; an echo that lands a
  // DIFFERENT number springs the arrow back to it on release. Written in the
  // DOCUMENT unit through the seed's own formatter, so a dragged value and a
  // typed one are indistinguishable afterwards, and written DURING RENDER
  // (`useGaugeFedForm`) so each field commits WITH the override that carries
  // it, never a commit behind the drawn arrow. Re-seeded on retarget.
  //
  // The depth write does not touch `depthMode`: the depth gauge only exists
  // while the hole is blind, so a depth that arrives here is always a blind
  // one, and a write that silently flipped the mode would give one gesture a
  // second meaning.
  const [form, setForm] = useGaugeFedForm(
    initial,
    gaugeWrite(
      diameterOverride,
      (f: HoleForm, o) => ({
        ...f,
        diameterInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
    gaugeWrite(
      depthOverride,
      (f: HoleForm, o) => ({
        ...f,
        depthInput: lengthInputValue(o.mm, unit),
      }),
      unit,
    ),
  );
  // The thread block is disclosed, not deleted: an already-tapped hole opens
  // with it showing (its content is load-bearing there), a fresh hole does not.
  const [threadOpen, setThreadOpen] = useState(initial.tapped);
  // Re-seed the disclosure when the editor is retargeted at another feature
  // (the form itself re-seeds inside `useGaugeFedForm`).
  useEffect(() => {
    setThreadOpen(initial.tapped);
  }, [initial]);

  // Fold each delivered viewport pick into the form exactly once — the nonce
  // guards against a re-render re-applying the same pick.
  const lastFaceNonce = useRef(0);
  useEffect(() => {
    if (facePick === null || facePick.nonce === lastFaceNonce.current) return;
    lastFaceNonce.current = facePick.nonce;
    setForm((f) => applyHoleFace(f, facePick.face, unit));
  }, [facePick, unit]);

  const lastPointNonce = useRef(0);
  useEffect(() => {
    if (pointPick === null || pointPick.nonce === lastPointNonce.current)
      return;
    lastPointNonce.current = pointPick.nonce;
    const { vertex } = pointPick;
    setForm((f) =>
      vertex !== undefined
        ? { ...f, target: { source: "vertex", vertex } }
        : pointPick.add === true
          ? addHolePosition(f, pointPick.position)
          : applyHolePosition(f, pointPick.position, unit),
    );
  }, [pointPick, unit]);

  const lastTargetNonce = useRef<number | null>(null);
  useEffect(() => {
    if (targetFacePick === null || targetFacePick.slot !== "hole-to-face")
      return;
    if (targetFacePick.nonce === lastTargetNonce.current) return;
    lastTargetNonce.current = targetFacePick.nonce;
    setForm((f) => ({ ...f, target: faceMidplaneSide(targetFacePick.face) }));
  }, [targetFacePick, setForm]);

  // Mirror the live face + position up for the parent's point-pick overlay, and
  // clear it on unmount so a closed editor leaves no stray overlay.
  useEffect(() => {
    onPreviewChange({
      signature: form.face?.signature ?? null,
      position: form.position,
      extraPositions: form.extraPositions,
    });
  }, [form.face, form.position, form.extraPositions, onPreviewChange]);
  useEffect(() => () => onPreviewChange(null), [onPreviewChange]);

  // Feed the gauges the two numbers they pull, in canonical mm. The cleanup
  // clears them, so closing the editor never leaves an instrument standing on
  // the model.
  const liveDiameterMm = parsePositiveLengthMm(form.diameterInput, unit);
  const liveDepthMm =
    form.depthMode === "blind"
      ? parsePositiveLengthMm(form.depthInput, unit)
      : form.depthMode === "to" && form.face !== null && form.position !== null
        ? targetDepthMm(form.face.signature, form.position, form.target)
        : null;
  const depthTyped = form.depthMode !== "to";
  const tipAngleDeg =
    form.bottom === "angled" ? parseIncludedAngleDeg(form.tipAngleInput) : null;
  useEffect(() => {
    onGaugeChange?.({
      diameterMm: liveDiameterMm,
      depthMm: liveDepthMm,
      depthTyped,
      tipAngleDeg,
    });
    return () => onGaugeChange?.(null);
  }, [liveDiameterMm, liveDepthMm, depthTyped, tipAngleDeg, onGaugeChange]);

  const submit = useCallback(() => {
    const params = buildHoleParams(form, unit);
    if (params === null) return;
    onSubmit(params);
  }, [form, onSubmit, unit]);

  // Enter commits — except when a button (footer / segment) has focus (Enter
  // must fire that control). Escape (cancel) is owned by the parent's window
  // handler, the one cancel path for every editor (FINDINGS #11); while a pick
  // is armed the parent's pick handler takes Escape first to disarm it.
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (!saving) submit();
      }
    },
    [saving, submit],
  );

  // --- Placement: the frame, and the live material check -------------------
  // Computed HERE, above the submit gate, because the gate reads it. QA3-1:
  // the point used to be a read-only readout offering the face centroid and
  // its corners, which on a vendor plate whose centre IS the shaft bore means
  // the hole cannot be placed at all. Coordinates fix that, and the frame row
  // is what keeps them honest — an X/Y entry that does not say where its zero
  // is, is how QA3-2's 0.065 mm eccentric ring happened.
  const frame = holeFaceFrame(form);
  const placement = useMemo(
    () =>
      form.face === null ? null : facePlacement(form.face.signature, edges),
    [form.face, edges],
  );
  const xMsg = coordinateError(form.xInput, unit, "X");
  const yMsg = coordinateError(form.yInput, unit, "Y");
  const typedX = parseSignedLengthMm(form.xInput, unit);
  const typedY = parseSignedLengthMm(form.yInput, unit);
  const check: PlacementCheck | null =
    placement === null || typedX === null || typedY === null
      ? null
      : checkPlacement(placement, { x: typedX, y: typedY });

  /**
   * OFF THE FACE: SAID AT THE BUTTON, NEVER A VETO (F-6, second decision).
   *
   * The audit drilled `X = -45` on a face spanning X 0..120: the placement line
   * read "Off the face outline — move it onto the face", CREATE carried a bare
   * "Enter", and the click bought 5.6 s of evaluation and `HOLE_OFF_BODY`. The
   * defect is that the COMMIT CONTROL said nothing while the panel above it
   * knew — so the button now says it too, and a screen reader hears the
   * placement line as the button's description.
   *
   * It does NOT refuse the write, and that was tried (`503473c`) and reverted
   * on evidence, because the check cannot be trusted to veto:
   *
   *  · It reads the face's outline as the overlay edges lying within
   *    `PLANE_TOL_MM` (1e-3 mm) of the face plane. An imported file sewn to a
   *    looser tolerance — routine from other CAD — can put one outline edge a
   *    few microns off-plane; that edge is DROPPED, the loop opens, and the
   *    even-odd parity flips for every point whose ray crosses it. A point on
   *    solid material then reads `outside`. `HoleEditor.test.tsx` pins exactly
   *    that: a 2 µm lift on one edge makes a centred, legal point read
   *    `outside`. The client cannot know the file's tolerance; the kernel can.
   *  · The costs are not symmetric. A wrong ACCEPT is recoverable — the kernel
   *    answers with a typed, named `hole_off_body` on the row and the last-good
   *    body is untouched (`import-remix.spec.ts`, `repick-face.spec.ts`). A
   *    wrong REFUSAL is a dead end: a legal hole the UI will not let you make,
   *    with no way past it but moving a point you believe is right.
   *
   * Measured before deciding, so the call is not a guess about the common
   * case: on the imported NEMA 17 plate's back face a 625-point sweep scored
   * 420 material / 9 opening / 196 outside against the analytic outline with
   * ZERO disagreements. The check is right where the file is clean — which is
   * why it is worth saying at the button — and unprovable where it is not,
   * which is why it must not decide.
   */
  const offFace = check?.verdict === "outside";
  /** The placement line's id, so the commit cell can be described BY it. */
  const checkId = useId();

  const hasFace = form.face !== null;
  /**
   * ONE COMPUTATION, TWO READINGS — the REASON-GATE-1 shape, which this editor
   * was one of two not to use. `canSubmit` is DEFINED as "nothing is blocking",
   * so a grey Create with no sentence beside it is unreachable rather than
   * merely absent, and a later rung cannot be added to the gate and forgotten
   * in the copy (or the reverse, which is how the panel came to disagree with
   * its own button in the first place).
   *
   * Order is cheapest-to-fix first: the face, then the coordinates, then the
   * fields, which are already red with their own rules and need only be
   * pointed at. (Off-the-face is deliberately NOT a rung — see `offFace`.)
   */
  const submitBlocker: string | null = !hasFace
    ? "Click a face in the viewport to place the hole."
    : !coordinatesComplete(form, unit)
      ? "Finish the X and Y position."
      : form.depthMode === "to" && buildHoleTarget(form.target) === null
        ? "Pick the face, plane or vertex the hole ends at."
        : !canSubmitHole(form, unit)
          ? "Check the highlighted fields."
          : null;

  const canSubmit = submitBlocker === null && !saving;
  useCommandBridge(submit, canSubmit);
  /**
   * What each reference row SAYS. An empty required reference under an armed
   * pick is not "empty" — it is an instruction, so it reads as one and takes
   * the brass of a live control. (The old copy, "No face chosen", described the
   * form's state and left the user to work out that a viewport click was what
   * it wanted.)
   */
  const faceValue =
    form.face !== null
      ? holeFaceReadout(form.face)
      : // PICK-2: a part whose body-affecting feature FAILED already has the
        // body the old copy asks for, so "Add a body" reads as the tool not
        // knowing what the user can plainly see. The disabled Pick button's
        // reason carries the fix; the value column stays two words wide,
        // because it shares a line with that button and truncates.
        pickBlockedReason !== null
        ? "No body built"
        : !canPickFace
          ? "Add a body to pick a face"
          : activePick === "face"
            ? // Short enough to fit the value column beside the armed button — a
              // truncated instruction ("Click a face in the …") is not one. The
              // gated Create cell carries the full sentence.
              "Click a face"
            : "No face chosen";
  // …and when the face's body is switched off there is nothing on screen to
  // click, so the row names the view state instead of an instruction it cannot
  // honour. TWO WORDS, for the same reason `faceValue` above is short: the
  // value column shares its line with the pick button and truncates, and a
  // truncated explanation ("Body hidden — show i…") explains nothing. The row
  // says WHAT, the note under it says what to do about it.
  const pointValue = placementHidden
    ? "Body hidden"
    : form.position === null && activePick === "point"
      ? "Click a point"
      : positionReadout(form);
  /**
   * WHY the footer action is gated, said in the footer itself — until
   * 2026-07-30 the greyed cell could not even be hovered, so a user had to hunt
   * for the missing piece (UI-REVIEW 2026-07-30 P2). The sentence IS the gate
   * (see `submitBlocker`); null while saving, because the label already says so
   * and a second sentence repeating it is the one accessory to remove.
   */
  const submitReason = saving ? undefined : (submitBlocker ?? undefined);
  const round = (n: number) => (Object.is(n, -0) ? 0 : Math.round(n * 10) / 10);
  const frameValue =
    frame === null
      ? ""
      : `${round(frame.origin.x)}, ${round(frame.origin.y)}, ${round(frame.origin.z)} mm · X→${describeDirection(frame.u)} · Y→${describeDirection(frame.v)}`;
  /**
   * Each field's accessible name carries its zero, the same statement the FROM
   * row makes to the eye — "X" alone is the ambiguity F-6 measured.
   */
  const axisAria = (axis: "X" | "Y"): string =>
    frame === null
      ? `Drill ${axis} on the face, ${unit}`
      : `Drill ${axis} on the face, ${unit}, measured from ${round(frame.origin.x)}, ${round(frame.origin.y)}, ${round(frame.origin.z)} along ${describeDirection(axis === "X" ? frame.u : frame.v)}`;
  const frameTitle =
    frame === null
      ? ""
      : `X and Y are measured on this face from the part origin projected onto it, at ${round(frame.origin.x)}, ${round(frame.origin.y)}, ${round(frame.origin.z)} millimeters. X runs along world ${describeDirection(frame.u)}; Y runs along world ${describeDirection(frame.v)}.`;
  // The check WARNS; it never blocks the write. The kernel's typed
  // `hole_off_body` is the authority (and the control that stops a bad hole
  // shipping silently) — this only gets there first, off an approximation the
  // overlay can support. See `../features/facePlacement`.
  const checkMessage =
    check === null || check.verdict === "unknown"
      ? null
      : check.verdict === "material"
        ? "On solid material."
        : check.verdict === "opening" && check.circle !== null
          ? `Inside the Ø${formatLength(check.circle.radiusMm * 2, unit)} opening — move it onto material.`
          : check.verdict === "opening"
            ? "Inside an opening in the face — move it onto material."
            : "Off the face outline — move it onto the face.";
  const checkOk = check?.verdict === "material";

  const diameterMsg = diameterError(form.diameterInput, unit);
  const cboreDiameterMsg =
    form.typeKind === "counterbore"
      ? recessDiameterError(form.cboreDiameterInput, form.diameterInput, unit)
      : null;
  const cboreDepthMsg =
    form.typeKind === "counterbore"
      ? depthError(form.cboreDepthInput, unit)
      : null;
  const csinkDiameterMsg =
    form.typeKind === "countersink"
      ? recessDiameterError(form.csinkDiameterInput, form.diameterInput, unit)
      : null;
  const csinkAngleMsg =
    form.typeKind === "countersink"
      ? csinkAngleError(form.csinkAngleInput)
      : null;

  // --- Thread (tapped hole) -------------------------------------------------
  // Threading is ORTHOGONAL to the recess, so this is a toggle inside its own
  // disclosed block, never a fourth segment inside Type (the wire says the same:
  // `thread` is a sibling of `type`). The bore is DERIVED from the designation
  // but stays editable — a shop's rounded stock drill is a legitimate tap drill.
  const designation = threadDesignation(form);
  const threadSizeMsg = threadSizeError(form);
  const threadPitchMsg = threadPitchError(form);
  const threadBoreMsg = threadBoreError(form, unit);
  // A section may hide controls; it may not hide an ERROR. A thread the client
  // cannot cut reports on the disclosure's own summary line, so a collapsed
  // block still says what is wrong (and the block opens by itself whenever the
  // hole arrives tapped, which is every edit of one).
  const threadFault = threadSizeMsg ?? threadPitchMsg;
  // A stored designation the client's ISO table doesn't list (authored through
  // the API, or an older client) is SHOWN as a non-choosable option rather than
  // silently rewritten — the user sees what the feature actually says and can
  // pick a listed one. This is the `hole_thread_unsupported` repair path.
  const sizeOptions = useMemo<SelectFieldOption[]>(() => {
    const listed = THREAD_NOMINALS.map((nominal) => ({
      value: String(nominal),
      label: `M${formatThreadNumber(nominal)}`,
    }));
    return pitchesFor(form.threadNominalMm).length > 0
      ? listed
      : [
          {
            value: String(form.threadNominalMm),
            label: `M${formatThreadNumber(form.threadNominalMm)}`,
            disabled: true,
          },
          ...listed,
        ];
  }, [form.threadNominalMm]);
  const pitchOptions = useMemo<SelectFieldOption[]>(() => {
    const pitches = pitchesFor(form.threadNominalMm);
    // Coarse first, and said so: it is the pitch a shop taps by default.
    const listed = pitches.map((pitch, index) => ({
      value: String(pitch),
      label:
        index === 0
          ? `${formatThreadNumber(pitch)} (coarse)`
          : formatThreadNumber(pitch),
    }));
    return pitches.some((pitch) => Math.abs(pitch - form.threadPitchMm) <= 1e-9)
      ? listed
      : [
          {
            value: String(form.threadPitchMm),
            label: formatThreadNumber(form.threadPitchMm),
            disabled: true,
          },
          ...listed,
        ];
  }, [form.threadNominalMm, form.threadPitchMm]);

  const picking = activePick !== null;
  return (
    <EditorCard
      data-testid="hole-editor-shell"
      data-picking={picking ? "true" : "false"}
      // The right rail, always. The card used to sit mid-frame at the left
      // editor inset and hop to the right edge whenever a pick was armed (so it
      // stopped covering its own pick target) — two seats, a jump between them,
      // and the model shoved out of the middle in one of them. One seat on the
      // rail with the inspector keeps the viewport's centre for the viewport.
      seat="right"
      onKeyDown={onKeyDown}
      // The references, pinned. Nothing here scrolls: this block is the answer
      // to "what is this hole attached to", and the card must never be able to
      // hide it (UI-W4).
      header={
        <div className="border border-hairline bg-anvil">
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {mode === "create" ? "New hole" : "Edit hole"}
          </h2>
          {/* The brass scribe rule marks the reference block — a drafting
              leader down the two things this feature hangs off. The card's one
              loud element; everything below it stays quiet. */}
          <div
            role="group"
            aria-label="Hole placement"
            data-testid="hole-anchor"
            className="mx-3 mb-2 border-l-2 border-brass pl-2"
          >
            <AnchorRow
              label="Face"
              value={faceValue}
              valueTestId={hasFace ? "hole-face" : "hole-face-empty"}
              filled={hasFace}
              armed={activePick === "face"}
              hint={
                activePick === "face" && hasFace
                  ? "Click a face to replace it."
                  : null
              }
              pickTestId="hole-face-pick"
              pickAriaLabel="Pick the planar face to drill into"
              // PICK-2: keep the affordance and disable it with its reason when
              // the part has a body-affecting feature that did not build. That
              // is the state that used to arm a pick over an empty scene, and
              // the row is where the user is already looking for the answer.
              showPick={canPickFace || pickBlockedReason !== null}
              disabled={pickBlockedReason !== null}
              disabledReason={pickBlockedReason ?? undefined}
              onPick={() => onTogglePick("face")}
            />
            <AnchorRow
              label="Point"
              value={pointValue}
              valueTestId="hole-position"
              filled={form.position !== null && !placementHidden}
              armed={activePick === "point"}
              hint={
                placementHidden
                  ? "This face is on a body you have hidden. Show that body in the Bodies panel — the point you already set is kept."
                  : activePick === "point" && form.position !== null
                    ? "Click a corner, a bore center, or the face center."
                    : null
              }
              hintTestId={
                placementHidden ? "hole-placement-hidden-note" : undefined
              }
              pickTestId="hole-point-pick"
              pickAriaLabel="Pick the drill point on the face"
              showPick={canPickFace}
              disabled={!hasFace}
              disabledReason="Pick a face first — the point is placed on it."
              onPick={() => onTogglePick("point")}
            />
            {/* The DRO pair. A hole is dialled in, the way it is at a jig
                borer: two coordinates in the face's own frame, re-checked on
                every keystroke against the face's outline and its openings.
                Held in the PINNED block because the position IS a reference —
                it may not scroll out from under the numbers being typed. */}
            {hasFace ? (
              <div
                className="flex flex-col gap-1 pb-1 pt-1"
                data-testid="hole-placement"
              >
                {/* WHERE zero is, and which way the axes run — the one thing
                    an X/Y entry must never leave the user to guess. The
                    viewport draws the same frame on the face itself.

                    It sits ABOVE the two fields and reads "FROM", and both
                    are the fix for the audit's F-6 contributing cause. The
                    row used to be labelled "Frame" and sit UNDER the pair,
                    so the line directly above X and Y was POINT — "Centre of
                    face (60, 0, 20 mm)" — and "-45" read as 45 mm left of
                    that centre when it meant 45 mm outside the face. A
                    reference printed after the fields it governs is read, if
                    at all, after the number has been typed.
                    Now the card tells ONE story top to bottom, all in world
                    millimetres: POINT = FROM + X along X→ + Y along Y→. */}
                <div className="flex items-baseline gap-2">
                  <span className="w-10 shrink-0 font-display text-2xs uppercase tracking-[0.14em] text-gauge">
                    From
                  </span>
                  <span
                    data-testid="hole-frame"
                    // The compact readout is the precision instrument; the
                    // sentence is what a screen reader (and a hover) gets.
                    // `role="note"` because a bare span takes no accessible
                    // name from `aria-label` in several engines.
                    role="note"
                    title={frameTitle}
                    aria-label={frameTitle}
                    className="min-w-0 grow font-data text-2xs leading-relaxed text-gauge"
                  >
                    {frameValue}
                  </span>
                </div>
                <div className="flex gap-2">
                  <ValueField
                    className="flex-1"
                    label="X"
                    unit={unit}
                    kind="length"
                    pointer="/face_x_mm"
                    data-testid="hole-position-x"
                    aria-label={axisAria("X")}
                    value={form.xInput}
                    error={xMsg}
                    onValueChange={(value) =>
                      setForm((f) => applyHoleCoordinate(f, "x", value, unit))
                    }
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <ValueField
                    className="flex-1"
                    label="Y"
                    unit={unit}
                    kind="length"
                    pointer="/face_y_mm"
                    data-testid="hole-position-y"
                    aria-label={axisAria("Y")}
                    value={form.yInput}
                    error={yMsg}
                    onValueChange={(value) =>
                      setForm((f) => applyHoleCoordinate(f, "y", value, unit))
                    }
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </div>
                {checkMessage !== null ? (
                  <p
                    id={checkId}
                    data-testid="hole-position-check"
                    data-verdict={check?.verdict}
                    role="status"
                    aria-live="polite"
                    className={cx(
                      "flex items-baseline gap-2 pl-12 font-body text-xs",
                      checkOk ? "text-gauge" : "text-flag",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cx(
                        "mt-1 h-1 w-1 shrink-0 rounded-full",
                        checkOk ? "bg-brass" : "bg-flag",
                      )}
                    />
                    {checkMessage}
                  </p>
                ) : null}
                {/* MORE POINTS — SolidWorks Hole Wizard positions. One
                    feature, one size, as many points as the face takes: arm
                    Add and every click on the face drills another hole, until
                    Enter creates or Esc stops adding. */}
                <AnchorRow
                  label="More"
                  value={
                    form.extraPositions.length === 0
                      ? activePick === "add"
                        ? "Click the face"
                        : "One hole"
                      : `${form.extraPositions.length + 1} holes`
                  }
                  valueTestId="hole-count"
                  filled={form.extraPositions.length > 0}
                  armed={activePick === "add"}
                  hint={
                    activePick === "add"
                      ? "Each click on the face adds a hole. Enter creates; Esc stops adding."
                      : null
                  }
                  pickTestId="hole-add-points"
                  pickAriaLabel="Add more drill points on the face"
                  actionLabel="Add"
                  showPick={canPickFace}
                  disabled={form.position === null || placementHidden}
                  disabledReason="Place the first point, then add more."
                  onPick={() => onTogglePick("add")}
                />
                {form.extraPositions.length > 0 ? (
                  <ol
                    aria-label="More drill points"
                    data-testid="hole-extra-points"
                    className="flex flex-col pl-12"
                  >
                    {form.extraPositions.map((point, index) => (
                      <li
                        key={`${point.x},${point.y},${point.z}`}
                        data-testid={`hole-extra-point-${index}`}
                        className="flex min-h-target-dense items-center gap-2"
                      >
                        <span className="w-4 shrink-0 font-data text-2xs text-gauge">
                          {index + 2}
                        </span>
                        <span className="min-w-0 grow truncate font-data text-xs text-mist">
                          {holePointLabel(form, point, unit)}
                        </span>
                        <button
                          type="button"
                          data-testid={`hole-extra-remove-${index}`}
                          aria-label={`Remove drill point ${index + 2}`}
                          onClick={() =>
                            setForm((f) => removeHolePosition(f, index))
                          }
                          className={cx(
                            "min-h-target-dense shrink-0 rounded-sm border border-etch px-2 font-display text-2xs uppercase tracking-[0.14em] text-gauge transition-colors duration-fast",
                            "hover:border-gauge hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass",
                          )}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>
            ) : null}
          </div>
          {pickError ? (
            <p
              role="alert"
              data-testid="hole-pick-error"
              className="px-3 pb-2 font-body text-xs text-flag"
            >
              {pickError}
            </p>
          ) : null}
        </div>
      }
      // The tallest form in the app (C'sink + Tapped + Blind reached 858px), so
      // it is the editor that proves the clamp: the action row is pinned in the
      // footer while the fields scroll, and the derived tap-drill chip stays
      // reachable at 1366x768 (UI-REVIEW 2026-07-30 P1).
      footer={
        <>
          {error ? (
            <p
              role="alert"
              data-testid="hole-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="hole-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={saving ? "Saving…" : mode === "create" ? "Create" : "Save"}
              // The commit control says what the placement line says, so the
              // two can no longer be read as disagreeing — in words (the
              // caption, which keeps the key) and to a screen reader (the
              // line itself becomes the button's description). It stays a
              // live control on purpose: see `offFace`.
              caption={offFace ? "Enter · off the face" : "Enter"}
              aria-describedby={offFace ? checkId : undefined}
              data-testid="hole-submit"
              aria-busy={saving}
              disabled={!canSubmit}
              disabledReason={submitReason}
              onClick={submit}
            />
          </div>
        </>
      }
    >
      <Panel aria-label="Hole" data-testid="hole-editor" className="border-t-0">
        <div className="flex flex-col pb-2 pt-1">
          {/* Diameter — THE parametric handle. When the hole is tapped this IS
              the tap drill, so an untappable bore reports here, on the field
              that has to change. */}
          <ValueField
            label="Diameter"
            layout="inline"
            emphasis="primary"
            unit={unit}
            kind="length"
            pointer="/diameter_mm"
            data-testid="hole-diameter"
            gauge="hole-diameter-gauge"
            autoFocus
            value={form.diameterInput}
            error={diameterMsg ?? threadBoreMsg}
            onValueChange={(value) =>
              setForm((f) => ({ ...f, diameterInput: value }))
            }
            onFocus={(e) => e.currentTarget.select()}
          />

          <HoleEndFields
            form={form}
            unit={unit}
            picking={{
              datumRefs,
              canPick: canPickFace && pickBlockedReason === null,
              facePickArmed: targetFacePickArmed,
              onToggleFacePick: () => onToggleTargetFacePick?.(),
              vertexPickArmed: activePick === "vertex",
              onToggleVertexPick: () => onTogglePick("vertex"),
              error: targetPickError,
            }}
            onChange={(change) => setForm((f) => ({ ...f, ...change }))}
          />
          <HoleFeatureScope
            form={form}
            bodies={scopeBodies}
            onChange={(update) => setForm(update)}
          />

          {/* Type — a plain bore, or a coaxial recess at the face (a
              counterbore cylinder for a cap screw, a countersink cone for a
              flat head). Simple is the default; the recess fields reveal. */}
          <FieldRow label="Type">
            <SegmentedControl
              label="Type"
              hideLabel
              value={form.typeKind}
              options={TYPE_OPTIONS}
              onChange={(typeKind) => setForm((f) => ({ ...f, typeKind }))}
            />
          </FieldRow>
          {form.typeKind === "counterbore" ? (
            <>
              <ValueField
                label="C'bore Ø"
                layout="inline"
                unit={unit}
                kind="length"
                pointer="/type/cbore_diameter_mm"
                data-testid="hole-cbore-diameter"
                value={form.cboreDiameterInput}
                error={cboreDiameterMsg}
                onValueChange={(value) =>
                  setForm((f) => ({
                    ...f,
                    cboreDiameterInput: value,
                  }))
                }
                onFocus={(e) => e.currentTarget.select()}
              />
              <ValueField
                label="C'bore depth"
                layout="inline"
                unit={unit}
                kind="length"
                pointer="/type/cbore_depth_mm"
                data-testid="hole-cbore-depth"
                value={form.cboreDepthInput}
                error={cboreDepthMsg}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, cboreDepthInput: value }))
                }
                onFocus={(e) => e.currentTarget.select()}
              />
            </>
          ) : null}
          {form.typeKind === "countersink" ? (
            <>
              <ValueField
                label="C'sink Ø"
                layout="inline"
                unit={unit}
                kind="length"
                pointer="/type/csink_diameter_mm"
                data-testid="hole-csink-diameter"
                value={form.csinkDiameterInput}
                error={csinkDiameterMsg}
                onValueChange={(value) =>
                  setForm((f) => ({
                    ...f,
                    csinkDiameterInput: value,
                  }))
                }
                onFocus={(e) => e.currentTarget.select()}
              />
              <div className="flex items-start pr-3">
                <ValueField
                  className="min-w-0 grow"
                  label="C'sink angle"
                  layout="inline"
                  unit="°"
                  kind="angle"
                  pointer="/type/csink_angle_deg"
                  data-testid="hole-csink-angle"
                  aria-label="Countersink included angle (degrees)"
                  value={form.csinkAngleInput}
                  error={csinkAngleMsg}
                  onValueChange={(value) =>
                    setForm((f) => ({
                      ...f,
                      csinkAngleInput: value,
                    }))
                  }
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div
                  role="group"
                  aria-label="Standard countersink angles"
                  className="flex shrink-0 items-center gap-1 pt-1.5"
                >
                  {CSINK_STANDARD_ANGLES.map((angle) => (
                    <PresetChip
                      key={angle}
                      testId={`hole-csink-angle-${angle}`}
                      label={`${angle}°`}
                      ariaLabel={`Set countersink angle to ${angle} degrees`}
                      active={Number(form.csinkAngleInput) === angle}
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          csinkAngleInput: String(angle),
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {/* Thread — disclosed, because the everyday hole is a clearance hole
              and this block was ~5 of the card's 12 rows. The summary reports
              the callout, so a tapped hole never hides behind a shut door.

              The thread adds no geometry: the kernel cuts the tap drill and
              records the designation on the feature. The description says
              EXACTLY that and no more — it used to promise "carries the callout
              to drawings", and no drawing note, BOM column, PDF/DXF or STEP path
              reads the thread field at all (UI-REVIEW 2026-07-30 P1). */}
          <div className="px-3 pt-1">
            <Disclosure
              label="Thread"
              data-testid="hole-thread-toggle"
              summary={
                threadFault !== null
                  ? `Can't cut ${designation}`
                  : form.tapped
                    ? designation
                    : "None"
              }
              summaryTone={threadFault !== null ? "flag" : "quiet"}
              open={threadOpen}
              onOpenChange={setThreadOpen}
            >
              <div className="flex flex-col gap-2 pt-1">
                <Checkbox
                  label="Tapped"
                  data-testid="hole-tapped"
                  description="Cuts the tap drill only: no helix, no note on drawings yet."
                  checked={form.tapped}
                  onChange={(tapped) =>
                    setForm((f) => applyTapped(f, tapped, unit))
                  }
                />
                {form.tapped ? (
                  <>
                    {/* THE callout — a drafting thread note, stamped: a leader
                      tick into the designation, then the note rule running out.
                      The only place a tapped hole is visible at all (its solid
                      is byte-identical to a plain bore). */}
                    <div
                      role="group"
                      aria-label="Thread callout"
                      className="flex items-center gap-2"
                    >
                      <span
                        aria-hidden
                        data-testid="hole-thread-tick"
                        className="h-px w-3 shrink-0 bg-brass"
                      />
                      <span
                        data-testid="hole-thread-designation"
                        className="shrink-0 font-display text-lg leading-none tracking-[0.06em] text-brass"
                      >
                        {designation}
                      </span>
                      <span
                        aria-hidden
                        className="h-px grow bg-brass/40"
                        data-testid="hole-thread-rule"
                      />
                      {/* The derived bore, one click away. Brass when the
                          Diameter above already IS the tap drill, so an
                          override reads back, and the chip restores it. */}
                      <span className="font-body text-xs text-gauge">
                        Tap drill
                      </span>
                      <PresetChip
                        testId="hole-thread-tap-drill"
                        label={`Ø${formatLength(threadTapDrillMm(form), unit)}`}
                        ariaLabel={`Set the diameter to the ${designation} tap drill`}
                        active={boreIsTapDrill(form, unit)}
                        onClick={() => setForm((f) => applyTapDrill(f, unit))}
                      />
                    </div>

                    <div className="flex gap-2">
                      <SelectField
                        className="flex-1"
                        label="Size"
                        data-testid="hole-thread-size"
                        aria-label="Nominal thread size"
                        value={String(form.threadNominalMm)}
                        options={sizeOptions}
                        error={threadSizeMsg}
                        onChange={(e) =>
                          setForm((f) =>
                            applyThreadNominal(f, Number(e.target.value), unit),
                          )
                        }
                      />
                      <SelectField
                        className="flex-1"
                        label="Pitch"
                        data-testid="hole-thread-pitch"
                        aria-label="Thread pitch (millimeters)"
                        value={String(form.threadPitchMm)}
                        options={pitchOptions}
                        error={threadPitchMsg}
                        onChange={(e) =>
                          setForm((f) =>
                            applyThreadPitch(f, Number(e.target.value), unit),
                          )
                        }
                      />
                    </div>
                  </>
                ) : null}
              </div>
            </Disclosure>
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
