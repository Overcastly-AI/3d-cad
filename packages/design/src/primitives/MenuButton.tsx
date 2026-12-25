/**
 * A button that opens a menu: the header's Export, document and account menus,
 * and a table row's verbs (`OverflowMenu`). The card is `ContextMenu`, so every
 * menu in the product reads and answers the keyboard the same way; what is
 * added here is the anchor and the button's own half of the pattern.
 *
 * Down opens it, like Enter and Space. A second press closes it. Escape and a
 * chosen row hand focus back to the button.
 */
import { useCallback, useRef, useState } from "react";
import type { ComponentType, ReactNode } from "react";

import { cx } from "../cx";
import { ContextMenu } from "./ContextMenu";
import type {
  ContextMenuHeading,
  ContextMenuNote,
  ContextMenuProps,
  ContextMenuSection,
} from "./ContextMenu";

const OpenMenu = (props: Omit<ContextMenuProps, "open">) => (
  <ContextMenu open {...props} />
);

export interface MenuButtonProps {
  /**
   * The accessible name of the menu, and of the button unless `children` say
   * it in words of their own (`nameFromContent`).
   */
  label: string;
  /** The button is named by what it shows; `label` names only the menu. */
  nameFromContent?: boolean;
  sections: readonly ContextMenuSection[];
  heading?: ContextMenuHeading | undefined;
  note?: ContextMenuNote | undefined;
  /** Which edge of the button the card lines up with. */
  align?: "start" | "end";
  /** The row that takes focus on open; the first enabled one otherwise. */
  initialKey?: string | undefined;
  /** Told as the menu opens. */
  onOpen?: (() => void) | undefined;
  /**
   * The open menu, for an app whose menus hold the keyboard some other way.
   * It is mounted while the menu is open.
   */
  menuAs?: ComponentType<Omit<ContextMenuProps, "open">>;
  /** `regular` is a 32 px control; `dense` fits a table row. */
  size?: "regular" | "dense";
  /** The button's tooltip, and its accessible description. */
  title?: string | undefined;
  "aria-busy"?: boolean;
  /** Test hook for the button; the card gets `${testid}-menu`. */
  "data-testid"?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}

export function MenuButton({
  label,
  nameFromContent = false,
  sections,
  heading,
  note,
  align = "start",
  initialKey,
  onOpen,
  menuAs: Menu = OpenMenu,
  size = "regular",
  title,
  "aria-busy": busy,
  "data-testid": testid,
  className,
  children,
}: MenuButtonProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAnchor(null), []);

  const open = () => {
    const button = triggerRef.current;
    if (button === null) return;
    // Safari does not focus a clicked button, and the menu hands focus back
    // to whatever held it.
    button.focus({ preventScroll: true });
    const rect = button.getBoundingClientRect();
    setAnchor({
      x: align === "end" ? rect.right : rect.left,
      y: rect.bottom + 2,
    });
    onOpen?.();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={nameFromContent ? undefined : label}
        aria-busy={busy}
        title={title}
        data-testid={testid}
        onClick={() => (anchor === null ? open() : close())}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" || anchor !== null) return;
          event.preventDefault();
          event.stopPropagation();
          open();
        }}
        className={cx(
          "inline-flex items-center",
          size === "dense" ? "min-h-target-dense" : "min-h-target",
          "outline-none transition-colors duration-fast",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass",
          className,
        )}
      >
        {children}
      </button>
      {anchor === null ? null : (
        <Menu
          x={anchor.x}
          y={anchor.y}
          align={align}
          triggerRef={triggerRef}
          initialKey={initialKey}
          heading={heading}
          note={note}
          sections={sections}
          onClose={close}
          aria-label={label}
          {...(testid === undefined ? {} : { "data-testid": `${testid}-menu` })}
        />
      )}
    </>
  );
}
