/**
 * The box being dragged (see `boxSelect.ts`): a solid brass outline for a
 * window (left to right, takes what is inside), a dashed one with a faint
 * wash for a crossing (right to left, also takes what it crosses), as
 * SolidWorks draws them. Pointer-transparent; positioned in the viewport
 * container's coordinates.
 */
import { color } from "@loft/design/tokens";
import { useRef } from "react";

import { useCancelKey } from "../lib/modalGate";
import { boxMode, normalise, useBoxSelectStore } from "./boxSelect";

export function SelectionBox() {
  const drag = useBoxSelectStore((s) => s.drag);
  const cancel = useBoxSelectStore((s) => s.cancel);
  // Escape abandons the box, not the command it is feeding.
  useCancelKey("drag", cancel, { whileTyping: true });
  const anchor = useRef<HTMLDivElement>(null);
  if (drag === null) return <div ref={anchor} className="hidden" />;
  const host = anchor.current?.parentElement?.getBoundingClientRect();
  const r = normalise(drag);
  const crossing = boxMode(drag) === "crossing";
  return (
    <>
      <div ref={anchor} className="hidden" />
      <div
        data-testid="selection-box"
        data-mode={crossing ? "crossing" : "window"}
        aria-hidden
        className="pointer-events-none absolute"
        style={{
          pointerEvents: "none",
          left: r.left - (host?.left ?? 0),
          top: r.top - (host?.top ?? 0),
          width: r.right - r.left,
          height: r.bottom - r.top,
          border: `1px ${crossing ? "dashed" : "solid"} ${color.brass}`,
          background: crossing ? `${color.brass}14` : `${color.brass}0A`,
        }}
      />
    </>
  );
}
