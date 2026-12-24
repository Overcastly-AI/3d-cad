"""Sections cut by a line drawn on a parent view (DRAWINGS-DRAFTER, benchmark item 9).

SolidWorks, Fusion 360 and Onshape all make a section the same way: draw a
cutting line across a parent view, anywhere (through a hole centre, say), and
the section view appears with ``SECTION A-A`` under it while the parent carries
the line, its arrows and the letters. This module is both halves:

* :func:`line_section` resolves a stored :class:`~loft_wire.drawings.SectionCutLine`
  against the CURRENT body (a line snapped through a hole follows the hole after
  a model edit, and says so when the hole is gone), cuts, and echoes the line in
  the parent's projected frame for the composer;
* :func:`compose_section_line` draws that line on the placed parent view in the
  ISO 128-40 / ASME Y14.3 form: a thin long-dash-dot chain, thick strokes at the
  ends, an arrow at each end pointing in the direction of sight, and the letter
  beside each arrow.
"""

from __future__ import annotations

import math

from loft_wire.drawing_section import (
    ComposedSectionLine,
    SectionCutLine,
    SectionLineResult,
    SectionSheetPoint,
    SectionStroke,
)
from loft_wire.features import FeatureError

from geometry.drawings.anchor import BodyNaming, resolve_anchor_edge
from geometry.drawings.layout import ToSvg, Vec2, ViewBounds
from geometry.drawings.project import Point2D, view_frame_axes
from geometry.drawings.section import SectionCut, section_cut_by_line
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError
from geometry.kernel.types import BodyShape

# --- the cutting line's drafting proportions (sheet mm) ----------------------------
#: ISO 128-20 line type 04 (long dash, dot) for a thin chain: dash, gap, dot, gap.
_CHAIN_DASH = 9.0
_CHAIN_GAP = 1.5
_CHAIN_DOT = 0.6
#: The thick stroke at each end of the line (ISO 128-44: thick at the ends).
_THICK_END = 6.0
#: The arrow at each end: shaft length, head length and half width (the dimension
#: arrow's 30° proportions, a size up so it reads as a view arrow).
_ARROW_SHAFT = 8.0
_ARROW_HEAD = 4.0
_ARROW_HALF = 1.1
#: Where the letter sits: past the arrow's head, centred.
_LETTER_GAP = 3.6
#: How far (sheet mm) the cutting line runs past the parent's extents.
_SPAN_OVERRUN = 4.0


def line_section(
    body: BodyShape,
    line: SectionCutLine,
    label: str,
    *,
    flip: bool,
    scale: float,
    bodies: list[BodyShape],
    naming: BodyNaming | None,
) -> tuple[SectionCut, SectionLineResult] | FeatureError:
    """Cut ``body`` along ``line`` and echo the line for its parent to draw.

    A line stored ``through`` a hole rim is moved, square to itself, onto the
    hole's CURRENT centre first; a rim that no longer resolves is the typed
    ``subshape_unresolved`` (the section's reference is lost, and the view says
    so) rather than a section cut in the wrong place.
    """
    a = Point2D(line.a.x_mm, line.a.y_mm)
    b = Point2D(line.b.x_mm, line.b.y_mm)
    if line.through is not None:
        try:
            rim = resolve_anchor_edge(body, line.through, naming=naming)
        except (SubshapeUnresolvedError, SubshapeAmbiguousError) as exc:
            return FeatureError(
                code="subshape_unresolved",
                message="The hole this section line passes through is gone, so the "
                f"section cannot follow it ({exc}). Redraw the section line.",
            )
        centre = rim.edge.arc_center
        _, x_dir, y_dir = view_frame_axes(line.parent)
        cx = centre.X * x_dir[0] + centre.Y * x_dir[1] + centre.Z * x_dir[2]
        cy = centre.X * y_dir[0] + centre.Y * y_dir[1] + centre.Z * y_dir[2]
        length = math.hypot(b.x - a.x, b.y - a.y)
        if length > 0.0:
            nx, ny = -(b.y - a.y) / length, (b.x - a.x) / length
            shift = (cx - a.x) * nx + (cy - a.y) * ny
            a = Point2D(a.x + nx * shift, a.y + ny * shift)
            b = Point2D(b.x + nx * shift, b.y + ny * shift)
    drawn = section_cut_by_line(
        body, line.parent, a, b, flip=flip, scale=scale, bodies=bodies
    )
    return drawn.cut, SectionLineResult(
        parent=line.parent,
        label=label,
        ax=a.x * scale,
        ay=a.y * scale,
        bx=b.x * scale,
        by=b.y * scale,
        sight_x=drawn.sight.x,
        sight_y=drawn.sight.y,
    )


def _stroke(p: Vec2, q: Vec2) -> SectionStroke:
    return SectionStroke(x1=p.x, y1=p.y, x2=q.x, y2=q.y)


def _at(p: Vec2, d: Vec2, t: float) -> Vec2:
    return Vec2(p.x + d.x * t, p.y + d.y * t)


