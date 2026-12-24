"""Finding room for a new section view and for its cutting-line marks.

Both work on the sheet as it is placed so far, dimensions included, because that is
what they must not cover: :func:`place_section` puts an automatic section in line with
its cutting line, clear of every view, dimension and table, and :func:`mark_ends` runs
the cutting line out until its arrows and letters stand clear of the view.

Everything is sheet SVG millimetres (y down) unless said otherwise. Deterministic:
fixed search orders and steps.
"""

# The drawings modules share their underscore helpers (SPLIT-COMPOSE).
# pyright: reportPrivateUsage=false

from __future__ import annotations

import math
from collections.abc import Iterator, Sequence
from typing import NamedTuple

from loft_wire.drawings import (
    ComposedMeasuredDimension,
    ComposedView,
    SectionLineResult,
    SheetProjectionConvention,
)

from geometry.drawings.alignment import Alignment
from geometry.drawings.dimensioning import _annotation_text_rect
from geometry.drawings.layout import (
    _VIEW_CAPTION_BAND_MM,
    MIN_VIEW_CLEARANCE_MM,
    SHEET_MARGIN_MM,
    VIEW_GUTTER_MM,
    SvgRect,
    Vec2,
)

#: Steps (mm) of the slide along the cut, of the scan over the sheet, and of the
#: cutting line's run-out.
_SLIDE_MM = 2.0
_SCAN_MM = 4.0
_RUN_OUT_MM = 1.0
#: Longest run-out of a cutting line past the outline before its marks stay put.
_RUN_OUT_MAX_MM = 90.0
#: White space kept around a mark, and around a dimension beside a section.
_MARK_CLEAR_MM = 1.0


def grown(r: SvgRect, by: float) -> SvgRect:
    return SvgRect(r.min_x - by, r.min_y - by, r.max_x + by, r.max_y + by)


def overlap(a: SvgRect, b: SvgRect) -> bool:
    return (
        a.min_x < b.max_x
        and b.min_x < a.max_x
        and a.min_y < b.max_y
        and b.min_y < a.max_y
    )


def segment_hits(x1: float, y1: float, x2: float, y2: float, r: SvgRect) -> bool:
    """True when the segment passes through the inside of the rectangle."""
    t0, t1 = 0.0, 1.0
    dx, dy = x2 - x1, y2 - y1
    for p, q in (
        (-dx, x1 - r.min_x),
        (dx, r.max_x - x1),
        (-dy, y1 - r.min_y),
        (dy, r.max_y - y1),
    ):
        if p == 0.0:
            if q <= 0.0:
                return False
            continue
        t = q / p
        if p < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
    return t1 - t0 > 1e-9


class Ink(NamedTuple):
    """What a view adds around its geometry: text boxes, and thin lines."""

    boxes: list[SvgRect]
    lines: list[tuple[float, float, float, float]]

    def hits(self, r: SvgRect) -> bool:
        return any(overlap(r, b) for b in self.boxes) or any(
            segment_hits(*ln, r) for ln in self.lines
        )


def annotation_ink(views: Sequence[ComposedView]) -> Ink:
    """The dimensions and cutting-line marks already placed on ``views``."""
    ink = Ink([], [])
    for view in views:
        for dim in view.dimensions:
            if isinstance(dim, ComposedMeasuredDimension):
                ink.boxes.append(_annotation_text_rect(dim))
                ink.lines.extend((ln.x1, ln.y1, ln.x2, ln.y2) for ln in dim.lines)
        for line in view.section_lines:
            ink.lines.extend(
                (s.x1, s.y1, s.x2, s.y2) for s in [*line.thick, *line.shafts]
            )
            ink.boxes.extend(letter_box(Vec2(p.x, p.y)) for p in line.letters)
    return ink


def letter_box(at: Vec2) -> SvgRect:
    """A section letter's box (5 mm letters)."""
    return SvgRect(at.x - 1.8, at.y - 2.5, at.x + 1.8, at.y + 2.5)


class Paper(NamedTuple):
    """The sheet a mark or a section has to fit on."""

    width: float
    height: float
    #: Title block, revision table and the other tables.
    blocks: Sequence[SvgRect]

    def inside(self, r: SvgRect) -> bool:
        m = SHEET_MARGIN_MM
        return (
            r.min_x >= m
            and r.min_y >= m
            and r.max_x <= self.width - m
            and r.max_y <= self.height - m
        )


