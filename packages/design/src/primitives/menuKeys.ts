/**
 * Does this key press match the shortcut a menu row prints ("P", "Ctrl+D",
 * "Shift+4", "Del")? An open menu holds the keyboard, so the row's own key runs
 * the row: the shortcut a menu shows is one that works right now.
 *
 * `code` is read too, because Shift+4 is `$`, `€` or `4` by keyboard layout.
 */
export interface MenuKeyPress {
  key: string;
  code?: string | undefined;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const NAMED: Readonly<Record<string, string>> = { del: "delete" };

/** Some rows print the modifier as its sign: "⇧V", or "⌘D" on a Mac. */
const SIGNS: Readonly<Record<string, string>> = {
  "⇧": "shift",
  "⌘": "cmd",
  "⌃": "ctrl",
  "⌥": "alt",
};

/** Keys the menu itself answers to; a row can print one but not take it. */
const MENU_KEYS = new Set(["enter", "esc", "escape", "home", "end", "tab"]);

export function matchesShortcut(
  shortcut: string,
  press: MenuKeyPress,
): boolean {
  const parts = shortcut
    .replace(/[⇧⌘⌃⌥]/g, (sign) => `${SIGNS[sign] ?? ""}+`)
    .split("+")
    .map((part) => part.trim().toLowerCase());
  const last = parts[parts.length - 1] ?? "";
  const key = NAMED[last] ?? last;
  if (key === "" || MENU_KEYS.has(key)) return false;
  const wants = (name: string) => parts.slice(0, -1).includes(name);
  if ((press.ctrlKey || press.metaKey) !== (wants("ctrl") || wants("cmd"))) {
    return false;
  }
  if (press.shiftKey !== wants("shift") || press.altKey !== wants("alt")) {
    return false;
  }
  if (press.key.toLowerCase() === key) return true;
  return /^[0-9]$/.test(key) && press.code === `Digit${key}`;
}
