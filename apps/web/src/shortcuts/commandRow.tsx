/**
 * A command as a right-click row. The row is made from the SAME entry the `/`
 * search lists, so the menu, the search and the toolbar gate a command on one
 * condition and give one reason.
 */
import type { ContextMenuItem } from "@loft/design";
import type { ReactNode } from "react";

import type { CommandEntry } from "./commandSearch";

export interface CommandRowOptions {
  /** What the menu calls it, when that is not the search's name for it. */
  label?: string;
  icon?: ReactNode;
  testId: string;
  /** Print the shortcut? Only when the key works right now. */
  keyLive?: boolean;
  danger?: boolean;
}

/** The registry writes reasons mid-sentence ("needs a body"). */
export const sentence = (reason: string): string =>
  reason.charAt(0).toUpperCase() + reason.slice(1);

export function commandRow(
  entry: CommandEntry,
  { label, icon, testId, keyLive = true, danger }: CommandRowOptions,
): ContextMenuItem {
  return {
    key: entry.id,
    label: label ?? entry.label,
    icon,
    onSelect: entry.run,
    "data-testid": testId,
    ...(keyLive && entry.keys !== undefined
      ? { shortcut: entry.keys === "Delete" ? "Del" : entry.keys }
      : {}),
    ...(danger === true ? { danger } : {}),
    ...(entry.unavailable === null
      ? {}
      : { disabled: true, disabledReason: sentence(entry.unavailable) }),
  };
}

/** The one submenu a menu may have; left out when it would be empty. */
export function moreRow(
  items: readonly ContextMenuItem[],
  icon: ReactNode,
): ContextMenuItem[] {
  if (items.length === 0) return [];
  return [
    {
      key: "more",
      label: "More",
      icon,
      submenu: items,
      onSelect: () => {},
      "data-testid": "ctx-more",
    },
  ];
}
