"""The full title block and the revision table (a releasable sheet).

Both are laid out here, once, as rules and lines of text in sheet mm; the SVG, PDF
and DXF serializers and the sheet on screen draw them as they are. Text wraps inside
its cell and the row grows, so a long description makes a taller block and never runs
into the next cell. The block prints what the user entered, and what can be read off
the part (material, mass, scale, size, sheet); an unset field prints empty.
"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal
from itertools import pairwise
from typing import Literal, NamedTuple

from loft_wire.drawing_release import (
    ComposedBlockCell,
    ComposedBlockCircle,
    ComposedBlockLine,
    ComposedBlockText,
    ComposedSheetBlock,
    Revision,
)
from loft_wire.drawing_tolerance import (
    DecimalPlaceTolerance,
    GeneralTolerance,
    Iso2768Tolerance,
)
from loft_wire.drawings import SheetLayout, TitleBlock

from geometry.drawings.layout import SHEET_MARGIN_MM, Vec2

_CAPTION_MM = 1.9
_VALUE_MM = 2.6
_TITLE_MM = 3.4
#: Advance per character in text heights: the widest of the faces the sheet is drawn
#: in (Courier 0.60, the screen's 0.60, a DXF reader's TXT font), so a line that fits
#: here fits in all of them.
_ADVANCE = 0.62
_LEADING = 1.35
_PAD = 1.2

_GRAMS_PER_LB = Decimal("453.59237")

#: Column widths of the full title block (mm).
_COLUMNS = (54.0, 58.0, 68.0)
#: Column widths of the revision table (mm).
_REV_COLUMNS = (14.0, 62.0, 24.0, 24.0)


def wrap(text: str, width: float, size: float) -> list[str]:
    """Break text into lines that fit ``width``, inside a word when it must."""
    limit = max(1, int((width + 1e-9) / (size * _ADVANCE)))
    lines: list[str] = []
    line = ""
    for word in text.split():
        while len(word) > limit:
            room = limit - len(line) - 1 if line else limit
            if room >= 3 or not line:
                line = f"{line} {word[:room]}".strip()
                word = word[room:]
            lines.append(line)
            line = ""
        if not word:
            continue
        if line and len(line) + 1 + len(word) > limit:
            lines.append(line)
            line = word
        else:
            line = f"{line} {word}".strip()
    if line:
        lines.append(line)
    return lines


class _Cell(NamedTuple):
    """One field of the title block before it is placed."""

    key: str
    caption: str
    value: str
    #: The lines to print when they are not simply the wrapped value.
    lines: tuple[str, ...] | None = None
    size: float = _VALUE_MM
    derived: bool = False
    #: Share of the row's width.
    share: float = 1.0
    min_height: float = 0.0

    def text(self, width: float) -> list[str]:
        source = self.lines if self.lines is not None else (self.value,)
        return [ln for part in source for ln in wrap(part, width - 2 * _PAD, self.size)]

    def height(self, width: float) -> float:
        rows = max(1, len(self.text(width)))
        needed = _PAD + _CAPTION_MM + 0.9 + rows * self.size * _LEADING + 0.5
        return max(needed, self.min_height)


class _Draft:
    """A block being drawn: rules, texts and cells in sheet mm."""

    def __init__(self) -> None:
        self.lines: list[ComposedBlockLine] = []
        self.texts: list[ComposedBlockText] = []
        self.circles: list[ComposedBlockCircle] = []
        self.cells: list[ComposedBlockCell] = []

    def rule(self, x1: float, y1: float, x2: float, y2: float) -> None:
        self.lines.append(ComposedBlockLine(x1=x1, y1=y1, x2=x2, y2=y2, role="rule"))

    def frame(self, x: float, y: float, w: float, h: float) -> None:
        corners = [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]
        for (x1, y1), (x2, y2) in pairwise(corners):
            self.lines.append(
                ComposedBlockLine(x1=x1, y1=y1, x2=x2, y2=y2, role="frame")
            )

    def write(
        self,
        x: float,
        y: float,
        text: str,
        size: float,
        role: Literal["caption", "value"],
    ) -> None:
        self.texts.append(
            ComposedBlockText(x=x, y=y, size_mm=size, role=role, text=text)
        )

    def cell(self, cell: _Cell, x: float, y: float, w: float, h: float) -> None:
        self.write(
            x + _PAD, y + _PAD + _CAPTION_MM * 0.8, cell.caption, _CAPTION_MM, "caption"
        )
        top = y + _PAD + _CAPTION_MM + 0.9
        for i, line in enumerate(cell.text(w)):
            baseline = top + i * cell.size * _LEADING + cell.size * 0.8
            self.write(x + _PAD, baseline, line, cell.size, "value")
        self.cells.append(
            ComposedBlockCell(
                key=cell.key,
                x=x,
                y=y,
                width=w,
                height=h,
                value=cell.value,
                derived=cell.derived,
            )
        )

    def block(
        self,
        kind: Literal["title_block", "revision_table"],
        x: float,
        y: float,
        w: float,
        h: float,
    ) -> ComposedSheetBlock:
        return ComposedSheetBlock(
            kind=kind,
            x=x,
            y=y,
            width=w,
            height=h,
            lines=self.lines,
            circles=self.circles,
            texts=self.texts,
            cells=self.cells,
        )


# --- the words -------------------------------------------------------------------


def _plain(value: float, *, inch: bool) -> str:
    """A tolerance as typed: every digit, no zero before an inch's point."""
    text = f"{Decimal(repr(value)):f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text.removeprefix("0") if inch and text.startswith("0.") else text


