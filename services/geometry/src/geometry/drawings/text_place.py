"""Where a hand-placed dimension text sits on the sheet.

``text_offset`` is paper millimetres from what the dimension measures, so the text
follows its view when the view moves or changes scale. ``text_pos`` is the older
form, a fixed point of the sheet: it composes as it always did, until the sheet is
edited and the point becomes an offset (``ComposedMeasuredDimension.text_anchor`` is
what the offset is taken from).
"""

from __future__ import annotations

from loft_wire.drawing_dims import DimensionPlacement
from loft_wire.drawings import ComposedMeasuredDimension, ComposedPoint

from geometry.drawings.layout import Vec2


def authored_text(placement: DimensionPlacement, anchor: Vec2) -> Vec2 | None:
    """The authored text point (sheet SVG), or None for an automatic one."""
    if placement.text_offset is not None:
        return Vec2(
            anchor.x + placement.text_offset.x_mm, anchor.y + placement.text_offset.y_mm
        )
    if placement.text_pos is not None:
        return Vec2(placement.text_pos.x_mm, placement.text_pos.y_mm)
    return None


def anchored(dim: ComposedMeasuredDimension, at: Vec2) -> ComposedMeasuredDimension:
    """``dim``, saying where its text offset is measured from."""
    return dim.model_copy(update={"text_anchor": ComposedPoint(x_mm=at.x, y_mm=at.y)})


def move_text(
    dim: ComposedMeasuredDimension, placement: DimensionPlacement
) -> ComposedMeasuredDimension:
    """Put an automatically placed value where the user put it; its lines stay."""
    if dim.text_anchor is None:  # linear: measured from its own automatic seat
        seat = Vec2(dim.text.x, dim.text.y)
    else:
        seat = Vec2(dim.text_anchor.x_mm, dim.text_anchor.y_mm)
    at = authored_text(placement, seat)
    if at is None:
        return dim
    moved = dim.model_copy(
        update={"text": dim.text.model_copy(update={"x": at.x, "y": at.y})}
    )
    return anchored(moved, seat)
