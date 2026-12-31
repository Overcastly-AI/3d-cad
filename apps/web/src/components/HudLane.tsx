/**
 * THE BOTTOM-CENTER LANE of a model's view: the notes that sit over the view
 * bar, one above the other. Each used to seat itself at the same spot, so "Draft
 * restored" lay over the way back to the design, and that over "Move the view".
 *
 * A page puts one {@link HudLane} over its view; each note is a {@link HudSeat},
 * wherever in the tree it is drawn. Without a lane (a page that shows one note at
 * a time) a seat takes the spot itself.
 */
import type { ComponentProps } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

const useLane = create<{ element: HTMLElement | null }>(() => ({
  element: null,
}));
const setLane = (element: HTMLElement | null) => useLane.setState({ element });

/** Lowest first: what stays longest sits lowest, and nothing jumps when a
 * passing note comes or goes above it. */
const ORDER = { design: 0, draft: 1, measure: 2, hint: 3 } as const;

export function HudLane({ sketching = false }: { sketching?: boolean }) {
  return (
    <div
      ref={setLane}
      data-testid="hud-lane"
      // The sketch readouts are taller than the view bar they take the place of.
      className={`pointer-events-none absolute inset-x-3 z-hud flex flex-col-reverse items-center gap-2 ${sketching ? "bottom-cube-band" : "bottom-hud-lane"}`}
    />
  );
}

export function HudSeat({
  at,
  className = "",
  ...rest
}: ComponentProps<"div"> & { at: keyof typeof ORDER }) {
  const lane = useLane((state) => state.element);
  return lane === null ? (
    <div
      {...rest}
      className={`pointer-events-auto absolute bottom-hud-lane left-1/2 z-hud -translate-x-1/2 ${className}`}
    />
  ) : (
    createPortal(
      <div
        {...rest}
        style={{ order: ORDER[at] }}
        className={`pointer-events-auto max-w-full ${className}`}
      />,
      lane,
    )
  );
}
