/**
 * Following a cell from the sheet it was clicked on to the sheet as it is now.
 *
 * A title block cell is named by its field. A revision cell is named by its row
 * number, and rows have no id, so a row is known by what it says: the text on the
 * sheet it was clicked on, or that text with the edits made here since. Two rows
 * that say the same cannot be told apart, and the answer is then "not found".
 */
import { cellTarget, type Revision } from "./release";

/** Text put in a cell of a {@link RevisionTable}. */
export interface CellSave {
  text: string;
  /** The version that prints it: Infinity while it is sent, 0 if it was refused. */
  version: number;
}

/** A revision table as one sheet drew it, and what was typed in it since. */
export interface RevisionTable {
  sheetId: string;
  rows: readonly Revision[];
  saves: { key: string; save: CellSave }[];
}

const says = (row: Revision) =>
  JSON.stringify([
    row.revision,
    row.description ?? "",
    row.date ?? "",
    row.by ?? "",
  ]);

const landed = (save: CellSave) =>
  save.version > 0 && Number.isFinite(save.version);

/** All that a row has said, oldest first. */
function history(table: RevisionTable, index: number): string[] {
  let row = table.rows[index];
  if (row === undefined) return [];
  const said = [says(row)];
  for (const { key, save } of table.saves) {
    const target = cellTarget(key);
    if (target?.kind !== "revision" || target.row !== index || !landed(save)) {
      continue;
    }
    row = { ...row, [target.key]: save.text };
    said.push(says(row));
  }
  return said;
}

/** The key of the same cell in `now`, or null when its row is gone or in doubt. */
export function followCell(
  key: string,
  table: RevisionTable,
  now: readonly Revision[],
): string | null {
  const target = cellTarget(key);
  if (target?.kind !== "revision") return key;
  const said = table.rows.map((_, i) => history(table, i));
  const own = said[target.row];
  if (own === undefined) return null;
  const rows = now.map(says);
  if (
    rows.length === said.length &&
    rows.every((row, i) => said[i]!.includes(row))
  ) {
    return key;
  }
  const found = rows.flatMap((row, i) => (own.includes(row) ? [i] : []));
  const at = found[0];
  if (at === undefined || found.length > 1) return null;
  const doubt = said.some(
    (other, i) => i !== target.row && other.includes(rows[at]!),
  );
  return doubt ? null : `revision:${at}:${target.key}`;
}
