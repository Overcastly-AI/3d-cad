/**
 * What each command adds to a drawing, so that one whose reply was lost is found
 * there and not added twice (`addNew` in `lib/saveEdit.ts`).
 */
import type {
  AnnotationCreate,
  DimensionParams,
  DrawingTreeResponse,
  SheetResponse,
  ViewResponse,
} from "../api/drawings";
import type { NewOf } from "../lib/saveEdit";
import { holdsSent, type Row } from "../lib/saveOver";

type New<T> = NewOf<DrawingTreeResponse, T>;

export const sheetRows = (tree: DrawingTreeResponse): Row<SheetResponse>[] =>
  tree.sheets.map(({ sheet }) => ({ id: sheet.id, object: sheet }));

/** The views of one sheet. */
export const viewRows =
  (sheetId: string) =>
  (tree: DrawingTreeResponse): Row<ViewResponse>[] =>
    tree.sheets
      .filter(({ sheet }) => sheet.id === sheetId)
      .flatMap((entry) => entry.views ?? [])
      .map((view) => ({ id: view.id, object: view }));

/** A sheet is known by its name, which no other sheet of the drawing has. */
export const newSheet = (name: string): New<SheetResponse> => ({
  rows: sheetRows,
  body: ["sheet", name],
  is: (sheet) => sheet.name === name,
});

export const newView = (
  sheetId: string,
  projection: ViewResponse["projection"],
  sourceId: string,
): New<ViewResponse> => ({
  rows: viewRows(sheetId),
  body: ["view", sheetId, projection, sourceId],
  is: (view) =>
    view.projection === projection && view.ref_document_id === sourceId,
});

export const newSectionLine = (
  sheetId: string,
  line: NonNullable<ViewResponse["section_params"]>["cut_line"],
): New<ViewResponse> => ({
  rows: viewRows(sheetId),
  body: ["section", sheetId, line],
  is: (view) =>
    view.projection === "section" &&
    holdsSent(line, view.section_params?.cut_line),
});

export const newDimension = (
  viewId: string,
  dimension: DimensionParams,
): New<DimensionParams> => ({
  rows: (tree) =>
    tree.sheets
      .flatMap((entry) => entry.dimensions ?? [])
      .filter((row) => row.view_id === viewId)
      .map((row) => ({ id: row.id, object: row.dimension })),
  body: ["dimension", viewId, dimension],
  is: (row) => holdsSent(dimension, row, row),
});

type Annotation = AnnotationCreate["annotation"];

export const newAnnotation = (
  sheetId: string,
  annotation: Annotation,
): New<Annotation> => ({
  rows: (tree) =>
    tree.sheets
      .filter(({ sheet }) => sheet.id === sheetId)
      .flatMap((entry) => entry.annotations ?? [])
      .map((row) => ({ id: row.id, object: row.annotation })),
  body: ["annotation", sheetId, annotation],
  is: (row) => holdsSent(annotation, row, row),
});
