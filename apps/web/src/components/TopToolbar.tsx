import { CommandBand } from "@loft/design";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useToolbarSeat } from "./toolbarSeat";

/**
 * The document's tools, in the one row above the model: between its name and
 * Output, where `TopBar` keeps a seat for them. The page feeds it the sketch's
 * tools while sketching and the feature tools otherwise, so there is always
 * exactly one place for commands. What fits is `CommandBand`'s to decide.
 */
export function TopToolbar({ children }: { children: ReactNode }) {
  const seat = useToolbarSeat((store) => store.seat);
  const band = <CommandBand data-testid="top-toolbar">{children}</CommandBand>;
  return seat === null ? band : createPortal(band, seat);
}
