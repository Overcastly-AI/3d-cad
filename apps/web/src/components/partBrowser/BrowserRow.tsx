/**
 * One row of the part browser: caret, type icon, name, and the eye and "..."
 * that show while the row is pointed at or focused. Every kind of row (a
 * group, an origin plane, a body, a feature, a plugin's member) is this one
 * component, so they cannot drift apart.
 *
 * The row IS the tree item. It has no buttons on the keyboard path: the eye is
 * V and the "..." is Shift+F10, as `useBrowserKeys` binds them.
 */
import {
  CaretDownIcon,
  cx,
  EyeGhostIcon,
  EyeIcon,
  EyeOffIcon,
  MoreIcon,
  TextField,
  Truncated,
} from "@loft/design";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useState,
} from "react";

import type { MenuPlace } from "../useMenuPress";
import type { VisibilityMode } from "../../viewport/instanceVisibility";

/**
 * What a row can ask for, by its key. One object for the whole tree and it
 * never changes, so a row re-renders only when its own facts do.
 */
export interface RowActions {
  select: (key: string, event: ReactMouseEvent) => void;
  edit: (key: string) => void;
  toggle: (key: string) => void;
  toggleView: (key: string) => void;
  openMenu: (key: string, at: MenuPlace) => void;
  focused: (key: string) => void;
  /** `leave`: the field lost focus, so the keyboard is already elsewhere. */
  /** *shown* is the name the field opened on. */
  commitRename: (
    key: string,
    name: string,
    shown: string,
    leave?: "leave",
  ) => void;
  cancelRename: (key: string) => void;
  dragStart: (key: string, event: ReactPointerEvent<HTMLElement>) => void;
  dragMove: (event: ReactPointerEvent<HTMLElement>) => void;
  dragEnd: () => void;
  dragCancel: () => void;
}

export interface BrowserRowProps {
  rowKey: string;
  /** 1 for a group, 2 for what it holds, 3 and up for what sits under that. */
  level: number;
  name: string;
  /** The rest of what a screen reader hears: "extrude, failed". */
  said?: string;
  title?: string | undefined;
  icon?: ReactNode;
  /** Absent for a row with nothing under it. */
  open?: boolean | undefined;
  selected?: boolean;
  /** The open command changes it: it looks picked, but is not the selection. */
  marked?: boolean;
  /** The tree's one Tab stop is here. */
  tabStop: boolean;
  /** Its menu is open: it stays lit without being selected. */
  lit?: boolean;
  /** Failed: the row reads in the flag color. */
  bad?: boolean;
  /** Not in the model right now (rolled back, waiting, hidden). */
  dim?: boolean;
  struck?: boolean;
  dragging?: boolean;
  /** How it is drawn; absent when there is nothing to show or hide. */
  view?: VisibilityMode | undefined;
  /** Why it cannot be shown or hidden just now. */
  viewBlocked?: string | undefined;
  /** False for a row with no menu. */
  hasMenu?: boolean;
  renaming?: boolean;
  /** After the name: a count. */
  count?: number | string | undefined;
  countTestId?: string | undefined;
  /** After the name, quietly: what it is about. It gives way to the name. */
  about?: string | undefined;
  /** At the right: what is wrong with it, or who uses it. */
  end?: ReactNode;
  on: RowActions;
  testId: string;
  nameTestId?: string | undefined;
  toggleTestId?: string | undefined;
  viewTestId?: string | undefined;
  renameTestId?: string | undefined;
}

const EYE: Record<VisibilityMode, typeof EyeIcon> = {
  solid: EyeIcon,
  ghost: EyeGhostIcon,
  hidden: EyeOffIcon,
};

/** By level. Past the last, rows line up: the panel has no room to go on. */
const INDENT = [
  "pl-0",
  "pl-[14px]",
  "pl-[28px]",
  "pl-[42px]",
  "pl-[56px]",
  "pl-[70px]",
  "pl-[84px]",
] as const;

/** Shown while the row is pointed at or focused, and always on a tablet. */
const ON_POINT =
  "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-data-[lit]/row:opacity-100 [@media(hover:none)]:opacity-100";

const ROW_BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center text-gauge transition-colors duration-fast hover:text-brass disabled:cursor-default disabled:text-etch";

