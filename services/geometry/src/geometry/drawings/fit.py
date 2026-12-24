"""What it takes to make a sheet's views fit: a larger sheet, or a smaller scale.

The part is evaluated once and the sheet is composed at each candidate, so an offered
fit is measured the way the sheet itself is, dimensions included. Nothing is changed
here: the user picks one of the two answers, or neither.
"""

# The drawings modules share their underscore helpers (SPLIT-COMPOSE).
# pyright: reportPrivateUsage=false

from __future__ import annotations

from collections.abc import Callable

from loft_wire.drawing_setup import (
    SHEET_MM_LANDSCAPE,
    STANDARD_SCALES,
    SheetFitOption,
    SheetFitResult,
    SheetSize,
    ViewScale,
    point_on_new_paper,
)
from loft_wire.drawings import (
    ComposeDrawingRequest,
    ComposedSheet,
    ComposedView,
    DrawingViewResult,
    EvaluateDrawingViewsResult,
    ProjectedPoint,
    ProjectedViewEdge,
    SectionFaceLoop,
    SheetLayout,
)

from geometry.drawings.layout import (
    _BORDER_FIT_TOL_MM,
    SvgRect,
    sheet_dimensions,
)
from geometry.drawings.section_compose import table_rects
from geometry.drawings.section_line import at_parent_scale
from geometry.drawings.section_place import annotation_ink, overlap, segment_hits
from geometry.drawings.sheet_style import _NOTE_TEXT_MM

#: Composes the evaluated drawing on a layout (``geometry.api.compose_sheet``'s half
#: after the evaluation).
Composer = Callable[[EvaluateDrawingViewsResult, SheetLayout], ComposedSheet]


def _scale_point(p: ProjectedPoint, k: float) -> ProjectedPoint:
    return ProjectedPoint(x_mm=p.x_mm * k, y_mm=p.y_mm * k)


def _scale_edge(edge: ProjectedViewEdge, k: float) -> ProjectedViewEdge:
    return edge.model_copy(
        update={
            "start": _scale_point(edge.start, k),
            "end": _scale_point(edge.end, k),
            "midpoint": _scale_point(edge.midpoint, k),
            "center": None if edge.center is None else _scale_point(edge.center, k),
            "radius": None if edge.radius is None else edge.radius * k,
            "points": [_scale_point(p, k) for p in edge.points],
        }
    )


def _scale_face(face: SectionFaceLoop, k: float) -> SectionFaceLoop:
    return face.model_copy(
        update={
            "outer": [_scale_point(p, k) for p in face.outer],
            "holes": [[_scale_point(p, k) for p in hole] for hole in face.holes],
        }
    )


def rescaled_view(view: DrawingViewResult, scale: ViewScale) -> DrawingViewResult:
    """A projected view at another scale: a projection is linear in its scale, so it
    needs no second hidden-line pass. For measuring a fit, never for a print."""
    k = (scale.numerator * view.scale.denominator) / (
        scale.denominator * view.scale.numerator
    )
    line = view.section_line
    return view.model_copy(
        update={
            "scale": scale,
            "edges": [_scale_edge(e, k) for e in view.edges],
            "section_faces": [_scale_face(f, k) for f in view.section_faces],
            "section_line": None if line is None else at_parent_scale(line, k),
            "auto_dimensions": [
                d.model_copy(
                    update={
                        end: getattr(d, end).model_copy(
                            update={
                                "x_mm": getattr(d, end).x_mm * k,
                                "y_mm": getattr(d, end).y_mm * k,
                            }
                        )
                        for end in ("start", "end")
                    }
                )
                for d in view.auto_dimensions
            ],
        }
    )


def _geometry_box(view: ComposedView) -> SvgRect | None:
    xs: list[float] = []
    ys: list[float] = []
    for edge in view.edges:
        if edge.kind == "line":
            xs += [edge.x1, edge.x2]
            ys += [edge.y1, edge.y2]
        elif edge.kind == "circle":
            xs += [edge.cx - edge.r, edge.cx + edge.r]
            ys += [edge.cy - edge.r, edge.cy + edge.r]
        else:
            xs += [p.x_mm for p in edge.points]
            ys += [p.y_mm for p in edge.points]
    return SvgRect(min(xs), min(ys), max(xs), max(ys)) if xs else None


