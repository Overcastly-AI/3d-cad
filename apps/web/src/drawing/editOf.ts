/**
 * What each edit of a drawing replaces, so a write can tell another window's
 * change to that from one to anything else (`lib/saveEdit.ts`).
 */
import type { AnnotationResponse, DrawingTreeResponse } from "../api/drawings";
import { onlyOwnSince } from "../api/ownWrites";
import { type EditOf, sameValue } from "../lib/saveEdit";
import { holdsSent } from "../lib/saveOver";
import type { SheetEdit } from "./release";

type Edit = EditOf<DrawingTreeResponse>;

const dimensionsOf = (tree: DrawingTreeResponse) =>
  tree.sheets.flatMap((entry) => entry.dimensions ?? []);
const viewsOf = (tree: DrawingTreeResponse) =>
  tree.sheets.flatMap((entry) => entry.views ?? []);

export const dimensionIn = (tree: DrawingTreeResponse, id: string) =>
  dimensionsOf(tree).find((row) => row.id === id)?.dimension ?? null;

function removal(
  what: string,
  of: (tree: DrawingTreeResponse) => unknown,
): Edit {
  return { what, of, done: (tree) => of(tree) == null };
}

export const dimensionRemoval = (id: string): Edit =>
  removal("This dimension", (tree) => dimensionIn(tree, id));

/** An edit made on *seen*, which another window's change may have followed into
 * this window before the edit's turn came. */
export const madeOn = (
  edit: Edit,
  drawingId: string,
  seen: DrawingTreeResponse,
): Edit => ({
  ...edit,
  was: (now) =>
    edit.of(
      onlyOwnSince(drawingId, seen.doc_version, now.doc_version) ? now : seen,
    ),
});

/** What a note says and where it stands. */
type Note = Pick<AnnotationResponse["annotation"], "text" | "position">;
export type NotePatch = Partial<Note>;

/** A change to a note made here; the version it made, Infinity while it is
 * being saved, and 0 once it was given up. */
export interface OwnNoteChange {
  id: string;
  patch: NotePatch;
  version: number;
  /** The version it was last sent for without an answer: it may be stored. */
  unansweredAt?: number;
}

/** A note as the user was shown it. */
export interface SeenNote {
  /** As the sheet on screen, drawn from `version`, has it. */
  drawn: Note | null;
  version: number;
  /** The changes made here that this sheet was drawn without. */
  own: readonly OwnNoteChange[];
}

export function noteIn(tree: DrawingTreeResponse, id: string): Note | null {
  const note = tree.sheets
    .flatMap((entry) => entry.annotations ?? [])
    .find((row) => row.id === id)?.annotation;
  return note === undefined
    ? null
    : { text: note.text, position: note.position };
}

/** *note* once *change* was made here. One that was never answered counts where
 * the drawing says it is stored. */
function after(note: Note, change: OwnNoteChange, now: Note): Note {
  if (change.version !== 0) return { ...note, ...change.patch };
  if (change.unansweredAt === undefined) return note;
  const { text, position } = change.patch;
  return {
    text: text === now.text ? text : note.text,
    position: sameValue(position, now.position) ? now.position : note.position,
  };
}

/** Change a note, or delete it (null), as the user was shown it. */
export function noteEdit(
  drawingId: string,
  id: string,
  patch: NotePatch | null,
  seen: SeenNote,
): Edit {
  /** The parts this edit replaces; all of a note that is deleted. */
  const parts = (note: Note | null) =>
    note && [
      patch === null || patch.text !== undefined ? note.text : null,
      patch === null || patch.position !== undefined ? note.position : null,
    ];
  const of = (tree: DrawingTreeResponse) => parts(noteIn(tree, id));
  return {
    what: "This note",
    of,
    was: (now) => {
      const stored = noteIn(now, id);
      const { drawn, version, own } = seen;
      const ownVersions = own.map((change) => change.version);
      // One that is gone is the server's to refuse.
      return stored === null ||
        onlyOwnSince(drawingId, version, now.doc_version, ownVersions)
        ? parts(stored)
        : parts(
            own
              .filter((change) => change.id === id)
              .reduce<Note | null>(
                (note, change) => note && after(note, change, stored),
                drawn,
              ),
          );
    },
    done: (tree) => {
      const now = noteIn(tree, id);
      return patch === null
        ? now === null
        : now !== null && holdsSent(patch, now, now);
    },
  };
}

/** A view goes with the dimensions on it. */
export const viewRemoval = (id: string): Edit =>
  removal("This view", (tree) => {
    const view = viewsOf(tree).find((row) => row.id === id);
    return view === undefined
      ? null
      : [
          view,
          dimensionsOf(tree)
            .filter((row) => row.view_id === id)
            .map((row) => row.dimension),
        ];
  });

/** The fields of a sheet and its views that *edit* sets, and the places of the
 * dimension texts it brings along. */
export function sheetEditOf(sheetId: string, edit: SheetEdit): Edit {
  const { views = [], dimension_texts: texts = [], ...fields } = edit;
  const set = (tree: DrawingTreeResponse) => {
    const sheet = tree.sheets.find((entry) => entry.sheet.id === sheetId);
    if (sheet === undefined) return null;
    const stored: Record<string, unknown> = { ...sheet.sheet };
    return {
      fields: Object.fromEntries(
        Object.keys(fields).map((key) => [key, stored[key] ?? null]),
      ),
      views: (views ?? []).map((change) => {
        const view = viewsOf(tree).find((row) => row.id === change.view_id);
        const now: Record<string, unknown> = { ...view };
        return view === undefined
          ? null
          : Object.fromEntries(
              Object.keys(change).map((key) => [
                key,
                key === "view_id" ? view.id : (now[key] ?? null),
              ]),
            );
      }),
    };
  };
  return {
    what: (views ?? []).length > 0 ? "This view" : "The sheet",
    of: (tree) => [
      set(tree),
      (texts ?? []).map(
        (row) => dimensionIn(tree, row.dimension_id)?.placement,
      ),
    ],
    done: (tree) => {
      const now = set(tree);
      return (
        now !== null &&
        holdsSent(fields, now.fields, now.fields) &&
        (views ?? []).every((change, i) =>
          holdsSent(change, now.views[i], now.views[i]),
        )
      );
    },
  };
}