export function BrowserRow({
  rowKey,
  level,
  name,
  said,
  title,
  icon,
  open,
  selected = false,
  marked = false,
  tabStop,
  lit = false,
  bad = false,
  dim = false,
  struck = false,
  dragging = false,
  view,
  viewBlocked,
  hasMenu = true,
  renaming = false,
  count,
  countTestId,
  about,
  end,
  on,
  testId,
  nameTestId,
  toggleTestId,
  viewTestId,
  renameTestId,
}: BrowserRowProps) {
  const group = level === 1;
  const picked = selected || marked;
  const Eye = view === undefined ? null : EYE[view];
  const hidden = view === "hidden";
  const eyeLabel = `${hidden ? "Show" : "Hide"} ${name}`;
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-expanded={open}
      aria-selected={selected}
      aria-label={said ? `${name}, ${said}` : name}
      tabIndex={tabStop ? 0 : -1}
      title={title}
      data-row-key={rowKey}
      data-testid={testId}
      data-lit={lit || undefined}
      // The tree opens it, on a right-click or a hold (`useMenuPress`).
      data-menu={(hasMenu && !renaming) || undefined}
      onFocus={(event) => {
        if (event.target === event.currentTarget) on.focused(rowKey);
      }}
      onClick={(event) => on.select(rowKey, event)}
      onDoubleClick={(event) => {
        if (!(event.target as Element).closest("button, input"))
          on.edit(rowKey);
      }}
      onPointerDown={(event) => on.dragStart(rowKey, event)}
      onPointerMove={on.dragMove}
      onPointerUp={on.dragEnd}
      onPointerCancel={on.dragCancel}
      className={cx(
        "group/row relative flex h-6 scroll-my-6 cursor-default select-none items-center font-body text-xs",
        "outline-none focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-brass",
        INDENT[Math.min(level, INDENT.length) - 1],
        // Room for what shows on the right, so it never covers the name.
        hidden
          ? "pr-12"
          : Eye !== null
            ? "pr-3 hover:pr-12 focus-within:pr-12 data-[lit]:pr-12 [@media(hover:none)]:pr-12"
            : hasMenu
              ? "pr-3 hover:pr-6 focus-within:pr-6 data-[lit]:pr-6 [@media(hover:none)]:pr-6"
              : "pr-3",
        picked || dragging
          ? "bg-carbide"
          : lit
            ? "bg-hairline/50"
            : "hover:bg-hairline/50",
        picked && "shadow-[inset_2px_0_0_theme(colors.brass)]",
      )}
    >
      {open === undefined ? (
        <span aria-hidden className="w-6 shrink-0" />
      ) : (
        // Pointer only: Right and Left do this from the keyboard.
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          data-testid={toggleTestId}
          data-open={open}
          onClick={(event) => {
            event.stopPropagation();
            on.toggle(rowKey);
          }}
          className={ROW_BUTTON}
        >
          <CaretDownIcon
            size={12}
            className={cx(
              "transition-transform duration-fast motion-reduce:transition-none",
              !open && "-rotate-90",
            )}
          />
        </button>
      )}
      {icon === undefined ? null : (
        <span
          aria-hidden
          className={cx(
            "mr-[7px] flex w-4 shrink-0 justify-center",
            bad ? "text-flag" : picked ? "text-brass-hover" : "text-gauge",
          )}
        >
          {icon}
        </span>
      )}
      {renaming ? (
        <RenameField
          name={name}
          testId={renameTestId}
          onCommit={(next, shown, leave) =>
            on.commitRename(rowKey, next, shown, leave)
          }
          onCancel={() => on.cancelRename(rowKey)}
        />
      ) : null}
      <span
        className={cx(
          "min-w-0 items-baseline",
          renaming ? "hidden" : "flex",
          // What it is about gives way first, and all of the way.
          about === undefined ? "shrink" : "shrink-0",
          group && "font-semibold",
          bad
            ? "text-flag"
            : picked
              ? "text-brass-hover"
              : dim
                ? "text-gauge"
                : "text-mist",
          struck && "line-through decoration-gauge",
        )}
      >
        <Truncated text={name} data-testid={nameTestId} />
      </span>
      {count === undefined ? null : (
        <span
          data-testid={countTestId}
          className="ml-2 shrink-0 font-data text-2xs text-gauge"
        >
          {count}
        </span>
      )}
      {about === undefined ? null : (
        <span className="ml-2 min-w-0 shrink text-2xs text-gauge">
          <Truncated text={about} />
        </span>
      )}
      <span className="grow" />
      {end}
      <span className="absolute inset-y-0 right-0 flex">
        {Eye === null ? null : (
          <button
            type="button"
            tabIndex={-1}
            aria-label={eyeLabel}
            aria-pressed={!hidden}
            title={viewBlocked ?? eyeLabel}
            disabled={viewBlocked !== undefined}
            data-testid={viewTestId}
            onClick={(event) => {
              event.stopPropagation();
              on.toggleView(rowKey);
            }}
            className={cx(ROW_BUTTON, !hidden && ON_POINT)}
          >
            <Eye size={16} />
          </button>
        )}
        {hasMenu ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Menu for ${name}`}
            aria-haspopup="menu"
            title="Menu (right-click)"
            data-testid="row-menu"
            onClick={(event) => {
              event.stopPropagation();
              const box = event.currentTarget.getBoundingClientRect();
              on.openMenu(rowKey, { x: box.left, y: box.bottom });
            }}
            className={cx(ROW_BUTTON, ON_POINT)}
          >
            <MoreIcon size={16} />
          </button>
        ) : null}
      </span>
    </div>
  );
}

/** The name as it was when the field opened, whatever is read while it is. */
function RenameField({
  name,
  testId,
  onCommit,
  onCancel,
}: {
  name: string;
  testId: string | undefined;
  onCommit: (name: string, shown: string, leave?: "leave") => void;
  onCancel: () => void;
}) {
  const [shown] = useState(name);
  return (
    <TextField
      label={`Rename ${shown}`}
      hideLabel
      autoFocus
      defaultValue={shown}
      className="mr-1 grow"
      data-testid={testId}
      onFocus={(event) => event.currentTarget.select()}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          onCommit(event.currentTarget.value, shown);
        } else if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
      onBlur={(event) => onCommit(event.currentTarget.value, shown, "leave")}
    />
  );
}
