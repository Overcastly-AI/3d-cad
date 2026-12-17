/**
 * The feature-create tools, rendered in the full-width top band when NOT
 * sketching (the mode-off half of the command surface). These are the same
 * scribed icon buttons that used to live in the feature-tree panel's CREATE
 * row — grouped like Fusion's Create — moved up so the top band is always the
 * command surface. Every test hook is preserved: `new-sketch`, `new-extrude`,
 * `new-revolve` keep their ids, labels, and disabled semantics.
 *
 * Fusion's Create / Modify split is the growth path: the sketch-consuming verbs
 * live in Create, the body-editing verbs (fillet, chamfer; sweep/shell to come)
 * in a sibling **Modify** group. A Modify tool needs a solid body AND a landed
 * kernel op — until both are true its button stays honestly disabled (the
 * accelerator is engraved in the tooltip so it teaches the keyboard the moment
 * it lights up), matching how Extrude greys out until a sketch is solved.
 */
import {
  BandActionCell,
  BandStateCell,
  DrawingSheetIcon,
  ToolButton,
  ToolGroup,
  VerbGlyph,
} from "@loft/design";
import type { FlyoutItem, ToolProposal, VerbGlyphProps } from "@loft/design";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ExportedFile, ExportFormat } from "../api/exportPart";
import { useCommandActionStore } from "../features/commandActions";
import { verbHint, verbLabel } from "../features/patternScope";
import { useCancelKey, useGlobalKeys } from "../lib/modalGate";
import { KEY_PARAMETERS, partVerbKey } from "../shortcuts/registry";
import { ExportToolGroup } from "./ExportToolGroup";
import { HistoryGroup } from "./HistoryGroup";
import type { NextStepProposal, NextStepTool } from "./nextStep";

/**
 * Which groups keep their words when the band runs out of room (higher holds
 * on longer — `CommandBand` guarantee #3). Ordered by INFORMATION PER PIXEL,
 * measured on this band at the icon tier vs the labeled one:
 *
 *   Export       +160px   format CODES — "STEP" / "STL" / "3MF" / "GLB". Three
 *                         of the four glyphs are the same mesh strip with one
 *                         differentiating mark, and no picture can spell a
 *                         format name. These labels are the only ones here
 *                         carrying information the icon cannot, and export is
 *                         the verb EXPORT-1 exists to keep findable.
 *   Inspect       +37px   the cheapest words on the band, and its one tool is
 *                         a MODE you toggle rather than a feature you add — a
 *                         distinction the caliper glyph does not draw.
 *   Create       +407px   the family a newcomer reaches for before the icons
 *                         are learned, so it is the first VERB group to earn
 *                         its width.
 *   Modify       +444px   same class as Create, reached once the tool set is
 *                         already familiar.
 *   Sheet metal  +524px   the widest labels on the band for a family that is
 *                         inert on every part that is not sheet metal — last
 *                         to earn 524px.
 *
 * History is icon-only by construction (frontend-qa 07-17 P2), so it has no
 * words to shed and sits at the default.
 */
const LABEL_PRIORITY = {
  export: 40,
  inspect: 30,
  create: 20,
  modify: 10,
  sheetMetal: 0,
} as const;

