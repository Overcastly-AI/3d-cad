/** The sheet's free-text notes: add, edit, move and delete. */
import { useCallback, useMemo, useState } from "react";

import { drawing } from "@loft/design";

import {
  createAnnotation,
  deleteAnnotation,
  updateAnnotation,
} from "../../api/drawings";
import type { NoteChange } from "../../components/SheetNotes";
import { noteRemoval } from "../../drawing/editOf";
import { noteIds } from "../../drawing/menuTarget";
import { newAnnotation } from "../../drawing/newIn";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

/** An edit the sheet on screen was drawn without. */
interface MadeChange extends NoteChange {
  id: string;
  /** The version it made; Infinity while it is being saved. */
  version: number;
}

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
    shownAnnotations,
    shownVersion,
  }: Pick<
    DrawingData,
    "sheet" | "composed" | "annotations" | "shownAnnotations" | "shownVersion"
  >,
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

  // --- edit and move ----------------------------------------------------------
  const [made, setMade] = useState<readonly MadeChange[]>([]);
  const [saving, setSaving] = useState(0);
  /** Save a change, shown at once and dropped again if it is refused. */
  const change = useCallback(
    (id: string, to: NoteChange, failure: string) => {
      const own: MadeChange = { id, ...to, version: Infinity };
      setMade((all) => [...all, own]);
      setSaving((n) => n + 1);
      void write(
        ({ version }) =>
          updateAnnotation(drawingId, id, {
            expected_version: version,
            ...(to.text === undefined ? {} : { text: to.text }),
            ...(to.at === undefined
              ? {}
              : { position: { x_mm: to.at.x, y_mm: to.at.y } }),
          }),
        failure,
      ).then((version) => {
        setSaving((n) => n - 1);
        setMade((all) =>
          all.flatMap((entry) =>
            entry !== own
              ? [entry]
              : version === null
                ? []
                : [{ ...own, version }],
          ),
        );
      });
    },
    [drawingId, write],
  );
  const changed = useMemo(() => {
    const now = new Map<string, NoteChange>();
    for (const { id, version, text, at } of made) {
      if (version <= shownVersion) continue;
      now.set(id, {
        ...now.get(id),
        ...(text === undefined ? {} : { text }),
        ...(at === undefined ? {} : { at }),
      });
    }
    return now;
  }, [made, shownVersion]);

  const ids = useMemo(
    () => noteIds(composed?.notes ?? [], shownAnnotations),
    [composed, shownAnnotations],
  );
  const textOf = (id: string): string | undefined =>
    changed.get(id)?.text ??
    annotations.find((note) => note.id === id)?.annotation.text;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [carried, setCarried] = useState<{
    id: string;
    at: SheetPlace | null;
  } | null>(null);
  // One that was deleted meanwhile is let go of.
  const alive = (id: string | undefined) =>
    id !== undefined && ids.includes(id);
  const moving = alive(carried?.id) ? carried : null;
  const editing = alive(editingId ?? undefined) ? editingId : null;

  const cancelMove = useCallback(() => setCarried(null), []);
  const move = (id: string, at: SheetPlace) =>
    change(id, { at }, "The note could not be moved.");

  return {
    /** What the sheet needs to edit and move its notes. */
    onSheet: {
      ids,
      changed,
      moving,
      onEdit: (id: string) => {
        setCarried(null);
        setEditingId(id);
      },
      onMove: move,
      onCarry: (id: string, at: SheetPlace | null) => setCarried({ id, at }),
      onPutDown: () => {
        if (moving?.at != null) move(moving.id, moving.at);
        setCarried(null);
      },
      onCancelMove: cancelMove,
    },
    /** The note whose text is open, and that text. */
    editing:
      editing === null ? null : { id: editing, text: textOf(editing) ?? "" },
    closeEditor: useCallback(() => setEditingId(null), []),
    handleEditNote: useCallback(
      (id: string, text: string) =>
        change(id, { text }, "The note could not be changed."),
      [change],
    ),
    textOf,
    noteSaving: saving > 0,
    noteBusy,
    handleAddNote,
    handleDeleteNote,
    noteAsked: asked,
    askForNote: useCallback((at: SheetPlace | null) => setAsked({ at }), []),
    forgetNote: useCallback(() => setAsked(null), []),
  };
}
