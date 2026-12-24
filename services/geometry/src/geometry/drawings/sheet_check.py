"""What the sheet check says about notes, dimensions and section marks.

Views are measured in :mod:`geometry.drawings.layout`; this is the rest of what a user
puts on a sheet. Anything past the drawing border, or printed over the title block or
the revision table, is reported, so nothing is lost from a print silently.
"""

# The drawings modules share their underscore helpers (SPLIT-COMPOSE).
# pyright: reportPrivateUsage=false

from __future__ import annotations

from collections.abc import Iterator, Sequence
from typing import NamedTuple

from loft_wire.drawing_release import ComposedSheetBlock
from loft_wire.drawings import (
    ComposedLayoutIssue,
    ComposedMeasuredDimension,
    ComposedNote,
    ComposedView,
    ViewProjection,
)

from geometry.drawings.layout import (
    _BLOCK_NAME,
    _BORDER_FIT_TOL_MM,
    SHEET_MARGIN_MM,
    SvgRect,
    Vec2,
    _banner_at,
)
from geometry.drawings.section_compose import note_rect
from geometry.drawings.section_place import Ink, annotation_ink, overlap, segment_hits

#: Longest text quoted in an issue.
_QUOTE = 40


class _Item(NamedTuple):
    """One thing on the sheet, as the issue names it."""

    name: str
    views: list[ViewProjection]
    ink: Ink


def _quoted(text: str) -> str:
    return text if len(text) <= _QUOTE else f"{text[: _QUOTE - 3].rstrip()}..."


def _items(
    views: Sequence[ComposedView], notes: Sequence[ComposedNote]
) -> Iterator[_Item]:
    for view in views:
        for dim in view.dimensions:
            if isinstance(dim, ComposedMeasuredDimension):
                alone = view.model_copy(
                    update={"dimensions": [dim], "section_lines": []}
                )
                yield _Item(
                    f"DIMENSION {_quoted(dim.text.value)}",
                    [view.projection],
                    annotation_ink([alone]),
                )
        for line in view.section_lines:
            alone = view.model_copy(update={"dimensions": [], "section_lines": [line]})
            yield _Item(
                f"SECTION MARK {line.label}", [view.projection], annotation_ink([alone])
            )
    for note in notes:
        yield _Item(f'NOTE "{_quoted(note.text)}"', [], Ink([note_rect(note)], []))


def _extent(ink: Ink) -> SvgRect:
    xs = [x for b in ink.boxes for x in (b.min_x, b.max_x)]
    ys = [y for b in ink.boxes for y in (b.min_y, b.max_y)]
    xs += [x for x1, _, x2, _ in ink.lines for x in (x1, x2)]
    ys += [y for _, y1, _, y2 in ink.lines for y in (y1, y2)]
    return SvgRect(min(xs), min(ys), max(xs), max(ys))


def annotation_issues(
    views: Sequence[ComposedView],
    notes: Sequence[ComposedNote],
    dims: Vec2,
    blocks: Sequence[ComposedSheetBlock],
    before: int,
) -> list[ComposedLayoutIssue]:
    """Every note, dimension and section mark outside the border or over a block.
    ``before`` is the number of issues already listed."""
    m = SHEET_MARGIN_MM
    issues: list[ComposedLayoutIssue] = []

    def report(item: _Item, *, off: bool, x: float, y: float, what: str) -> None:
        issues.append(
            ComposedLayoutIssue(
                code="off_sheet" if off else "views_overlap",
                severity="error",
                views=item.views,
                overlap_x_mm=x,
                overlap_y_mm=y,
                clearance_mm=0.0,
                message=f"{item.name} {what} - REPOSITION OR USE A LARGER SHEET "
                "BEFORE RELEASE",
                at=_banner_at(m, before + len(issues)),
            )
        )

    for item in _items(views, notes):
        box = _extent(item.ink)
        past = {
            "LEFT": m - box.min_x,
            "RIGHT": box.max_x - (dims.x - m),
            "TOP": m - box.min_y,
            "BOTTOM": box.max_y - (dims.y - m),
        }
        side = max(past, key=lambda s: past[s])
        if past[side] > _BORDER_FIT_TOL_MM:
            report(
                item,
                off=True,
                x=max(past["LEFT"], past["RIGHT"]),
                y=max(past["TOP"], past["BOTTOM"]),
                what=f"RUNS {past[side]:.2f} MM PAST THE {side} BORDER",
            )
        for block in blocks:
            area = SvgRect(
                block.x, block.y, block.x + block.width, block.y + block.height
            )
            if any(overlap(b, area) for b in item.ink.boxes) or any(
                segment_hits(*line, area) for line in item.ink.lines
            ):
                report(
                    item,
                    off=False,
                    x=min(box.max_x, area.max_x) - max(box.min_x, area.min_x),
                    y=min(box.max_y, area.max_y) - max(box.min_y, area.min_y),
                    what=f"RUNS INTO THE {_BLOCK_NAME[block.kind]}",
                )
    return issues
