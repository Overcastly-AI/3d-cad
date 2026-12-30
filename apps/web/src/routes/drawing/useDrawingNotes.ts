/** The sheet's free-text notes: add, edit, move and delete. */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { drawing } from "@loft/design";

import {
  createAnnotation,
  deleteAnnotation,
  type DrawingTreeResponse,
  updateAnnotation,
} from "../../api/drawings";
import { isRefusal } from "../../api/envelope";
import type { NoteChange } from "../../components/SheetNotes";
import {
  noteEdit,
  noteIn,
  type NotePatch,
  type OwnNoteChange,
  type SeenNote,
} from "../../drawing/editOf";
import { noteIds } from "../../drawing/menuTarget";
import { newAnnotation } from "../../drawing/newIn";
import { oneLine } from "../../drawing/noteText";
import { sameValue } from "../../lib/saveEdit";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import type { UnsavedText } from "./useCellEditing";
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
    shownAnnotations,
    shownVersion,
  }: Pick<
    DrawingData,
    "sheet" | "composed" | "annotations" | "shownAnnotations" | "shownVersion"
  >,
  { drawingId, queryClient, setActionError, write }: DrawingActionContext,
) {
  // ---------------------------------------------------------------------
  // Note annotations: author a free-text note → persist it (CRUD) → the
  // re-compose places it at its sheet point and the sheet draws it from
  // `ComposedSheet.notes` (design §2.2). A note bumps `doc_version`, so the
  // compose query (keyed on it) refetches with the note — one placement source.
  // ---------------------------------------------------------------------
  const [noteBusy, setNoteBusy] = useState(false);
  const [unsaved, setUnsaved] = useState<readonly UnsavedText[]>([]);
  /** Text with no note to go in any more: shown, for the user to use again. */
  const handBack = useCallback(
    (text: string) =>
      setUnsaved((all) => [
        ...all,
        { label: "Note", text, reason: "This text was not saved." },
      ]),
    [],
  );
  /** A note asked for from the sheet, and where on the paper it goes: null for
   * the usual place, as when it was asked for from the keyboard. */
  const [asked, setAsked] = useState<{ at: SheetPlace | null } | null>(null);

  const handleAddNote = useCallback(
    (text: string) => {
      const trimmed = oneLine(text);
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
      ).then((version) => {
        setNoteBusy(false);
        if (version === null) handBack(trimmed);
      });
      setAsked(null);
    },
    [
      noteBusy,
      sheet,
      composed,
      annotations.length,
      asked,
      drawingId,
      write,
      handBack,
    ],
  );

  // --- edit and move ----------------------------------------------------------
  const [made, setMade] = useState<readonly OwnNoteChange[]>([]);
  const [saving, setSaving] = useState(0);
  /** A note as it is on screen now: what an edit begun here replaces. */
  const seenNow = (id: string): SeenNote => ({
    drawn: shownAnnotations.find((row) => row.id === id)?.annotation ?? null,
    version: shownVersion,
    own: made.filter(
      ({ version, unansweredAt = -1 }) =>
        version > shownVersion || unansweredAt >= shownVersion,
    ),
  });
  /** Save a change, shown at once and dropped again if it is refused. */
  const change = (
    id: string,
    patch: NotePatch,
    seen: SeenNote,
    failure: string,
  ) => {
    const own: OwnNoteChange = { id, patch, version: Infinity };
    setMade((all) => [...all, own]);
    setSaving((n) => n + 1);
    const { text } = patch;
    const says = (now: string) =>
      `This note was changed in another window and now says "${now}". ${
        openedNow.current === null
          ? "Your text is still open: Enter saves it over theirs, Esc keeps theirs."
          : "Your text was not saved."
      }`;
    const edit = noteEdit(drawingId, id, patch, seen);
    if (text !== undefined)
      edit.message = (tree) => says(noteIn(tree, id)?.text ?? "");
    void write(
      async ({ version }) => {
        try {
          return await updateAnnotation(drawingId, id, {
            expected_version: version,
            ...patch,
          });
        } catch (error) {
          if (!isRefusal(error)) own.unansweredAt = version;
          throw error;
        }
      },
      failure,
      edit,
    ).then((version) => {
      // An edit made meanwhile holds this one, and asks what became of it.
      own.version = version ?? 0;
      setSaving((n) => n - 1);
      setMade((all) =>
        all.filter((e) => e.version > 0 || e.unansweredAt !== undefined),
      );
      if (version !== null || text === undefined) return;
      // The text goes back into the editor. If another window's is stored, the
      // user is told what it says: Enter now is a click by somebody who knows.
      const tree = queryClient.getQueryData<DrawingTreeResponse>([
        "drawing",
        drawingId,
      ]);
      const now = tree === undefined ? null : noteIn(tree, id);
      if (tree === undefined || now === null || openedNow.current !== null) {
        handBack(text);
        return;
      }
      const theirs = !sameValue(edit.was?.(tree), edit.of(tree));
      if (theirs) {
        setActionError(says(now.text));
      }
      setCarried(null);
      setOpened({
        id,
        text: now.text,
        refused: text,
        seen: theirs
          ? { drawn: now, version: tree.doc_version, own: [] }
          : { ...seen, own: [...seen.own, own] },
      });
    });
  };
  const changed = useMemo(() => {
    const now = new Map<string, NoteChange>();
    for (const { id, version, patch } of made) {
      if (version <= shownVersion) continue;
      const { text, position } = patch;
      now.set(id, {
        ...now.get(id),
        ...(text === undefined ? {} : { text }),
        ...(position === undefined
          ? {}
          : { at: { x: position.x_mm, y: position.y_mm } }),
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

  // Each holds the note as it was when the gesture began: a change by another
  // window that is drawn in the middle of it is not one the user agreed to.
  const [opened, setOpened] = useState<{
    id: string;
    /** What the note said. */
    text: string;
    /** The user's text for it, given back when it was not saved. */
    refused: string | null;
    seen: SeenNote;
  } | null>(null);
  const openedNow = useRef(opened);
  useLayoutEffect(() => {
    openedNow.current = opened;
  }, [opened]);
  const [carried, setCarried] = useState<{
    id: string;
    at: SheetPlace | null;
    seen: SeenNote;
  } | null>(null);
  const pressed = useRef<{ id: string; seen: SeenNote } | null>(null);
  // One that was deleted meanwhile is let go of.
  const alive = (id: string | undefined) =>
    id !== undefined && ids.includes(id);
  const moving = alive(carried?.id) ? carried : null;
  const editing = alive(opened?.id) ? opened : null;
  useEffect(() => {
    if (opened === null || opened.refused === null || editing !== null) return;
    handBack(opened.refused);
    setOpened(null);
  }, [opened, editing, handBack]);

  const cancelMove = useCallback(() => setCarried(null), []);
  const move = (id: string, at: SheetPlace, seen: SeenNote) =>
    change(
      id,
      { position: { x_mm: at.x, y_mm: at.y } },
      seen,
      "The note could not be moved.",
    );
  const handleDeleteNote = (id: string) => {
    if (noteBusy) return;
    setNoteBusy(true);
    void write(
      ({ version }) => deleteAnnotation(drawingId, id, version),
      "The note could not be deleted.",
      noteEdit(drawingId, id, null, seenNow(id)),
    ).then(() => setNoteBusy(false));
  };

  return {
    /** What the sheet needs to edit and move its notes. */
    onSheet: {
      ids,
      changed,
      moving,
      onEdit: (id: string) => {
        setCarried(null);
        const seen = seenNow(id);
        const text = changed.get(id)?.text ?? seen.drawn?.text ?? "";
        setOpened({ id, text: oneLine(text), refused: null, seen });
      },
      onPress: (id: string) => {
        pressed.current = { id, seen: seenNow(id) };
      },
      onMove: (id: string, at: SheetPlace) => {
        const press = pressed.current;
        move(id, at, press?.id === id ? press.seen : seenNow(id));
      },
      onCarry: (id: string, at: SheetPlace | null) => {
        const seen = seenNow(id);
        setCarried((held) => ({
          id,
          at,
          seen: held?.id === id ? held.seen : seen,
        }));
      },
      onPutDown: () => {
        if (moving?.at != null) move(moving.id, moving.at, moving.seen);
        setCarried(null);
      },
      onCancelMove: cancelMove,
    },
    /** The note whose text is open, and that text. */
    editing,
    closeEditor: useCallback(() => setOpened(null), []),
    handleEditNote: (note: { id: string; seen: SeenNote }, text: string) =>
      change(note.id, { text }, note.seen, "The note could not be changed."),
    unsavedNotes: unsaved,
    dismissUnsavedNotes: useCallback(() => setUnsaved([]), []),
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
