/**
 * The Output drawer: everything that leaves Loft as a file, Export and Render.
 * The header's button opens it, it stands beside the view (`OutputDock`), and
 * the side panel it stands in for steps aside while it is open.
 */
import { isMacPlatform } from "@loft/design";
import { create } from "zustand";

import { KEY_OUTPUT } from "../shortcuts/registry";
import {
  closeRender,
  openRender,
  useRenderOpen,
} from "../viewport/render/renderOpen";

export type OutputSection = "export" | "render";

export const useOutput = create<{
  open: boolean;
  /** What takes the focus, and how many times that was asked. */
  focus: { on: OutputSection; asked: number } | null;
  /** The page's place for the drawer. */
  dock: HTMLElement | null;
}>(() => ({ open: false, focus: null, dock: null }));

/** Open the drawer with the focus on what *on* starts. */
export const openOutput = (on: OutputSection): void =>
  useOutput.setState(({ focus }) => ({
    open: true,
    focus: { on, asked: (focus?.asked ?? 0) + 1 },
  }));

/** Open the drawer because it has something to say; the focus stays. */
export const showOutput = (): void =>
  useOutput.setState(({ open }) => (open ? {} : { open: true, focus: null }));

/** Make a picture of the view, with the drawer it is watched and saved from. */
export const renderView = (): void => {
  openOutput("render");
  openRender();
};

export const closeOutput = (): void => {
  closeRender();
  useOutput.setState({ open: false, focus: null });
};

export const isOutputChord = (event: KeyboardEvent): boolean =>
  event.key.toLowerCase() === KEY_OUTPUT &&
  // Ctrl+E is "end of line" in a Mac's text fields.
  (isMacPlatform()
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey) &&
  !event.altKey &&
  !event.shiftKey;

/**
 * Whether a side's panels step aside: the right one for the drawer, and the
 * left one too while a picture stands in the view. They are hidden, not
 * removed: what was typed and unfolded in them is there when they come back,
 * and the camera does not move for them.
 */
export function useStepsAside(side: "left" | "right"): boolean {
  const open = useOutput((store) => store.open);
  const picture = useRenderOpen((store) => store.open);
  return side === "right" ? open : picture;
}
