/**
 * The assembly command band — the full-width surface under the brand bar (the
 * sibling of the part editor's CreateStrip). History leads (the same shared
 * group, same position as the part band — muscle memory transfers), then one
 * Component action (add a part instance) and the v1 mate tools, icon-forward
 * and keyboard-hinted. A mate tool is a TOGGLE (the brass scribe marks the
 * armed one) and stays honestly disabled until two instances exist — you
 * cannot mate one part to itself. Chrome recedes; the viewport is the hero.
 */
import {
  AngleIcon,
  CoincidentIcon,
  ConcentricIcon,
  DistanceIcon,
  DuplicateIcon,
  FastenerIcon,
  FixedIcon,
  Flyout,
  formatChord,
  JointIcon,
  LinearPatternIcon,
  LinkIcon,
  MeasureIcon,
  MirrorIcon,
  MoreIcon,
  MoveIcon,
  NewComponentIcon,
  ToolButton,
  ToolGroup,
} from "@loft/design";
import { type ReactNode, useEffect } from "react";

import {
  assemblyCommands,
  type AssemblySearchExtras,
} from "../assembly/assemblyCommandSearch";
import type { MateTool } from "../assembly/mateStore";
import {
  ASSEMBLY_COMMANDS,
  commandEntries,
  viewActions,
} from "../shortcuts/commands";
import { lastFirst, useLastCommandStore } from "../shortcuts/lastCommand";
import { CHORD_COPY_INSTANCE } from "../shortcuts/registry";
import { publishCommands } from "../shortcuts/workspaceCommands";
import type { HistoryStep } from "../lib/undoRedoShortcut";
import { CommandSearchHost } from "./CommandSearch";
import { HistoryGroup } from "./HistoryGroup";

export interface AssemblyCommandBandProps {
  /** The graph has loaded (History stays disabled until it has). */
  historyReady: boolean;
  /** An earlier graph snapshot exists (the graph GET's `can_undo`, UR3). */
  canUndo: boolean;
  /** A later graph snapshot exists (`can_redo` — the mirror gate). */
  canRedo: boolean;
  /** The history step in flight (drives the honest hold caption), or null. */
  historyHold: HistoryStep | null;
  /** A graph mutation is in flight — History holds with this caption. */
  historyHoldReason?: string | null;
  /** The workspace state that owns Ctrl+Z (armed mate tool / open picker). */
  historyLockReason?: string;
  /** Undo one assembly edit (Ctrl/⌘+Z). */
  onUndo: () => void;
  /** Redo one assembly edit (Ctrl/⌘+Shift+Z, Ctrl+Y). */
  onRedo: () => void;
  /** Why no new part can be made now, or null. */
  newComponentBlocker: string | null;
  /** It is asking for a face to start on (a press stops that). */
  newComponentAsking?: boolean;
  /** Make a part of this assembly, on a face or at the origin. */
  onNewComponent: () => void;
  canAddPart: boolean;
  onAddPart: () => void;
  /** Insert fastener (FASTENER-LIBRARY): the dialog's toggle. */
  fastener?: { active: boolean; blocker: string | null; onToggle: () => void };
  /** A Move session is open (the button reads armed; a press ends it). */
  moveActive: boolean;
  /** Why Move is unavailable (nothing selected / grounded), or null. */
  moveBlocker: string | null;
  onMove: () => void;
  /**
   * Why Copy is unavailable (nothing selected / a write in flight), or null.
   * A grounded component CAN be copied: the copy is never grounded.
   */
  copyBlocker: string | null;
  /** Copy the selected component, then open Move on the copy (Ctrl+D). */
  onCopy: () => void;
  /** Pattern components (ASM-A3): the dialog's toggle; omitted, no button. */
  pattern?: { active: boolean; blocker: string | null; onToggle: () => void };
  /** Mirror components (ASM-MIRROR-COMPONENT); omitted, no button. */
  mirror?: { active: boolean; blocker: string | null; onToggle: () => void };
  /** A mate needs two instances; the tools stay disabled until then. */
  canMate: boolean;
  activeTool: MateTool | null;
  onToggleTool: (tool: MateTool) => void;
  /** Interference needs two parts; the check stays disabled until then. */
  canCheckInterference: boolean;
  /** A check is in flight (the tool holds with a "Scanning…" caption). */
  interferenceBusy: boolean;
  onCheckInterference: () => void;
  /** The tree's verbs, which make the `/` search complete; absent = no search. */
  search?: AssemblySearchExtras;
}

/** The relation mates under More, in their band order and with their keys. */
const LEGACY_MATES: readonly {
  tool: Exclude<MateTool, "joint">;
  label: string;
  shortcut: string;
  icon: ReactNode;
}[] = [
  {
    tool: "coincident",
    label: "Coincident",
    shortcut: "F",
    icon: <CoincidentIcon />,
  },
  {
    tool: "concentric",
    label: "Concentric",
    shortcut: "N",
    icon: <ConcentricIcon />,
  },
  {
    tool: "distance",
    label: "Distance",
    shortcut: "D",
    icon: <DistanceIcon />,
  },
  { tool: "angle", label: "Angle", shortcut: "G", icon: <AngleIcon /> },
  { tool: "lock", label: "Lock", shortcut: "K", icon: <FixedIcon /> },
];

