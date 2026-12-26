/**
 * What each edit of a drawing replaces, so a write can tell another window's
 * change to that from one to anything else (`lib/saveEdit.ts`).
 */
import type { DrawingTreeResponse } from "../api/drawings";
import type { EditOf } from "../lib/saveEdit";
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

export const noteRemoval = (id: string): Edit =>
  removal(
    "This note",
    (tree) =>
      tree.sheets
        .flatMap((entry) => entry.annotations ?? [])
        .find((row) => row.id === id)?.annotation,
  );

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