def general_tolerance_lines(tol: GeneralTolerance | None, unit: str) -> tuple[str, ...]:
    """What the TOLERANCES cell says; nothing the user did not state."""
    if tol is None:
        return ()
    if isinstance(tol, Iso2768Tolerance):
        return (f"ISO 2768-{tol.linear}{tol.geometric or ''}",)
    if isinstance(tol, DecimalPlaceTolerance):
        inch = tol.unit == "in"
        own = "" if tol.unit == unit else f" {tol.unit.upper()}"
        rows = [
            f"{'X' if r.places == 0 else ('.' if inch else 'X.') + 'X' * r.places}"
            f" ±{_plain(r.plus_minus, inch=inch)}{own}"
            for r in sorted(tol.rows, key=lambda r: r.places)
        ]
        if tol.angle_deg is not None:
            rows.append(f"ANGLES ±{_plain(tol.angle_deg, inch=False)}°")
        return tuple(rows)
    return (tol.text,)


def mass_text(mass_g: float | None, unit: str) -> str:
    """The measured mass to 3 significant figures: g, kg above 1 kg, lb in inches."""
    if mass_g is None or mass_g <= 0:
        return ""
    grams = Decimal(mass_g)
    if unit == "in":
        value, name = grams / _GRAMS_PER_LB, "lb"
    elif grams >= 1000:
        value, name = grams / 1000, "kg"
    else:
        value, name = grams, "g"
    places = max(0, 2 - value.adjusted())
    text = f"{value.quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP):f}"
    return f"{text} {name}"


def wants_full_block(layout: SheetLayout) -> bool:
    """The full block prints once the sheet carries anything only it can show."""
    tb = layout.title_block
    if layout.general_tolerance is not None or layout.dimension_unit == "in":
        return True
    if tb is None:
        return False
    short = {"title", "author", "date", "notes"}
    return any(getattr(tb, f) for f in TitleBlock.model_fields if f not in short)


# --- the title block -------------------------------------------------------------


