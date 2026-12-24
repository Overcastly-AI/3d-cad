"""Leader-style circle dimensions and the view's own ink as a placement obstacle.

DRAWINGS-DRAFTER (benchmark 2026-12 item 8). Two defects a drafter saw on the
bracket drawing, and their fixes:

* **Text on top of the geometry.** The placement penalty only knew the OTHER
  views' boxes, so a dimension could stamp its value straight across its own
  view's lines (the 90 and the Ø9 sat across the boss). :func:`ink_segments`
  turns a view's projected edges into sheet segments, and :func:`hits_ink` says
  whether a text box crosses any of them, so every placement below steps out
  until its text stands on clear paper.
* **A diameter's text left behind.** A diameter was a line across the circle
  with the value beside it; moving the text moved only the number, which then
  floated with nothing tying it to its circle (the Ø9 sat over the boss, the
  Ø30 beside another view). A circle is now dimensioned the way ISO 129-1 §9.3
  and ASME Y14.5 show a hole: a LEADER aimed at the centre, its arrow on the
  circle, a short horizontal shoulder, and the text at the shoulder's end. The
  leader follows the text wherever the user puts it.

The layout is pure and deterministic: candidate directions and lengths are
tried in a fixed order and the first clear one wins (RESEARCH §9).
"""

# pyright: reportPrivateUsage=false

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from itertools import pairwise

from loft_wire.drawings import (
    ComposedArrow,
    ComposedDimLine,
    ComposedDimText,
    ComposedMeasuredDimension,
    ComposedPoint,
    ProjectedViewEdge,
)

from geometry.drawings.dim_label import DimLabel
from geometry.drawings.layout import (
    _AL,
    _AW,
    SvgRect,
    ToSvg,
    Vec2,
    _add,
    _mul,
    _p2,
    _perp,
    _sub,
    _unit,
)

#: Builds the measured dimension from its placed lines, arrows and text.
BuildDimension = Callable[
    [list[ComposedDimLine], list[ComposedArrow], ComposedDimText],
    ComposedMeasuredDimension,
]

#: One straight piece of a view's ink, in sheet-SVG mm.
Segment = tuple[Vec2, Vec2]

#: Sides of the polygon a circle's ink is approximated by for the collision test.
_CIRCLE_SIDES = 48

#: Leader geometry (sheet mm): the first and largest distance the elbow is placed
#: beyond the circle, the step between tries, the shoulder length, and the gap
#: between the shoulder's end and the text.
_LEADER_MIN = 4.0
_LEADER_MAX = 64.0
_LEADER_STEP = 3.0
_SHOULDER = 3.0
_TEXT_GAP = 0.8

#: Clearance kept between a text box and the ink (sheet mm).
_INK_CLEARANCE = 0.6


def arrow(tip: Vec2, direction: Vec2, to_svg: ToSvg) -> ComposedArrow:
    """An arrowhead triangle: tip at ``tip``, barb pointing ``direction``."""
    base = _sub(tip, _mul(direction, _AL))
    wing = _mul(_perp(direction), _AW)
    a = to_svg(tip)
    b = to_svg(_add(base, wing))
    c = to_svg(_sub(base, wing))
    return ComposedArrow(
        points=[
            ComposedPoint(x_mm=a.x, y_mm=a.y),
            ComposedPoint(x_mm=b.x, y_mm=b.y),
            ComposedPoint(x_mm=c.x, y_mm=c.y),
        ]
    )


def svg_line(a: Vec2, b: Vec2, role: str, to_svg: ToSvg) -> ComposedDimLine:
    p = to_svg(a)
    q = to_svg(b)
    return ComposedDimLine(x1=p.x, y1=p.y, x2=q.x, y2=q.y, role=role)  # type: ignore[arg-type]


def ink_segments(edges: Sequence[ProjectedViewEdge], to_svg: ToSvg) -> list[Segment]:
    """Every projected edge of a view as sheet-SVG segments (circles as polygons)."""
    segs: list[Segment] = []
    for edge in edges:
        if edge.primitive == "circle" and edge.center is not None and edge.radius:
            c, r = _p2(edge.center), edge.radius
            pts = [
                to_svg(
                    Vec2(
                        c.x + r * math.cos(2 * math.pi * i / _CIRCLE_SIDES),
                        c.y + r * math.sin(2 * math.pi * i / _CIRCLE_SIDES),
                    )
                )
                for i in range(_CIRCLE_SIDES + 1)
            ]
        elif edge.points:
            pts = [to_svg(_p2(p)) for p in edge.points]
        else:
            pts = [to_svg(_p2(edge.start)), to_svg(_p2(edge.midpoint))]
            pts.append(to_svg(_p2(edge.end)))
        segs.extend(pairwise(pts))
    return segs


def _seg_hits_rect(a: Vec2, b: Vec2, r: SvgRect) -> bool:
    """Liang-Barsky: does segment a-b touch the rectangle?"""
    t0, t1 = 0.0, 1.0
    dx, dy = b.x - a.x, b.y - a.y
    for p, q in (
        (-dx, a.x - r.min_x),
        (dx, r.max_x - a.x),
        (-dy, a.y - r.min_y),
        (dy, r.max_y - a.y),
    ):
        if abs(p) < 1e-12:
            if q < 0:
                return False
            continue
        t = q / p
        if p < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return False
    return True


def hits_ink(box: SvgRect, ink: Sequence[Segment]) -> bool:
    """Does the (slightly grown) box cross any ink segment?"""
    g = _INK_CLEARANCE
    grown = SvgRect(box.min_x - g, box.min_y - g, box.max_x + g, box.max_y + g)
    return any(_seg_hits_rect(a, b, grown) for a, b in ink)


