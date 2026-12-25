/**
 * What a right-click in an assembly offers (right-click.md, slice R4), as data:
 * a component, a joint, empty space, or the open command. The 3D view and the
 * tree call the same functions. Every row that changes something is bound to
 * the thing in the heading, never to the selection.
 */
import {
  AddIcon,
  CheckIcon,
  CloseIcon,
  CutListIcon,
  type ContextMenuHeading,
  type ContextMenuItem,
  type ContextMenuSection,
  DuplicateIcon,
  ExpandIcon,
  EyeGhostIcon,
  EyeIcon,
  EyeOffIcon,
  FastenerIcon,
  FixedIcon,
  formatChord,
  IsolateIcon,
  JointIcon,
  MeasureIcon,
  MirrorIcon,
  MoreIcon,
  MoveIcon,
  PatternIcon,
  RenameIcon,
  RevolveIcon,
  SketchIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import type { InstanceResponse } from "../api/assemblies";
import { commandRow, moreRow } from "../shortcuts/commandRow";
import type { CommandEntry } from "../shortcuts/commandSearch";
import type { AssemblyCommandId } from "../shortcuts/commands";
import {
  CHORD_COPY_INSTANCE,
  KEY_ISOLATE,
  KEY_MOVE_INSTANCE,
} from "../shortcuts/registry";
import { filled, moreViewRows, viewRow } from "../shortcuts/viewRows";
import type { VisibilityMode } from "../viewport/instanceVisibility";
import type { Projection } from "../viewport/viewCommands";

export interface AssemblyMenu {
  heading?: ContextMenuHeading | undefined;
  sections: ContextMenuSection[];
}

const WAITING = "Waiting for the current edit…";

/** Why Move is unavailable for `instance`, or null when it can move. */
export function moveBlocker(instance: InstanceResponse | null): string | null {
  return instance === null
    ? "Select a component to move"
    : instance.grounded
      ? "Grounded components stay put. Unground it to move it."
      : null;
}

const blocked = (reason: string | null): Partial<ContextMenuItem> =>
  reason === null ? {} : { disabled: true, disabledReason: reason };

/** The component's verbs, already bound to it. */
export interface ComponentActions {
  /** A part; a sub-assembly is opened to edit its parts. */
  editInPlace?: (() => void) | undefined;
  /** A library fastener: another size, length or type. */
  editFastener?: (() => void) | undefined;
  /** Its own document; a library fastener has none to edit. */
  open?: (() => void) | undefined;
  move: () => void;
  copy: () => void;
  toggleGrounded: () => void;
  toggleVisibility: () => void;
  isolate: () => void;
  setVisibility: (mode: VisibilityMode) => void;
  showAll: () => void;
  joint: () => void;
  pattern: () => void;
  mirror: () => void;
  remove: () => void;
}

export interface ComponentMenuState {
  visibility: VisibilityMode;
  /** Isolate and Joint need a second component. */
  alone: boolean;
  /** Something is hidden, this component or another. */
  anyHidden: boolean;
  /** A write is in flight: the edits wait for it. */
  busy: boolean;
  /** The last command, for Repeat; null in the tree, which has none. */
  last: string | null;
}

/** The rows Repeat can stand in for, by the command each one starts. */
const REPEATS: Partial<Record<AssemblyCommandId, string>> = {
  move: "move",
  copy: "copy",
  "mate-joint": "joint",
  pattern: "pattern",
  mirror: "mirror",
};

export function componentMenu(
  instance: InstanceResponse,
  state: ComponentMenuState,
  actions: ComponentActions,
): AssemblyMenu {
  const waits = blocked(state.busy ? WAITING : null);
  const row = (
    key: string,
    label: string,
    icon: ReactNode,
    onSelect: (() => void) | undefined,
    more: Partial<ContextMenuItem> = {},
  ): ContextMenuItem[] =>
    onSelect === undefined
      ? []
      : [
          {
            key,
            label,
            icon,
            onSelect,
            "data-testid": `instance-ctx-${key}`,
            ...more,
          },
        ];
  const hidden = state.visibility === "hidden";
  const ghost = state.visibility === "ghost";
  const edit = [
    ...row(
      "edit-fastener",
      "Edit fastener",
      <FastenerIcon />,
      actions.editFastener,
      waits,
    ),
    ...row(
      "edit-in-place",
      "Edit in place",
      <SketchIcon />,
      actions.editInPlace,
    ),
    ...row(
      "open",
      instance.ref_document_kind === "assembly" ? "Open assembly" : "Open part",
      <ExpandIcon />,
      actions.open,
    ),
  ];
  const place = [
    ...row("move", "Move", <MoveIcon />, actions.move, {
      shortcut: KEY_MOVE_INSTANCE.toUpperCase(),
      ...blocked(moveBlocker(instance)),
    }),
    ...row("copy", "Copy", <DuplicateIcon />, actions.copy, {
      shortcut: formatChord(CHORD_COPY_INSTANCE),
      ...waits,
    }),
    ...row(
      "ground",
      instance.grounded ? "Unground" : "Ground",
      <FixedIcon />,
      actions.toggleGrounded,
      waits,
    ),
  ];
  const view = [
    ...row(
      "hide",
      hidden ? "Show" : "Hide",
      hidden ? <EyeIcon /> : <EyeOffIcon />,
      actions.toggleVisibility,
      { shortcut: "V" },
    ),
    ...row("isolate", "Isolate", <IsolateIcon />, actions.isolate, {
      // With something hidden the key shows everything instead.
      ...(state.anyHidden ? {} : { shortcut: "⇧V" }),
      ...blocked(state.alone ? "Add a second part before isolating one" : null),
    }),
  ];
  const others = [
    ...row(
      "joint",
      "Joint",
      <JointIcon />,
      actions.joint,
      blocked(state.alone ? "Add two parts first" : null),
    ),
    ...row("pattern", "Pattern", <PatternIcon />, actions.pattern),
    ...row("mirror", "Mirror", <MirrorIcon />, actions.mirror),
    ...row(
      "ghost",
      ghost ? "Solid" : "Ghost",
      ghost ? <EyeIcon /> : <EyeGhostIcon />,
      () => actions.setVisibility(ghost ? "solid" : "ghost"),
    ),
    ...(state.anyHidden
      ? row("show-all", "Show all", <EyeIcon />, actions.showAll)
      : []),
  ];

  // Repeat stands in for the command's own row, so nothing shows twice.
  const repeats = REPEATS[state.last as AssemblyCommandId];
  const repeated = [...place, ...others].find(
    (item) => item.key === repeats && item.disabled !== true,
  );
  const rest = (items: ContextMenuItem[]) =>
    items.filter((item) => item !== repeated);
  return {
    heading: {
      label: instance.name,
      ...(instance.grounded ? { detail: "Grounded" } : {}),
    },
    sections: filled([
      {
        key: "repeat",
        items:
          repeated === undefined
            ? []
            : [
                {
                  ...repeated,
                  key: "repeat",
                  label: `Repeat ${repeated.label}`,
                  "data-testid": "ctx-repeat",
                },
              ],
      },
      { key: "edit", items: edit },
      { key: "place", items: rest(place) },
      { key: "view", items: [...view, ...moreRow(rest(others), <MoreIcon />)] },
      {
        key: "remove",
        items: row("remove", "Remove", <CloseIcon />, actions.remove, {
          danger: true,
          ...waits,
        }),
      },
    ]),
  };
}

export interface JointMenuInput {
  /** "Revolute 1", or the relation mate's kind. */
  label: string;
  /** "M2": the name the solve's messages use. */
  tag: string;
  /** Null for a relation mate, which has nothing to edit. */
  edit: (() => void) | null;
  /** Null when it leaves nothing free to drive. */
  drive: { run: () => void; blocker: string | null } | null;
  remove: () => void;
  busy: boolean;
}

export function jointMenu(input: JointMenuInput): AssemblyMenu {
  const { edit, drive } = input;
  const waits = blocked(input.busy ? WAITING : null);
  return {
    heading: { label: input.label, icon: <JointIcon />, detail: input.tag },
    sections: filled([
      {
        key: "joint",
        items: [
          ...(edit === null
            ? []
            : [
                {
                  key: "edit",
                  label: "Edit",
                  icon: <RenameIcon />,
                  onSelect: edit,
                  "data-testid": "joint-ctx-edit",
                  ...waits,
                },
              ]),
          ...(drive === null
            ? []
            : [
                {
                  key: "drive",
                  label: "Drive",
                  icon: <RevolveIcon />,
                  onSelect: drive.run,
                  "data-testid": "joint-ctx-drive",
                  ...blocked(drive.blocker),
                },
              ]),
        ],
      },
      {
        key: "remove",
        items: [
          {
            key: "remove",
            label: "Remove",
            icon: <CloseIcon />,
            danger: true,
            onSelect: input.remove,
            "data-testid": "joint-ctx-remove",
            ...waits,
          },
        ],
      },
    ]),
  };
}

const MENU_ICONS: Partial<Record<AssemblyCommandId, ReactNode>> = {
  "add-part": <AddIcon />,
  fastener: <FastenerIcon />,
  "mate-joint": <JointIcon />,
  interference: <MeasureIcon />,
};

/**
 * Commands Repeat leaves out on empty space: they act on a component, and this
 * menu names none.
 */
const NEEDS_COMPONENT: ReadonlySet<string> = new Set<AssemblyCommandId>([
  "move",
  "copy",
  "pattern",
  "mirror",
]);

export interface EmptyMenuInput {
  commands: readonly CommandEntry[];
  last: string | null;
  projection: Projection;
  /** Null when nothing is hidden. */
  showAll: (() => void) | null;
  partsList: () => void;
}

/** Right-click on nothing. */
export function emptyAssemblyMenu(input: EmptyMenuInput): AssemblyMenu {
  const { commands, last } = input;
  const entry = (id: string | null) =>
    commands.find((command) => command.id === id);
  const again = entry(last);
  const repeat =
    again === undefined ||
    again.unavailable !== null ||
    NEEDS_COMPONENT.has(again.id)
      ? []
      : [
          {
            ...commandRow(again, {
              label: `Repeat ${again.label}`,
              icon: MENU_ICONS[again.id as AssemblyCommandId] ?? <JointIcon />,
              testId: "ctx-repeat",
            }),
            key: "repeat",
          },
        ];
  const row = (id: AssemblyCommandId, label: string): ContextMenuItem[] => {
    const found = entry(id);
    if (found === undefined || (repeat.length > 0 && last === id)) return [];
    return [
      commandRow(found, { label, icon: MENU_ICONS[id], testId: `ctx-${id}` }),
    ];
  };
  return {
    sections: filled([
      { key: "repeat", items: repeat },
      {
        key: "add",
        items: [...row("add-part", "Add part"), ...row("fastener", "Fastener")],
      },
      {
        key: "view",
        items: [
          ...viewRow(commands, "view-fit"),
          ...viewRow(commands, "view-home"),
          ...(input.showAll === null
            ? []
            : [
                {
                  key: "show-all",
                  label: "Show all",
                  icon: <EyeIcon />,
                  shortcut: `Shift+${KEY_ISOLATE.toUpperCase()}`,
                  onSelect: input.showAll,
                  "data-testid": "ctx-show-all",
                },
              ]),
        ],
      },
      {
        key: "check",
        items: [
          ...row("interference", "Check interference"),
          {
            key: "parts-list",
            label: "Parts list",
            icon: <CutListIcon />,
            onSelect: input.partsList,
            "data-testid": "ctx-parts-list",
          },
          ...moreRow(moreViewRows(commands, input.projection), <MoreIcon />),
        ],
      },
    ]),
  };
}

export interface OpenCommandInput {
  /** "Joint", "Move", "Pattern". */
  label: string;
  /** What it is about, such as the part being moved. */
  detail?: string | undefined;
  /** OK, or why it cannot finish yet; null when the command has no OK. */
  ok: { run: () => void; blocker: string | null } | null;
  cancel: () => void;
  /** "Done" for a command whose work is already kept. */
  cancelLabel?: string | undefined;
  /** False while a pick inside it takes Escape first. */
  escCancels: boolean;
  /** Null when nothing is picked. */
  clearPicks: (() => void) | null;
  commands: readonly CommandEntry[];
}

/** A command is open: the click is about it, wherever the pointer is. */
export function openCommandMenu(input: OpenCommandInput): AssemblyMenu {
  const { ok, clearPicks } = input;
  return {
    heading: {
      label: input.label,
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    },
    sections: filled([
      {
        key: "command",
        items: [
          ...(ok === null
            ? []
            : [
                {
                  key: "ok",
                  label: "OK",
                  icon: <CheckIcon />,
                  onSelect: ok.run,
                  "data-testid": "ctx-command-ok",
                  ...(ok.blocker === null
                    ? { shortcut: "Enter" }
                    : blocked(ok.blocker)),
                },
              ]),
          {
            key: "cancel",
            label: input.cancelLabel ?? "Cancel",
            icon: <CloseIcon />,
            onSelect: input.cancel,
            "data-testid": "ctx-command-cancel",
            ...(input.escCancels ? { shortcut: "Esc" } : {}),
          },
          ...(clearPicks === null
            ? []
            : [
                {
                  key: "clear-picks",
                  label: "Clear picks",
                  icon: <CloseIcon />,
                  onSelect: clearPicks,
                  "data-testid": "ctx-command-clear-picks",
                },
              ]),
        ],
      },
      { key: "view", items: viewRow(input.commands, "view-fit") },
    ]),
  };
}
