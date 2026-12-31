import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useRenderOpen } from "../viewport/render/renderOpen";

/** What a picture over the view shows in the Output drawer. */
export function PictureControls({ children }: { children: ReactNode }) {
  const slot = useRenderOpen((state) => state.slot);
  return slot === null ? null : createPortal(children, slot);
}
