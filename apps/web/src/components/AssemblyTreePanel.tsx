/**
 * The assembly tree as a title block: two ruled sections — COMPONENTS (the
 * instances, each a drafting balloon number + name + a grounded/anchor toggle)
 * and MATES (the joints, each named with the two balloons it relates). The
 * balloon number is the shared device that ties this DOM tree to the WebGL
 * viewport (same number floats on the instance). Selecting a component row
 * addresses it (brass left-rule) and highlights it in the viewport; the
 * grounded row carries the anchor mark. A mate that failed to resolve or
 * conflicts is flagged inline, read from the typed diagnosis — never a parsed
 * message.
 *
 * UI-W2 adds the VIEW controls to each component row (design
 * `ui-wave-tool-grade.md` Surface 2). Two controls, two jobs, and the split is
 * the point:
 *
 *  · the EYE, always present at the row's head — one click, the learned symbol,
 *    drawn in our hand (see `icons.tsx`). It reports all three stops as a SHAPE
 *    — pupil punched / lens broken and empty / lens struck through — so an
 *    unselected ghosted row still declares itself at a glance rather than
 *    relying on a tint that a screenshot review would call redundant and a
 *    contrast meter would not;
 *  · the SOLID · GHOST · HIDE `SegmentedControl`, disclosed under the ADDRESSED
 *    row. The design sketch put it on hover; the arithmetic refuses. The panel
 *    is 320px, the row already spends most of it on the balloon, name, stamp,
 *    Ground and Remove, and a three-cell control needs ~120px. A row that GREW
 *    on hover would reflow the list under the cursor, and reserving the height
 *    on every row doubles a deliberately dense list. Disclosing it for the
 *    selected instance costs nothing at rest, is keyboard-reachable, and matches
 *    what selection already means here: the addressed component.
 *
 * ISOLATE is a verb, not a glyph — it lives in the row's right-click menu with
 * its accelerator, because it is infrequent and destructive to view state.
 *
 * Visibility is VIEW state and is deliberately NOT gated on `busy`: it writes
 * nothing to the server, so it keeps working while a mate or a ground toggle is
 * in flight.
 */
import {
  EyeGhostIcon,
  EyeIcon,
  EyeOffIcon,
  Panel,
  PanelSection,
  PinIcon,
  SegmentedControl,
  Stamp,
} from "@loft/design";

import type { ReactNode } from "react";

import type {
  AssemblyGraphResponse,
  InstanceResponse,
  MateResponse,
} from "../api/assemblies";
import { jointLabels } from "../assembly/joints";
import {
  mateDetail,
  mateLabel,
  mateInstanceIds,
  mateTag,
} from "../assembly/mates";
import type { FailedPart } from "../assembly/partFailures";
import type { NestedPart } from "../assembly/subAssemblies";
import type { JointProbe } from "../assembly/useJointDrive";
import type { AssemblySolve } from "../features/assemblySolve";
import { useDocumentLengthUnit } from "../units/documentUnit";
import {
  visibilityModeOf,
  type VisibilityMode,
  type VisibilityState,
} from "../viewport/instanceVisibility";
import type { SubFaultNote } from "../assembly/subFaults";
import { FailedPartNotes } from "./FailedPartNote";
import { MenuRow, type RowMenuRequest } from "./MenuRow";
import { ShortScrewNote } from "./ShortScrewNote";
import { SubFaultNotes } from "./SubFaultNote";

