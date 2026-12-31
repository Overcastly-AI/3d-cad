/**
 * What a right-click in the 3D view of a part offers, by what is under the
 * pointer (docs/design/workspace-redesign/right-click.md, slice R1). Each
 * command row comes from the command registry the search reads, so a row, the
 * search and the toolbar cannot disagree; a command missing from the registry
 * is simply not offered.
 */
import {
  AppearanceIcon,
  type ContextMenuHeading,
  type ContextMenuItem,
  type ContextMenuSection,
  EyeIcon,
  MaterialIcon,
  MoreIcon,
  SketchIcon,
  VerbGlyph,
  ViewFitIcon,
  ViewFrontIcon,
  ViewHomeIcon,
  ViewIsoIcon,
  ViewRightIcon,
  ViewTopIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import type { PickerActions } from "./pickerMenus";
import { commandRow, moreRow } from "../../shortcuts/commandRow";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import { renderRow } from "../../shortcuts/viewRows";
import type { PartCommandId, ViewCommandId } from "../../shortcuts/commands";
import { KEY_ISOLATE } from "../../shortcuts/registry";
import type { Projection } from "../../viewport/viewCommands";

/** The command registry's glyph for a part command. */
const GLYPH_VERB: Partial<Record<PartCommandId, string>> = {
  "sketch-3d": "sketch_3d",
  plane: "datum",
  "plane-along-path": "datum",
  combine: "boolean",
  "base-flange": "sheet_metal_base_flange",
  "edge-flange": "sheet_metal_edge_flange",
  hem: "sheet_metal_hem",
  "corner-relief": "sheet_metal_corner_relief",
};

export const partIcon = (id: string): ReactNode => (
  <VerbGlyph
    verb={
      id.startsWith("plugin-")
        ? "custom"
        : (GLYPH_VERB[id as PartCommandId] ?? id)
    }
  />
);

const VIEW_ROWS: Record<
  Exclude<ViewCommandId, "view-projection">,
  { label: string; icon: ReactNode }
> = {
  "view-fit": { label: "Fit", icon: <ViewFitIcon /> },
  "view-home": { label: "Home", icon: <ViewHomeIcon /> },
  "view-front": { label: "Front", icon: <ViewFrontIcon /> },
  "view-top": { label: "Top", icon: <ViewTopIcon /> },
  "view-right": { label: "Right", icon: <ViewRightIcon /> },
  "view-iso": { label: "Isometric", icon: <ViewIsoIcon /> },
};

export interface PartMenu {
  heading?: ContextMenuHeading | undefined;
  sections: ContextMenuSection[];
}

/** Sections with rows in them: an empty one would draw a rule over nothing. */
export const filled = (
  sections: readonly ContextMenuSection[],
): ContextMenuSection[] =>
  sections.filter((section) => section.items.length > 0);

export interface ViewportMenuInput {
  commands: readonly CommandEntry[];
  /** The last part command's id (`shortcuts/lastCommand`). */
  last: string | null;
  projection: Projection;
  /** The section view is on. */
  sectioning: boolean;
  /** Null when no body is hidden, so the row would have nothing to do. */
  showAll: (() => void) | null;
  /** The material picker, on what was right-clicked; null without a body. */
  picker: PickerActions | null;
  /** Make a picture of the view; null while there is nothing to make it of. */
  renderView: (() => void) | null;
}

/** Look a command up and make its row; nothing when it is not offered here. */
function rows(commands: readonly CommandEntry[]) {
  const entry = (id: PartCommandId | string) =>
    commands.find((command) => command.id === id);
  const row = (
    id: PartCommandId,
    label?: string,
    testId = `ctx-${id}`,
  ): ContextMenuItem[] => {
    const found = entry(id);
    if (found === undefined) return [];
    return [
      commandRow(found, {
        ...(label === undefined ? {} : { label }),
        icon: partIcon(id),
        testId,
      }),
    ];
  };
  const view = (
    id: Exclude<ViewCommandId, "view-projection">,
  ): ContextMenuItem[] => {
    const found = entry(id);
    return found === undefined
      ? []
      : [commandRow(found, { ...VIEW_ROWS[id], testId: `ctx-${id}` })];
  };
  return { entry, row, view };
}

/** What it is made of, and what it looks like. */
export const pickerRows = (
  picker: PickerActions | null,
  testId = "ctx",
): ContextMenuItem[] =>
  picker === null
    ? []
    : [
        {
          key: "material",
          label: "Material",
          icon: <MaterialIcon />,
          onSelect: picker.openMaterial,
          "data-testid": `${testId}-material`,
        },
        {
          key: "appearance",
          label: "Appearance",
          icon: partIcon("appearance"),
          onSelect: picker.openAppearance,
          "data-testid": `${testId}-appearance`,
        },
      ];

/** "Repeat Hole", when that command can start now. */
function repeatRow(
  commands: readonly CommandEntry[],
  last: string | null,
): ContextMenuItem[] {
  const entry = commands.find((command) => command.id === last);
  if (entry === undefined || entry.unavailable !== null) return [];
  return [
    {
      ...commandRow(entry, {
        label: `Repeat ${entry.label}`,
        icon: partIcon(entry.id),
        testId: "ctx-repeat",
      }),
      key: "repeat",
    },
  ];
}

function projectionRow(
  commands: readonly CommandEntry[],
  projection: Projection,
): ContextMenuItem[] {
  const entry = commands.find((command) => command.id === "view-projection");
  if (entry === undefined) return [];
  return [
    commandRow(entry, {
      label: projection === "perspective" ? "Orthographic" : "Perspective",
      icon: <ViewIsoIcon />,
      testId: "ctx-view-projection",
    }),
  ];
}

/** Right-click on nothing. */
export function emptySpaceMenu({
  commands,
  last,
  projection,
  sectioning,
  showAll,
  picker,
  renderView,
}: ViewportMenuInput): PartMenu {
  const { row, view } = rows(commands);
  const repeat =
    sectioning && last === "section" ? [] : repeatRow(commands, last);
  // Repeat replaces the command's own row, so nothing shows twice.
  const unlessRepeated = (id: PartCommandId, items: ContextMenuItem[]) =>
    repeat.length > 0 && last === id ? [] : items;
  return {
    sections: filled([
      { key: "repeat", items: repeat },
      {
        key: "create",
        items: [
          ...unlessRepeated(
            "sketch",
            row("sketch", "New sketch", "ctx-new-sketch"),
          ),
          ...unlessRepeated("plane", row("plane")),
        ],
      },
      { key: "picker", items: pickerRows(picker) },
      {
        key: "view",
        items: [
          ...view("view-fit"),
          ...view("view-home"),
          ...unlessRepeated(
            "section",
            row(
              "section",
              sectioning ? "Turn section view off" : "Section view",
            ),
          ),
          ...(showAll === null
            ? []
            : [
                {
                  key: "show-all",
                  label: "Show all",
                  icon: <EyeIcon />,
                  // Shift+V shows everything whenever something is hidden.
                  shortcut: `Shift+${KEY_ISOLATE.toUpperCase()}`,
                  onSelect: showAll,
                  "data-testid": "ctx-show-all",
                },
              ]),
          ...renderRow(renderView),
          ...moreRow(
            [
              ...view("view-front"),
              ...view("view-top"),
              ...view("view-right"),
              ...view("view-iso"),
              ...projectionRow(commands, projection),
            ],
            <MoreIcon />,
          ),
        ],
      },
    ]),
  };
}

/**
 * Right-click on a face. The full face menu is slice R7; until then this holds
 * the commands that already take the face under the pointer, plus the view.
 */
export function faceMenu(
  { commands, last, projection, picker }: ViewportMenuInput,
  face: {
    /** Null when the face is round: a sketch needs a flat one. */
    sketchHere: (() => void) | null;
    colorFace: () => void;
  },
): PartMenu {
  const { entry, row, view } = rows(commands);
  const repeat = repeatRow(commands, last);
  const sketch = entry("sketch");
  return {
    heading: { label: "Face", icon: <VerbGlyph verb="stock" /> },
    sections: filled([
      { key: "repeat", items: repeat },
      {
        key: "face",
        items: [
          ...(face.sketchHere === null || sketch === undefined
            ? []
            : [
                {
                  ...commandRow(sketch, {
                    label: "New sketch here",
                    icon: <SketchIcon />,
                    testId: "ctx-sketch-here",
                  }),
                  key: "sketch-here",
                  onSelect: face.sketchHere,
                },
              ]),
          ...(last === "measure" && repeat.length > 0 ? [] : row("measure")),
          {
            key: "face-appearance",
            label: "Color this face",
            icon: <AppearanceIcon />,
            onSelect: face.colorFace,
            "data-testid": "ctx-face-appearance",
          },
          ...pickerRows(picker),
        ],
      },
      {
        key: "view",
        items: moreRow(
          [
            ...view("view-fit"),
            ...view("view-home"),
            ...view("view-front"),
            ...view("view-top"),
            ...view("view-right"),
            ...view("view-iso"),
            ...projectionRow(commands, projection),
          ],
          <MoreIcon />,
        ),
      },
    ]),
  };
}
