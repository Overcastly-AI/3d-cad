/**
 * ToolGroup — a cluster of band tools, and the menu at its end that opens all
 * of them by name. Split from `ToolButton.tsx` so it can own a `Flyout` without
 * an import cycle.
 *
 * The name of the group is not on the band: it is what a screen reader says,
 * the menu's heading, and what is left of the group when the band has no room
 * for its tools and folds it (`CommandBand`).
 */
import {
  Children,
  Fragment,
  type HTMLAttributes,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

import { cx } from "../cx";
import { Flyout } from "./Flyout";
import type { FlyoutItem } from "./Flyout";
import { ToolButton, type ToolButtonProps } from "./ToolButton";

export interface ToolGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** The family's name. */
  eyebrow?: string;
  /**
   * How hard this group holds on to its words when the band runs out of room:
   * HIGHER keeps them longer. Groups that share a value go together. When no
   * word is left and the tools still do not fit, the lowest folds first.
   */
  labelPriority?: number;
  /**
   * The group's rarer verbs, only in its menu: the way Fusion's toolbar keeps
   * Pipe or Combine one click away without paying a cell for each. Needs an
   * `eyebrow`.
   */
  more?: readonly FlyoutItem[];
  /** Test hook for the menu's trigger. */
  moreTestId?: string;
  /** A state switched on from the menu (Section view) is live: the caret is
   * brass, so it does not vanish from the band once the menu closes. */
  moreActive?: boolean;
  /** Buttons whose glyph is already their name need no menu of names. */
  menuOfTools?: boolean;
  /** The tools share one glyph: without their words the group is its menu. */
  namesOnly?: boolean;
}

/** From this many on, glyphs alone are worth a list with names. */
const NAMED_FROM = 3;

/** The tools among *children*, through fragments, in reading order. */
function toolsIn(children: ReactNode): ReactElement<ToolButtonProps>[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type === Fragment)
      return toolsIn((child.props as { children?: ReactNode }).children);
    return child.type === ToolButton
      ? [child as ReactElement<ToolButtonProps>]
      : [];
  });
}

/** The tool as a row: same glyph, name, key, state, and the same action. */
function rowOf(tool: ReactElement<ToolButtonProps>, index: number): FlyoutItem {
  const { props } = tool;
  return {
    key: `tool-${tool.key ?? index}`,
    icon: props.icon,
    label: props.label,
    ...(props.shortcut === undefined ? {} : { shortcut: props.shortcut }),
    ...(props.disabled === true ? { disabled: true } : {}),
    ...(props.active === undefined ? {} : { checked: props.active }),
    note:
      props.disabled === true && typeof props.caption === "string"
        ? props.caption
        : undefined,
    onSelect: () =>
      props.onClick?.(
        // The band's tools take no event; the menu has none to give.
        undefined as unknown as Parameters<
          NonNullable<ToolButtonProps["onClick"]>
        >[0],
      ),
  };
}

export function ToolGroup({
  eyebrow,
  labelPriority = 0,
  more = [],
  moreTestId,
  moreActive = false,
  menuOfTools = true,
  namesOnly = false,
  className,
  children,
  ...rest
}: ToolGroupProps) {
  const tools = menuOfTools ? toolsIn(children) : [];
  const rows =
    tools.length >= (namesOnly ? 1 : NAMED_FROM) ? tools.map(rowOf) : [];
  const items = [...rows, ...more];
  const hasMenu = eyebrow !== undefined && items.length > 0;
  const rarer = tools.filter((tool) => tool.props.labelPriority === undefined);
  return (
    <div
      role="group"
      aria-label={eyebrow}
      data-label-priority={labelPriority}
      // Only a group whose every tool is in its menu can be folded into it.
      data-foldable={
        hasMenu && rows.length > 0
          ? namesOnly
            ? "without-words"
            : "last"
          : undefined
      }
      // Some tools are used most: with little room they stay, the rest fold.
      data-keeps={
        hasMenu &&
        rows.length > 0 &&
        !namesOnly &&
        rarer.length > 0 &&
        rarer.length < tools.length
          ? ""
          : undefined
      }
      className={cx("flex items-center px-1", hasMenu && "relative", className)}
      {...rest}
    >
      <div className="flex items-center [[data-folded=on]>&]:hidden [[data-folded=rare]>&>button:not([data-label-priority])]:hidden">
        {children}
      </div>
      {hasMenu ? (
        <Flyout
          variant="group"
          label={eyebrow}
          triggerLabel={`More ${eyebrow} tools`}
          eyebrow={eyebrow}
          items={items}
          active={moreActive}
          activeFolded={tools.some((tool) => tool.props.active === true)}
          activeRare={rarer.some((tool) => tool.props.active === true)}
          data-testid={moreTestId}
        />
      ) : null}
    </div>
  );
}
