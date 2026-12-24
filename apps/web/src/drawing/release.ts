/**
 * What makes a sheet releasable, without React: the sheet edits the title block,
 * the revision table and the general tolerance send. Every one is a plain
 * `SheetUpdate`, so sending the previous values back undoes it.
 */
import type { components } from "@loft/ts-client/gateway";

import type { SheetResponse, SheetUpdate } from "../api/drawings";
import { parseDeviation, type DrawingUnit } from "./tolerance";

type Schemas = components["schemas"];
export type Revision = Schemas["Revision"];
export type TitleBlock = Schemas["TitleBlock"];
export type SheetBlock = Schemas["ComposedSheetBlock"];
export type BlockCell = Schemas["ComposedBlockCell"];
export type GeneralTolerance = NonNullable<SheetResponse["general_tolerance"]>;
/** A sheet edit before its version is stamped on. */
export type SheetEdit = Omit<SheetUpdate, "expected_version">;

type TitleBlockKey = Exclude<keyof TitleBlock, "format">;

/** The title block's own cells, with the longest text each takes. */
const TITLE_BLOCK_LABEL: Record<TitleBlockKey, string> = {
  title: "Title",
  author: "Drawn by",
  date: "Drawn date",
  notes: "Notes",
  part_number: "Part number",
  description: "Description",
  company: "Company",
  material: "Material",
  mass: "Mass",
  finish: "Finish",
  revision: "Revision",
  checked_by: "Checked by",
  checked_date: "Checked date",
  approved_by: "Approved by",
  approved_date: "Approved date",
};

const REVISION_FIELDS = {
  revision: { label: "Revision", max: 10 },
  description: { label: "Revision description", max: 200 },
  date: { label: "Revision date", max: 20 },
  by: { label: "Revision by", max: 40 },
} as const;

type RevisionKey = keyof typeof REVISION_FIELDS;

type CellTarget =
  | { kind: "title"; key: TitleBlockKey; label: string; max: number }
  | {
      kind: "revision";
      row: number;
      key: RevisionKey;
      label: string;
      max: number;
    };

/** What a cell edits when it is clicked; null for one the sheet derives. */
export function cellTarget(key: string): CellTarget | null {
  const [head, row, field] = key.split(":");
  if (head === "revision" && row !== undefined && field !== undefined) {
    const spec = REVISION_FIELDS[field as RevisionKey];
    return {
      kind: "revision",
      row: Number(row),
      key: field as RevisionKey,
      ...spec,
    };
  }
  const label = TITLE_BLOCK_LABEL[key as TitleBlockKey] as string | undefined;
  if (label === undefined) return null;
  return { kind: "title", key: key as TitleBlockKey, label, max: 120 };
}

/** Where the row that was `index` of `seen` is in `rows` now, or -1 when it is
 * gone. Rows have no id: once one was added or removed, the letter finds it. */
function revisionIndex(
  rows: readonly Revision[],
  seen: readonly Revision[],
  index: number,
): number {
  if (rows.length === seen.length) return index;
  const letter = seen[index]?.revision;
  const found = rows.flatMap((row, i) => (row.revision === letter ? [i] : []));
  return found.length === 1 ? found[0]! : -1;
}

/**
 * The edit that puts `text` in a cell; null when it changes nothing. `seen` is the
 * revision table the cell was opened on, which `sheet` may have moved on from.
 */
export function cellEdit(
  sheet: SheetResponse,
  key: string,
  text: string,
  seen: readonly Revision[] = sheet.revisions ?? [],
): SheetEdit | null {
  const target = cellTarget(key);
  if (target === null) return null;
  const value = text.trim();
  if (target.kind === "title") {
    const stored = sheet.title_block?.[target.key] ?? "";
    if (value === stored) return null;
    return {
      title_block: {
        ...emptyTitleBlock(sheet),
        [target.key]: value === "" ? null : value,
      },
    };
  }
  const rows = sheet.revisions ?? [];
  const at = revisionIndex(rows, seen, target.row);
  const row = rows[at];
  if (row === undefined) {
    if (rows.length === seen.length) return null;
    throw new Error("That revision is no longer in the table.");
  }
  if ((row[target.key] ?? "") === value) return null;
  return {
    revisions: rows.map((r, i) =>
      i === at ? { ...r, [target.key]: value } : r,
    ),
  };
}

