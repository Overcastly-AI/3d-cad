/**
 * Editing a note where it stands: Enter or a click elsewhere keeps the text,
 * Escape leaves it as it was. An empty note is not saved: Delete removes one.
 *
 * Text that was refused comes back here (`refused`). The user has been told that
 * the note says something else by now, so only Enter saves over that.
 */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { oneLine } from "../drawing/noteText";
import { type CellBox, fieldBox } from "./SheetCellEditor";

/** Room to go on typing after the last letter (px), and the least width. */
const ROOM_PX = 48;
const MIN_WIDTH = 220;
/** The longest note the server stores. */
const MAX_LENGTH = 5000;

export function SheetNoteEditor({
  svgRef,
  noteId,
  text,
  refused = null,
  onCommit,
  onClose,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  noteId: string;
  text: string;
  /** The user's text, given back; `text` is what the note says instead. */
  refused?: string | null;
  onCommit: (text: string) => void;
  onClose: () => void;
}) {
  const [box, setBox] = useState<CellBox | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // Enter and Escape close the field, which also blurs it: the first one decides.
  const settled = useRef(false);
  const typed = useRef(refused ?? text);
  const opened = useRef(text);
  const settle = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const next = oneLine(typed.current);
    if (keep && next !== "" && next !== opened.current) onCommit(next);
  };
  const latest = useRef(settle);
  latest.current = settle;

  useLayoutEffect(() => {
    const place = () => {
      const svg = svgRef.current;
      const at = fieldBox(
        svg,
        `[data-testid="note-grab"][data-note-id="${noteId}"]`,
      );
      const room = svg?.parentElement?.clientWidth ?? 0;
      if (at === null) return;
      const width = Math.min(room, Math.max(at.width + ROOM_PX, MIN_WIDTH));
      setBox({ ...at, width, left: Math.min(at.left, room - width) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [svgRef, noteId]);

  const placed = box !== null;
  const asks = refused !== null;
  useLayoutEffect(() => {
    if (!placed) return;
    const input = field.current;
    input?.focus();
    input?.select();
    // Taken off the screen with new text in it: keep the text.
    return () => {
      if (!asks && typed.current !== opened.current) latest.current(true);
    };
  }, [placed, asks]);

  if (box === null) return null;
  return (
    <textarea
      ref={field}
      data-testid="note-editor"
      aria-label="Note text"
      defaultValue={refused ?? text}
      maxLength={MAX_LENGTH}
      rows={1}
      spellCheck={false}
      style={box}
      className="absolute z-10 resize-none rounded-sm border border-brass bg-carbide px-2 py-1 font-data text-sm leading-tight text-mist shadow-float outline-none"
      onChange={(event) => {
        typed.current = event.target.value;
      }}
      onBlur={() => {
        if (asks) return;
        settle(true);
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        settle(event.key === "Enter");
        onClose();
      }}
    />
  );
}
