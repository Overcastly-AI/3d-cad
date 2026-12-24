/**
 * ENTER IS OK, WHEREVER THE MOUSE LEFT FOCUS (benchmark 2026-12, item 13), and
 * a number typed with no field focused goes to the editor's field.
 *
 * Every feature editor puts "Enter applies" on its own card, and that only
 * fires while focus is inside the card and not on one of its buttons. A
 * viewport pick takes focus out of the card, and clicking an option (Hole >
 * Counterbore, a Mirror plane) leaves it on that option's button, so Enter did
 * nothing or pressed the option again. Fusion 360 and SolidWorks both take
 * Enter as OK after any pick.
 *
 * It commits through the same bridge the command band's OK uses
 * (`requestSubmit`), so it is gated by exactly the editor's own `canSubmit`.
 * A key the card handled (`defaultPrevented`), a key typed into a field
 * outside the card and Enter on a button reached with the KEYBOARD are left
 * alone (`lib/commandKeys`).
 *
 * Escape is already global: `PartPage`'s editor cancel handler.
 */
import { useCallback } from "react";

import { useCommandActionStore } from "../../features/commandActions";
import { useCommandEnter, useValueTyping } from "../../lib/commandKeys";

export function useEditorEnter(active: boolean): void {
  const ok = useCallback(() => {
    const store = useCommandActionStore.getState();
    if (store.okReady) store.requestSubmit();
  }, []);
  useCommandEnter(active ? "the open feature editor" : null, ok);
  useValueTyping(active);
}
