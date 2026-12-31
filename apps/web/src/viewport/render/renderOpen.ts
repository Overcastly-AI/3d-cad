/** The picture asked for in the Output drawer: what it is to be, and whether it
 * is on screen. It opens over the 3D view, which says whether it is there to be
 * rendered; its controls stand in the drawer. */
import { create } from "zustand";

import type { PictureBackground, PictureQuality, PictureSize } from "./picture";

export const useRenderOpen = create<{
  /** The model's 3D view is on screen (it is a sketch's while sketching). */
  offered: boolean;
  open: boolean;
  size: PictureSize;
  quality: PictureQuality;
  background: PictureBackground;
  /** Where in the drawer the picture's progress and buttons go. */
  slot: HTMLElement | null;
}>(() => ({
  offered: false,
  open: false,
  size: "screen",
  quality: "good",
  background: "studio",
  slot: null,
}));

export const openRender = () => useRenderOpen.setState({ open: true });
export const closeRender = () => useRenderOpen.setState({ open: false });
