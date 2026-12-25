"""Where a hand-placed dimension text sits on the sheet.

``text_offset`` is paper millimetres from what the dimension measures, so the text
follows its view when the view moves or changes scale. It stops at the drawing border:
the stored offset stays, so on larger paper the text is back where the user put it.
``text_pos`` is the older form, a fixed point of the sheet: it composes as it
always did, until the sheet is edited and the point becomes an offset
(``ComposedMeasuredDimension.text_anchor`` is what the offset is taken from).
"""

from __future__ import annotations

from typing import NamedTuple

from loft_wire.drawing_dims import DimensionPlacement
from loft_wire.drawing_setup import held_on_paper
from loft_wire.drawings import ComposedMeasuredDimension, ComposedPoint

from geometry.drawings.layout import Vec2


class AuthoredOffset(NamedTuple):
    """Where a dimension line was put by hand."""

    mm: float
    #: The way positive ``mm`` goes, in the view's own plane (y up).
    toward: Vec2 | None


def authored_offset(placement: DimensionPlacement) -> AuthoredOffset | None:
    """The authored offset, or None (zero) for an automatic one."""
    if placement.offset_mm == 0.0:
        return None
    way = placement.offset_toward
    return AuthoredOffset(
        placement.offset_mm, None if way is None else Vec2(way.x_mm, -way.y_mm)
    )


def authored_text(
    placement: DimensionPlacement, anchor: Vec2, half: Vec2, sheet: Vec2 | None
) -> Vec2 | None:
    """The authored text point (sheet SVG), or None for an automatic one. ``half`` is
    the text's half-extent, turned as it is printed."""
    if placement.text_offset is not None:
        x = anchor.x + placement.text_offset.x_mm
        y = anchor.y + placement.text_offset.y_mm
        if sheet is not None:
            x, y = held_on_paper(x, y, sheet, (half.x, half.y, half.x, half.y))
        return Vec2(x, y)
    if placement.text_pos is not None:
        return Vec2(placement.text_pos.x_mm, placement.text_pos.y_mm)
    return None


def anchored(dim: ComposedMeasuredDimension, at: Vec2) -> ComposedMeasuredDimension:
    """``dim``, saying where its text offset is measured from."""
    return dim.model_copy(update={"text_anchor": ComposedPoint(x_mm=at.x, y_mm=at.y)})


def move_text(
    dim: ComposedMeasuredDimension,
    placement: DimensionPlacement,
    half: Vec2,
    sheet: Vec2 | None,
) -> ComposedMeasuredDimension:
    """Put an automatically placed value where the user put it; its lines stay."""
    if dim.text_anchor is None:  # linear: measured from its own automatic seat
        seat = Vec2(dim.text.x, dim.text.y)
    else:
        seat = Vec2(dim.text_anchor.x_mm, dim.text_anchor.y_mm)
    at = authored_text(placement, seat, half, sheet)
    if at is None:
        return dim
    moved = dim.model_copy(
        update={"text": dim.text.model_copy(update={"x": at.x, "y": at.y})}
    )
    return anchored(moved, seat)
