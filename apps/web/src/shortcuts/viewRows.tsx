/**
 * The view commands as right-click rows, for the workspaces that have a 3D
 * view: Fit and Home in the menu itself, the rest under More.
 */
import {
  RenderIcon,
  type ContextMenuItem,
  type ContextMenuSection,
  ViewFitIcon,
  ViewFrontIcon,
  ViewHomeIcon,
  ViewIsoIcon,
  ViewRightIcon,
  ViewTopIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import type { Projection } from "../viewport/viewCommands";
import { commandRow } from "./commandRow";
import type { CommandEntry } from "./commandSearch";
import type { ViewCommandId } from "./commands";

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

/** A view command's row; nothing when the workspace does not offer it. */
export function viewRow(
  commands: readonly CommandEntry[],
  id: keyof typeof VIEW_ROWS,
): ContextMenuItem[] {
  const found = commands.find((command) => command.id === id);
  return found === undefined
    ? []
    : [commandRow(found, { ...VIEW_ROWS[id], testId: `ctx-${id}` })];
}

/** The rows under More: the standard views, and the other projection. */
export function moreViewRows(
  commands: readonly CommandEntry[],
  projection: Projection,
): ContextMenuItem[] {
  const other = commands.find((command) => command.id === "view-projection");
  return [
    ...viewRow(commands, "view-front"),
    ...viewRow(commands, "view-top"),
    ...viewRow(commands, "view-right"),
    ...viewRow(commands, "view-iso"),
    ...(other === undefined
      ? []
      : [
          commandRow(other, {
            label:
              projection === "perspective" ? "Orthographic" : "Perspective",
            icon: <ViewIsoIcon />,
            testId: "ctx-view-projection",
          }),
        ]),
  ];
}

/** Sections with rows in them: an empty one would draw a rule over nothing. */
export const filled = (
  sections: readonly ContextMenuSection[],
): ContextMenuSection[] =>
  sections.filter((section) => section.items.length > 0);

/** "Render this view", for a part's empty space and an assembly's. */
export const renderRow = (render: (() => void) | null): ContextMenuItem[] =>
  render === null
    ? []
    : [
        {
          key: "render",
          label: "Render this view",
          icon: <RenderIcon size={14} />,
          onSelect: render,
          "data-testid": "ctx-render",
        },
      ];
