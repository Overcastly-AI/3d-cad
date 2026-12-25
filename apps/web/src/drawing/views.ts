/**
 * Composed view to persisted view ROW correlation, kept out of React so it runs
 * (and is tested) without a DOM.
 *
 * A front, top or other standard view is the only one of its projection on the
 * sheet (`uq_views_sheet_projection`, documents), so its projection names it. A
 * sheet holds any number of sections, and each of those carries its row's id as
 * `view_id` on the wire. {@link viewKey} is the one place that says so; every map
 * the page keeps over a sheet's views is keyed by it.
 */
import type { ComposedSheet, ViewProjection } from "../api/drawings";

/** The minimum a persisted view row must expose to be correlated. */
export interface ProjectedRow {
  id: string;
  projection: ViewProjection;
}

/** What tells one view of a sheet from another. */
export function viewKey(
  projection: ViewProjection,
  viewId?: string | null,
): string {
  return projection === "section" && viewId ? viewId : projection;
}

/** The key of a persisted view row. */
export function rowKey(row: ProjectedRow): string {
  return viewKey(row.projection, row.id);
}

/**
 * Index persisted view rows by {@link viewKey}, keeping the first of a repeated
 * one (a legacy row from before the constraint: the composer anchors the first).
 */
export function viewRowsByKey<T extends ProjectedRow>(
  views: readonly T[],
): Map<string, T> {
  const byKey = new Map<string, T>();
  for (const view of views) {
    const key = rowKey(view);
    if (!byKey.has(key)) byKey.set(key, view);
  }
  return byKey;
}

/** The sheet without the ink of these dimensions; the same sheet for none. */
export function withoutDimensions(
  sheet: ComposedSheet,
  ids: readonly string[],
): ComposedSheet {
  if (ids.length === 0) return sheet;
  return {
    ...sheet,
    views: (sheet.views ?? []).map((view) => ({
      ...view,
      dimensions: (view.dimensions ?? []).filter(
        (dim) => !dim.dimension_id || !ids.includes(dim.dimension_id),
      ),
    })),
  };
}