/** The sheet's title block, turned to the full form that every cell needs. */
export function emptyTitleBlock(sheet: SheetResponse): TitleBlock {
  return {
    ...(sheet.title_block ?? {
      title: null,
      author: null,
      date: null,
      notes: null,
    }),
    format: "full",
  };
}

/**
 * The next revision letter: A, B, ... Z, AA, without I, O, Q, S, X and Z, which
 * read as digits or as marks (ASME Y14.35). A sheet numbered 01, 02 goes on in
 * numbers.
 */
export function nextRevision(rows: readonly Revision[]): string {
  const last = rows[rows.length - 1]?.revision ?? "";
  if (/^\d+$/.test(last)) {
    return String(Number(last) + 1).padStart(last.length, "0");
  }
  const letters = "ABCDEFGHJKLMNPRTUVWY";
  if (!/^[A-Z]+$/.test(last)) return last === "" ? "A" : "";
  const digits = [...last].map((c) => letters.indexOf(c));
  if (digits.includes(-1)) return "";
  let i = digits.length - 1;
  while (i >= 0 && digits[i] === letters.length - 1) {
    digits[i] = 0;
    i -= 1;
  }
  if (i < 0) digits.unshift(0);
  else digits[i] = digits[i]! + 1;
  return digits.map((d) => letters[d]).join("");
}

// --- the general tolerance form ------------------------------------------------

/** Rows the decimal-place form offers: .X to .XXXX. */
export const PLACE_ROWS = [1, 2, 3, 4] as const;

export interface GeneralDraft {
  type: GeneralTolerance["type"] | "none";
  linear: string;
  geometric: string;
  unit: DrawingUnit;
  /** The ± per number of places, keyed "0".."4"; empty = not stated. */
  places: Record<string, string>;
  angle: string;
  text: string;
}

export function generalDraft(
  tolerance: GeneralTolerance | null | undefined,
  sheetUnit: DrawingUnit,
): GeneralDraft {
  const draft: GeneralDraft = {
    type: tolerance?.type ?? "none",
    linear: "",
    geometric: "",
    unit: sheetUnit,
    places: {},
    angle: "",
    text: "",
  };
  if (tolerance?.type === "iso2768") {
    draft.linear = tolerance.linear;
    draft.geometric = tolerance.geometric ?? "";
  } else if (tolerance?.type === "decimal_places") {
    draft.unit = tolerance.unit ?? "in";
    for (const row of tolerance.rows) {
      draft.places[String(row.places)] = String(row.plus_minus);
    }
    draft.angle =
      tolerance.angle_deg === null || tolerance.angle_deg === undefined
        ? ""
        : String(tolerance.angle_deg);
  } else if (tolerance?.type === "text") {
    draft.text = tolerance.text;
  }
  return draft;
}

/** The general tolerance the form states, or what is missing from it. */
export function generalFromDraft(
  draft: GeneralDraft,
): { tolerance: GeneralTolerance | null } | { message: string } {
  if (draft.type === "none") return { tolerance: null };
  if (draft.type === "iso2768") {
    if (!["f", "m", "c", "v"].includes(draft.linear)) {
      return { message: "Choose a linear class." };
    }
    return {
      tolerance: {
        type: "iso2768",
        linear: draft.linear as "f" | "m" | "c" | "v",
        geometric:
          draft.geometric === "" ? null : (draft.geometric as "H" | "K" | "L"),
      },
    };
  }
  if (draft.type === "text") {
    const text = draft.text.trim();
    return text === ""
      ? { message: "Type the tolerance." }
      : { tolerance: { type: "text", text } };
  }
  const rows: { places: number; plus_minus: number }[] = [];
  for (const [places, text] of Object.entries(draft.places)) {
    if (text.trim() === "") continue;
    const value = parseDeviation(text);
    if (value === null || value <= 0) {
      return { message: `"${text}" is not a value above 0.` };
    }
    rows.push({ places: Number(places), plus_minus: value });
  }
  if (rows.length === 0) return { message: "Type at least one value." };
  const angle = draft.angle.trim() === "" ? null : parseDeviation(draft.angle);
  if (draft.angle.trim() !== "" && (angle === null || angle <= 0)) {
    return { message: `"${draft.angle}" is not an angle above 0.` };
  }
  return {
    tolerance: {
      type: "decimal_places",
      unit: draft.unit,
      rows,
      angle_deg: angle,
    },
  };
}
