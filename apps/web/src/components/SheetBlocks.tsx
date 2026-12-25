/**
 * The full title block and the revision table on the sheet: the lines, circles and
 * texts the server laid out, drawn as they are, so the screen and the exported SVG,
 * PDF and DXF cannot differ. {@link SheetCells} lays a click target over each cell
 * the user can edit.
 */
import { drawing, font } from "@loft/design";

import type { ComposedSheet } from "../api/drawings";
import { cellTarget, type SheetBlock } from "../drawing/release";

export function SheetBlocks({ blocks }: { blocks: readonly SheetBlock[] }) {
  return (
    <>
      {blocks.map((block) => (
        <g
          key={block.kind}
          data-testid={
            block.kind === "title_block"
              ? "drawing-title-block"
              : "drawing-revision-table"
          }
        >
          {block.lines.map((l, i) => (
            <line
              key={i}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={drawing.ink}
              strokeWidth={
                l.role === "frame"
                  ? drawing.borderWeightMm
                  : drawing.hiddenWeightMm
              }
              strokeLinecap="square"
            />
          ))}
          {(block.circles ?? []).map((c, i) => (
            <circle
              key={i}
              cx={c.cx}
              cy={c.cy}
              r={c.r}
              fill="none"
              stroke={drawing.ink}
              strokeWidth={drawing.hiddenWeightMm}
            />
          ))}
          {block.texts.map((t, i) => (
            <text
              key={i}
              x={t.x}
              y={t.y}
              fill={t.role === "caption" ? drawing.label : drawing.ink}
              fontFamily={font.data}
              fontSize={t.size_mm}
            >
              {t.text}
            </text>
          ))}
        </g>
      ))}
    </>
  );
}

/** The general tolerance is chosen in the Release panel, not typed in its cell. */
export const TOLERANCE_CELL = "general_tolerance";
/** Cells that take one of a list, and what each says it does. */
export const CHOICE_CELLS: Record<string, string> = {
  [TOLERANCE_CELL]: "Set the general tolerance",
  size: "Change the sheet size",
  scale: "Change the sheet scale",
};
/** What the right-click menu calls each of them. */
export const CHOICE_CELL_NAME: Record<string, string> = {
  [TOLERANCE_CELL]: "General tolerance",
  size: "Sheet size",
  scale: "Sheet scale",
};
/** Clicking the short title block turns it into the full one. */
export const SHORT_BLOCK_CELL = "short_title_block";

function Cell({
  cellKey,
  label,
  box,
  onEdit,
}: {
  cellKey: string;
  label: string;
  box: { x: number; y: number; width: number; height: number };
  onEdit: (key: string) => void;
}) {
  return (
    <rect
      data-testid="sheet-cell"
      data-cell={cellKey}
      // Screen only: the export drops everything that carries this attribute.
      data-placement-chrome="cell"
      role="button"
      tabIndex={0}
      aria-label={label}
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      className="cursor-text fill-transparent outline-none hover:fill-[var(--cell)] focus-visible:fill-[var(--cell)]"
      style={{ ["--cell" as string]: `${drawing.pickSelected}1f` }}
      onClick={() => onEdit(cellKey)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onEdit(cellKey);
        }
      }}
    >
      <title>{label}</title>
    </rect>
  );
}

export function SheetCells({
  composed,
  onEdit,
}: {
  composed: ComposedSheet;
  onEdit: (key: string) => void;
}) {
  const blocks = composed.blocks ?? [];
  const full = blocks.some((b) => b.kind === "title_block");
  return (
    <>
      {full ? null : (
        <Cell
          cellKey={SHORT_BLOCK_CELL}
          label="Edit the title block"
          box={composed.title_block}
          onEdit={onEdit}
        />
      )}
      {blocks.flatMap((block) =>
        block.cells.map((cell) => {
          const target = cellTarget(cell.key);
          const label =
            target === null
              ? CHOICE_CELLS[cell.key]
              : `Edit ${target.label.toLowerCase()}`;
          if (label === undefined) return null;
          return (
            <Cell
              key={cell.key}
              cellKey={cell.key}
              label={label}
              box={cell}
              onEdit={onEdit}
            />
          );
        }),
      )}
    </>
  );
}