export interface CreateStripProps {
  /** The feature tree has loaded (buttons stay disabled until it has). */
  treeReady: boolean;
  /**
   * An earlier history snapshot exists to restore (the tree response's
   * `can_undo` — docs/design/undo-redo.md). At the ring's floor the button
   * disables with its honest reason, like every other gated tool.
   */
  canUndo?: boolean;
  /** A later history snapshot exists to restore (`can_redo` — the mirror gate). */
  canRedo?: boolean;
  /**
   * The tree write currently holding the History tools, or null. Both buttons
   * disable while ANY of these is in flight, and the tooltip names the TRUE
   * reason (an idle Redo held by a running undo says "Undoing…", never
   * "Redoing…"): an undo, a redo, or a rollback-bar move (history and the
   * rollback bar mutually exclude — both rewrite the tree under the OCC).
   */
  historyHold?: "undo" | "redo" | "rollback" | null;
  /** Undo one feature-tree edit (Ctrl/⌘+Z). */
  onUndo?: () => void;
  /** Redo one feature-tree edit (Ctrl/⌘+Shift+Z, Ctrl+Y). */
  onRedo?: () => void;
  /** Enter sketch mode — pick a plane, then L / R / C / A. */
  onNewSketch: () => void;
  /**
   * True when a STEP file may be imported: the part has no body yet. Import is
   * a BASE feature — the first body-affecting one — so it disables (with a
   * legible tooltip reason) once any body exists, like Extrude greys until a
   * sketch solves.
   */
  canImportStep?: boolean;
  /** An import is in flight (button disabled, its status shown in the viewport). */
  importingStep?: boolean;
  /** Bring an external solid in as the base body from a chosen `.step`/`.stp`. */
  onImportStep?: (file: File) => void;
  /** Author a standalone datum (construction) plane the tree can reuse. */
  onNewDatum?: () => void;
  /**
   * Open the datum editor on Plane Along Path (Fusion's Construct row). Gated
   * on `canPipe`: it needs the same thing, a curve to sit normal to.
   */
  onNewPlaneAlongPath?: () => void;
  /** True when a solved sketch exists to extrude. */
  canExtrude: boolean;
  onNewExtrude: () => void;
  /** True when a solved sketch exists to revolve (same gate as extrude). */
  canRevolve: boolean;
  onNewRevolve: () => void;
  /**
   * True when ≥2 sketch features exist to designate as a sweep's profile and
   * path (a sweep references two earlier sketches, not the implicit one).
   */
  canSweep: boolean;
  onNewSweep: () => void;
  /**
   * True when there is a curve to run a pipe along: a solved sketch, or a body
   * whose edges can be picked (PIPE-ALONG-PATH).
   */
  canPipe?: boolean;
  onNewPipe?: () => void;
  /** Open a 3D sketch: points and lines in model space (SKETCH-3D). */
  onNewSketch3D?: () => void;
  /**
   * True when ≥2 sketch features exist to blend through as a loft's ordered
   * sections (a loft references a LIST of earlier sketches, not the implicit
   * one) — the same two-sketch gate as sweep.
   */
  canLoft: boolean;
  onNewLoft: () => void;
  /**
   * A solid body exists to modify. When false — or when a Modify handler is
   * not yet wired (the kernel op hasn't landed) — that Modify tool is disabled.
   */
  canModify?: boolean;
  /** Round the selected edges (arrives with the geometry fillet op). */
  onFillet?: () => void;
  /** Bevel the selected edges (arrives with the geometry chamfer op). */
  onChamfer?: () => void;
  /** Repeat the current body into a linear/circular array (P). */
  onPattern?: () => void;
  /**
   * The feature the user selected in the tree, when a pattern/mirror can act on
   * it — the verbs then PROPOSE it by name ("Repeat Hole1") instead of offering
   * a generic array of the whole body (docs/design/pattern-scope.md §7.2; the
   * flow rule "the next step is visible from the current state"). Null when
   * nothing is selected: a toolbar that renamed itself on every tree change
   * would be noise, so only an explicit selection moves these words.
   */
  scopeSubject?: string | null;
  /**
   * Retire the tree selection that named {@link scopeSubject}, so the verbs go
   * back to proposing the whole body. The band's SCOPE cell owns this because
   * the band is where the consequence is stated — a state a surface announces
   * and cannot retract is a dead end (design mandate, flow rule 4). Omit it and
   * the cell renders as a pure readout.
   */
  onClearScope?: () => void;
  /** Hollow the current body to a uniform wall, opening picked faces (H). */
  onShell?: () => void;
  /** Taper picked faces for mold release about a neutral plane (D). */
  onDraft?: () => void;
  /** Drill a cylindrical hole into the current body at a point on a face (O). */
  onHole?: () => void;
  /** Reflect the current body about a plane and union the reflection in (I). */
  onMirror?: () => void;
  /**
   * A solved sketch exists to thicken into a sheet-metal base flange (the same
   * gate as Extrude — a base flange consumes a sketch profile).
   */
  canBaseFlange?: boolean;
  /** Thicken a sketch profile to gauge — the sheet-metal part's first body. */
  onNewBaseFlange?: () => void;
  /**
   * The part is sheet metal (a base flange exists), so an edge flange can fold
   * off one of its straight edges, and the flat pattern can be unfolded.
   */
  canEdgeFlange?: boolean;
  /** Fold a leg off a picked straight edge of the sheet body. */
  onNewEdgeFlange?: () => void;
  /**
   * The part is sheet metal (a base flange exists), so a hem can fold a picked
   * straight edge 180° back onto the sheet — the same gate as edge flange.
   */
  canHem?: boolean;
  /** Fold a picked straight edge 180° back onto the sheet (a closed or open hem). */
  onNewHem?: () => void;
  /**
   * The part has ≥2 edge flanges whose bends can meet at a corner, so a corner
   * relief can notch that corner. Below two edge flanges the tool disables.
   */
  canCornerRelief?: boolean;
  /** Notch the shared corner of two adjacent edge flanges (corner relief). */
  onNewCornerRelief?: () => void;
  /** The flat pattern can be unfolded (the part is sheet metal). */
  canFlatPattern?: boolean;
  /** A flat-pattern unfold is in flight (opening the drawing). */
  flatteningPattern?: boolean;
  /** Unfold the sheet body onto a flat-pattern drawing (the model→flatten loop). */
  onFlatPattern?: () => void;
  /** A profile-only flat-pattern DXF download is in flight. */
  exportingFlatDxf?: boolean;
  /**
   * Download the flat pattern as a profile-only DXF cut path — the file a
   * laser/turret vendor asks for by name (AUDIT-PRODUCT F-2a). Sits beside
   * "Flat pattern" rather than in the Export group because it is a SHEET-METAL
   * deliverable and shares that verb's gate: both need a sheet body, and the
   * next thing a user wants after seeing the blank is to send it out.
   */
  onExportFlatDxf?: () => void;
  /**
   * Two or more bodies exist to fuse (a `merge: false` add / an import started a
   * second body). Below two bodies the Combine tool disables with its reason.
   */
  canCombine?: boolean;
  /** Fuse two bodies into one via a boolean union (multi-body §MB-1). */
  onCombine?: () => void;
  /** The Parameters panel is open (the tool reads as on). */
  parametersOpen?: boolean;
  /**
   * Open or close the Parameters panel (PART-PARAMETERS): Fusion's Modify >
   * Change Parameters. Needs no body, only a loaded tree.
   */
  onToggleParameters?: () => void;
  /** The Cut list panel is open (the tool reads as on). */
  cutListOpen?: boolean;
  /**
   * Open or close the Cut list panel (CUT-LIST): the bodies grouped by
   * profile, material and measured length. Needs a body, as Measure does.
   */
  onToggleCutList?: () => void;
  /**
   * Draft this part on a new drawing (QA-PART-DRAWING-CMD), as the assembly's
   * Drawing does: the sheet opens with the part already its source. Omit it
   * and the Document group is not rendered.
   */
  onOpenDrawing?: () => void;
  /** The drawing is being created. */
  drawingBusy?: boolean;
  /** A solid body exists to inspect — the Measure tool lights up. */
  canMeasure?: boolean;
  /** The Measure tool is armed (picking targets in the viewport). */
  measuring?: boolean;
  /** Toggle the Measure tool (M). */
  onToggleMeasure?: () => void;
  /** The section view is on (benchmark 2026-12, item 11). */
  sectionActive?: boolean;
  /** Turn the section view on or off. Undefined: the tool is not offered. */
  onToggleSection?: () => void;
  /** The Appearance panel is open. */
  appearanceOpen?: boolean;
  /** Open or close the Appearance panel. Undefined: not offered. */
  onToggleAppearance?: () => void;
  /**
   * The command currently open in an editor (e.g. "Fillet"), or null. While a
   * command is open the band RECEDES to an in-command bar — the active command
   * name + OK / Cancel — and the tool groups fall back (kept in the a11y tree,
   * still locked, but out of the visual band): the band reads "you are inside
   * Fillet", not "here is the whole toolbar, greyed" (UI-REVIEW 2026-07-16,
   * Batch 3 item 10 — Fusion/Plasticity in-command chrome). Switching tools can
   * still never discard the open command's picks (Track C P1, the
   * fillet→extrude pick-loss).
   */
  activeCommand?: string | null;
  /** Commit the open command (runs its validated submit via the action bus). */
  onCommandOk?: () => void;
  /** Cancel the open command (the workspace closes the editor). */
  onCommandCancel?: () => void;
  /**
   * Write the part's current evaluated body to a file — the band's terminal
   * verb. Omit it and the EXPORT group is not rendered at all.
   *
   * Export lives HERE, in document-level chrome, because it is an action and
   * not a readout: it used to exist only as the last cell of the Inspector's
   * readout stack, so collapsing that panel removed the only way to get a file
   * out of the product (EXPORT-1; founder, 2026-08-17). The Inspector keeps its
   * strip — that is the right place for the "this file would be partial"
   * notice — but the affordance the user reaches for survives a panel collapse.
   */
  onExport?: (format: ExportFormat) => Promise<ExportedFile>;
  /** Why export is inert (nothing built / unverified), or undefined when ready. */
  exportDisabledReason?: string;
  /** Allowed, but the file would be a prefix of the tree. */
  exportPartial?: boolean;
  /** What makes it a prefix, in a clause — `ExportGate.qualifier` (EXPORT-3). */
  exportPartialQualifier?: string;
  /** QA hook: the export gate state name the workspace derived. */
  exportState?: string;
  /**
   * FLOW-B3 — what the band proposes now that a feature has landed, or null.
   *
   * Derived by `nextStepFor(tree.features)` in the workspace and passed in, so
   * the band draws a decision it does not make: the TABLE (which verb follows
   * which, and the much longer list of verbs that propose nothing) is a pure
   * module with its own unit tests, and this component only knows how a
   * proposal looks. Two further conditions are applied HERE, because only the
   * band knows them — the proposed tool must be usable, and the user must not
   * have already answered.
   */
  nextStep?: NextStepProposal | null;
  /**
   * The Build group (installed plugins, PLUGIN-UI), rendered after Sheet
   * metal: it is built by its own component from the served catalog.
   */
  buildGroup?: ReactNode;
}

