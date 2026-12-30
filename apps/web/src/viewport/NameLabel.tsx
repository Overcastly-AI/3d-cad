/**
 * The name shown over a component while the pointer rests on it. Which one that
 * is comes from `ComponentHover`; each label asks only about itself, so moving
 * from one part to the next redraws two labels and not the scene.
 */
import { cx } from "@loft/design";
import type { HTMLAttributes } from "react";
import { create } from "zustand";

/** The placed part the pointer rests on, by scene id. */
export const useHovered = create<{ id: string | null }>(() => ({ id: null }));

export function NameLabel({
  id,
  name,
  ...marks
}: HTMLAttributes<HTMLSpanElement> & { id: string; name: string }) {
  const shown = useHovered((state) => state.id === id);
  return (
    // The tree says it to a screen reader; this is for the eye.
    <span
      aria-hidden
      {...marks}
      data-shown={shown || undefined}
      className={cx(
        "block whitespace-nowrap border border-hairline bg-anvil px-2 py-1 font-body text-xs text-mist",
        "transition-opacity duration-fast motion-reduce:transition-none",
        shown ? "opacity-100" : "opacity-0",
      )}
    >
      {name}
    </span>
  );
}