export function AssemblyCommandBand(props: AssemblyCommandBandProps) {
  const {
    historyReady,
    canUndo,
    canRedo,
    historyHold,
    historyHoldReason = null,
    historyLockReason,
    onUndo,
    onRedo,
    canAddPart,
    onAddPart,
    fastener,
    moveActive,
    moveBlocker,
    onMove,
    copyBlocker,
    onCopy,
    pattern,
    mirror,
    canMate,
    activeTool,
    onToggleTool,
    canCheckInterference,
    interferenceBusy,
    onCheckInterference,
    newComponentBlocker,
    newComponentAsking = false,
    onNewComponent,
    search,
  } = props;
  const mateReason = canMate ? undefined : "Add two parts first";
  // Locked with the history tools, while a command is open.
  const commands =
    search === undefined || historyLockReason !== undefined
      ? null
      : assemblyCommands(props, search);
  // For the right-click menu: only the views while a command is open.
  useEffect(() => {
    publishCommands(
      commands ?? commandEntries(ASSEMBLY_COMMANDS, viewActions()),
    );
  });
  useEffect(() => () => publishCommands([]), []);
  const last = useLastCommandStore((state) => state.assembly);
  return (
    <div className="flex items-stretch divide-x divide-hairline">
      <CommandSearchHost
        commands={commands === null ? null : lastFirst(commands, last)}
      />
      <HistoryGroup
        ready={historyReady}
        canUndo={canUndo}
        canRedo={canRedo}
        hold={historyHold}
        holdReason={historyHoldReason}
        lockReason={historyLockReason}
        onUndo={onUndo}
        onRedo={onRedo}
      />
      <ToolGroup eyebrow="Component">
        <ToolButton
          icon={<NewComponentIcon />}
          label="New component"
          showLabel
          active={newComponentAsking}
          disabled={newComponentBlocker !== null}
          caption={newComponentBlocker ?? undefined}
          data-testid="new-component"
          onClick={onNewComponent}
        />
        <ToolButton
          icon={<LinkIcon />}
          label="Link a part"
          showLabel
          disabled={!canAddPart}
          data-testid="add-instance"
          onClick={onAddPart}
        />
        {fastener !== undefined ? (
          <ToolButton
            icon={<FastenerIcon />}
            label="Fastener"
            showLabel
            active={fastener.active}
            disabled={!fastener.active && fastener.blocker !== null}
            caption={
              fastener.active ? undefined : (fastener.blocker ?? undefined)
            }
            data-testid="insert-fastener"
            onClick={fastener.onToggle}
          />
        ) : null}
        {/* Known by their icons, so the names of the rest fit at 1280. */}
        <ToolButton
          icon={<MoveIcon />}
          label="Move"
          shortcut="M"
          active={moveActive}
          disabled={!moveActive && moveBlocker !== null}
          caption={moveActive ? undefined : (moveBlocker ?? undefined)}
          data-testid="move-instance"
          onClick={onMove}
        />
        <ToolButton
          icon={<DuplicateIcon />}
          label="Copy"
          shortcut={formatChord(CHORD_COPY_INSTANCE)}
          disabled={copyBlocker !== null}
          caption={copyBlocker ?? undefined}
          data-testid="copy-instance"
          onClick={onCopy}
        />
        {pattern !== undefined ? (
          <ToolButton
            icon={<LinearPatternIcon />}
            label="Pattern"
            showLabel
            active={pattern.active}
            disabled={!pattern.active && pattern.blocker !== null}
            caption={
              pattern.active ? undefined : (pattern.blocker ?? undefined)
            }
            data-testid="pattern-components"
            onClick={pattern.onToggle}
          />
        ) : null}
        {mirror !== undefined ? (
          <ToolButton
            icon={<MirrorIcon />}
            label="Mirror"
            showLabel
            active={mirror.active}
            disabled={!mirror.active && mirror.blocker !== null}
            caption={mirror.active ? undefined : (mirror.blocker ?? undefined)}
            data-testid="mirror-components"
            onClick={mirror.onToggle}
          />
        ) : null}
      </ToolGroup>
      {/* Joint leads, as in Fusion's Assemble panel: one command that brings
          two origins together and names the motion left free. The five
          relation mates stay a keystroke away under More, shortcuts intact. */}
      <ToolGroup eyebrow="Joints">
        <ToolButton
          icon={<JointIcon />}
          label="Joint"
          showLabel
          shortcut="J"
          active={activeTool === "joint"}
          disabled={!canMate}
          caption={mateReason}
          data-testid="mate-joint"
          onClick={() => onToggleTool("joint")}
        />
        <Flyout
          label="More"
          icon={<MoreIcon />}
          eyebrow="Mates"
          active={activeTool !== null && activeTool !== "joint"}
          data-testid="mate-more"
          items={LEGACY_MATES.map((mate) => ({
            key: mate.tool,
            icon: mate.icon,
            label: mate.label,
            shortcut: mate.shortcut,
            disabled: !canMate,
            "data-testid": `mate-${mate.tool}`,
            onSelect: () => onToggleTool(mate.tool),
          }))}
        />
      </ToolGroup>
      <ToolGroup eyebrow="Inspect">
        <ToolButton
          icon={<MeasureIcon />}
          label="Check interference"
          showLabel
          shortcut="I"
          disabled={!canCheckInterference}
          aria-busy={interferenceBusy}
          caption={
            interferenceBusy
              ? "Scanning…"
              : canCheckInterference
                ? undefined
                : "Add two parts first"
          }
          data-testid="check-interference"
          onClick={onCheckInterference}
        />
      </ToolGroup>
    </div>
  );
}
