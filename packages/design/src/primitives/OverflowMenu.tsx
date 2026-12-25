/**
 * OVERFLOW MENU — one quiet mark that holds a row's verbs.
 *
 * Why it exists (REGISTER-1, UI-REVIEW 2026-08-17 P1-2): a table that prints
 * RENAME / DUPLICATE / MOVE / DELETE on every row spends its widest column —
 * measured 256 px of 957 at 1280, 1.5x the NAME column — on repeating four words
 * the user reads once, and it puts the destructive one at the same weight as the
 * rest. Collapsing them costs one click on a verb nobody uses per session and
 * buys the identifying column back, which is the whole trade.
 *
 * It is a TRIGGER, not a new menu: the card is `ContextMenu`, unchanged, so a
 * row's verbs and the viewport's right-click read identically (one menu in the
 * product, one set of keyboard rules — roving focus, Home/End, Escape returns
 * focus to the trigger, gated rows explain themselves). The only thing added
 * here is the anchor: the card is right-aligned to the trigger, because the
 * trigger sits at the right edge of its row and a menu hanging further right
 * would leave the frame it belongs to.
 *
 * The mark is `MoreIcon` — three of the scribe's punch marks. Not a vertical
 * "kebab": the register's own rules and gutters are horizontal, and three marks
 * on a line read as "the row continues" rather than as an app-bar affordance.
 */
import { cx } from "../cx";
import { MenuButton } from "./MenuButton";
import { MoreIcon } from "./icons";
import type { ContextMenuSection } from "./ContextMenu";

export interface OverflowMenuProps {
  /**
   * The accessible name of the trigger AND of the menu it opens — say what the
   * verbs act on ("Actions for Bracket plate"), never a bare "More": a row of
   * identical "More" buttons is a screen-reader list of nothing.
   */
  label: string;
  sections: readonly ContextMenuSection[];
  /** Test hook for the trigger; the card gets `${testid}-menu`. */
  "data-testid"?: string;
  /** Extra ink for the trigger (the row supplies its resting colour). */
  className?: string;
}

export function OverflowMenu({
  label,
  sections,
  "data-testid": testid,
  className,
}: OverflowMenuProps) {
  return (
    <MenuButton
      label={label}
      sections={sections}
      align="end"
      size="dense"
      data-testid={testid}
      className={cx(
        "min-w-target-dense justify-center rounded-sm text-gauge hover:text-brass aria-expanded:text-brass",
        className,
      )}
    >
      <MoreIcon size={16} />
    </MenuButton>
  );
}
