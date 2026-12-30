/**
 * The notes on a drawing sheet. Each is drawn at its sheet point, verbatim: the
 * coordinates are already final sheet millimetres (SVG y down), the same text at
 * the same point the server's SVG, PDF and DXF exports draw. A note is dragged by
 * its text, and a double-click edits it where it stands.
 */
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { drawing, font } from "@loft/design";

import type { ComposedNote } from "../api/drawings";
import { clientPointToSvg } from "../drawing/edgePick";
import type { Point2D } from "../drawing/layout";
import { isSecondFinger } from "../drawing/sheetTouch";
import { useGlobalKeys } from "../lib/modalGate";

/** What a note holds that the sheet on screen does not print yet. */
export interface NoteChange {
  text?: string;
  at?: Point2D;
}

export interface NoteEditing {
  /** Each printed note's stored id; null for one the sheet adds itself. */
  ids: readonly (string | null)[];
  changed: ReadonlyMap<string, NoteChange>;
  /** The note Move picked up, and where it is held; null where it was. */
  moving: { id: string; at: Point2D | null } | null;
  onEdit: (id: string) => void;
  /** It was pressed, as it is now: a drag may follow. */
  onPress: (id: string) => void;
  /** Drag: put it here. */
  onMove: (id: string, at: Point2D) => void;
  /** Move: hold it, here if a place is given. */
  onCarry: (id: string, at: Point2D | null) => void;
  /** Move: put it down where it is held. */
  onPutDown: () => void;
  onCancelMove: () => void;
}

/** A press that travels less than this (mm on paper) is a click. */
const CLICK_SLOP_MM = 1;
/** An arrow key moves a held note this far (mm); with Shift, five times it. */
const NUDGE_MM = 1;
const ARROWS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

interface PlacedNote extends Point2D {
  id: string | null;
  text: string;
}

/** The text's box; the sheet's lettering is monospaced. */
function noteBox({ x, y, text }: PlacedNote) {
  const size = drawing.noteTextMm;
  const pad = 1;
  return {
    x: x - pad,
    y: y - size * 0.85 - pad,
    width: text.length * (size * 0.62 + 0.1) + pad * 2,
    height: size * 1.15 + pad * 2,
  };
}

