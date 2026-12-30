/** Render is asked for in the header or the `/` search, and opens over the 3D
 * view, which says whether it is there to be rendered. */
import { create } from "zustand";

export const useRenderOpen = create<{
  /** The model's 3D view is on screen (it is a sketch's while sketching). */
  offered: boolean;
  open: boolean;
}>(() => ({ offered: false, open: false }));

export const openRender = () => useRenderOpen.setState({ open: true });
export const closeRender = () => useRenderOpen.setState({ open: false });