/**
 * The proposal the band is actually drawing — {@link CreateStripProps.nextStep}
 * minus the ones the user has already answered.
 *
 * WRITTEN ONCE PER BUILD, NEVER RE-ARMED FOR THE SAME FEATURE — and the BUILD
 * half of that is `components/useNextStep.ts`, which is the workspace's gate
 * rather than this one: a proposal reaches this hook only for a feature the
 * workspace watched arrive, so a page load cannot re-arm what a session already
 * retired (W2 review, finding 6). This hook owns the ANSWERED half. The accent has
 * no dismiss control by design: it occupies no space and blocks nothing, so an
 * `×` would cost more room than the mark it removes. Two gestures retire it,
 * and both are things the user was already doing:
 *
 *  - opening ANY command — the user has just said what they are doing next, so
 *    a dot still insisting on something else is a nag;
 *  - `Esc` — the product's one universal "not that" key, which otherwise would
 *    be the only visible thing on screen it did not dismiss.
 *
 * The dismissal keys on the FEATURE ID rather than on the tool, so closing the
 * editor re-opens nothing, and the next build arms a fresh dot with no reset.
 */
function useNextStepAccent(
  proposal: NextStepProposal | null,
  locked: boolean,
): NextStepProposal | null {
  const [dismissed, setDismissed] = useState<string | null>(null);
  // The live proposal, readable from a listener that must NOT re-subscribe on
  // every tree change: a keydown handler that unregisters and re-registers as
  // state moves is how a listener ends up absent at the moment it is needed.
  const live = useRef<string | null>(null);
  live.current = proposal?.featureId ?? null;

  useEffect(() => {
    // Only what was live at the instant the lock closed. Deliberately NOT keyed
    // on the proposal too: a feature lands WHILE its command is still open, so
    // a wider dependency would dismiss the new proposal with the old command.
    if (locked && live.current !== null) setDismissed(live.current);
  }, [locked]);

  /** What the band is actually SHOWING — null once the dot has been answered. */
  const shown =
    proposal === null || proposal.featureId === dismissed ? null : proposal;

  /**
   * THE QUIETEST RUNG OF THE CANCEL CASCADE. This was a raw window listener
   * that read neither `defaultPrevented` nor the typing target, so an Escape
   * aimed at the proposal chip in front of it un-marked the band as well —
   * two steps back from one key, and the chip's offer is one-shot, so the
   * second step could not be taken back (cross-item QA, 2026-09-13).
   *
   * `"mark"` is last by design: a dot that only suggests is the least likely
   * thing a user meant to dismiss while anything else is on screen.
   *
   * Gated on `shown`, NOT on `proposal`: a rung that stands with nothing to
   * back out of still CLAIMS the key, and the cascade would then spend an
   * Escape on a no-op while the workspace's own owners stood down on
   * `defaultPrevented`. Measured after the first cut of this — the dot was
   * gone and `data-cancel-rungs` still read `mark`. A listener must be armed
   * exactly when its subject is on screen, which is one fact rather than a
   * second derivation of it.
   */
  useCancelKey(
    "mark",
    shown === null
      ? null
      : () => {
          if (live.current !== null) setDismissed(live.current);
        },
  );

  return shown;
}

/**
 * How long a NEW step's offer stays up unprompted before it settles back to
 * the bare dot — long enough to read `NEXT FILLET F` and its one-line caption
 * (six to eight words) without chasing it, short enough that a user who is not
 * looking at the band is not left with a note parked over the model. Anything
 * the user does first ends it sooner; hover and keyboard focus bring it back
 * at will, so a note that settles has not been lost.
 */
export const NEXT_STEP_ANNOUNCE_MS = 4000;

/**
 * Is the band's offer being SAID OUT LOUD right now — the once-per-step
 * reveal, before it settles back to the bare dot.
 *
 * WHAT COUNTS AS A NEW STEP: a proposal about a feature this band has not
 * announced before, i.e. a new `featureId`. That is the identity the proposal
 * already arms and dismisses on (`NextStepProposal.featureId`, "written once
 * per build"), and it is used here for the same reason: a step is a BUILD, not
 * a verb. Keying on the verb or the caption instead would go wrong both ways —
 * a second extrude after a first is a new body the user just made (so it is
 * worth saying, even in the same words), while the SAME build's proposal
 * coming back is not news at all. And it does come back: suppressing the
 * feature and un-suppressing it (measured — the case `next-step-label.spec.ts`
 * drives) drops the proposal and returns it under the same id, and anything
 * else that hides the body and restores it will do the same. Keyed on "the
 * accent appeared", each of those would re-announce a proposal the user has
 * already read. So the memory is a SET of ids rather than "the last one", and
 * it outlives the accent vanishing.
 *
 * `live` is the proposal as actually DRAWN (null while a command holds the
 * band): a feature lands while its own command is still open, and announcing
 * then would spend the one showing behind a sheet nobody can see through.
 *
 * WHAT SETTLES IT: the hold running out, or the user's next action — any
 * pointer press, wheel or key anywhere. Every one of those listeners is
 * PASSIVE: it never calls `preventDefault` and never claims a key, so the
 * press still does what it was aimed at (the keyboard path goes through
 * `useGlobalKeys`, which also stands down for a focused control's own
 * activation key — the W2 finding this file must not reintroduce).
 */
function useNextStepAnnouncement(live: NextStepProposal | null): boolean {
  const said = useRef<Set<string>>(new Set());
  const [saying, setSaying] = useState<string | null>(null);
  const id = live?.featureId ?? null;

  useEffect(() => {
    if (id === null || said.current.has(id)) return;
    said.current.add(id);
    setSaying(id);
  }, [id]);

  const settle = useCallback(() => setSaying(null), []);
  const armed = saying !== null;
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(settle, NEXT_STEP_ANNOUNCE_MS);
    const options = { capture: true, passive: true } as const;
    window.addEventListener("pointerdown", settle, options);
    window.addEventListener("wheel", settle, options);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", settle, options);
      window.removeEventListener("wheel", settle, options);
    };
  }, [armed, settle]);
  useGlobalKeys("the next-step announcement", armed ? settle : null, {
    capture: true,
    whileTyping: true,
  });

  return id !== null && saying === id;
}