def _symbol(draft: _Draft, x: float, y: float, *, third_angle: bool) -> None:
    """The projection symbol (ISO 5456-2) in a 20 x 7 mm box: a cone's side view, and
    its end view on the left (third angle) or on the right (first angle)."""
    mid = y + 3.5
    cone_x, end_x = (x + 9.0, x + 3.5) if third_angle else (x, x + 13.0)
    small, large, length = 1.4, 2.8, 7.0
    a, b = cone_x, cone_x + length
    draft.rule(a, mid - small, a, mid + small)
    draft.rule(b, mid - large, b, mid + large)
    draft.rule(a, mid - small, b, mid - large)
    draft.rule(a, mid + small, b, mid + large)
    for r in (small, large):
        draft.circles.append(ComposedBlockCircle(cx=end_x, cy=mid, r=r))


def _columns(
    layout: SheetLayout,
    scale_label: str,
    material: str | None,
    mass_g: float | None,
    printed_in: str | None,
) -> list[list[list[_Cell]]]:
    """The block's cells: per column, its rows, each a list of cells side by side."""
    tb = layout.title_block or TitleBlock()
    unit = "mm" if printed_in == "MILLIMETRES" else "in"
    # Where the lengths have no one unit, neither does a bare tolerance.
    general = general_tolerance_lines(
        layout.general_tolerance, unit if printed_in is not None else ""
    )
    stated = () if printed_in is None else (f"DIMENSIONS ARE IN {printed_in}",)
    if general:
        stated += ("UNLESS OTHERWISE SPECIFIED, TOLERANCES:", *general)
    rev = layout.revisions[-1].revision if layout.revisions else ""

    def signed(key: str, date: str, caption: str, who: str | None, when: str | None):
        return [
            _Cell(key, caption, who or "", share=0.62),
            _Cell(date, "DATE", when or "", share=0.38),
        ]

    left = [
        [_Cell("general_tolerance", "TOLERANCES", " / ".join(general), stated, 2.3)],
    ]
    if tb.notes:
        left.append([_Cell("notes", "NOTES", tb.notes, size=2.3)])
    angle = "THIRD ANGLE" if layout.projection == "third_angle" else "FIRST ANGLE"
    left.append(
        [_Cell("projection", "PROJECTION", angle, lines=(), min_height=12.0)],
    )
    return [
        left,
        [
            signed("author", "date", "DRAWN", tb.author, tb.date),
            signed(
                "checked_by", "checked_date", "CHECKED", tb.checked_by, tb.checked_date
            ),
            signed(
                "approved_by",
                "approved_date",
                "APPROVED",
                tb.approved_by,
                tb.approved_date,
            ),
            [
                _Cell(
                    "material",
                    "MATERIAL",
                    tb.material or material or "",
                    derived=not tb.material,
                )
            ],
            [
                _Cell("finish", "FINISH", tb.finish or "", share=0.56),
                _Cell(
                    "mass",
                    "MASS",
                    tb.mass or mass_text(mass_g, unit),
                    derived=not tb.mass,
                    share=0.44,
                ),
            ],
        ],
        [
            [_Cell("company", "COMPANY", tb.company or "")],
            [_Cell("title", "TITLE", tb.title or layout.title, size=_TITLE_MM)],
            [_Cell("description", "DESCRIPTION", tb.description or "")],
            [
                _Cell("part_number", "PART NO.", tb.part_number or "", share=0.74),
                _Cell(
                    "revision",
                    "REV",
                    tb.revision or rev,
                    derived=not tb.revision,
                    share=0.26,
                ),
            ],
            [
                _Cell("scale", "SCALE", scale_label, derived=True, share=0.32),
                _Cell(
                    "size",
                    "SIZE",
                    layout.size.replace("_", " "),
                    derived=True,
                    share=0.32,
                ),
                _Cell(
                    "sheet",
                    "SHEET",
                    f"{layout.sheet_number} OF {layout.sheet_count}",
                    derived=True,
                    share=0.36,
                ),
            ],
        ],
    ]


#: The row that takes the slack when its column is shorter than the block.
_STRETCH = ("general_tolerance", "material", "description")