export function SheetNotes({
  notes,
  paper,
  editing,
  menuOpen,
  litId,
}: {
  notes: readonly ComposedNote[];
  paper: { width: number; height: number };
  editing: NoteEditing | undefined;
  menuOpen: boolean;
  /** The open right-click menu is about this one. */
  litId: string | null;
}) {
  const [drag, setDrag] = useState<{ id: string; at: Point2D } | null>(null);
  /** The press the drag began with, and how far it has gone. */
  const press = useRef<{
    id: string;
    from: Point2D;
    start: Point2D;
    travelMm: number;
  } | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

  const abandonDrag = () => {
    press.current = null;
    setDrag(null);
  };
  // A finger held still opens the menu: the press was not a drag.
  useEffect(() => {
    if (menuOpen) abandonDrag();
  }, [menuOpen]);

  const moving = editing?.moving ?? null;
  const placed = notes.map((note, i): PlacedNote => {
    const id = editing?.ids[i] ?? null;
    const change = id === null ? undefined : editing?.changed.get(id);
    const held =
      id === null
        ? null
        : drag?.id === id
          ? drag.at
          : moving?.id === id
            ? moving.at
            : null;
    const at = held ?? change?.at ?? note;
    return { id, text: change?.text ?? note.text, x: at.x, y: at.y };
  });
  const held = placed.find(
    (note) => note.id !== null && note.id === moving?.id,
  );

  const onPaper = ({ x, y }: Point2D): Point2D => {
    const within = (value: number, most: number) =>
      Math.round(Math.min(Math.max(value, 0), most) * 100) / 100;
    return { x: within(x, paper.width), y: within(y, paper.height) };
  };
  const nudged = (note: Point2D, event: { key: string; shiftKey: boolean }) => {
    const arrow = ARROWS[event.key];
    if (arrow === undefined) return null;
    const step = event.shiftKey ? NUDGE_MM * 5 : NUDGE_MM;
    return onPaper({
      x: note.x + arrow[0] * step,
      y: note.y + arrow[1] * step,
    });
  };
  const pointOf = (event: PointerEvent<SVGElement>): Point2D | null => {
    const svg = event.currentTarget.ownerSVGElement;
    return svg && clientPointToSvg(svg, event.clientX, event.clientY);
  };

  useGlobalKeys(
    "a note being moved",
    editing === undefined || (held === undefined && drag === null)
      ? null
      : (event) => {
          if (event.key === "Escape") {
            abandonDrag();
            editing.onCancelMove();
          } else if (held !== undefined && held.id !== null) {
            const at = nudged(held, event);
            if (at !== null) editing.onCarry(held.id, at);
            else if (event.key === "Enter") editing.onPutDown();
            else return;
          } else return;
          event.preventDefault();
        },
    // Enter puts the note down, whatever button Move was chosen with.
    { claims: () => true },
  );

  /** Hold the note by its middle, under the pointer. */
  const carryTo = (event: PointerEvent<SVGElement>) => {
    const at = pointOf(event);
    if (at === null || held === undefined || held.id === null) return;
    if (isSecondFinger(event) || menuOpen) return;
    const box = noteBox(held);
    editing?.onCarry(
      held.id,
      onPaper({
        x: at.x + (held.x - box.x) - box.width / 2,
        y: at.y + (held.y - box.y) - box.height / 2,
      }),
    );
  };

  return (
    <>
      <g data-sheet-ink="true" pointerEvents="none">
        {placed.map((note, i) => (
          <text
            key={i}
            data-testid="drawing-note"
            data-note-id={note.id ?? undefined}
            x={note.x}
            y={note.y}
            fill={drawing.dimensionText}
            fontFamily={font.data}
            fontSize={drawing.noteTextMm}
            letterSpacing={0.1}
          >
            {note.text}
          </text>
        ))}
      </g>
      {editing === undefined ? null : (
        <g data-placement-chrome="notes">
          {placed.map((note) => {
            const { id } = note;
            if (id === null) return null;
            const focused = focusId === id;
            const active =
              focused || hoverId === id || litId === id || moving?.id === id;
            return (
              <rect
                key={id}
                {...noteBox(note)}
                data-testid="note-grab"
                data-note-id={id}
                role="button"
                tabIndex={0}
                aria-label={`Note: ${note.text}. Enter edits it, the arrow keys move it`}
                fill="transparent"
                stroke={active ? drawing.pickSelected : "none"}
                strokeWidth={focused ? drawing.pickFocusRingMm / 2 : 0.3}
                style={{
                  cursor: drag?.id === id ? "grabbing" : "grab",
                  outline: "none",
                }}
                onMouseEnter={() => setHoverId(id)}
                onMouseLeave={() => setHoverId(null)}
                onFocus={() => setFocusId(id)}
                onBlur={() => setFocusId(null)}
                onPointerDown={(event) => {
                  if (event.button !== 0 || isSecondFinger(event)) return;
                  const from = pointOf(event);
                  if (from === null) return;
                  editing.onPress(id);
                  press.current = {
                    id,
                    from,
                    start: { x: note.x, y: note.y },
                    travelMm: 0,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const now = press.current;
                  const at = pointOf(event);
                  if (now === null || at === null) return;
                  if (isSecondFinger(event)) return;
                  const [dx, dy] = [at.x - now.from.x, at.y - now.from.y];
                  now.travelMm = Math.max(now.travelMm, Math.hypot(dx, dy));
                  if (now.travelMm < CLICK_SLOP_MM) return;
                  setDrag({
                    id,
                    at: onPaper({ x: now.start.x + dx, y: now.start.y + dy }),
                  });
                }}
                onPointerUp={(event) => {
                  if (isSecondFinger(event)) return;
                  if (press.current !== null && drag?.id === id) {
                    editing.onMove(id, drag.at);
                  }
                  abandonDrag();
                }}
                onPointerCancel={abandonDrag}
                onLostPointerCapture={abandonDrag}
                onDoubleClick={() => editing.onEdit(id)}
                onKeyDown={(event) => {
                  if (moving !== null) return;
                  const at = nudged(note, event);
                  if (at !== null) editing.onCarry(id, at);
                  else if (event.key === "Enter") editing.onEdit(id);
                  else return;
                  event.preventDefault();
                }}
              />
            );
          })}
          {held === undefined ? null : (
            <rect
              data-testid="note-place-surface"
              x={0}
              y={0}
              width={paper.width}
              height={paper.height}
              fill="transparent"
              style={{ cursor: "crosshair" }}
              onPointerMove={carryTo}
              onPointerDown={(event) => {
                if (event.button === 0) carryTo(event);
              }}
              onClick={() => editing.onPutDown()}
            />
          )}
        </g>
      )}
    </>
  );
}
