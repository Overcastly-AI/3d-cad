/**
 * ENTER IS OK, WHEREVER FOCUS IS (benchmark 2026-12, item 13).
 *
 * Every feature editor puts "Enter applies" on its own card, and that only
 * fires while focus is inside the card. A viewport pick takes focus out of it
 * (a click on the canvas leaves `document.body` focused), so after picking a
 * face for a Hole or edges for a Fillet, Enter did nothing and the user had to
 * click Create. Fusion 360 and SolidWorks both take Enter as OK after any pick.
 *
 * This is the window-level twin of the card's handler, and it commits through
 * the same bridge the command band's OK uses (`requestSubmit`), so it is
 * gated by exactly the editor's own `canSubmit`. `useGlobalKeys` already
 * stands it down for a key the card handled (`defaultPrevented`), for a key
 * typed into another text field (a parameter, a tree rename) and for Enter on
 * a focused button, which keeps that button's own activation.
 *
 * Escape is already global: `PartPage`'s editor cancel handler.
 */
import { useCallback } from "react";

import { useCommandActionStore } from "../../features/commandActions";
import { useGlobalKeys } from "../../lib/modalGate";

/** True for the plain Enter a dialog takes as OK. */
export function isPlainEnter(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    !event.isComposing
  );
}

export function useEditorEnter(active: boolean): void {
  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (!isPlainEnter(event)) return;
    const store = useCommandActionStore.getState();
    // Claimed either way: an Enter on an invalid form must not fall through
    // to a workspace shortcut behind the open command.
    event.preventDefault();
    if (store.okReady) store.requestSubmit();
  }, []);
  useGlobalKeys("the open feature editor's Enter", active ? onKeyDown : null);
}
