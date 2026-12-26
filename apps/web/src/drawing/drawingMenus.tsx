/**
 * What a right-click on a drawing offers (right-click.md, slice R4), as data:
 * a dimension, a view, a note, a cell of the title block, the materials list,
 * the empty sheet, a line of the parts list, or the open command. The sheet and
 * the side panel call the same functions, and every row is bound to the thing
 * in the heading by its id.
 */
import {
  CheckIcon,
  CloseIcon,
  type ContextMenuHeading,
  type ContextMenuItem,
  type ContextMenuSection,
  CutListIcon,
  DistanceIcon,
  DrawingSheetIcon,
  ExpandIcon,
  FixedIcon,
  MoveIcon,
  NoteIcon,
  OffsetIcon,
  RectIcon,
  RenameIcon,
  ReverseIcon,
  SectionIcon,
  SheetExportIcon,
  UndoIcon,
  ViewFitIcon,
  ViewFrontIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import type { PartsListStructure, RefDocumentKind } from "../api/drawings";
import { filled } from "../shortcuts/viewRows";
import { TOLERANCE_LABEL, type ToleranceType } from "./tolerance";

export interface DrawingMenu {
  heading?: ContextMenuHeading | undefined;
  sections: ContextMenuSection[];
}

/** The commands Repeat can start again on a drawing. */
export type DrawingCommand = "section" | "add-note" | "reproject";

const WAITING = "Waiting for the last edit…";

const row = (
  key: string,
  label: string,
  icon: ReactNode,
  onSelect: () => void,
  more: Partial<ContextMenuItem> = {},
): ContextMenuItem => ({
  key,
  label,
  icon,
  onSelect,
  "data-testid": `ctx-${key}`,
  ...more,
});

const blocked = (reason: string | null): Partial<ContextMenuItem> =>
  reason === null ? {} : { disabled: true, disabledReason: reason };

const submenu = (
  key: string,
  label: string,
  icon: ReactNode,
  items: readonly ContextMenuItem[],
  reason: string | null = null,
): ContextMenuItem =>
  row(key, label, icon, () => {}, {
    ...(reason === null ? { submenu: items } : blocked(reason)),
  });

/** One of a list, with the one in use marked. */
const choice = (
  key: string,
  label: string,
  current: boolean,
  onSelect: () => void,
): ContextMenuItem =>
  row(key, label, current ? <CheckIcon /> : undefined, onSelect, {
    ...(current ? { "aria-label": `${label}, in use` } : {}),
  });

const deleteSection = (item: ContextMenuItem | null): ContextMenuSection => ({
  key: "delete",
  items: item === null ? [] : [item],
});

/** Repeat goes first and stands in for the command's own row. */
function withRepeat(
  sections: readonly ContextMenuSection[],
  last: string | null,
): ContextMenuSection[] {
  const again = sections
    .flatMap((section) => section.items)
    .find((item) => item.key === last && item.disabled !== true);
  if (again === undefined) return filled(sections);
  return filled([
    {
      key: "repeat",
      items: [
        {
          ...again,
          key: "repeat",
          label: `Repeat ${again.label}`,
          "data-testid": "ctx-repeat",
        },
      ],
    },
    ...sections.map((section) => ({
      ...section,
      items: section.items.filter((item) => item !== again),
    })),
  ]);
}

export interface DimensionMenuInput {
  /** What the sheet prints for it: "Ø9 THRU". */
  value: string;
  tolerance: ToleranceType | "none";
  tolerances: readonly (ToleranceType | "none")[];
  busy: boolean;
  /** Null unless the part changed under it. */
  confirm: (() => void) | null;
  edit: () => void;
  setTolerance: (type: ToleranceType | "none") => void;
  /** Null for one that lost its edge: there is nothing to place. */
  move: (() => void) | null;
  remove: () => void;
}

/** Tolerances that say all there is to say; the others ask for a value. */
export const PLAIN_TOLERANCES: ReadonlySet<string> = new Set([
  "none",
  "basic",
  "reference",
]);

export function dimensionMenu(input: DimensionMenuInput): DrawingMenu {
  const waits = input.busy ? WAITING : null;
  return {
    heading: {
      label: input.value,
      icon: <DistanceIcon />,
      detail: "Dimension",
    },
    sections: filled([
      {
        key: "confirm",
        items:
          input.confirm === null
            ? []
            : [
                row(
                  "confirm",
                  "Confirm the change",
                  <CheckIcon />,
                  input.confirm,
                  blocked(waits),
                ),
              ],
      },
      {
        key: "dimension",
        items: [
          row("edit", "Edit", <RenameIcon />, input.edit),
          submenu(
            "tolerance",
            "Tolerance",
            <OffsetIcon />,
            input.tolerances.map((type) =>
              choice(
                `tolerance-${type}`,
                PLAIN_TOLERANCES.has(type)
                  ? TOLERANCE_LABEL[type]
                  : `${TOLERANCE_LABEL[type]}…`,
                type === input.tolerance,
                () => input.setTolerance(type),
              ),
            ),
            waits,
          ),
          ...(input.move === null
            ? []
            : [row("move", "Move", <MoveIcon />, input.move, blocked(waits))]),
        ],
      },
      deleteSection(
        row("delete", "Delete", <CloseIcon />, input.remove, {
          danger: true,
          ...blocked(waits),
        }),
      ),
    ]),
  };
}

/** Where a sheet's geometry comes from, and how to reach it. */
export interface SourceRows {
  kind: RefDocumentKind;
  update: () => void;
  open: (() => void) | null;
}

const updateRow = (source: SourceRows) =>
  row(
    "reproject",
    source.kind === "assembly"
      ? "Update from the assembly"
      : "Update from the part",
    <RectIcon />,
    source.update,
    { shortcut: "L" },
  );

const openRow = (kind: RefDocumentKind, open: () => void) =>
  row(
    "open",
    kind === "assembly" ? "Open assembly" : "Open part",
    <ExpandIcon />,
    open,
  );

/** Arm the cutting line; null where a sheet has no view to cut. */
const sectionRow = (start: (() => void) | null): ContextMenuItem[] =>
  start === null
    ? []
    : [
        row("section", "Section view", <SectionIcon />, start, {
          shortcut: "S",
        }),
      ];

export interface ViewMenuInput {
  /** "Front", "SECTION A-A". */
  name: string;
  scale: string;
  /** Null for the materials list, which has none. */
  scales: { value: string; label: string }[] | null;
  setScale: (value: string) => void;
  /** Null for a view that follows no other. */
  inLine: { on: boolean; toggle: () => void } | null;
  /** Null for a view still where the sheet put it. */
  resetPlace: (() => void) | null;
  section: (() => void) | null;
  source: SourceRows;
  /** Null for a view that cannot be deleted. */
  remove: { run: () => void; dimensions: number } | null;
  busy: boolean;
  last: string | null;
}

export function viewMenu(input: ViewMenuInput): DrawingMenu {
  const waits = input.busy ? WAITING : null;
  const { inLine, remove, source } = input;
  const attached = remove?.dimensions ?? 0;
  return {
    heading: {
      label: input.name,
      icon: <ViewFrontIcon />,
      ...(input.scales === null ? {} : { detail: input.scale }),
    },
    sections: withRepeat(
      [
        {
          key: "view",
          items: [
            ...(input.scales === null
              ? []
              : [
                  submenu(
                    "view-scale",
                    "Scale",
                    <OffsetIcon />,
                    input.scales.map(({ value, label }) =>
                      choice(
                        `view-scale-${value}`,
                        label,
                        value === input.scale,
                        () => input.setScale(value),
                      ),
                    ),
                    waits,
                  ),
                ]),
            ...(inLine === null
              ? []
              : [
                  row(
                    "view-in-line",
                    inLine.on ? "Let it move freely" : "Keep in line",
                    <FixedIcon />,
                    inLine.toggle,
                    blocked(waits),
                  ),
                ]),
            ...(input.resetPlace === null
              ? []
              : [
                  row(
                    "view-reset",
                    "Return to automatic place",
                    <UndoIcon />,
                    input.resetPlace,
                    blocked(waits),
                  ),
                ]),
          ],
        },
        { key: "section", items: sectionRow(input.section) },
        {
          key: "source",
          items: [
            updateRow(source),
            ...(source.open === null
              ? []
              : [openRow(source.kind, source.open)]),
          ],
        },
        deleteSection(
          remove === null
            ? null
            : row(
                "delete",
                attached === 0
                  ? "Delete"
                  : attached === 1
                    ? "Delete with its dimension"
                    : `Delete with its ${attached} dimensions`,
                <CloseIcon />,
                remove.run,
                { danger: true, ...blocked(waits) },
              ),
        ),
      ],
      input.last,
    ),
  };
}

export function noteMenu(input: {
  text: string;
  edit: () => void;
  move: () => void;
  remove: () => void;
  busy: boolean;
}): DrawingMenu {
  return {
    heading: { label: input.text, icon: <NoteIcon />, detail: "Note" },
    sections: [
      {
        key: "note",
        items: [
          row("edit", "Edit", <RenameIcon />, input.edit),
          row("move", "Move", <MoveIcon />, input.move),
        ],
      },
      deleteSection(
        row("delete", "Delete", <CloseIcon />, input.remove, {
          danger: true,
          ...blocked(input.busy ? WAITING : null),
        }),
      ),
    ],
  };
}

export function cellMenu(input: {
  /** "Drawn by". */
  label: string;
  /** What it is in; null for the short title block, which is one cell. */
  table: string | null;
  /** "Edit cell", or what a cell that takes one of a list does. */
  verb: string;
  edit: () => void;
  /** Null outside the revision table. */
  remove: { revision: string; run: () => void; busy: boolean } | null;
}): DrawingMenu {
  return {
    heading: {
      label: input.label,
      ...(input.table === null ? {} : { detail: input.table }),
    },
    sections: filled([
      {
        key: "cell",
        items: [row("edit-cell", input.verb, <RenameIcon />, input.edit)],
      },
      deleteSection(
        input.remove &&
          row(
            "delete",
            `Delete revision ${input.remove.revision}`,
            <CloseIcon />,
            input.remove.run,
            { danger: true, ...blocked(input.remove.busy ? WAITING : null) },
          ),
      ),
    ]),
  };
}

export function materialsMenu(input: {
  exportCsv: () => void;
  source: SourceRows;
}): DrawingMenu {
  return {
    heading: { label: "Materials list", icon: <CutListIcon /> },
    sections: [
      { key: "source", items: [updateRow(input.source)] },
      {
        key: "export",
        items: [
          row("export-csv", "Export CSV", <SheetExportIcon />, input.exportCsv),
        ],
      },
    ],
  };
}

const STRUCTURES: readonly { value: PartsListStructure; label: string }[] = [
  { value: "top_level", label: "Top level" },
  { value: "indented", label: "Indented" },
  { value: "parts_only", label: "Parts only" },
];

export function partsListMenu(input: {
  name: string;
  item: string;
  kind: RefDocumentKind;
  /** Null when the document was deleted. */
  open: (() => void) | null;
  structure: PartsListStructure;
  setStructure: (structure: PartsListStructure) => void;
  busy: boolean;
}): DrawingMenu {
  return {
    heading: {
      label: input.name,
      icon: <CutListIcon />,
      detail: `Item ${input.item}`,
    },
    sections: filled([
      {
        key: "open",
        items: input.open === null ? [] : [openRow(input.kind, input.open)],
      },
      {
        key: "structure",
        items: STRUCTURES.map(({ value, label }) => ({
          ...choice(
            `structure-${value}`,
            label,
            value === input.structure,
            () => input.setStructure(value),
          ),
          ...blocked(input.busy ? WAITING : null),
        })),
      },
    ]),
  };
}

export interface SheetMenuInput {
  addNote: () => void;
  section: (() => void) | null;
  source: SourceRows;
  size: string;
  sizes: readonly { value: string; label: string }[];
  setSize: (value: string) => void;
  /** The orientation and the convention the sheet does not have. */
  turnTo: string;
  turn: () => void;
  projectionTo: string;
  flipProjection: () => void;
  fit: () => void;
  exports: { svg: () => void; pdf: () => void; dxf: () => void };
  /** Why nothing can be exported now, or null. */
  exportBlocked: string | null;
  busy: boolean;
  last: string | null;
}

/** Right-click on the paper, away from everything on it. */
export function sheetMenu(input: SheetMenuInput): DrawingMenu {
  const waits = blocked(input.busy ? WAITING : null);
  const { exports } = input;
  return {
    sections: withRepeat(
      [
        {
          key: "add",
          items: [
            row("add-note", "Add a note", <NoteIcon />, input.addNote),
            ...sectionRow(input.section),
            updateRow(input.source),
          ],
        },
        {
          key: "paper",
          items: [
            submenu(
              "paper-size",
              "Paper size",
              <DrawingSheetIcon />,
              input.sizes.map(({ value, label }) =>
                choice(`paper-size-${value}`, label, value === input.size, () =>
                  input.setSize(value),
                ),
              ),
              input.busy ? WAITING : null,
            ),
            row(
              "turn-sheet",
              `Turn to ${input.turnTo}`,
              <ReverseIcon />,
              input.turn,
              waits,
            ),
            row(
              "projection",
              `Use ${input.projectionTo} projection`,
              <ViewFrontIcon />,
              input.flipProjection,
              waits,
            ),
            row("fit", "Fit to the paper", <ViewFitIcon />, input.fit),
          ],
        },
        {
          key: "export",
          items: [
            submenu(
              "export",
              "Export",
              <SheetExportIcon />,
              [
                row("export-pdf", "PDF", undefined, exports.pdf, {
                  shortcut: "P",
                }),
                row("export-dxf", "DXF", undefined, exports.dxf, {
                  shortcut: "D",
                }),
                row("export-svg", "SVG", undefined, exports.svg, {
                  shortcut: "E",
                }),
              ],
              input.exportBlocked,
            ),
          ],
        },
      ],
      input.last,
    ),
  };
}

/** A dimension or a cutting line is under way: the click is about it. */
export function drawingCommandMenu(input: {
  label: string;
  /** Put the dimension down here; null when there is nothing to place yet. */
  place: (() => void) | null;
  cancel: () => void;
  /** False while Escape goes back one step instead. */
  escCancels: boolean;
}): DrawingMenu {
  return {
    heading: { label: input.label },
    sections: [
      {
        key: "command",
        items: [
          ...(input.place === null
            ? []
            : [
                row("command-ok", "Place", <CheckIcon />, input.place, {
                  shortcut: "Enter",
                }),
              ]),
          row("command-cancel", "Cancel", <CloseIcon />, input.cancel, {
            ...(input.escCancels ? { shortcut: "Esc" } : {}),
          }),
        ],
      },
    ],
  };
}