def at_parent_scale(line: SectionLineResult, ratio: float) -> SectionLineResult:
    """The line in its parent's frame, when the section has a scale of its own."""
    if ratio == 1.0:
        return line
    return line.model_copy(
        update={k: getattr(line, k) * ratio for k in ("ax", "ay", "bx", "by")}
    )


def _span(
    line: SectionLineResult,
    bounds: ViewBounds | None,
    ends: tuple[float, float] = (_SPAN_OVERRUN, _SPAN_OVERRUN),
) -> tuple[Vec2, Vec2]:
    """The cutting line's drawn ends: across the parent's current extents.

    The plane is unbounded, so the line is drawn across the whole view as every
    CAD tool draws it, at its offset and in its a -> b sense. Stored ends would
    stop short once the part grows (a 100 -> 120 plate showed the right arrow
    inside the part). With no bounds the stored ends are drawn. ``ends`` is how far
    ends a and b run past the extents.
    """
    a, b = Vec2(line.ax, line.ay), Vec2(line.bx, line.by)
    if bounds is None:
        return a, b
    if abs(b.x - a.x) >= abs(b.y - a.y):
        x1, x2 = _run_out(bounds.min.x, bounds.max.x, b.x >= a.x, ends)
        return Vec2(x1, a.y), Vec2(x2, a.y)
    y1, y2 = _run_out(bounds.min.y, bounds.max.y, b.y >= a.y, ends)
    return Vec2(a.x, y1), Vec2(a.x, y2)


def _run_out(
    lo: float, hi: float, forward: bool, ends: tuple[float, float]
) -> tuple[float, float]:
    if forward:
        return lo - ends[0], hi + ends[1]
    return hi + ends[0], lo - ends[1]


def compose_section_line(
    line: SectionLineResult,
    to_svg: ToSvg,
    bounds: ViewBounds | None = None,
    ends: tuple[float, float] | None = None,
) -> ComposedSectionLine:
    """Place a section's cutting line on its parent view (sheet-SVG mm).

    ``bounds`` is the parent's projected extents; the line spans them (see
    :func:`_span`). ``ends`` (:func:`~geometry.drawings.section_place.mark_ends`)
    runs its ends out so that the marks stand clear of the view, with each arrow at
    the very end (ISO 128-44). Deterministic: the chain's dashes start at end ``a`` and
    repeat at a fixed pitch, so the same line composes byte-identically.
    """
    pa, pb = _span(line, bounds) if ends is None else _span(line, bounds, ends)
    a = to_svg(pa)
    b = to_svg(pb)
    # The sight in sheet space (the view transform flips y once).
    sight = Vec2(line.sight_x, -line.sight_y)
    length = math.hypot(b.x - a.x, b.y - a.y)
    u = Vec2((b.x - a.x) / length, (b.y - a.y) / length) if length else Vec2(1, 0)
    thick_len = min(_THICK_END, length / 2)
    thick = [
        _stroke(a, _at(a, u, thick_len)),
        _stroke(b, _at(b, u, -thick_len)),
    ]
    chain: list[SectionStroke] = []
    t = thick_len + _CHAIN_GAP
    end = length - thick_len - _CHAIN_GAP
    while t < end:
        dash_end = min(t + _CHAIN_DASH, end)
        chain.append(_stroke(_at(a, u, t), _at(a, u, dash_end)))
        dot = dash_end + _CHAIN_GAP
        if dot + _CHAIN_DOT < end:
            chain.append(_stroke(_at(a, u, dot), _at(a, u, dot + _CHAIN_DOT)))
        t = dot + _CHAIN_DOT + _CHAIN_GAP
    shafts: list[SectionStroke] = []
    arrows: list[list[SectionSheetPoint]] = []
    letters: list[SectionSheetPoint] = []
    perp = Vec2(-sight.y, sight.x)
    for end_pt, inward in ((a, u), (b, Vec2(-u.x, -u.y))):
        base = _at(end_pt, inward, thick_len / 2 if ends is None else 0.0)
        tip = _at(base, sight, _ARROW_SHAFT)
        shafts.append(_stroke(base, _at(tip, sight, -_ARROW_HEAD)))
        neck = _at(tip, sight, -_ARROW_HEAD)
        arrows.append(
            [
                SectionSheetPoint(x=tip.x, y=tip.y),
                SectionSheetPoint(
                    x=neck.x + perp.x * _ARROW_HALF, y=neck.y + perp.y * _ARROW_HALF
                ),
                SectionSheetPoint(
                    x=neck.x - perp.x * _ARROW_HALF, y=neck.y - perp.y * _ARROW_HALF
                ),
            ]
        )
        # The letter sits beyond the arrowhead (ISO 128-44), clear of the line.
        letter = _at(tip, sight, _LETTER_GAP)
        letters.append(SectionSheetPoint(x=letter.x, y=letter.y))
    return ComposedSectionLine(
        label=line.label,
        chain=chain,
        thick=thick,
        shafts=shafts,
        arrows=arrows,
        letters=letters,
    )
