/**
 * The Output drawer: everything that leaves Loft as a file, Export and Render.
 * The header's button opens it, it stands beside the view (`OutputDock`), and
 * the side panel it stands in for steps aside while it is open.
 */
import { isMacPlatform } from "@loft/design";
import { useLayoutEffect } from "react";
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
  /** What has to be finished before the drawer opens, one for each tool. */
  holds: readonly { reason: string }[];
  /** The drawer was asked for and held: the reason, while it is said. */
  refused: string | null;
}>(() => ({ open: false, focus: null, dock: null, holds: [], refused: null }));

/** Why the drawer cannot open now, or null. */
export const useOutputHeld = (): string | null =>
  useOutput((store) => store.holds[0]?.reason ?? null);

/** Say why nothing came of it. */
export const refuseOutput = (reason: string): void =>
  useOutput.setState({ refused: reason });

/** True, and says why, while a tool is open: nothing is put out until then. */
export const outputHeld = (): boolean => {
  const [hold] = useOutput.getState().holds;
  if (hold !== undefined) refuseOutput(hold.reason);
  return hold !== undefined;
};

/** Open the drawer with the focus on what *on* starts, or say why not. */
export const openOutput = (on: OutputSection): boolean => {
  if (outputHeld()) return false;
  useOutput.setState(({ focus }) => ({
    open: true,
    focus: { on, asked: (focus?.asked ?? 0) + 1 },
  }));
  return true;
};

/** Open the drawer because it has something to say; the focus stays. */
export const showOutput = (): void =>
  useOutput.setState(({ open, holds }) =>
    open || holds.length > 0 ? {} : { open: true, focus: null },
  );

/** Make a picture of the view, with the drawer it is watched and saved from. */
export const renderView = (): void => {
  if (openOutput("render")) openRender();
};

export const closeOutput = (): void => {
  closeRender();
  useOutput.setState({ open: false, focus: null });
};

/**
 * One thing on the right at a time. A tool or an editor that is open, and so
 * gives a *reason*, closes the drawer and keeps it closed until it is done.
 */
export function useOutputHold(reason: string | null): void {
  useLayoutEffect(() => {
    if (reason === null) return;
    const hold = { reason };
    useOutput.setState(({ holds }) => ({ holds: [...holds, hold] }));
    closeOutput();
    return () =>
      useOutput.setState(({ holds }) => ({
        holds: holds.filter((other) => other !== hold),
        refused: null,
      }));
  }, [reason]);
}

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