def text_rect(x: float, y: float, half: Vec2) -> SvgRect:
    """The box a centred text of half-extent ``half`` occupies at (x, y)."""
    return SvgRect(x - half.x, y - half.y, x + half.x, y + half.y)


def _overlaps(a: SvgRect, b: SvgRect) -> bool:
    return min(a.max_x, b.max_x) > max(a.min_x, b.min_x) and min(
        a.max_y, b.max_y
    ) > max(a.min_y, b.min_y)


def _off_sheet(box: SvgRect, sheet: Vec2 | None) -> bool:
    if sheet is None:
        return False
    return box.min_x < 0 or box.min_y < 0 or box.max_x > sheet.x or box.max_y > sheet.y


def text_is_clear(
    box: SvgRect,
    ink: Sequence[Segment],
    obstacles: Sequence[SvgRect],
    sheet: Vec2 | None,
) -> bool:
    """A text box on clear paper: off the ink, off every obstacle, on the sheet."""
    return (
        not hits_ink(box, ink)
        and not any(_overlaps(box, o) for o in obstacles)
        and not _off_sheet(box, sheet)
    )


def from_svg(to_svg: ToSvg, p: Vec2) -> Vec2:
    """The inverse of the view transform (a translation plus one y flip)."""
    o = to_svg(Vec2(0.0, 0.0))
    return Vec2(p.x - o.x, o.y - p.y)


def place_leader(
    *,
    centre: Vec2,
    radius: float,
    toward_centre: bool,
    fixed_direction: Vec2 | None,
    label: DimLabel,
    view_center: Vec2,
    to_svg: ToSvg,
    ink: Sequence[Segment],
    obstacles: Sequence[SvgRect],
    sheet: Vec2 | None,
    text_pos: Vec2 | None,
    build: BuildDimension,
) -> ComposedMeasuredDimension:
    """A leader dimension on a circle or arc (ISO 129-1 §9.3).

    ``toward_centre`` (a diameter, a hole callout): the leader points at the
    centre and its arrow lands on the circle from outside. Otherwise (a radius)
    the dimension line runs out from the centre and its arrow touches the arc
    from inside. ``fixed_direction`` pins the leader to one direction (an arc's
    mid-direction, so the arrow lands on the arc and not on its missing part).

    With ``text_pos`` (sheet SVG, authored) the text sits there and the leader
    is aimed from the circle to it. Without it, the 45° directions are tried
    nearest-the-outside first at growing lengths, and the first whose text
    stands clear of the ink, the obstacles and the sheet edge wins.
    """

    half = label.half

    def compose(u: Vec2, elbow: Vec2, sx: float, tx: Vec2) -> ComposedMeasuredDimension:
        tip = _add(centre, _mul(u, radius))
        shoulder_end = Vec2(elbow.x + sx * _SHOULDER, elbow.y)
        if toward_centre:
            lines = [
                svg_line(tip, elbow, "dimension", to_svg),
                svg_line(elbow, shoulder_end, "dimension", to_svg),
            ]
            arrows = [arrow(tip, _mul(u, -1.0), to_svg)]
        else:
            lines = [
                svg_line(centre, elbow, "dimension", to_svg),
                svg_line(elbow, shoulder_end, "dimension", to_svg),
            ]
            arrows = [arrow(tip, u, to_svg)]
        t = to_svg(tx)
        return build(lines, arrows, label.at(t.x, t.y, 0.0))

    def layout(u: Vec2, reach: float) -> tuple[Vec2, float, Vec2]:
        elbow = _add(centre, _mul(u, radius + reach))
        sx = 1.0 if u.x >= 0 else -1.0
        tx = Vec2(elbow.x + sx * (_SHOULDER + _TEXT_GAP + half.x), elbow.y)
        return elbow, sx, tx

    if text_pos is not None:
        t = from_svg(to_svg, text_pos)
        sx = 1.0 if t.x >= centre.x else -1.0
        elbow = Vec2(t.x - sx * (half.x + _TEXT_GAP + _SHOULDER), t.y)
        u = fixed_direction or _unit(_sub(elbow, centre))
        if math.hypot(*_sub(elbow, centre)) <= radius + 1e-6 or u == Vec2(0.0, 0.0):
            u = fixed_direction or Vec2(math.sqrt(0.5), math.sqrt(0.5))
            elbow, sx, t = layout(u, _LEADER_MIN)
        return compose(u, elbow, sx, t)

    if fixed_direction is not None:
        directions = [fixed_direction]
    else:
        ox = 1.0 if centre.x >= view_center.x else -1.0
        oy = 1.0 if centre.y >= view_center.y else -1.0
        k = math.sqrt(0.5)
        directions = [
            Vec2(ox * k, oy * k),
            Vec2(ox * k, -oy * k),
            Vec2(-ox * k, oy * k),
            Vec2(-ox * k, -oy * k),
        ]
    reach = _LEADER_MIN
    while reach <= _LEADER_MAX + 1e-9:
        for u in directions:
            elbow, sx, tx = layout(u, reach)
            t = to_svg(tx)
            if text_is_clear(text_rect(t.x, t.y, half), ink, obstacles, sheet):
                return compose(u, elbow, sx, tx)
        reach += _LEADER_STEP
    u = directions[0]
    elbow, sx, tx = layout(u, _LEADER_MIN)
    return compose(u, elbow, sx, tx)