export interface AssemblyTreePanelProps {
  graph: AssemblyGraphResponse | undefined;
  /** Parts inside sub-assemblies: a joint to one is numbered as its component. */
  nested?: ReadonlyMap<string, NestedPart>;
  graphError: Error | null;
  /**
   * WHAT MAY BE CLAIMED about the solve on screen (MATE-OBS-2) — the mate
   * badges read `solve.mateErrors` / `solve.diagnosis`, never `evaluation`'s
   * own fields.
   *
   * This panel used to take the raw `EvaluateAssemblyResult` and index
   * `mate_errors` and `diagnosis.conflicting_mates` out of it, which is exactly
   * the read MATE-OBS (`6b26ff7`) removed everywhere else: a solve superseded
   * by a write in flight is retained by `keepPreviousData`, so a row could wear
   * the previous solve's `conflict` stamp — or miss one it had just earned —
   * for the ~600-840 ms the write takes. Taking the derived object instead of
   * the raw result is what makes that unrepresentable rather than remembered.
   */
  solve: AssemblySolve;
  selectedInstanceId: string | null;
  /** Instances in a MEASURED clash from the last check — badged red inline. */
  clashingInstanceIds: ReadonlySet<string>;
  /**
   * Instances the last check could not measure (the exact boolean failed, their
   * bounding volumes overlap) and that are in no measured clash. They earn a
   * quiet dashed UNVERIFIED stamp, never the red CLASH badge: "Clash" is a
   * measurement claim, and on these pairs the kernel has no measurement — the
   * mirror image of the false-clear the panel already refuses to print.
   */
  unverifiedInstanceIds: ReadonlySet<string>;
  /** Per-instance view stops (UI-W2) — which rows are ghosted or hidden. */
  visibility: VisibilityState;
  /** The eye: draw / don't draw this instance, keeping its opacity stop. */
  onToggleVisibility: (instanceId: string) => void;
  /** The three-stop control: write one instance's opacity stop. */
  onSetVisibility: (instanceId: string, mode: VisibilityMode) => void;
  /** A component row's right-click menu was asked for. */
  onInstanceMenu?: (instance: InstanceResponse, at: RowMenuRequest) => void;
  /** A joint or mate row's right-click menu was asked for. */
  onMateMenu?: (mate: MateResponse, at: RowMenuRequest) => void;
  /** The row an open right-click menu is about, tinted while it is. */
  menuRowId?: string | null;
  onSelectInstance: (instanceId: string) => void;
  onToggleGrounded: (instance: InstanceResponse) => void;
  /** Library fasteners offer Edit: their size, length, type and washers. */
  fastenerEditable?: (instance: InstanceResponse) => boolean;
  onEditFastener?: (instance: InstanceResponse) => void;
  /** Screws that end inside or before their nut, and by how much (mm). */
  shortScrews?: ReadonlyMap<string, number>;
  onDeleteInstance: (instance: InstanceResponse) => void;
  onDeleteMate: (mate: MateResponse) => void;
  /** Re-open a joint's dialog (double-click or Enter on its row). */
  onEditJoint?: (mate: MateResponse) => void;
  /**
   * Each joint's solved readout, published on its row as `data-joint-*` at
   * full precision for QA. Written only for a settled solve.
   */
  jointProbes?: ReadonlyMap<string, JointProbe>;
  busy: boolean;
  /** The PATTERNS section (ASM-A3), between the components and the mates. */
  patternSection?: ReactNode;
  /**
   * The parts that failed to build, by the top-level component holding them:
   * the row says so and links to the part (BIKE2-FAILED-PART-KILLS-PICKS).
   */
  failedByComponent?: ReadonlyMap<string, readonly FailedPart[]>;
  /** Sub-assemblies whose own mates failed, named (`subFaultNotes`). */
  subFaults?: readonly SubFaultNote[];
}

/** A probe's numbers as attributes (full precision; JSON for vectors). */
function probeAttributes(probe: JointProbe | undefined) {
  if (probe === undefined) return {};
  const vec = (v: { x: number; y: number; z: number }) =>
    JSON.stringify([v.x, v.y, v.z]);
  return {
    "data-joint-rot": probe.rotDeg ?? "",
    "data-joint-lin": probe.linMm ?? "",
    "data-joint-at-limit": probe.atLimit ? "true" : "false",
    "data-joint-axis": vec(probe.axis),
    "data-joint-origin-a": vec(probe.originA),
    "data-joint-origin-b": vec(probe.originB),
  };
}

/** The three stops, in the order the eye walks them. */
const OPACITY_OPTIONS = [
  { value: "solid", label: "Solid" },
  { value: "ghost", label: "Ghost" },
  { value: "hidden", label: "Hide" },
] as const satisfies readonly { value: VisibilityMode; label: string }[];

/**
 * The eye's three forms. `gauge` ink measures 7.3:1 on the panel's `anvil` and
 * 8.0:1 on the `carbide` seat a selected row takes — both clear WCAG-AA text
 * contrast, so the glyph is never the marginal cue the 2026-07-30 audit found
 * elsewhere. Hover lifts to `mist` (13.2:1 on anvil).
 */
const EYE_GLYPH: Record<VisibilityMode, typeof EyeIcon> = {
  solid: EyeIcon,
  ghost: EyeGhostIcon,
  hidden: EyeOffIcon,
};

/** What clicking the eye will do, in the interface's plain-verb voice. */
function eyeAction(mode: VisibilityMode, name: string): string {
  return mode === "hidden" ? `Show ${name}` : `Hide ${name}`;
}