def place_section(
    half: Vec2,
    line: SectionLineResult,
    alignment: Alignment,
    parent: SvgRect,
    views: Sequence[SvgRect],
    ink: Ink,
    paper: Paper,
    convention: SheetProjectionConvention,
    caption_half: float,
) -> tuple[Vec2, bool]:
    """Centre (sheet mm, y UP) of an automatic section, and whether it is in line.

    It slides away from its parent along the direction of sight, on the side the
    projection convention puts it, until it is clear; then on the other side. A sheet
    with no room in line takes the clear spot nearest the parent, and a full sheet
    keeps the section on the paper, where the overlap is reported.
    """

    def ink_box(cx: float, cy: float) -> SvgRect:
        wide = max(half.x, caption_half)
        return SvgRect(
            cx - wide, cy - half.y, cx + wide, cy + half.y + _VIEW_CAPTION_BAND_MM
        )

    def clear(cx: float, cy: float, gap: float) -> bool:
        box = ink_box(cx, cy)
        near = grown(box, MIN_VIEW_CLEARANCE_MM)
        return (
            paper.inside(box)
            and not any(overlap(near, b) for b in paper.blocks)
            and not any(overlap(grown(box, gap), v) for v in views)
            and not ink.hits(near)
        )

    vertical = alignment.axis == "x"  # it slides up or down the sheet
    held = alignment.at if vertical else paper.height - alignment.at
    # The way the arrows point on the sheet (y down). Third angle puts the section on
    # the side it is seen FROM, first angle on the side it is seen towards.
    sight = -line.sight_y if vertical else line.sight_x
    first = math.copysign(1.0, sight) * (-1.0 if convention == "third_angle" else 1.0)
    reach = paper.height if vertical else paper.width

    def at(side: float, gap: float) -> Vec2:
        if vertical:
            room = half.y + gap + (_VIEW_CAPTION_BAND_MM if side < 0 else 0.0)
            edge = parent.max_y + _VIEW_CAPTION_BAND_MM if side > 0 else parent.min_y
            return Vec2(held, edge + side * room)
        edge = parent.max_x if side > 0 else parent.min_x
        return Vec2(edge + side * (half.x + gap), held)

    for side in (first, -first):
        for gap in (VIEW_GUTTER_MM, VIEW_GUTTER_MM / 2, MIN_VIEW_CLEARANCE_MM):
            for step in range(int(reach / _SLIDE_MM)):
                c = at(side, gap + step * _SLIDE_MM)
                if clear(c.x, c.y, gap):
                    return Vec2(c.x, paper.height - c.y), True
    origin = at(first, VIEW_GUTTER_MM)
    for gap in (VIEW_GUTTER_MM, VIEW_GUTTER_MM / 2, MIN_VIEW_CLEARANCE_MM):
        best = min(
            (
                (math.hypot(x - origin.x, y - origin.y), x, y)
                for x, y in _grid(paper, half)
                if clear(x, y, gap)
            ),
            default=None,
        )
        if best is not None:
            return Vec2(best[1], paper.height - best[2]), False
    m = SHEET_MARGIN_MM
    x = max(m + half.x, min(origin.x, paper.width - m - half.x))
    y = max(
        m + half.y,
        min(origin.y, paper.height - m - half.y - _VIEW_CAPTION_BAND_MM),
    )
    in_line = abs((x if vertical else y) - held) < 1e-6
    return Vec2(x, paper.height - y), in_line


def _grid(paper: Paper, half: Vec2) -> Iterator[tuple[float, float]]:
    x = SHEET_MARGIN_MM + half.x
    while x <= paper.width - SHEET_MARGIN_MM - half.x:
        y = SHEET_MARGIN_MM + half.y
        while y <= paper.height - SHEET_MARGIN_MM - half.y:
            yield x, y
            y += _SCAN_MM
        x += _SCAN_MM


def mark_ends(
    a: Vec2,
    b: Vec2,
    sight: Vec2,
    *,
    thick: float,
    arrow: float,
    letter: float,
    views: Sequence[SvgRect],
    ink: Ink,
    paper: Paper,
) -> tuple[float, float]:
    """How far each end of a cutting line runs past the view's outline (mm).

    ``a`` and ``b`` are where the line meets the outline's box. The thick end, its
    arrow and its letter all lie outside the outline, and off every dimension, other
    view and table; when the paper leaves no such place the end stays at the shortest
    run that clears the outline.
    """
    length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
    u = Vec2((b.x - a.x) / length, (b.y - a.y) / length)

    def run_out(end: Vec2, out: Vec2) -> float:
        shortest = thick + 1.5
        run = shortest
        while run <= _RUN_OUT_MAX_MM:
            tip = Vec2(end.x + out.x * run, end.y + out.y * run)
            head = Vec2(
                tip.x + sight.x * (arrow + letter), tip.y + sight.y * (arrow + letter)
            )
            root = Vec2(tip.x - out.x * thick, tip.y - out.y * thick)
            boxes = [
                letter_box(head),
                SvgRect(
                    min(tip.x, head.x) - 1.1,
                    min(tip.y, head.y) - 1.1,
                    max(tip.x, head.x) + 1.1,
                    max(tip.y, head.y) + 1.1,
                ),
                SvgRect(
                    min(tip.x, root.x) - 0.35,
                    min(tip.y, root.y) - 0.35,
                    max(tip.x, root.x) + 0.35,
                    max(tip.y, root.y) + 0.35,
                ),
            ]
            if not all(paper.inside(box) for box in boxes):
                break
            wide = [grown(box, _MARK_CLEAR_MM) for box in boxes]
            if not any(
                ink.hits(box) or any(overlap(box, r) for r in (*views, *paper.blocks))
                for box in wide
            ):
                return run
            run += _RUN_OUT_MM
        return shortest

    return run_out(a, Vec2(-u.x, -u.y)), run_out(b, u)
