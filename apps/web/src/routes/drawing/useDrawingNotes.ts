/**
 * Free-text note annotations on the sheet: add (stacked below the last) and
 * delete. Split out of `DrawingPage.tsx` (SPLIT-DRAWINGPAGE); behaviour
 * unchanged.
 */
import { newAnnotation } from "../../drawing/newIn";
import { useCallback, useState } from "react";

import { drawing } from "@loft/design";

import { createAnnotation, deleteAnnotation } from "../../api/drawings";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import { noteRemoval } from "../../drawing/editOf";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

/** A point of the paper (mm, y down). */
export interface SheetPlace {
  x: number;
  y: number;
}

export function useDrawingNotes(
  {
    sheet,
    composed,
    annotations,
  }: Pick<DrawingData, "sheet" | "composed" | "annotations">,
  { drawingId, write }: DrawingActionContext,
) {
  // ---------------------------------------------------------------------
  // Note annotations: author a free-text note → persist it (CRUD) → the
  // re-compose places it at its sheet point and the sheet draws it from
  // `ComposedSheet.notes` (design §2.2). A note bumps `doc_version`, so the
  // compose query (keyed on it) refetches with the note — one placement source.
  // ---------------------------------------------------------------------
  const [noteBusy, setNoteBusy] = useState(false);
  /** A note asked for from the sheet, and where on the paper it goes: null for
   * the usual place, as when it was asked for from the keyboard. */
  const [asked, setAsked] = useState<{ at: SheetPlace | null } | null>(null);

  const handleAddNote = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || noteBusy || sheet === null) return;
      setNoteBusy(true);
      useLastCommandStore.getState().note("drawing", "add-note");
      // A default anchor just inside the top-left border, each new note stacked
      // below the last so they never land on top of one another (v1 has no
      // drag-to-place yet — the note is placed verbatim in final sheet-mm space).
      const margin = composed?.margin_mm ?? 10;
      const { x, y } = asked?.at ?? {
        x: margin + 6,
        y: margin + 12 + annotations.length * (drawing.noteTextMm + 3),
      };
      const annotation = {
        type: "note" as const,
        text: trimmed,
        position: { x_mm: x, y_mm: y },
      };
      void write(
        ({ version }) =>
          createAnnotation(drawingId, sheet.id, {
            annotation,
            expected_version: version,
          }),
        "The note could not be added.",
        newAnnotation(sheet.id, annotation),
      ).then(() => setNoteBusy(false));
      setAsked(null);
    },
    [noteBusy, sheet, composed, annotations.length, asked, drawingId, write],
  );

  const handleDeleteNote = useCallback(
    (annotationId: string) => {
      if (noteBusy) return;
      setNoteBusy(true);
      void write(
        ({ version }) => deleteAnnotation(drawingId, annotationId, version),
        "The note could not be deleted.",
        noteRemoval(annotationId),
      ).then(() => setNoteBusy(false));
    },
    [noteBusy, drawingId, write],
  );

  return {
    noteBusy,
    handleAddNote,
    handleDeleteNote,
    noteAsked: asked,
    askForNote: useCallback((at: SheetPlace | null) => setAsked({ at }), []),
    forgetNote: useCallback(() => setAsked(null), []),
  };
}
