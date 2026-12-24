/**
 * Editing a title block or revision cell where it stands: a field laid over the
 * cell that was clicked. Enter or a click elsewhere keeps the text, Tab goes on to
 * the next cell, Escape leaves it as it was.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { ComposedSheet } from "../api/drawings";
import { cellTarget } from "../drawing/release";

export interface CellBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The smallest field that is still comfortable to type in (px). */
const MIN_WIDTH = 140;
const MIN_HEIGHT = 28;

/** Where the cell is on screen, in the overlay's own coordinates. */
export function cellBox(
  svg: SVGSVGElement | null,
  key: string,
): CellBox | null {
  const rect = svg?.querySelector(`[data-cell="${key}"]`);
  const frame = svg?.parentElement?.getBoundingClientRect();
  if (!rect || !frame) return null;
  const box = rect.getBoundingClientRect();
  const width = Math.max(box.width, MIN_WIDTH);
  return {
    left: Math.max(0, Math.min(box.left - frame.left, frame.width - width)),
    top: box.top - frame.top,
    width,
    height: Math.max(box.height, MIN_HEIGHT),
  };
}

export function SheetCellEditor({
  svgRef,
  composed,
  cellKey,
  kept,
  onCommit,
  onMove,
  onClose,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  composed: ComposedSheet;
  cellKey: string;
  /** Newer text than the sheet prints: it was typed here a moment ago. */
  kept?: string;
  onCommit: (key: string, text: string) => void;
  /** Go on to another cell (Tab). */
  onMove: (key: string) => void;
  onClose: () => void;
}) {
  const cells = (composed.blocks ?? []).flatMap((block) => block.cells);
  const cell = cells.find((c) => c.key === cellKey);
  const target = cellTarget(cellKey);
  const [box, setBox] = useState<CellBox | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // Enter, Tab and Escape each unmount the field, which also blurs it: the first
  // of them decides, and the blur that follows does nothing.
  const settled = useRef(false);
  // The text it opened with. A new sheet under the open field changes neither that
  // nor what has been typed.
  const offered = useRef<string | null>(null);

  useLayoutEffect(() => {
    const place = () => setBox(cellBox(svgRef.current, cellKey));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [svgRef, cellKey, composed]);

  const placed = box !== null;
  useLayoutEffect(() => {
    if (!placed) return;
    field.current?.focus();
    field.current?.select();
  }, [placed]);

  if (cell === undefined || target === null || box === null) return null;

  // A value read off the part is offered as what blank would print.
  offered.current ??= kept ?? (cell.derived ? "" : cell.value);
  const initial = offered.current;

  const settle = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const text = field.current?.value ?? "";
    if (keep && text !== initial) onCommit(cellKey, text);
  };

  return (
    <textarea
      ref={field}
      data-testid="sheet-cell-editor"
      aria-label={target.label}
      defaultValue={initial}
      placeholder={cell.derived ? cell.value : undefined}
      maxLength={target.max}
      rows={1}
      spellCheck={false}
      style={box}
      className="absolute z-10 resize-none rounded-sm border border-brass bg-carbide px-2 py-1 font-data text-sm leading-tight text-mist shadow-float outline-none placeholder:text-gauge"
      onBlur={() => {
        settle(true);
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          settle(false);
          onClose();
        } else if (event.key === "Enter") {
          event.preventDefault();
          settle(true);
          onClose();
        } else if (event.key === "Tab") {
          event.preventDefault();
          settle(true);
          const editable = cells.filter((c) => cellTarget(c.key) !== null);
          const at = editable.findIndex((c) => c.key === cellKey);
          const next = editable[at + (event.shiftKey ? -1 : 1)];
          if (next === undefined) onClose();
          else onMove(next.key);
        }
      }}
    />
  );
}