def title_block(
    layout: SheetLayout,
    dims: Vec2,
    scale_label: str,
    material: str | None,
    mass_g: float | None,
    printed_in: str | None = "MILLIMETRES",
) -> ComposedSheetBlock:
    """The full title block, bottom right inside the border. ``printed_in`` is the
    unit every length on the sheet reads in; None when they do not share one."""
    columns = _columns(layout, scale_label, material, mass_g, printed_in)
    heights = [
        [max(c.height(width * c.share) for c in row) for row in rows]
        for rows, width in zip(columns, _COLUMNS, strict=True)
    ]
    total = max(sum(h) for h in heights)
    width = sum(_COLUMNS)
    left = dims.x - SHEET_MARGIN_MM - width
    top = dims.y - SHEET_MARGIN_MM - total
    draft = _Draft()
    draft.frame(left, top, width, total)
    x = left
    for rows, row_heights, col_w in zip(columns, heights, _COLUMNS, strict=True):
        slack = total - sum(row_heights)
        y = top
        for row, height in zip(rows, row_heights, strict=True):
            h = height + (slack if row[0].key in _STRETCH else 0.0)
            cx = x
            for i, cell in enumerate(row):
                w = col_w * cell.share
                draft.cell(cell, cx, y, w, h)
                if i:
                    draft.rule(cx, y, cx, y + h)
                if cell.key == "projection":
                    third = layout.projection == "third_angle"
                    _symbol(draft, cx + _PAD + 14.0, y + 3.6, third_angle=third)
                cx += w
            y += h
            if row is not rows[-1]:
                draft.rule(x, y, x + col_w, y)
        x += col_w
        if x < left + width - 1e-6:
            draft.rule(x, top, x, top + total)
    return draft.block("title_block", left, top, width, total)


# --- the revision table ----------------------------------------------------------


def revision_table(rows: Sequence[Revision], dims: Vec2) -> ComposedSheetBlock | None:
    """The revision table, top right inside the border; None without rows."""
    if not rows:
        return None
    width = sum(_REV_COLUMNS)
    left = dims.x - SHEET_MARGIN_MM - width
    top = SHEET_MARGIN_MM
    header = _PAD * 2 + _CAPTION_MM
    offsets = [left + sum(_REV_COLUMNS[:i]) for i in range(len(_REV_COLUMNS))]
    draft = _Draft()
    for x, caption in zip(offsets, ("REV", "DESCRIPTION", "DATE", "BY"), strict=True):
        draft.write(
            x + _PAD, top + _PAD + _CAPTION_MM * 0.8, caption, _CAPTION_MM, "caption"
        )
    y = top + header
    for i, row in enumerate(rows):
        draft.rule(left, y, left + width, y)
        fields = (
            ("revision", row.revision),
            ("description", row.description),
            ("date", row.date),
            ("by", row.by),
        )
        wrapped = [
            wrap(value, w - 2 * _PAD, _VALUE_MM)
            for (_, value), w in zip(fields, _REV_COLUMNS, strict=True)
        ]
        lines = max(1, *(len(w) for w in wrapped))
        height = 2 * _PAD + lines * _VALUE_MM * _LEADING - 0.4
        for (key, value), x, w, text in zip(
            fields, offsets, _REV_COLUMNS, wrapped, strict=True
        ):
            for j, line in enumerate(text):
                baseline = y + _PAD + j * _VALUE_MM * _LEADING + _VALUE_MM * 0.85
                draft.write(x + _PAD, baseline, line, _VALUE_MM, "value")
            draft.cells.append(
                ComposedBlockCell(
                    key=f"revision:{i}:{key}",
                    x=x,
                    y=y,
                    width=w,
                    height=height,
                    value=value,
                )
            )
        y += height
    total = y - top
    for x in offsets[1:]:
        draft.rule(x, top, x, y)
    draft.frame(left, top, width, total)
    return draft.block("revision_table", left, top, width, total)