def is_clear(sheet: ComposedSheet) -> bool:
    """True when nothing overlaps and nothing leaves the border: no layout issue, no
    view on a table, and no dimension or cutting-line mark on another view, on a table
    or outside the border. (Notes are the user's to place.)"""
    if sheet.layout_issues:
        return False
    m = sheet.margin_mm - _BORDER_FIT_TOL_MM
    border = SvgRect(m, m, sheet.width_mm - m, sheet.height_mm - m)
    tables = table_rects(
        [
            *(sheet.blocks or [sheet.title_block]),
            sheet.thread_schedule,
            sheet.bend_table,
        ],
        [],
        _NOTE_TEXT_MM,
    )

    def outside(box: SvgRect) -> bool:
        return (
            box.min_x < border.min_x
            or box.min_y < border.min_y
            or box.max_x > border.max_x
            or box.max_y > border.max_y
        )

    boxes = [_geometry_box(view) for view in sheet.views]
    for i, view in enumerate(sheet.views):
        ink = annotation_ink([view])
        others = [b for j, b in enumerate(boxes) if j != i and b is not None] + tables
        own = boxes[i]
        if own is not None and any(overlap(own, t) for t in tables):
            return False
        if any(outside(b) or any(overlap(b, o) for o in others) for b in ink.boxes):
            return False
        if any(
            outside(SvgRect(min(a, c), min(b, d), max(a, c), max(b, d)))
            or any(segment_hits(a, b, c, d, o) for o in others)
            for a, b, c, d in ink.lines
        ):
            return False
    return True


def _apart(sheet: ComposedSheet) -> bool:
    return not sheet.layout_issues


def fit_sheet(
    request: ComposeDrawingRequest,
    evaluation: EvaluateDrawingViewsResult,
    compose: Composer,
) -> SheetFitResult:
    """The smallest sheet that holds the views at their scale, and the largest
    standard scale at which this sheet holds them. Each keeps the views where they
    are when it can, and lays them out again only when that is what it takes."""
    layout = request.layout
    scale = layout.scale or request.scale
    fits = is_clear(compose(evaluation, layout))
    series = layout.size.startswith("ANSI")
    sizes: list[SheetSize] = sorted(
        (s for s in SHEET_MM_LANDSCAPE if s.startswith("ANSI") == series),
        key=lambda s: SHEET_MM_LANDSCAPE[s][0],
    )

    def first(options: list[tuple[SheetSize, ViewScale]]) -> SheetFitOption | None:
        scaled: list[tuple[SheetSize, ViewScale, EvaluateDrawingViewsResult]] = [
            (size, to, _at_scale(evaluation, request, scale, to))
            for size, to in options
        ]
        composed = [
            (
                SheetFitOption(size=size, scale=to, relayout=relayout),
                compose(views, _layout_at(layout, size, to, relayout)),
            )
            for relayout in (False, True)
            for size, to, views in scaled
        ]
        # Views clear of each other at least, when a dimension the user placed keeps
        # every sheet from being clear altogether.
        for clear in (is_clear, _apart):
            for option, sheet in composed:
                if clear(sheet):
                    return option
        return None

    return SheetFitResult(
        fits=fits,
        by_size=first([(size, scale) for size in sizes]),
        by_scale=first([(layout.size, to) for to in STANDARD_SCALES]),
    )


def _at_scale(
    evaluation: EvaluateDrawingViewsResult,
    request: ComposeDrawingRequest,
    sheet_scale: ViewScale,
    to: ViewScale,
) -> EvaluateDrawingViewsResult:
    """Every view drawn at the sheet's scale, at ``to``; one with its own keeps it."""
    if to == sheet_scale:
        return evaluation
    return evaluation.model_copy(
        update={
            "views": [
                rescaled_view(view, to) if view.scale == sheet_scale else view
                for view in evaluation.views
            ]
        }
    )


def _layout_at(
    layout: SheetLayout, size: SheetSize, scale: ViewScale, relayout: bool
) -> SheetLayout:
    """The layout on another sheet, as documents will store it."""
    was = sheet_dimensions(layout.size, layout.orientation)
    now = sheet_dimensions(size, layout.orientation)
    return layout.model_copy(
        update={
            "size": size,
            "scale": scale,
            "views": [
                vp.model_copy(
                    update={"auto_place": True, "aligned": True}
                    if relayout
                    else {"position": point_on_new_paper(vp.position, was, now)}
                )
                for vp in layout.views
            ],
        }
    )
