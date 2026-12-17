/**
 * SELECT OTHER — the list of everything under the cursor, nearest first,
 * opened by Alt-click (SolidWorks) or click-and-hold (Fusion 360) while a pick
 * is armed. Hovering a row pre-highlights that edge or face in the viewport;
 * clicking it takes it. Escape or a press outside closes it.
 *
 * Seated beside the cursor, as both incumbents do, because it is asked for:
 * MATE-1's docked strip avoids the cursor because it is always on, and an
 * always-on list there would cover the geometry it describes. This one covers
 * nothing until the modeller opens it, and is gone the moment they choose.
 */
import { useEffect, useRef } from "react";

import { useSelectOtherStore } from "./selectOther";
import { UnderCursorList } from "./UnderCursorList";

/** Offset from the click so the list never sits under the cursor itself. */
const OFFSET_PX = 14;
const WIDTH_PX = 256;

export function SelectOtherMenu() {
  const open = useSelectOtherStore((s) => s.open);
  const at = useSelectOtherStore((s) => s.at);
  const entries = useSelectOtherStore((s) => s.entries);
  const depth = useSelectOtherStore((s) => s.depth);
  const setDepth = useSelectOtherStore((s) => s.setDepth);
  const close = useSelectOtherStore((s) => s.close);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The list is the innermost thing open: Escape closes it, not the
      // command behind it.
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    const onPress = (event: PointerEvent) => {
      if (frame.current?.contains(event.target as Node) === true) return;
      close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [open, close]);

  if (!open) return null;
  const parent = frame.current?.parentElement;
  const maxX = (parent?.clientWidth ?? Infinity) - WIDTH_PX - 8;
  return (
    <div
      ref={frame}
      className="absolute z-hud"
      style={{
        left: Math.max(8, Math.min(at.x + OFFSET_PX, maxX)),
        top: Math.max(8, at.y + OFFSET_PX),
        width: WIDTH_PX,
      }}
    >
      <UnderCursorList
        data-testid="select-other"
        frameProps={{ "data-count": entries.length, "data-depth": depth }}
        title="Select other"
        ariaLabel="Everything under the cursor, nearest first"
        depth={depth}
        rows={entries.map((entry, index) => ({
          key: entry.key,
          label: entry.label,
          detail: entry.detail,
          ariaLabel: entry.ariaLabel,
          rowProps: {
            "data-testid": `select-other-row-${index}`,
            ...entry.data,
          },
        }))}
        onAim={setDepth}
        onPick={(index) => {
          const entry = entries[index];
          close();
          entry?.commit();
        }}
        onLeave={() => {}}
      />
    </div>
  );
}
