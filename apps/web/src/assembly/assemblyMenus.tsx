/**
 * What a right-click in an assembly offers (right-click.md, slice R4), as data:
 * a component, a joint, empty space, or the open command. The 3D view and the
 * tree call the same functions. Every row that changes something is bound to
 * the thing in the heading, never to the selection.
 */
import {
  AssemblyIcon,
  CheckIcon,
  CloseIcon,
  CutListIcon,
  type ContextMenuHeading,
  type ContextMenuItem,
  type ContextMenuNote,
  type ContextMenuSection,
  DuplicateIcon,
  ExpandIcon,
  ExportIcon,
  EyeGhostIcon,
  EyeIcon,
  EyeOffIcon,
  FastenerIcon,
  FixedIcon,
  formatChord,
  IsolateIcon,
  JointIcon,
  LinkIcon,
  MeasureIcon,
  MirrorIcon,
  MoreIcon,
  MoveIcon,
  NewComponentIcon,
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
import {
  filled,
  moreViewRows,
  renderRow,
  viewRow,
} from "../shortcuts/viewRows";
import type { VisibilityMode } from "../viewport/instanceVisibility";
import type { Projection } from "../viewport/viewCommands";
import type { InnerRow } from "./innerParts";
import type { PartFileActions } from "./usePartMoves";

export interface AssemblyMenu {
  heading?: ContextMenuHeading | undefined;
  note?: ContextMenuNote | undefined;
  sections: ContextMenuSection[];
}

const WAITING = "Waiting for the current edit…";

const HELD_STAYS = "It is held on a face. Release it to move it.";

/** Why Move is unavailable for `instance`, or null when it can move. */
export function moveBlocker(instance: InstanceResponse | null): string | null {
  return instance === null
    ? "Select a component to move"
    : instance.hold != null
      ? HELD_STAYS
      : instance.grounded
        ? "Grounded components stay put. Unground it to move it."
        : null;
}

const blocked = (reason: string | null): Partial<ContextMenuItem> =>
  reason === null ? {} : { disabled: true, disabledReason: reason };

export const SAVE_OUT = "Save as its own part";
/** It takes every component of the part, so it says how many. */
export const copyHereLabel = (count: number) =>
  `Make a copy here${count > 1 ? ` (${count} components)` : ""}`;

/** "Save as its own part", or "Make a copy here" for a linked one. Both take
 * every component of the part, so the copy says how many. */
function partFileRows(
  part: PartFileActions | null | undefined,
  prefix: string,
  busy: boolean,
): ContextMenuItem[] {
  const waits = blocked(busy ? WAITING : null);
  if (part?.saveOut !== undefined)
    return [
      {
        key: "save-out",
        label: SAVE_OUT,
        description: "Then other assemblies can link it",
        icon: <ExportIcon />,
        onSelect: part.saveOut,
        "data-testid": `${prefix}-ctx-save-out`,
        ...waits,
      },
    ];
  if (part?.copyHere === undefined) return [];
  return [
    {
      key: "copy-here",
      label: copyHereLabel(part.count),
      description: "Edits here leave the original alone",
      icon: <NewComponentIcon />,
      onSelect: part.copyHere,
      "data-testid": `${prefix}-ctx-copy-here`,
      ...waits,
    },
  ];
}

/** The component's verbs, already bound to it. */
export interface ComponentActions {
  /** A part; a sub-assembly is opened to edit its parts. */
  editInPlace?: (() => void) | undefined;
  /** A library fastener: another size, length or type. */
  editFastener?: (() => void) | undefined;
  /** Its own document; a library fastener has none to edit. */
  open?: (() => void) | undefined;
  rename: () => void;
  move: () => void;
  copy: () => void;
  toggleGrounded: () => void;
  /** Let one held on a face go, where it stands. */
  release?: (() => void) | undefined;
  toggleVisibility: () => void;
  isolate: () => void;
  setVisibility: (mode: VisibilityMode) => void;
  showAll: () => void;
  joint: () => void;
  pattern: () => void;
  mirror: () => void;
  remove: () => void;
  /** Its part, across the line between this assembly and the files. */
  partFile?: PartFileActions | null;
  /** A sub-assembly in the 3D view: the part of it that was pointed at. */
  selectInside?: { name: string; run: () => void } | undefined;
}

export interface ComponentMenuState {
  visibility: VisibilityMode;
  /** Isolate and Joint need a second component. */
  alone: boolean;
  /** Something is hidden, this component or another. */
  anyHidden: boolean;
  /** A write is in flight: the edits wait for it. */
  busy: boolean;
  /** Its part belongs to this assembly, not to a file of its own. */
  own?: boolean;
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
  const { selectInside } = actions;
  const edit = [
    ...row(
      "select-inside",
      `Select ${selectInside?.name}`,
      <CheckIcon />,
      selectInside?.run,
    ),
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
    // A held one has its place: letting it go comes before grounding it.
    ...(instance.hold == null
      ? row(
          "ground",
          instance.grounded ? "Unground" : "Ground",
          <FixedIcon />,
          actions.toggleGrounded,
          waits,
        )
      : row(
          "release",
          "Release from face",
          <FixedIcon />,
          actions.release,
          waits,
        )),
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
    ...row("rename", "Rename", <RenameIcon />, actions.rename, {
      shortcut: "F2",
      ...waits,
    }),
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
  const file = partFileRows(actions.partFile, "instance", state.busy);
  // Ten rows at most (right-click.md): a row brought up from More, or the part
  // pointed at, leaves no place for it.
  const full =
    selectInside !== undefined ||
    (repeated !== undefined && others.includes(repeated));
  return {
    heading: {
      label: instance.name,
      detail: [
        state.own === true ? "In this file" : "Linked",
        ...(instance.grounded ? ["grounded"] : []),
        ...(instance.hold == null ? [] : ["held on a face"]),
      ].join(", "),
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
      {
        key: "view",
        items: [
          ...view,
          ...(full ? [] : file),
          ...moreRow([...rest(others), ...(full ? file : [])], <MoreIcon />),
        ],
      },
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
  /** "J2" or "M2": the name the solve's messages use. */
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

export interface CopiesMenuInput {
  /** The part's name, or "Fasteners". */
  name: string;
  count: number;
  visibility: VisibilityMode;
  /** They are all there is, so there is nothing to hide around them. */
  alone: boolean;
  grounded: "all" | "some" | "none";
  /** A write is in flight. */
  busy: boolean;
  select: () => void;
  ground: (grounded: boolean) => void;
  remove: () => void;
  /** Their part; null for the fasteners, which are of several. */
  open: { label: string; run: () => void } | null;
  /** Null when they are of several parts. */
  partFile?: PartFileActions | null;
  toggleVisibility: () => void;
  isolate: () => void;
  setVisibility: (mode: VisibilityMode) => void;
}

/** Every copy of one part, or every fastener. What takes one component (Move,
 * Copy, Joint) is on each of them. */
export function copiesMenu(input: CopiesMenuInput): AssemblyMenu {
  const hidden = input.visibility === "hidden";
  const ghost = input.visibility === "ghost";
  const waits = blocked(input.busy ? WAITING : null);
  const ground = (grounded: boolean): ContextMenuItem => ({
    key: grounded ? "ground" : "unground",
    label: grounded ? "Ground all" : "Unground all",
    icon: <FixedIcon />,
    onSelect: () => input.ground(grounded),
    "data-testid": `copies-ctx-${grounded ? "ground" : "unground"}`,
    ...waits,
  });
  return {
    heading: { label: input.name, detail: `${input.count} of them` },
    sections: filled([
      {
        key: "edit",
        items: [
          {
            key: "select",
            label: "Select all",
            icon: <CheckIcon />,
            onSelect: input.select,
            "data-testid": "copies-ctx-select",
          },
          ...(input.open === null
            ? []
            : [
                {
                  key: "open",
                  label: input.open.label,
                  icon: <ExpandIcon />,
                  onSelect: input.open.run,
                  "data-testid": "copies-ctx-open",
                },
              ]),
          ...partFileRows(input.partFile, "copies", input.busy),
        ],
      },
      {
        key: "place",
        items: [
          ...(input.grounded === "all" ? [] : [ground(true)]),
          ...(input.grounded === "none" ? [] : [ground(false)]),
        ],
      },
      {
        key: "view",
        items: [
          {
            key: "hide",
            label: hidden ? "Show all" : "Hide all",
            icon: hidden ? <EyeIcon /> : <EyeOffIcon />,
            onSelect: input.toggleVisibility,
            "data-testid": "copies-ctx-hide",
          },
          {
            key: "isolate",
            label: "Isolate all",
            icon: <IsolateIcon />,
            onSelect: input.isolate,
            "data-testid": "copies-ctx-isolate",
            ...blocked(input.alone ? "There is nothing else to hide" : null),
          },
          {
            key: "ghost",
            label: ghost ? "Solid" : "Ghost",
            icon: ghost ? <EyeIcon /> : <EyeGhostIcon />,
            onSelect: () => input.setVisibility(ghost ? "solid" : "ghost"),
            "data-testid": "copies-ctx-ghost",
          },
        ],
      },
      {
        key: "remove",
        items: [
          {
            key: "remove",
            label: `Delete all ${input.count}`,
            icon: <CloseIcon />,
            danger: true,
            onSelect: input.remove,
            "data-testid": "copies-ctx-remove",
            ...waits,
          },
        ],
      },
    ]),
  };
}

/** What can be done with a component of a sub-assembly from out here. */
export interface InnerActions {
  /** Null for a library fastener, whose part is read-only. */
  open: { kind: "part" | "sub-assembly"; run: () => void } | null;
  /** Null for a sub-assembly, a pattern's copy, and until it is placed. */
  editInPlace: (() => void) | null;
  /** Pick all that a row stands for; null for a single one. */
  select: (() => void) | null;
  /** Open the assembly it belongs to. */
  openOwner: () => void;
  toggleVisibility: () => void;
  isolate: () => void;
  setVisibility: (mode: VisibilityMode) => void;
}

/** Where what changes the sub-assembly's document is done. */
function innerNote(row: InnerRow): string {
  const { name } = row.owner;
  if (row.is === "part")
    return row.copy
      ? `A copy. Its pattern or mirror is changed in ${name}.`
      : `Remove it, ground it or change its joints in ${name}.`;
  return row.kind === "pattern" || row.kind === "mirror"
    ? `This ${row.kind} is changed in ${name}.`
    : `Remove them, ground them or change their joints in ${name}.`;
}

/** A component of a sub-assembly. It is one of another document's, so what
 * changes that document is said to be there, and one row goes there. */
export function innerMenu(
  part: InnerRow,
  visibility: VisibilityMode,
  actions: InnerActions,
): AssemblyMenu {
  const all = part.is === "set";
  const hidden = visibility === "hidden";
  const ghost = visibility === "ghost";
  const row = (
    key: string,
    label: string,
    icon: ReactNode,
    onSelect: (() => void) | null,
  ): ContextMenuItem[] =>
    onSelect === null
      ? []
      : [
          {
            key,
            label,
            icon,
            onSelect,
            "data-testid": `inner-ctx-${key}`,
          },
        ];
  return {
    heading: { label: part.name, detail: `In ${part.owner.name}` },
    note: {
      text: innerNote(part),
      tone: "quiet",
      "data-testid": "inner-ctx-note",
    },
    sections: filled([
      {
        key: "edit",
        items: [
          ...row("select", "Select all", <CheckIcon />, actions.select),
          ...row(
            "edit-in-place",
            "Edit in place",
            <SketchIcon />,
            actions.editInPlace,
          ),
          ...row(
            "open",
            actions.open?.kind === "sub-assembly"
              ? "Open assembly"
              : "Open part",
            <ExpandIcon />,
            actions.open?.run ?? null,
          ),
          ...row(
            "open-owner",
            `Open ${part.owner.name}`,
            <AssemblyIcon />,
            actions.openOwner,
          ),
        ],
      },
      {
        key: "view",
        items: [
          ...row(
            "hide",
            `${hidden ? "Show" : "Hide"}${all ? " all" : ""}`,
            hidden ? <EyeIcon /> : <EyeOffIcon />,
            actions.toggleVisibility,
          ),
          ...row(
            "isolate",
            all ? "Isolate all" : "Isolate",
            <IsolateIcon />,
            actions.isolate,
          ),
          ...row(
            "ghost",
            ghost ? "Solid" : "Ghost",
            ghost ? <EyeIcon /> : <EyeGhostIcon />,
            () => actions.setVisibility(ghost ? "solid" : "ghost"),
          ),
        ],
      },
    ]),
  };
}

/** A component pattern or mirror. */
export function repeatMenu(input: {
  label: string;
  what: "pattern" | "mirror";
  edit: () => void;
  remove: () => void;
  busy: boolean;
}): AssemblyMenu {
  const waits = blocked(input.busy ? WAITING : null);
  return {
    heading: {
      label: input.label,
      icon: input.what === "pattern" ? <PatternIcon /> : <MirrorIcon />,
    },
    sections: [
      {
        key: "edit",
        items: [
          {
            key: "edit",
            label: "Edit",
            icon: <RenameIcon />,
            onSelect: input.edit,
            "data-testid": `${input.what}-ctx-edit`,
            ...waits,
          },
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
            "data-testid": `${input.what}-ctx-remove`,
            ...waits,
          },
        ],
      },
    ],
  };
}

/** A heading of the tree: what makes another row under it, and its folding. */
export function foldMenu(input: {
  name: string;
  /** The command that adds to it, by its id. */
  adds: AssemblyCommandId;
  commands: readonly CommandEntry[];
  /** Null when nothing is hidden. */
  showAll: (() => void) | null;
  /** Null when nothing under it folds. */
  setAllOpen: ((open: boolean) => void) | null;
}): AssemblyMenu {
  const { showAll, setAllOpen } = input;
  const add = input.commands.find((command) => command.id === input.adds);
  return {
    heading: { label: input.name },
    sections: filled([
      {
        key: "add",
        items:
          add === undefined
            ? []
            : [
                commandRow(add, {
                  label: add.label,
                  icon: MENU_ICONS[input.adds],
                  testId: `ctx-${input.adds}`,
                }),
              ],
      },
      {
        key: "view",
        items: [
          ...(showAll === null
            ? []
            : [
                {
                  key: "show-all",
                  label: "Show all",
                  icon: <EyeIcon />,
                  onSelect: showAll,
                  "data-testid": "ctx-show-all",
                },
              ]),
          ...(setAllOpen === null
            ? []
            : [
                {
                  key: "open-all",
                  label: "Open all",
                  onSelect: () => setAllOpen(true),
                  "data-testid": "fold-ctx-open-all",
                },
                {
                  key: "close-all",
                  label: "Close all",
                  onSelect: () => setAllOpen(false),
                  "data-testid": "fold-ctx-close-all",
                },
              ]),
        ],
      },
    ]),
  };
}

const MENU_ICONS: Partial<Record<AssemblyCommandId, ReactNode>> = {
  "new-component": <NewComponentIcon />,
  "add-part": <LinkIcon />,
  fastener: <FastenerIcon />,
  "mate-joint": <JointIcon />,
  interference: <MeasureIcon />,
  pattern: <PatternIcon />,
  mirror: <MirrorIcon />,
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
  /** Make a picture of the view; null while there is nothing to make it of. */
  renderView: (() => void) | null;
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
        items: [
          ...row("new-component", "New component"),
          ...row("add-part", "Link a part"),
          ...row("fastener", "Fastener"),
        ],
      },
      {
        key: "view",
        items: [
          ...viewRow(commands, "view-fit"),
          ...viewRow(commands, "view-home"),
          ...renderRow(input.renderView),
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
