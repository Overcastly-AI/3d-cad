import { MenuButton, type MenuButtonProps } from "@loft/design";

import { RightClickMenu } from "../RightClickMenu";

/**
 * A header button with a menu that holds the keyboard, like every other menu
 * over the scene: Escape closes the menu and nothing behind it.
 */
export function HeaderMenu(props: Omit<MenuButtonProps, "menuAs">) {
  return <MenuButton {...props} menuAs={RightClickMenu} />;
}
