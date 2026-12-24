"""Keeping a view in line with the view it projects from (SolidWorks' default view
alignment).

The top view shares the front view's sheet x, the right view its y, in both
projection conventions. A section shares the coordinate that runs along its cutting
line: the same model point sits at the same height (or the same distance across) in
the parent and in the section. Where the section's own frame turns that model axis
across the line, the two views line up by their middles, as a drafter does.

Everything here is in the anchors' frame: sheet mm, y up.
"""

# The drawings modules share their underscore helpers (SPLIT-COMPOSE).
# pyright: reportPrivateUsage=false

from __future__ import annotations

from collections.abc import Mapping
from typing import Literal, NamedTuple

from loft_wire.drawings import DrawingViewResult, SheetViewPlacement

from geometry.drawings.layout import (
    SECTION_PROJECTION,
    Vec2,
    ViewKey,
    view_bounds,
    view_key,
)
from geometry.drawings.project import view_frame_axes
from geometry.drawings.section import _SIGHT_TO_VIEW

#: A frame vector counts as parallel to another above this dot product.
_PARALLEL = 0.5


class Alignment(NamedTuple):
    """The sheet axis a view is held on, and the anchor coordinate it is held at."""

    axis: Literal["x", "y"]
    at: float


def held(point: Vec2, alignment: Alignment | None) -> Vec2:
    """``point`` with the held coordinate replaced."""
    if alignment is None:
        return point
    if alignment.axis == "x":
        return Vec2(alignment.at, point.y)
    return Vec2(point.x, alignment.at)


def _scale(result: DrawingViewResult) -> float:
    return result.scale.numerator / result.scale.denominator


def _section(
    result: DrawingViewResult,
    results: Mapping[ViewKey, DrawingViewResult],
    anchors: Mapping[ViewKey, Vec2],
) -> Alignment | None:
    line = result.section_line
    if line is None or line.parent not in anchors:
        return None
    parent = results.get(line.parent)
    if parent is None or parent.error is not None:
        return None
    parent_bounds, bounds = view_bounds(parent.edges), view_bounds(result.edges)
    if parent_bounds is None or bounds is None:
        return None
    _, right, up = view_frame_axes(line.parent)
    sight = [line.sight_x * right[i] + line.sight_y * up[i] for i in range(3)]
    normal = max(range(3), key=lambda i: abs(sight[i]))
    _, s_right, s_up = view_frame_axes(
        _SIGHT_TO_VIEW[(normal, 1 if sight[normal] > 0 else -1)]
    )
    across = abs(line.bx - line.ax) >= abs(line.by - line.ay)
    # The model axis along the cut, and how the section's own frame shows it on the
    # same sheet axis: +1, -1 (mirrored) or 0 (turned across it).
    shared, own = (right, s_right) if across else (up, s_up)
    sense = sum(shared[i] * own[i] for i in range(3))
    centre = parent_bounds.center.x if across else parent_bounds.center.y
    own_centre = bounds.center.x if across else bounds.center.y
    anchor = anchors[line.parent].x if across else anchors[line.parent].y
    at = anchor
    if abs(sense) > _PARALLEL:
        # The parent's middle, seen in the section, lies over the parent's middle.
        at += own_centre - (centre / _scale(parent)) * sense * _scale(result)
    return Alignment("x" if across else "y", at)


def alignment_of(
    placement: SheetViewPlacement,
    results: Mapping[ViewKey, DrawingViewResult],
    anchors: Mapping[ViewKey, Vec2],
) -> Alignment | None:
    """Where ``placement`` is held, given the anchors placed so far; None when it is
    free (alignment broken, nothing to line up with, or a view stored before
    alignment existed)."""
    if not placement.aligned:
        return None
    result = results.get(view_key(placement.projection, placement.view_id))
    if result is None or result.error is not None:
        return None
    if placement.projection == SECTION_PROJECTION:
        return _section(result, results, anchors)
    front = anchors.get("front")
    front_result = results.get("front")
    if front is None or front_result is None or front_result.error is not None:
        return None
    if placement.projection == "top":
        return Alignment("x", front.x)
    if placement.projection == "right":
        return Alignment("y", front.y)
    return None