export function CreateStrip({
  treeReady,
  canUndo = false,
  canRedo = false,
  historyHold = null,
  onUndo,
  onRedo,
  onNewSketch,
  canImportStep = false,
  importingStep = false,
  onImportStep,
  onNewDatum,
  onNewPlaneAlongPath,
  canExtrude,
  onNewExtrude,
  canRevolve,
  onNewRevolve,
  canSweep,
  onNewSweep,
  canPipe = false,
  onNewPipe,
  onNewSketch3D,
  canLoft,
  onNewLoft,
  canModify = false,
  onFillet,
  onChamfer,
  onPattern,
  scopeSubject = null,
  onClearScope,
  onShell,
  onDraft,
  onHole,
  onMirror,
  canBaseFlange = false,
  onNewBaseFlange,
  canEdgeFlange = false,
  onNewEdgeFlange,
  canHem = false,
  onNewHem,
  canCornerRelief = false,
  onNewCornerRelief,
  canFlatPattern = false,
  flatteningPattern = false,
  onFlatPattern,
  exportingFlatDxf = false,
  onExportFlatDxf,
  canCombine = false,
  onCombine,
  parametersOpen = false,
  onToggleParameters,
  canMeasure = false,
  measuring = false,
  onToggleMeasure,
  sectionActive = false,
  onToggleSection,
  appearanceOpen = false,
  onToggleAppearance,
  cutListOpen = false,
  onToggleCutList,
  onOpenDrawing,
  drawingBusy = false,
  activeCommand = null,
  onCommandOk,
  onCommandCancel,
  onExport,
  exportDisabledReason,
  exportPartial = false,
  exportPartialQualifier,
  exportState,
  nextStep = null,
  buildGroup = null,
}: CreateStripProps) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const importReady =
    treeReady && canImportStep && !importingStep && onImportStep !== undefined;
  // The open editor publishes its submit gate here; the OK cell shows its true
  // (disabled) state on an invalid form instead of looking actionable but no-op.
  const okReady = useCommandActionStore((s) => s.okReady);

  const filletReady = canModify && treeReady && onFillet !== undefined;
  const chamferReady = canModify && treeReady && onChamfer !== undefined;
  const patternReady = canModify && treeReady && onPattern !== undefined;
  const shellReady = canModify && treeReady && onShell !== undefined;
  const draftReady = canModify && treeReady && onDraft !== undefined;
  const holeReady = canModify && treeReady && onHole !== undefined;
  const mirrorReady = canModify && treeReady && onMirror !== undefined;
  const combineReady = canCombine && treeReady && onCombine !== undefined;
  const parametersReady = treeReady && onToggleParameters !== undefined;
  const baseFlangeReady =
    canBaseFlange && treeReady && onNewBaseFlange !== undefined;
  const edgeFlangeReady =
    canEdgeFlange && treeReady && onNewEdgeFlange !== undefined;
  const hemReady = canHem && treeReady && onNewHem !== undefined;
  const cornerReliefReady =
    canCornerRelief && treeReady && onNewCornerRelief !== undefined;
  const flatPatternReady =
    canFlatPattern &&
    treeReady &&
    !flatteningPattern &&
    onFlatPattern !== undefined;
  const flatDxfReady =
    canFlatPattern &&
    treeReady &&
    !exportingFlatDxf &&
    onExportFlatDxf !== undefined;

  // An open command scopes the whole band: every tool locks with one honest
  // reason, so no click can discard the open command's picks (Track C P1).
  const locked = activeCommand != null && activeCommand !== "";
  const lockReason = locked ? `Finish ${activeCommand} first` : undefined;
  /** The tooltip's second line: the lock reason wins, else the gate reason. */
  const captionFor = (ready: boolean, reason: string): string | undefined =>
    locked ? lockReason : ready ? undefined : reason;
  /**
   * The scope proposal's second channel, and it is load-bearing rather than
   * belt-and-braces. At the 1280x800 floor the band has MEASURED itself into
   * the icon tier for Create/Modify, so the renamed label ("Repeat Hole1") is
   * shed — and that is the width the quality floor names. `ToolButton`'s own
   * contract for the icon tier is that "icon + group eyebrow + tooltip carry
   * the name", so the proposal rides the caption, which is never shed and which
   * `aria-describedby` already routes to screen readers.
   *
   * Deliberately NOT fixed by promoting Modify's `labelPriority`: that scale is
   * a measured information-per-pixel ordering, and the group it would demote is
   * EXPORT, whose format codes EXPORT-1 exists to keep findable.
   */
  const scopeCaptionFor = (
    ready: boolean,
    reason: string,
  ): string | undefined => {
    const gate = captionFor(ready, reason);
    if (gate !== undefined || scopeSubject === null) return gate;
    return `Repeats ${scopeSubject}, not the whole body`;
  };

  /**
   * FLOW-B3 — the accent, after the two conditions only the band can check.
   *
   * `canModify` is the honest one and it is not belt-and-braces: it is the
   * workspace's "a built body exists". Every MODIFY row is already gated on it
   * through its own `ready` flag, but `extrude`/`revolve` are gated on a SOLVED
   * SKETCH, so an extrude that failed to build would otherwise leave the band
   * cheerfully proposing another one on a part that has no body. A proposal
   * after a build that produced nothing is the class of lie this whole idiom
   * dies of, so it is checked once, here, for every row.
   */
  const accent = useNextStepAccent(canModify ? nextStep : null, locked);
  /**
   * Whether each tool that can take the accent is usable right now. A proposal
   * on a disabled tool would be a dead end — the accent's whole claim is "you
   * can do this now" — so this is required for the dot AND for the
   * announcement. Keyed by the `NextStepTool` union, so a tool added to the
   * table without a row here is a compile error rather than a dot that never
   * lights.
   */
  const nextStepReady: Readonly<Record<NextStepTool, boolean>> = {
    "new-extrude": canExtrude && treeReady,
    "new-revolve": canRevolve && treeReady,
    "new-fillet": filletReady,
    "new-chamfer": chamferReady,
    "new-hole": holeReady,
    "new-edge-flange": edgeFlangeReady,
  };
  /** The proposal as actually DRAWN on the band — null when no tool wears it. */
  const drawn =
    accent !== null && !locked && nextStepReady[accent.tool] ? accent : null;
  const announcing = useNextStepAnnouncement(drawn);

  /**
   * Everything the ACCENTED tool wears, as one spread — the glyph (always), the
   * proposal's caption, the `proposal` state that makes `ToolButton` draw the
   * dot and its leader note, and the `data-next-step` hook the flow audit
   * names. One call per candidate tool, because props that must agree at six
   * call sites will otherwise drift apart at exactly one of them.
   *
   * The dot and the note belong to `ToolButton` (`ToolOffer` in
   * `packages/design`), not to this band: the leader has to start at the dot's
   * exact centre and land on the stamp that replaces the tool's tooltip, and
   * geometry split across two packages is geometry that drifts. This band
   * decides only WHICH tool and WHETHER the note is being said out loud.
   */
  const withNextStep = (
    tool: NextStepTool,
    verb: VerbGlyphProps["verb"],
    caption: string | undefined,
  ): {
    icon: ReactNode;
    caption: string | undefined;
    proposal: ToolProposal | undefined;
    "data-next-step": "true" | undefined;
  } => {
    const on = drawn?.tool === tool;
    return {
      icon: (
        <>
          {/* THE ESCALATION (direction §8, taken after the 6px dot was built
              and measured). The dot alone paints 16 brass pixels at 1280x800 —
              against the active scribe's 88 — and while it is the ONLY brass in
              the 1245px band, it reads as confirmation once you are looking at
              the band rather than as something that calls you to it. The glyph
              adds little further INK (27 strict px against the dot's 16; a
              scribed glyph is a 1.6px stroke, not a filled shape). What it adds
              is EXTENT: brass across the whole 32px cell instead of a 6px point,
              which is what peripheral vision actually resolves.

              A WRAPPER SPAN, not a `className` on the button. The colour has to
              beat `ToolButton`'s own `text-mist`, and passing `text-brass`
              through `className` would leave that to the order two utilities
              happen to occupy in the generated stylesheet — a rule that is true
              today and silently reversible by an unrelated edit to the palette.
              The glyph's stroke is `currentColor`, so a span INSIDE the button
              wins by inheritance instead: the nearest ancestor with a `color`
              is this one, whatever the button says. No specificity contest, and
              nothing in `packages/design` has to change.

              The wrapper COSTS NO LAYOUT, which is the constraint that made
              the 6px dot safe at the 1280x800 floor and which the escalation
              must not quietly spend. An added inline span is exactly how the
              key-card rows came to be 29px tall to carry 17px of text one
              commit ago — the glyph would sit on a line box and inherit the
              font's descent as slack. It does not happen here because
              `ToolButton`'s icon slot is a flex container, so this span is a
              flex ITEM and is blockified: no line box, no strut.

              That is a dependency on a component in `packages/design`, so it is
              asserted rather than assumed — `toolbar-overflow.spec.ts` measures
              every group against the frame at 1280/1440/1600 and is what would
              catch it if that slot ever stopped being flex. A `contents` class
              was tried here first to remove the dependency outright; measured,
              it changed button, icon and band geometry by exactly zero, so it
              was dropped rather than left in reading as load-bearing.

              It is still NOT the active state, and the difference is load-
              bearing rather than incidental: `active` is brass glyph PLUS the
              bottom scribe PLUS `aria-pressed`. A proposal is brass glyph and
              dot, with no scribe and no pressed state — so "this tool is on"
              and "do this next" stay tellable apart, which is asserted both
              ways in `next-step-accent.spec.ts`. */}
          <span className={on ? "text-brass" : undefined}>
            <VerbGlyph verb={verb} />
          </span>
        </>
      ),
      // The gate/lock reason still wins where there is one — but `on` requires
      // `ready && !locked`, so the two can never both want the line.
      caption: on && drawn !== null ? drawn.caption : caption,
      proposal: on ? (announcing ? "announced" : "resting") : undefined,
      "data-next-step": on ? "true" : undefined,
    };
  };

  /**
   * The letter a create/modify verb answers to, upper-cased for the tooltip's
   * `Kbd`. Read from the shortcut registry rather than typed here: a band that
   * prints a hardcoded key is correct the day it is written and silently lying
   * afterwards, and `undefined` is a real answer for the verbs that have no
   * letter (combine, most of sheet metal).
   */
  const verbKey = (
    tool: Parameters<typeof partVerbKey>[0],
  ): string | undefined => partVerbKey(tool)?.toUpperCase();

  /**
   * CREATE ▾ — the group's low-frequency verbs, behind its eyebrow the way
   * Fusion's Create menu holds Pipe and the Construct planes. A band cell is
   * paid for by every session; these are reached in a few, so they cost the
   * band a caret instead, and that is what lets the band afford its labels
   * (EXPORT's format codes at 1280, every label by 2800). A row that cannot
   * act yet says what it needs, in the menu, in place of the tooltip a band
   * cell would carry.
   */
  const pipeReady = canPipe && treeReady && onNewPipe !== undefined;
  const alongPathReady =
    canPipe && treeReady && onNewPlaneAlongPath !== undefined;
  const sketch3DReady = treeReady && onNewSketch3D !== undefined;
  const createMore: FlyoutItem[] = [
    {
      key: "sketch-3d",
      icon: <VerbGlyph verb="sketch" />,
      label: "3D sketch",
      "data-testid": "new-sketch-3d",
      "aria-label":
        "3D sketch — points and lines in model space, typed or snapped",
      available: sketch3DReady,
      requires: "the part to load",
      disabled: locked || !sketch3DReady,
      onSelect: () => onNewSketch3D?.(),
    },
    {
      key: "pipe",
      icon: <VerbGlyph verb="pipe" />,
      label: "Pipe",
      "data-testid": "new-pipe",
      "aria-label":
        "Pipe — a round bar or tube along picked sketch curves or edges",
      available: pipeReady,
      requires: "a path sketch",
      disabled: locked || !pipeReady,
      onSelect: () => onNewPipe?.(),
    },
    {
      key: "plane-along-path",
      icon: <VerbGlyph verb="datum" />,
      label: "Plane along path",
      "data-testid": "tool-plane-along-path",
      "aria-label": "Plane along path — a datum plane normal to a curve",
      available: alongPathReady,
      requires: "a sketch curve or edge",
      disabled: locked || !alongPathReady,
      onSelect: () => onNewPlaneAlongPath?.(),
    },
    // Create ▾ > Drawing (QA-PART-DRAWING-CMD): Onshape's "create Drawing" —
    // the way out of the part and onto paper, as the assembly band's Drawing.
    ...(onOpenDrawing === undefined
      ? []
      : [
          {
            key: "drawing",
            icon: <DrawingSheetIcon />,
            label: drawingBusy ? "Creating the sheet…" : "Drawing",
            onSelect: onOpenDrawing,
            disabled: locked || !treeReady || drawingBusy,
            "data-testid": "part-drawing",
            "aria-label": "Drawing — draft this part on a sheet",
          },
        ]),
  ];
  /**
   * MODIFY ▾ — Combine (inert on every single-body part, which is most of
   * them). Draft used to live here too and moved onto the band (benchmark
   * 2026-12, enclosure 1): an engineer looking for it under Modify did not
   * find it behind the caret.
   */
  const modifyMore: FlyoutItem[] = [
    {
      key: "combine",
      icon: <VerbGlyph verb="boolean" />,
      label: "Combine",
      "data-testid": "new-combine",
      "aria-label": "Combine — fuse two bodies into one (boolean union)",
      available: combineReady,
      requires: "two bodies",
      disabled: locked || !combineReady,
      onSelect: () => onCombine?.(),
    },
    // Fusion's Appearance sits under MODIFY: colour a body, not what it is
    // made of. Reached a few times per part, so a menu row, not a band cell.
    ...(onToggleAppearance === undefined
      ? []
      : [
          {
            key: "appearance",
            icon: <VerbGlyph verb="appearance" />,
            label: "Appearance",
            checked: appearanceOpen,
            "data-testid": "appearance-tool",
            "aria-label":
              "Appearance — colour the bodies with a finish or a custom colour",
            available: canMeasure,
            requires: "a body",
            disabled: locked || !canMeasure,
            onSelect: onToggleAppearance,
          },
        ]),
  ];
  /**
   * INSPECT ▾ — Section view (Fusion's Section Analysis, SolidWorks' Section
   * View): a VIEW of the body cut by a plane, never a feature. Measure stays
   * the group's button, as in Fusion's INSPECT; the eyebrow lights while the
   * section is on, so a view switched on from the menu stays visible.
   */
  const inspectMore: FlyoutItem[] =
    onToggleSection === undefined
      ? []
      : [
          {
            key: "section",
            icon: <VerbGlyph verb="section" />,
            label: "Section view",
            checked: sectionActive,
            "data-testid": "section-tool",
            "aria-label": sectionActive
              ? "Section view — turn the section view off"
              : "Section view — cut the view of the body by a plane (view only)",
            available: canMeasure,
            requires: "a body",
            disabled: locked || !canMeasure,
            onSelect: onToggleSection,
          },
        ];

  // Corner relief is the sheet's least-used verb (it needs two edge flanges
  // meeting at a corner), so it gives Draft its seat on the Modify row at the
  // 1280 floor (benchmark 2026-12, enclosure 1).
  const sheetMetalMore: FlyoutItem[] = [
    {
      key: "corner-relief",
      icon: <VerbGlyph verb="sheet_metal_corner_relief" />,
      label: "Corner relief",
      "data-testid": "new-corner-relief",
      "aria-label": cornerReliefReady
        ? "Corner relief — notch the shared corner of two adjacent edge flanges"
        : "Corner relief — add two edge flanges that meet at a corner first",
      available: cornerReliefReady,
      requires: "two edge flanges",
      disabled: locked || !cornerReliefReady,
      onSelect: () => onNewCornerRelief?.(),
    },
  ];

  return (
    <div
      aria-label="Create"
      data-testid="create-strip"
      data-command={activeCommand ?? undefined}
      className="flex items-stretch"
    >
      {/* The native file picker — kept in the DOM (hidden, non-tabbable) and
          triggered by the Import button, so a `.step`/`.stp` choice streams
          straight to the import route. Resetting the value lets the same file
          be re-chosen after an error. */}
      <input
        ref={importInputRef}
        type="file"
        accept=".step,.stp"
        data-testid="import-step-input"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file !== undefined && onImportStep !== undefined) {
            onImportStep(file);
          }
        }}
      />

      {/* In-command state: the band recedes to the active command + OK/Cancel.
          The tool groups below stay in the DOM (a11y tree + still locked) but
          fall out of the visual band, so it reads "you are inside <command>". */}
      {locked ? (
        <div
          data-testid="in-command"
          className="flex grow items-stretch"
          role="group"
          aria-label={`In command: ${activeCommand}`}
        >
          <BandStateCell
            eyebrow="In command"
            marker="▸"
            value={activeCommand}
            valueTestId="in-command-name"
          />
          <span aria-hidden className="my-2 w-px bg-hairline" />
          {/* The scope survives the command (REACH-2-FLOW P1-2/P1-3): the tree
              selection that named the subject is no longer thrown away at the
              door, so the band can keep saying what the open command is acting
              on while it is open — the same cell, in the same place, before
              and during. */}
          {/* DISTINCT test hooks from the resting cell below, deliberately:
              while a command is open the tool groups stay in the DOM (they go
              `sr-only`, so the a11y tree and the lock survive), which means BOTH
              cells exist at once. Sharing an id would make `getByTestId` a
              strict-mode violation for the next spec that reaches for it — and,
              worse, would let a spec assert the in-command cell and be answered
              by the hidden one. */}
          {scopeSubject !== null ? (
            <BandStateCell
              eyebrow="Scope"
              value={scopeSubject}
              valueTestId="in-command-scope-subject"
              data-testid="in-command-scope"
            />
          ) : null}
          <div className="ml-auto flex items-stretch divide-x divide-hairline border-l border-hairline">
            <BandActionCell
              label="Cancel"
              // FB-13, and P1-3's other half: a key that might discard your work
              // makes people hesitate. Cancel now KEEPS the selection that armed
              // the command, so say so — the caption is the only place a user
              // learns that backing out is free.
              caption={
                scopeSubject === null ? "Esc" : `Esc — keeps ${scopeSubject}`
              }
              data-testid="in-command-cancel"
              onClick={onCommandCancel}
            />
            <BandActionCell
              label="OK"
              caption={okReady ? "Enter" : "Finish the form"}
              accent
              disabled={!okReady}
              data-testid="in-command-ok"
              onClick={onCommandOk}
            />
          </div>
        </div>
      ) : null}

      <div
        data-testid="tool-groups"
        className={
          locked ? "sr-only" : "flex items-stretch divide-x divide-hairline"
        }
      >
        {/* History leads the band (the Fusion position): every modeling edit
            is reversible from here. The group itself is the SHARED
            HistoryGroup (identical in the assembly band); this band's truths
            ride in as captions — the rollback-bar hold and the open-command
            lock. Icon-only keeps the no-wrap band inside the 1280×800 floor
            (frontend-qa 07-17 P2). */}
        <HistoryGroup
          ready={treeReady}
          canUndo={canUndo}
          canRedo={canRedo}
          hold={
            historyHold === "undo" || historyHold === "redo"
              ? historyHold
              : null
          }
          holdReason={
            historyHold === "rollback" ? "Moving the rollback bar…" : null
          }
          lockReason={lockReason}
          onUndo={onUndo}
          onRedo={onRedo}
        />

        <ToolGroup
          eyebrow="Create"
          labelPriority={LABEL_PRIORITY.create}
          more={createMore}
          moreTestId="create-more"
        >
          <ToolButton
            icon={<VerbGlyph verb="import_step" />}
            showLabel
            label="Import"
            data-testid="import-step-button"
            aria-label={
              importReady || (canImportStep && importingStep)
                ? "Import STEP — bring an external solid in as the base body"
                : "Import STEP — only the first body can be imported; this part already has one"
            }
            caption={captionFor(
              importReady,
              canImportStep ? "Import unavailable" : "A body already exists",
            )}
            disabled={locked || !importReady}
            onClick={() => importInputRef.current?.click()}
          />
          <ToolButton
            icon={<VerbGlyph verb="sketch" />}
            showLabel
            label="Sketch"
            shortcut={verbKey("sketch")}
            data-testid="new-sketch"
            aria-label="New sketch — pick a plane, then L / R / C / A"
            caption={captionFor(treeReady, "Loading the tree…")}
            disabled={locked || !treeReady}
            onClick={onNewSketch}
          />
          <ToolButton
            icon={<VerbGlyph verb="datum" />}
            showLabel
            label="Datum"
            data-testid="tool-datum"
            aria-label="Datum plane — a construction plane a sketch can sit on"
            caption={captionFor(
              treeReady && onNewDatum !== undefined,
              "Loading the tree…",
            )}
            disabled={locked || !treeReady || onNewDatum === undefined}
            onClick={onNewDatum}
          />
          <ToolButton
            {...withNextStep(
              "new-extrude",
              "extrude",
              captionFor(canExtrude && treeReady, "Draw a sketch to extrude"),
            )}
            showLabel
            label="Extrude"
            shortcut={verbKey("extrude")}
            data-testid="new-extrude"
            aria-label={
              canExtrude
                ? "Extrude — add or cut a sketch profile"
                : "Extrude — draw a sketch first"
            }
            disabled={locked || !canExtrude || !treeReady}
            onClick={onNewExtrude}
          />
          <ToolButton
            {...withNextStep(
              "new-revolve",
              "revolve",
              captionFor(canRevolve && treeReady, "Draw a sketch to revolve"),
            )}
            showLabel
            label="Revolve"
            shortcut={verbKey("revolve")}
            data-testid="new-revolve"
            aria-label={
              canRevolve
                ? "Revolve — sweep a sketch profile about an axis"
                : "Revolve — draw a sketch first"
            }
            disabled={locked || !canRevolve || !treeReady}
            onClick={onNewRevolve}
          />
          <ToolButton
            icon={<VerbGlyph verb="sweep" />}
            showLabel
            label="Sweep"
            shortcut="S"
            data-testid="new-sweep"
            aria-label={
              canSweep
                ? "Sweep — carry a profile sketch along a path sketch, open or closed (S)"
                : "Sweep — draw a profile sketch and a path sketch first"
            }
            caption={captionFor(
              canSweep && treeReady,
              "Draw a profile and a path sketch",
            )}
            disabled={locked || !canSweep || !treeReady}
            onClick={onNewSweep}
          />
          <ToolButton
            icon={<VerbGlyph verb="loft" />}
            showLabel
            label="Loft"
            shortcut="L"
            data-testid="new-loft"
            aria-label={
              canLoft
                ? "Loft — blend a solid through two or more ordered section sketches (L)"
                : "Loft — draw at least two section sketches first"
            }
            caption={captionFor(
              canLoft && treeReady,
              "Draw at least two section sketches",
            )}
            disabled={locked || !canLoft || !treeReady}
            onClick={onNewLoft}
          />
        </ToolGroup>

        {/* THE SCOPE CELL — the proposal's visible channel, and the reason it
            is a band CELL and not a tool label (REACH-2-FLOW P1-1). At
            1280x800 the band has measured Create/Modify into the icon tier, so
            `verbLabel()`'s "Repeat Hole1" — the entire visible payload of the
            proposal — is shed and only a hover tooltip survives. A hover-only
            proposal fails the flow mandate's first test ("the next step is
            visible from the current state"), so the subject moves OUT of the
            shed-able label tier and into a cell of its own, which no tier
            touches.

            Seated immediately before MODIFY because that is the group whose
            verbs it renames — adjacency is what makes it read as their caption
            rather than as a fifth readout. It is not inside the group's eyebrow
            for the same reason it is not on the buttons: six of the eight tools
            here (fillet, chamfer, shell, draft, hole, combine) act on picked
            faces and edges, not on the tree row, and a heading that claimed
            otherwise would be a lie for most of the row.

            It renders only when there IS a subject, so the resting band pays
            nothing for it, and it is retractable — a chip announcing a state
            with no way out is the dead end mandate rule 4 names.

            WHAT IT COSTS, MEASURED AT 1280x800, because it is a real trade and
            not a free win. The resting band is 1241px of a 1280px frame, so
            there are 39px of slack and the shed pass affords exactly EXPORT
            (+160) and INSPECT (+37) out of a 236px label budget. The cell is
            104px, so while a scope is held the band drops to the icon tier and
            those two groups lose their words — including EXPORT's format codes,
            which EXPORT-1 exists to keep findable. Three things make that the
            right call rather than a regression: the cost is transient and the
            `x` is the one-click reclaim (measured: clearing restores
            `["Inspect","Export"]`); the export group keeps its eyebrow, glyphs
            and per-tool tooltips, which is the icon tier's documented contract,
            and export is reachable from the Inspector's own strip besides;
            whereas the proposal had NO channel but hover. Note the `x` is free
            in tier terms — without it the cell is 80px and still over EXPORT's
            76px cliff — so the retraction costs nothing the readout had not
            already spent. The real fix is the overflow flyout `CommandBand`'s
            own doc names as the growth path; filed as a follow-up. */}
        {scopeSubject !== null ? (
          <div className="flex items-stretch">
            <BandStateCell
              eyebrow="Scope"
              value={scopeSubject}
              valueTestId="band-scope-subject"
              data-testid="band-scope"
              onClear={onClearScope}
              clearLabel={`Clear ${scopeSubject} — pattern and mirror go back to the whole body`}
              clearTestId="band-scope-clear"
            />
          </div>
        ) : null}

        <ToolGroup
          eyebrow="Modify"
          labelPriority={LABEL_PRIORITY.modify}
          more={modifyMore}
          moreTestId="modify-more"
          moreActive={appearanceOpen}
        >
          <ToolButton
            {...withNextStep(
              "new-fillet",
              "fillet",
              captionFor(filletReady, "Create a body first"),
            )}
            showLabel
            label="Fillet"
            shortcut={verbKey("fillet")}
            data-testid="new-fillet"
            aria-label={
              filletReady
                ? "Fillet — round the selected edges"
                : "Fillet — create a body first"
            }
            disabled={locked || !filletReady}
            onClick={onFillet}
          />
          <ToolButton
            {...withNextStep(
              "new-chamfer",
              "chamfer",
              captionFor(chamferReady, "Create a body first"),
            )}
            showLabel
            label="Chamfer"
            shortcut={verbKey("chamfer")}
            data-testid="new-chamfer"
            aria-label={
              chamferReady
                ? "Chamfer — bevel the selected edges"
                : "Chamfer — create a body first"
            }
            disabled={locked || !chamferReady}
            onClick={onChamfer}
          />
          <ToolButton
            icon={<VerbGlyph verb="pattern" />}
            showLabel
            label={verbLabel("pattern", scopeSubject)}
            shortcut="P"
            data-testid="new-pattern"
            aria-label={
              patternReady
                ? verbHint("pattern", scopeSubject)
                : "Pattern — create a body first"
            }
            caption={scopeCaptionFor(patternReady, "Create a body first")}
            disabled={locked || !patternReady}
            onClick={onPattern}
          />
          <ToolButton
            icon={<VerbGlyph verb="shell" />}
            showLabel
            label="Shell"
            shortcut="H"
            data-testid="new-shell"
            aria-label={
              shellReady
                ? "Shell — hollow the body to a uniform wall, opening picked faces (H)"
                : "Shell — create a body first"
            }
            caption={captionFor(shellReady, "Create a body first")}
            disabled={locked || !shellReady}
            onClick={onShell}
          />
          <ToolButton
            icon={<VerbGlyph verb="draft" />}
            showLabel
            label="Draft"
            shortcut="D"
            data-testid="new-draft"
            aria-label={
              draftReady
                ? "Draft — taper picked faces for mold release about a neutral plane (D)"
                : "Draft — create a body first"
            }
            caption={captionFor(draftReady, "Create a body first")}
            disabled={locked || !draftReady}
            onClick={() => onDraft?.()}
          />
          <ToolButton
            {...withNextStep(
              "new-hole",
              "hole",
              captionFor(holeReady, "Create a body first"),
            )}
            showLabel
            label="Hole"
            shortcut={verbKey("hole")}
            data-testid="new-hole"
            aria-label={
              holeReady
                ? "Hole — drill a cylinder into the body at a point on a face (O)"
                : "Hole — create a body first"
            }
            disabled={locked || !holeReady}
            onClick={onHole}
          />
          <ToolButton
            icon={<VerbGlyph verb="mirror" />}
            showLabel
            label={verbLabel("mirror", scopeSubject)}
            shortcut="I"
            data-testid="new-mirror"
            aria-label={
              mirrorReady
                ? verbHint("mirror", scopeSubject)
                : "Mirror — create a body first"
            }
            caption={scopeCaptionFor(mirrorReady, "Create a body first")}
            disabled={locked || !mirrorReady}
            onClick={onMirror}
          />
          {/* Fusion files Change Parameters under Modify: the table drives
              the dimensions the other Modify tools change. It is a panel, not
              a feature, so it needs no body and reads as on while open. */}
          <ToolButton
            icon={<VerbGlyph verb="parameters" />}
            showLabel
            label="Parameters"
            shortcut={KEY_PARAMETERS}
            active={parametersOpen}
            data-testid="parameters-tool"
            aria-label={`Parameters — the part's named values and formulas (${KEY_PARAMETERS})`}
            caption={captionFor(parametersReady, "Loading the part")}
            disabled={locked || !parametersReady}
            onClick={onToggleParameters}
          />
        </ToolGroup>

        <ToolGroup
          eyebrow="Sheet metal"
          labelPriority={LABEL_PRIORITY.sheetMetal}
          more={sheetMetalMore}
          moreTestId="sheet-metal-more"
        >
          <ToolButton
            icon={<VerbGlyph verb="sheet_metal_base_flange" />}
            showLabel
            label="Base flange"
            data-testid="new-base-flange"
            aria-label={
              baseFlangeReady
                ? "Base flange — thicken a sketch profile to gauge (the sheet's first body)"
                : "Base flange — draw a sketch first"
            }
            caption={captionFor(baseFlangeReady, "Draw a sketch first")}
            disabled={locked || !baseFlangeReady}
            onClick={onNewBaseFlange}
          />
          <ToolButton
            {...withNextStep(
              "new-edge-flange",
              "sheet_metal_edge_flange",
              captionFor(edgeFlangeReady, "Add a base flange first"),
            )}
            showLabel
            label="Edge flange"
            data-testid="new-edge-flange"
            aria-label={
              edgeFlangeReady
                ? "Edge flange — fold a leg off a straight edge of the sheet"
                : "Edge flange — add a base flange first"
            }
            disabled={locked || !edgeFlangeReady}
            onClick={onNewEdgeFlange}
          />
          <ToolButton
            icon={<VerbGlyph verb="sheet_metal_hem" />}
            showLabel
            label="Hem"
            data-testid="new-hem"
            aria-label={
              hemReady
                ? "Hem — fold a straight edge of the sheet 180° back onto itself (closed or open)"
                : "Hem — add a base flange first"
            }
            caption={captionFor(hemReady, "Add a base flange first")}
            disabled={locked || !hemReady}
            onClick={onNewHem}
          />
          <ToolButton
            icon={<VerbGlyph verb="flat_pattern" />}
            showLabel
            label="Flat pattern"
            data-testid="new-flat-pattern"
            aria-label={
              canFlatPattern
                ? "Flat pattern — unfold the sheet body onto a drawing blank"
                : "Flat pattern — add a base flange first"
            }
            caption={captionFor(
              flatPatternReady,
              flatteningPattern ? "Unfolding…" : "Add a base flange first",
            )}
            disabled={locked || !flatPatternReady}
            onClick={onFlatPattern}
          />
          {/*
            The deliverable, next to the thing it delivers (AUDIT-PRODUCT F-2a).
            A flat pattern exists to be CUT, so the step after seeing the blank is
            sending it to a vendor — this writes the profile-only DXF cut path
            directly, instead of the old route of authoring a drawing, exporting
            it as DXF, and deleting the A4 border and title block by hand.

            Here rather than in the Export group because a flat pattern is a
            sheet-metal deliverable, not another format of the 3-D body: the
            Export cells all write the solid, and dropping a 2-D cut path among
            them would make that group mean two different things. It carries the
            flat-pattern glyph for the same reason it carries that gate — same
            subject, different verb, and the label says which.
          */}
          <ToolButton
            icon={<VerbGlyph verb="flat_pattern" />}
            showLabel
            label="Flat DXF"
            data-testid="export-flat-dxf"
            aria-label={
              canFlatPattern
                ? "Flat DXF — download the flat pattern as a 1:1 DXF cut path (outline and fold lines only)"
                : "Flat DXF — add a base flange first"
            }
            aria-busy={exportingFlatDxf}
            caption={captionFor(
              flatDxfReady,
              exportingFlatDxf ? "Writing…" : "Add a base flange first",
            )}
            disabled={locked || !flatDxfReady}
            onClick={onExportFlatDxf}
          />
        </ToolGroup>

        {buildGroup}

        <ToolGroup
          eyebrow="Inspect"
          labelPriority={LABEL_PRIORITY.inspect}
          more={inspectMore}
          moreTestId="inspect-more"
          moreActive={sectionActive}
        >
          <ToolButton
            icon={<VerbGlyph verb="measure" />}
            showLabel
            label="Measure"
            shortcut="M"
            active={measuring}
            data-testid="measure-tool"
            aria-label={
              canMeasure
                ? "Measure — pick two points or edges to read the distance (M)"
                : "Measure — create a body first"
            }
            caption={captionFor(
              canMeasure && onToggleMeasure !== undefined,
              "Create a body first",
            )}
            disabled={locked || !canMeasure || onToggleMeasure === undefined}
            onClick={onToggleMeasure}
          />
          {/* SolidWorks keeps the cut list beside the bodies it lists; here it
              is an Inspect panel, like Measure a reading of the body. */}
          <ToolButton
            icon={<VerbGlyph verb="cut_list" />}
            showLabel
            label="Cut list"
            active={cutListOpen}
            data-testid="cut-list-tool"
            aria-label={
              canMeasure
                ? "Cut list — the bodies grouped by profile, material and length"
                : "Cut list — create a body first"
            }
            caption={captionFor(
              canMeasure && onToggleCutList !== undefined,
              "Create a body first",
            )}
            disabled={locked || !canMeasure || onToggleCutList === undefined}
            onClick={onToggleCutList}
          />
        </ToolGroup>

        {/* EXPORT closes the band: the band reads left to right as the work —
            undo the last edit, create, modify, fold, inspect — and ends in the
            deliverable, the same order and the same `ToolGroup eyebrow="Export"`
            the drawing band already uses. It is the LAST group and not a
            document menu because there is no menu layer in this product, and a
            verb hidden behind one more click is the defect this ticket exists
            to fix, not a milder version of it. */}
        {onExport !== undefined ? (
          <ExportToolGroup
            testIdPrefix="part-export-band"
            labelPriority={LABEL_PRIORITY.export}
            exporter={onExport}
            // An open command owns the picks, so export holds with the SAME
            // one honest reason as every other tool in the locked band.
            disabledReason={locked ? lockReason : exportDisabledReason}
            partial={exportPartial}
            partialQualifier={exportPartialQualifier}
            state={exportState}
          />
        ) : null}
      </div>
    </div>
  );
}