export function AssemblyTreePanel({
  graph,
  nested,
  graphError,
  solve,
  selectedInstanceId,
  clashingInstanceIds,
  unverifiedInstanceIds,
  visibility,
  onToggleVisibility,
  onSetVisibility,
  onInstanceMenu,
  onMateMenu,
  menuRowId = null,
  onSelectInstance,
  onToggleGrounded,
  fastenerEditable,
  onEditFastener,
  shortScrews,
  onDeleteInstance,
  onDeleteMate,
  onEditJoint,
  jointProbes,
  busy,
  patternSection,
  failedByComponent,
  subFaults = [],
}: AssemblyTreePanelProps) {
  const unit = useDocumentLengthUnit();
  const instances = graph?.instances ?? [];
  const mates = graph?.mates ?? [];
  // Counts fold into the section eyebrows (the INSTANCES footer cell in the
  // inspector was redundant with this list; UI-REVIEW 2026-07-16, Track B).
  const componentsEyebrow =
    instances.length > 0 ? `Components · ${instances.length}` : "Components";
  const matesEyebrow = mates.length > 0 ? `Mates · ${mates.length}` : "Mates";
  // Balloon number = 1-based position in the (order_index-sorted) instance list.
  const balloonById = new Map(instances.map((i, index) => [i.id, index + 1]));
  const balloonOf = (id: string) =>
    balloonById.get(nested?.get(id)?.groupId ?? id) ?? "?";
  // Both badge sets come from the STALENESS-GATED derivation, so during a write
  // in flight both are empty and every row reads `pending` — no claim, rather
  // than the previous solve's claim.
  const failedMateIds = new Set(solve.mateErrors.map((e) => e.mate_id));
  const conflictingMateIds = new Set(solve.diagnosis?.conflicting_mates ?? []);
  // A joint is named by its motion and ordinal ("Revolute 1"), the name the
  // server's refusals use too.
  const jointNames = jointLabels(mates);

  return (
    <aside
      className="flex w-full flex-col gap-3"
      aria-label="Assembly tree"
      data-testid="assembly-tree"
    >
      <Panel>
        <PanelSection eyebrow={componentsEyebrow}>
          {graphError ? (
            <p
              role="alert"
              data-testid="assembly-tree-error"
              className="px-3 py-3 font-body text-xs text-flag"
            >
              {graphError.message}
            </p>
          ) : instances.length === 0 ? (
            <p
              data-testid="assembly-empty"
              className="px-3 py-3 font-body text-xs text-gauge"
            >
              No parts yet. Add a part to start the assembly, then ground one to
              fix it to the bench.
            </p>
          ) : (
            <ul className="py-1" data-testid="instance-list">
              {instances.map((instance) => {
                const selected = selectedInstanceId === instance.id;
                const clashing = clashingInstanceIds.has(instance.id);
                const unverified = unverifiedInstanceIds.has(instance.id);
                const balloon = balloonById.get(instance.id) ?? 0;
                const mode = visibilityModeOf(visibility, instance.id);
                const EyeGlyph = EYE_GLYPH[mode];
                return (
                  <MenuRow
                    key={instance.id}
                    data-testid="instance-row"
                    data-instance-id={instance.id}
                    data-visibility={mode}
                    onMenu={
                      onInstanceMenu && ((at) => onInstanceMenu(instance, at))
                    }
                    className={`border-l-2 ${
                      selected
                        ? "border-brass bg-carbide"
                        : menuRowId === instance.id
                          ? "border-transparent bg-carbide"
                          : "border-transparent"
                    }`}
                  >
                    <div className="flex items-center gap-2 px-2 py-1">
                      <button
                        type="button"
                        onClick={() => onToggleVisibility(instance.id)}
                        aria-pressed={mode !== "hidden"}
                        aria-label={eyeAction(mode, instance.name)}
                        title={eyeAction(mode, instance.name)}
                        data-testid={`instance-visibility-${instance.id}`}
                        // Rest is quiet (`gauge`); a row whose view has been
                        // TOUCHED lifts to `mist` so it is findable when
                        // scanning 21 rows. Deliberately not brass: the accent
                        // is spent on selection/grounded/travel-stop, and an
                        // assembly with a dozen hidden parts would otherwise
                        // read as a wall of accent. Measured on `anvil`:
                        // gauge 7.3:1, mist 13.2:1, brass hover 7.9:1 — the
                        // shape difference (punched / hollow / struck pupil)
                        // carries the state, the ink is the second cue.
                        className={`flex min-h-target-dense min-w-target-dense shrink-0 items-center justify-center rounded-sm outline-none transition-colors duration-fast hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass ${
                          mode === "solid" ? "text-gauge" : "text-mist"
                        }`}
                      >
                        <EyeGlyph size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectInstance(instance.id)}
                        data-testid={`instance-select-${instance.id}`}
                        className="flex min-w-0 grow items-center gap-2 text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                      >
                        <span
                          aria-hidden
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-display text-2xs tabular-nums ${
                            instance.grounded
                              ? "border-brass text-brass"
                              : "border-etch text-gauge"
                          }`}
                        >
                          {instance.grounded ? <PinIcon size={11} /> : balloon}
                        </span>
                        <span
                          // A hidden component's name recedes to `gauge` (7.3:1
                          // on anvil — still AA, still readable: it is hidden,
                          // not disabled). The struck-through eye beside it is
                          // the load-bearing cue, so this dim is a SECOND cue
                          // and never the only one.
                          className={`truncate font-body text-sm ${
                            mode === "hidden" ? "text-gauge" : "text-mist"
                          }`}
                        >
                          {instance.name}
                        </span>
                      </button>
                      {clashing ? (
                        <span
                          data-testid={`instance-clash-${instance.id}`}
                          title="Interferes with another part"
                          className="shrink-0 rounded-sm border border-flag px-1 font-display text-2xs uppercase tracking-[0.14em] text-flag"
                        >
                          Clash
                        </span>
                      ) : unverified ? (
                        <span
                          data-testid={`instance-unverified-${instance.id}`}
                          title="The exact overlap could not be measured — inspect this pair"
                          className="shrink-0 rounded-sm border border-dashed border-etch px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge"
                        >
                          Unverified
                        </span>
                      ) : null}
                      {fastenerEditable?.(instance) ? (
                        <button
                          type="button"
                          onClick={() => onEditFastener?.(instance)}
                          disabled={busy}
                          aria-label={`Edit ${instance.name}`}
                          data-testid={`instance-edit-fastener-${instance.id}`}
                          className="shrink-0 rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50"
                        >
                          Edit
                        </button>
                      ) : null}
                      {/* A seated fastener's size needs the room; Ground is on
                          its right-click menu. */}
                      {fastenerEditable?.(instance) &&
                      !instance.grounded ? null : (
                        <button
                          type="button"
                          onClick={() => onToggleGrounded(instance)}
                          disabled={busy}
                          aria-pressed={instance.grounded}
                          data-testid={`instance-ground-${instance.id}`}
                          className={`shrink-0 rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50 ${
                            instance.grounded
                              ? "text-brass"
                              : "text-gauge hover:text-mist"
                          }`}
                        >
                          {instance.grounded ? "Grounded" : "Ground"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteInstance(instance)}
                        disabled={busy}
                        aria-label={`Remove ${instance.name}`}
                        data-testid={`instance-delete-${instance.id}`}
                        className="shrink-0 rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none hover:text-flag focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </div>
                    <ShortScrewNote
                      missing={shortScrews?.get(instance.id)}
                      where="tree"
                      testId={`instance-short-${instance.id}`}
                    />
                    <FailedPartNotes
                      componentId={instance.id}
                      failures={failedByComponent?.get(instance.id)}
                    />
                    <SubFaultNotes
                      notes={subFaults.filter(
                        (note) => note.componentId === instance.id,
                      )}
                      testId={`instance-sub-fault-${instance.id}`}
                      className="px-2 pb-1.5 pl-8"
                    />
                    {selected ? (
                      // The addressed component's opacity stops. Only one row
                      // renders this at a time, so the per-stop test ids need no
                      // instance suffix; the wrapper carries the id for QA.
                      <div
                        className="px-2 pb-2 pl-8"
                        data-testid={`instance-opacity-${instance.id}`}
                      >
                        <SegmentedControl<VisibilityMode>
                          label="Opacity"
                          value={mode}
                          options={OPACITY_OPTIONS.map((option) => ({
                            ...option,
                            "data-testid": `instance-opacity-${option.value}`,
                            "aria-label": `${option.label} — ${instance.name}`,
                          }))}
                          onChange={(next) =>
                            onSetVisibility(instance.id, next)
                          }
                        />
                      </div>
                    ) : null}
                  </MenuRow>
                );
              })}
            </ul>
          )}
        </PanelSection>

        {patternSection}
        <PanelSection eyebrow={matesEyebrow}>
          {mates.length === 0 ? (
            <p
              data-testid="mates-empty"
              className="px-3 py-3 font-body text-xs text-gauge"
            >
              No mates yet. Joint (J) brings an origin on one part to an origin
              on another and leaves one motion free; the relation mates are
              under More.
            </p>
          ) : (
            <ul className="py-1" data-testid="mate-list">
              {mates.map((mate, index) => {
                const [a, b] = mateInstanceIds(mate.mate);
                const failed = failedMateIds.has(mate.id);
                const conflicting = conflictingMateIds.has(mate.id);
                const sick = failed || conflicting;
                const tag = mateTag(index);
                // The row's own word about itself, for a reader (and for QA)
                // that wants to tell "no fault" from "not yet known".
                const state = solve.stale
                  ? "pending"
                  : failed
                    ? "unresolved"
                    : conflicting
                      ? "conflict"
                      : "ok";
                const jointName = jointNames.get(mate.id);
                const label = jointName ?? mateLabel(mate.mate);
                const editable =
                  jointName !== undefined && onEditJoint !== undefined;
                return (
                  <MenuRow
                    key={mate.id}
                    onMenu={onMateMenu && ((at) => onMateMenu(mate, at))}
                    data-testid="mate-row"
                    data-mate-id={mate.id}
                    data-mate-tag={tag}
                    data-mate-state={state}
                    data-mate-label={label}
                    {...(jointName !== undefined && !solve.stale
                      ? probeAttributes(jointProbes?.get(mate.id))
                      : {})}
                    // Fusion's grammar: double-click a joint to edit it. Enter
                    // on the focused row is the keyboard's way to the same.
                    tabIndex={editable ? 0 : undefined}
                    title={
                      editable ? `Double-click to edit ${label}` : undefined
                    }
                    onDoubleClick={
                      editable ? () => onEditJoint(mate) : undefined
                    }
                    onKeyDown={
                      editable
                        ? (event) => {
                            if (
                              event.key === "Enter" &&
                              event.target === event.currentTarget
                            ) {
                              event.preventDefault();
                              onEditJoint(mate);
                            }
                          }
                        : undefined
                    }
                    className={`flex items-center gap-2 px-2 py-1 ${
                      menuRowId === mate.id ? "bg-carbide" : ""
                    } ${
                      editable
                        ? "cursor-default outline-none hover:bg-carbide focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass"
                        : ""
                    }`}
                  >
                    {/* The mate's handle (MATEUI-1). A component is a drafting
                        balloon — a circle; a joint is not a part, so it takes a
                        squared tag instead. One glance separates the two lists,
                        and the number is the solver's own processing order, so
                        a redundancy diagnosis reading "M3 is redundant" is
                        saying something true about position, not decorating. */}
                    <span
                      // NOT aria-hidden, unlike the instance balloon: "1" on
                      // its own is noise, but "M2" is the handle the diagnosis
                      // names, so a screen-reader user needs to hear it to find
                      // the row the message sent them to.
                      data-testid={`mate-tag-${mate.id}`}
                      className={`flex h-5 shrink-0 items-center justify-center rounded-sm border px-1 font-data text-2xs tabular-nums ${
                        sick
                          ? "border-flag text-flag"
                          : "border-etch text-gauge"
                      }`}
                    >
                      {tag}
                    </span>
                    <span className="min-w-0 grow">
                      <span
                        className={`block font-body text-sm ${
                          sick ? "text-flag" : "text-mist"
                        }`}
                      >
                        {label}
                        {(() => {
                          const detail = mateDetail(mate.mate, unit);
                          return detail ? (
                            <span
                              className="ml-1.5 font-data text-2xs tabular-nums text-brass"
                              data-testid="mate-value-echo"
                            >
                              {detail}
                            </span>
                          ) : null;
                        })()}
                        {jointName !== undefined &&
                        !solve.stale &&
                        jointProbes?.get(mate.id)?.atLimit === true ? (
                          <Stamp
                            tone="brass"
                            className="ml-1.5 align-middle"
                            data-testid="mate-at-limit"
                            title={`${label} sits on one of its limits`}
                          >
                            at limit
                          </Stamp>
                        ) : null}
                      </span>
                      <span className="block font-data text-2xs tabular-nums text-gauge">
                        ①{balloonOf(a)} · ②{balloonOf(b)}
                        {failed
                          ? " · unresolved"
                          : conflicting
                            ? " · conflict"
                            : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteMate(mate)}
                      disabled={busy}
                      // Named with the TAG, so two Coincident mates between the
                      // same pair no longer share one accessible name — and it
                      // is word-for-word the inspector's own action label.
                      aria-label={`Remove ${tag} ${label}`}
                      data-testid={`mate-delete-${mate.id}`}
                      className="shrink-0 rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none hover:text-flag focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </MenuRow>
                );
              })}
            </ul>
          )}
        </PanelSection>
      </Panel>
    </aside>
  );
}
