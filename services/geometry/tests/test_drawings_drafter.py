"""DRAWINGS-DRAFTER — the December benchmark's bracket, dimensioned the way a
SolidWorks drafter would for a machinist (benchmark 2026-12, items 8 and 9).

The part is the benchmark's mounting bracket, built from sketches so every
number below is checkable by hand:

    plate  100 x 60 x T on XY, corner at the origin, R5 vertical corners
    holes  4 x Ø9 through, 10 from each edge: (10,10) (90,10) (90,50) (10,50)
    blind  2 x Ø6.6, 5 deep from the top face: (30,10) (70,10)
    boss   Ø30 x 15 on the top face at (50,30)
    bore   Ø14 hole through all, from the boss's top face (the benchmark's Hole1)

(The benchmark's R2 boss-root fillet is left out: it needs a picked edge, and
nothing on this sheet dimensions it.)

Hand values (T = 8):

    =========================  ======================  ==================
    dimension                  how                     value
    =========================  ======================  ==================
    overall width              left edge <-> right     100
    overall depth              front edge <-> back     60
    hole from left edge        edge -> centre (10,10)  10
    hole from front edge       edge -> centre (10,10)  10
    corner radius              R on the (95,55) arc    R5
    boss                       Ø on the r15 rim        Ø30
    hole callout, Ø9 holes     rim of (10,10)          4X Ø9 THRU
    hole callout, blind holes  rim of (30,10)          2X Ø6.6 x 5 DEEP
    hole callout, bore         rim of the r7 bore      Ø14 THRU
    =========================  ======================  ==================

Section A-A is cut by a horizontal line across the top view, snapped through
the bore's centre (y = 30). The cut face is the plate's 100 x T strip minus the
Ø14 bore, plus the boss's two 8 mm walls standing 15 above it:

    area = 100*T - 14*T + 2*(15 - 7)*15 = 86*T + 240  ->  928 mm^2 at T = 8,
                                                         1100 mm^2 at T = 10.
"""

from __future__ import annotations

import io
import math
import uuid
from itertools import pairwise
from pathlib import Path
from typing import Any, Literal

import pytest
from ezdxf.filemanagement import read as read_dxf
from geometry.drawings import evaluate_drawing_views, place_sheet
from geometry.drawings.compose import serialize_dxf, serialize_pdf, serialize_svg
from geometry.drawings.dimension_leaders import hits_ink
from geometry.drawings.dimensioning import (
    _annotation_text_rect,
    format_dimension_label,
)
from geometry.drawings.layout import (
    SvgRect,
    Vec2,
    _free_slot_anchor,
    _yup_rect,
    _YUpRect,
)
from geometry.features import evaluate_tree
from geometry.kernel.faces import face_signature_dto
from loft_wire.drawings import (
    ComposedLineEdge,
    ComposedMeasuredDimension,
    ComposeDrawingRequest,
    ComposedSheet,
    ComposedView,
    DrawingViewResult,
    EvaluateDrawingViewsResult,
)
from loft_wire.features import EdgeSignature, EvaluateTreeRequest

# pyright: reportPrivateUsage=false

_GOLDEN = Path(__file__).parent / "compose_drafter_goldens"
_PART = uuid.UUID("00000000-0000-0000-0000-0000000b7ac0")
_S1, _E1, _S2, _E2 = (f"00000000-0000-0000-0000-0000000000a{i}" for i in range(1, 5))
_BLIND_A = "00000000-0000-0000-0000-0000000000b1"
_BLIND_B = "00000000-0000-0000-0000-0000000000b2"
_BORE = "00000000-0000-0000-0000-0000000000b3"
_VIEWS = ["front", "top", "right", "iso"]
_TOL = 1e-6


# --- the part ----------------------------------------------------------------------
def _line(i: int, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    return {
        "id": f"l{i}",
        "kind": "line",
        "construction": False,
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _arc(
    i: int, c: tuple[float, float], a: tuple[float, float], b: tuple[float, float]
) -> dict[str, Any]:
    return {
        "id": f"a{i}",
        "kind": "arc",
        "construction": False,
        "center": {"x": c[0], "y": c[1]},
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _circle(i: int, c: tuple[float, float], r: float) -> dict[str, Any]:
    return {
        "id": f"c{i}",
        "kind": "circle",
        "construction": False,
        "center": {"x": c[0], "y": c[1]},
        "radius": r,
    }


def _sketch(fid: str, entities: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "entities": entities,
                "constraints": [],
                "plane": {"kind": "datum_plane", "plane": "XY"},
            },
        },
    }


def _extrude(fid: str, sketch: str, d: float) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": sketch},
                "distance_mm": d,
                "operation": "add",
                "direction": "normal",
            },
        },
    }


def _body_features(t: float) -> list[dict[str, Any]]:
    w, h, r = 100.0, 60.0, 5.0
    plate = [
        _line(1, (r, 0), (w - r, 0)),
        _arc(1, (w - r, r), (w - r, 0), (w, r)),
        _line(2, (w, r), (w, h - r)),
        _arc(2, (w - r, h - r), (w, h - r), (w - r, h)),
        _line(3, (w - r, h), (r, h)),
        _arc(3, (r, h - r), (r, h), (0, h - r)),
        _line(4, (0, h - r), (0, r)),
        _arc(4, (r, r), (0, r), (r, 0)),
    ]
    for i, c in enumerate([(10, 10), (90, 10), (90, 50), (10, 50)]):
        plate.append(_circle(i + 1, c, 4.5))
    boss = [_circle(1, (50, 30), 15.0)]
    return [
        _sketch(_S1, plate),
        _extrude(_E1, _S1, t),
        _sketch(_S2, boss),
        _extrude(_E2, _S2, t + 15.0),
    ]


def _top_face_ref(t: float, z: float | None = None) -> dict[str, Any]:
    evaluation = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {"part_id": _PART, "tree_version": 1, "features": _body_features(t)}
        )
    )
    assert evaluation.body is not None
    for face in evaluation.body.faces():
        sig = face_signature_dto(face)
        at = t if z is None else z
        if sig and sig.normal.z > 0.99 and abs(sig.centroid.z - at) < 1e-6:
            return {
                "kind": "subshape",
                "feature_id": _E1 if z is None else _E2,
                "subshape_type": "face",
                "selector": {
                    "selector_version": 1,
                    "signature": sig.model_dump(mode="json"),
                },
            }
    raise AssertionError("no plate top face")


def _features(t: float = 8.0) -> list[dict[str, Any]]:
    face = _top_face_ref(8.0)
    boss_top = _top_face_ref(8.0, 23.0)
    bore = {
        "id": _BORE,
        "feature": {
            "type": "hole",
            "version": 1,
            "params": {
                "face": boss_top,
                "position": {"x": 50.0, "y": 30.0, "z": t + 15.0},
                "diameter_mm": 14.0,
                "depth": {"kind": "through_all"},
                "type": {"kind": "simple"},
            },
        },
    }

    def blind(fid: str, x: float) -> dict[str, Any]:
        return {
            "id": fid,
            "feature": {
                "type": "hole",
                "version": 1,
                "params": {
                    "face": face,
                    "position": {"x": x, "y": 10.0, "z": t},
                    "diameter_mm": 6.6,
                    "depth": {"kind": "blind", "depth_mm": 5.0},
                    "type": {"kind": "simple"},
                },
            },
        }

    return [*_body_features(t), bore, blind(_BLIND_A, 30.0), blind(_BLIND_B, 70.0)]


# --- picking (what the sheet stores when the user clicks an edge) -------------------
def _request(
    dims: list[dict[str, Any]],
    t: float = 8.0,
    section: dict[str, Any] | None = None,
) -> ComposeDrawingRequest:
    views = _VIEWS + (["section"] if section is not None else [])
    return ComposeDrawingRequest.model_validate(
        {
            "part_id": _PART,
            "tree_version": 1,
            "features": _features(t),
            "views": views,
            "scale": {"numerator": 1, "denominator": 1},
            "dimensions": dims,
            "section_params": {} if section is None else {"4": section},
            "layout": {
                "size": "A3",
                "orientation": "landscape",
                "projection": "third_angle",
                "title": "Mounting bracket",
                "views": [
                    {
                        "projection": p,
                        "position": {"x_mm": 0.0, "y_mm": 0.0},
                        "auto_place": True,
                    }
                    for p in views
                ],
            },
            "format": "svg",
        }
    )


_TOP: list[Any] = []


def _top_edges() -> list[Any]:
    if not _TOP:
        result = evaluate_drawing_views(_request([]))
        _TOP.extend(
            e
            for v in result.views
            if v.view == "top"
            for e in v.edges
            if e.source_edge is not None
        )
    return _TOP


def _rim(x: float, y: float, r: float) -> dict[str, Any]:
    for e in _top_edges():
        s: EdgeSignature = e.source_edge
        if s.curve == "circle" and e.primitive == "circle":
            cx = (s.end_a.x + s.midpoint.x) / 2
            cy = (s.end_a.y + s.midpoint.y) / 2
            if abs(cx - x) < _TOL and abs(cy - y) < _TOL and abs(e.radius - r) < _TOL:
                return s.model_dump(mode="json")
    raise AssertionError(f"no rim at ({x}, {y}) r{r}")


def _corner_arc() -> dict[str, Any]:
    for e in _top_edges():
        c = e.center
        if (
            e.primitive == "arc"
            and c is not None
            and abs(c.x_mm - 95) < _TOL
            and abs(c.y_mm - 55) < _TOL
        ):
            return e.source_edge.model_dump(mode="json")
    raise AssertionError("no corner arc")


def _straight(axis: str, at: float) -> dict[str, Any]:
    for e in _top_edges():
        s: EdgeSignature = e.source_edge
        if s.curve == "line" and e.visible:
            a, b = getattr(s.end_a, axis), getattr(s.end_b, axis)
            if abs(a - at) < _TOL and abs(b - at) < _TOL:
                return s.model_dump(mode="json")
    raise AssertionError(f"no straight edge at {axis} = {at}")


def _dim(n: int, dimension: dict[str, Any]) -> dict[str, Any]:
    # Authored today, so stored with the drafting default (documents stamps
    # "auto" on every new dimension).
    return {
        "id": f"00000000-0000-0000-0000-{n:012d}",
        "view": "top",
        "dimension": {"precision": "auto", **dimension},
    }


def _dimensions() -> list[dict[str, Any]]:
    left, right = _straight("x", 0.0), _straight("x", 100.0)
    front, back = _straight("y", 0.0), _straight("y", 60.0)
    hole = _rim(10, 10, 4.5)
    return [
        _dim(
            1,
            {
                "type": "linear",
                "measurement": {
                    "mode": "edge_to_edge",
                    "edge_a": left,
                    "edge_b": right,
                },
            },
        ),
        _dim(
            2,
            {
                "type": "linear",
                "measurement": {
                    "mode": "edge_to_edge",
                    "edge_a": front,
                    "edge_b": back,
                },
            },
        ),
        _dim(
            3,
            {
                "type": "linear",
                "measurement": {"mode": "edge_to_centre", "edge": left, "centre": hole},
            },
        ),
        _dim(
            4,
            {
                "type": "linear",
                "measurement": {
                    "mode": "edge_to_centre",
                    "edge": front,
                    "centre": hole,
                },
            },
        ),
        _dim(5, {"type": "radius", "edge": _corner_arc()}),
        _dim(6, {"type": "diameter", "edge": _rim(50, 30, 15.0)}),
        _dim(7, {"type": "hole_callout", "edge": hole}),
        _dim(8, {"type": "hole_callout", "edge": _rim(30, 10, 3.3)}),
        _dim(9, {"type": "hole_callout", "edge": _rim(50, 30, 7.0)}),
    ]


_EXPECTED = {
    1: "100",
    2: "60",
    3: "10",
    4: "10",
    5: "R5",
    6: "Ø30",
    7: "4X Ø9 THRU",
    8: "2X Ø6.6 x 5 DEEP",
    9: "Ø14 THRU",
}


def _section(through: bool = True, y: float = 30.0) -> dict[str, Any]:
    return {
        "cut_line": {
            "parent": "top",
            "a": {"x_mm": -8.0, "y_mm": y},
            "b": {"x_mm": 108.0, "y_mm": y},
            "through": _rim(50, 30, 7.0) if through else None,
        },
        "label": "A",
    }


def _sheet(t: float = 8.0) -> tuple[EvaluateDrawingViewsResult, ComposedSheet]:
    request = _request(_dimensions(), t, _section())
    evaluation = evaluate_drawing_views(request)
    return evaluation, place_sheet(evaluation, request.dimensions, request.layout)


def _view(sheet: ComposedSheet, projection: str) -> ComposedView:
    return next(v for v in sheet.views if v.projection == projection)


def _result(evaluation: EvaluateDrawingViewsResult, view: str) -> DrawingViewResult:
    return next(v for v in evaluation.views if v.view == view)


def _stamped(sheet: ComposedSheet) -> dict[int, str]:
    return {
        uuid.UUID(str(d.dimension_id)).int: d.text.value
        for d in _view(sheet, "top").dimensions
        if isinstance(d, ComposedMeasuredDimension)
    }


def _area(loop: list[Any]) -> float:
    return 0.5 * sum(
        loop[i].x_mm * loop[(i + 1) % len(loop)].y_mm
        - loop[(i + 1) % len(loop)].x_mm * loop[i].y_mm
        for i in range(len(loop))
    )


# --- the dimensions -----------------------------------------------------------------
def test_the_bracket_is_dimensioned_with_the_hand_values() -> None:
    _, sheet = _sheet()
    assert _stamped(sheet) == _EXPECTED


def test_hole_callouts_measure_count_depth_and_thru() -> None:
    evaluation, _ = _sheet()
    holes = {
        uuid.UUID(str(d.id)).int: d.measured.hole
        for d in evaluation.dimensions
        if d.measured.hole is not None
    }
    assert holes[7] is not None and (holes[7].count, holes[7].thru) == (4, True)
    assert holes[7].diameter_mm == pytest.approx(9.0, abs=_TOL)
    assert holes[8] is not None and (holes[8].count, holes[8].thru) == (2, False)
    assert holes[8].depth_mm == pytest.approx(5.0, abs=_TOL)
    assert holes[9] is not None and (holes[9].count, holes[9].thru) == (1, True)


def test_a_callout_on_a_boss_is_refused_not_stamped() -> None:
    request = _request([_dim(1, {"type": "hole_callout", "edge": _rim(50, 30, 15.0)})])
    measured = evaluate_drawing_views(request).dimensions[0].measured
    assert measured.error is not None
    assert measured.error.code == "dimension_wrong_type"


def _composed_ink(view: ComposedView) -> list[tuple[Vec2, Vec2]]:
    """The view's drawn lines as sheet segments, straight off the composed edges."""
    segs: list[tuple[Vec2, Vec2]] = []
    for e in view.edges:
        if e.kind == "line":
            segs.append((Vec2(e.x1, e.y1), Vec2(e.x2, e.y2)))
        elif e.kind == "circle":
            pts = [
                Vec2(
                    e.cx + e.r * math.cos(k * math.pi / 24),
                    e.cy + e.r * math.sin(k * math.pi / 24),
                )
                for k in range(49)
            ]
            segs.extend(pairwise(pts))
        else:
            pts = [Vec2(p.x_mm, p.y_mm) for p in e.points]
            segs.extend(pairwise(pts))
    return segs


def test_no_value_is_stamped_on_the_part_or_on_another_value() -> None:
    """The benchmark's 90 and Ø9 sat across the boss: every value now stands on
    clear paper — off every drawn line of its view and off every other value."""
    _, sheet = _sheet()
    view = _view(sheet, "top")
    ink = _composed_ink(view)
    rects: list[SvgRect] = []
    for d in view.dimensions:
        assert isinstance(d, ComposedMeasuredDimension)
        rect = _annotation_text_rect(d)
        assert not hits_ink(rect, ink), d.text.value
        rects.append(rect)
    for i, a in enumerate(rects):
        for b in rects[i + 1 :]:
            overlap_w = min(a.max_x, b.max_x) - max(a.min_x, b.min_x)
            overlap_h = min(a.max_y, b.max_y) - max(a.min_y, b.min_y)
            assert overlap_w <= 0 or overlap_h <= 0


def test_the_overall_width_is_drawn_outside_the_part() -> None:
    """The 100 runs above or below the plate, witnessed from its edges, never
    through its holes (the benchmark's 90 ran across the boss)."""
    _, sheet = _sheet()
    view = _view(sheet, "top")
    width = next(
        d
        for d in view.dimensions
        if isinstance(d, ComposedMeasuredDimension) and d.text.value == "100"
    )
    line = next(ln for ln in width.lines if ln.role == "dimension")
    ys = [p.y1 for p in view.edges if p.kind == "line"]  # type: ignore[union-attr]
    assert line.y1 == pytest.approx(line.y2, abs=_TOL)
    assert line.y1 < min(ys) - 5 or line.y1 > max(ys) + 5
    assert abs(line.x2 - line.x1) == pytest.approx(100.0, abs=_TOL)


def test_dimensions_follow_the_plate_from_8_to_10() -> None:
    """The benchmark's edit (plate 8 -> 10): every dimension re-measures, the
    blind holes keep their depth and the through holes stay THRU."""
    _, sheet = _sheet(10.0)
    assert _stamped(sheet) == _EXPECTED


# --- section A-A --------------------------------------------------------------------
@pytest.mark.parametrize(("t", "area"), [(8.0, 928.0), (10.0, 1100.0)])
def test_section_through_the_bore_cuts_the_hand_area(t: float, area: float) -> None:
    evaluation, _ = _sheet(t)
    section = _result(evaluation, "section")
    assert section.error is None
    total = sum(
        _area(f.outer) + sum(_area(h) for h in f.holes) for f in section.section_faces
    )
    assert total == pytest.approx(area, abs=1e-3)
    assert {f.body for f in section.section_faces} == {0}


def test_the_cutting_line_is_drawn_on_the_top_view_with_letters() -> None:
    evaluation, sheet = _sheet()
    line = _result(evaluation, "section").section_line
    assert line is not None
    assert (line.parent, line.label) == ("top", "A")
    assert (line.ay, line.by) == pytest.approx((30.0, 30.0), abs=_TOL)
    # A horizontal line looks UP the parent sheet (+y in the view frame).
    assert (line.sight_x, line.sight_y) == pytest.approx((0.0, 1.0), abs=_TOL)
    top = _view(sheet, "top")
    assert len(top.section_lines) == 1
    drawn = top.section_lines[0]
    assert len(drawn.arrows) == 2 and len(drawn.letters) == 2
    assert drawn.thick and drawn.chain
    # In sheet space (y down) the arrows point UP: each tip above its base.
    for arrow, shaft in zip(drawn.arrows, drawn.shafts, strict=True):
        assert arrow[0].y < shaft.y1
    assert _view(sheet, "section").label == "SECTION A-A"
    # The line runs across the whole top view, 4 mm past its extents each side,
    # whatever ends were stored (a part that grows keeps a full-width line).
    xs = [x for e in top.edges if isinstance(e, ComposedLineEdge) for x in (e.x1, e.x2)]
    ends = [drawn.thick[0].x1, drawn.thick[1].x1]
    assert sorted(ends) == pytest.approx([min(xs) - 4.0, max(xs) + 4.0], abs=_TOL)


def test_the_section_lands_clear_of_the_title_block() -> None:
    """Benchmark e2e regression: on an A4 whose four views fill the left and top,
    the free-slot search dropped SECTION A-A centred below them, straight onto
    the title block. Below, flush with the views' left edge, is clear."""
    a4 = Vec2(297.0, 210.0)
    views = [_YUpRect(40.0, 60.0, 245.0, 175.0)]
    half = Vec2(50.0, 5.0)
    centre = _free_slot_anchor(half, views, a4)
    rect = _yup_rect(centre, half)
    block_left = 297.0 - 10.0 - 96.0
    block_top = 10.0 + 34.0
    assert rect.max_x <= block_left or rect.min_y >= block_top
    assert rect.max_y <= views[0].min_y and rect.min_x >= 10.0
    assert centre == Vec2(90.0, 31.0)


def test_a_section_measures_horizontal_and_vertical_in_its_own_frame() -> None:
    """Review fix: a vertical point-to-point on cut-line SECTION A-A measured in the
    TOP frame (the old fallback for "section"), so the plate's 8 mm thickness read
    0. The cut looks along +y, so the section is drawn in the front frame: vertical
    is z, and it reads the true 8, exactly as the front view does."""
    base = evaluate_drawing_views(_request([], 8.0, _section()))
    front = next(v for v in base.views if v.view == "front")
    riser = next(
        e.source_edge
        for e in front.edges
        if e.source_edge is not None
        and e.source_edge.curve == "line"
        and abs(e.source_edge.end_a.x - e.source_edge.end_b.x) < _TOL
        and abs(e.source_edge.end_a.y - e.source_edge.end_b.y) < _TOL
        and abs(abs(e.source_edge.end_a.z - e.source_edge.end_b.z) - 8.0) < _TOL
    )
    sig = riser.model_dump(mode="json")

    def p2p(n: int, view: str, orientation: str) -> dict[str, Any]:
        return {
            "id": f"00000000-0000-0000-0000-{n:012d}",
            "view": view,
            "dimension": {
                "type": "linear",
                "measurement": {
                    "mode": "point_to_point",
                    "a": {"signature": sig, "endpoint": "end_a"},
                    "b": {"signature": sig, "endpoint": "end_b"},
                    "orientation": orientation,
                },
            },
        }

    dims = [
        p2p(1, "section", "vertical"),
        p2p(2, "section", "horizontal"),
        p2p(3, "front", "vertical"),
    ]
    result = evaluate_drawing_views(_request(dims, 8.0, _section()))
    values = [d.measured.value for d in result.dimensions]
    assert values == pytest.approx([8.0, 0.0, 8.0], abs=_TOL)
    # A section that fails to build (its line misses the part) has no frame:
    # its horizontal / vertical dimensions refuse rather than read the top frame,
    # and the true-length (aligned) one still measures.
    missed = _section(through=False, y=200.0)
    failed = evaluate_drawing_views(
        _request([*dims[:2], p2p(4, "section", "aligned")], 8.0, missed)
    )
    assert next(v for v in failed.views if v.view == "section").error is not None
    codes = [
        d.measured.error.code if d.measured.error else None for d in failed.dimensions
    ]
    assert codes == ["dimension_not_placeable", "dimension_not_placeable", None]
    assert failed.dimensions[2].measured.value == pytest.approx(8.0, abs=_TOL)


@pytest.mark.parametrize(
    ("section", "caption"),
    [
        ({"plane": {"kind": "datum_plane", "plane": "XZ"}, "label": "C"}, "C"),
        ({"plane": {"kind": "datum_plane", "plane": "XZ"}}, "A"),
    ],
)
def test_a_datum_section_captions_its_own_letter(
    section: dict[str, Any], caption: str
) -> None:
    """Review fix: a datum section always captioned SECTION A-A, so two sheets'
    sections read alike. It now captions its letter (documents gives unlabelled
    ones the next free letter on read; a bare request falls back to A)."""
    request = _request([], 8.0, section)
    sheet = place_sheet(evaluate_drawing_views(request), [], request.layout)
    assert _view(sheet, "section").label == f"SECTION {caption}-{caption}"


def test_a_line_snapped_through_the_bore_follows_its_centre() -> None:
    """Authored at y = 20 but snapped through the bore: it cuts at the bore's
    centre, y = 30, which is where the hole IS on the current body."""
    request = _request([], 8.0, _section(y=20.0))
    line = _result(evaluate_drawing_views(request), "section").section_line
    assert line is not None
    assert (line.ay, line.by) == pytest.approx((30.0, 30.0), abs=_TOL)


def test_a_free_line_cuts_where_it_is_drawn() -> None:
    """Off-origin and off any hole: y = 10 runs through the two Ø9 holes and the
    two blind holes. Area = 100 x 8 - 2 x 9 x 8 - 2 x 6.6 x 5 = 590."""
    request = _request([], 8.0, _section(through=False, y=10.0))
    section = _result(evaluate_drawing_views(request), "section")
    assert section.error is None
    total = sum(
        _area(f.outer) + sum(_area(h) for h in f.holes) for f in section.section_faces
    )
    assert total == pytest.approx(800.0 - 144.0 - 66.0, abs=1e-3)


def test_a_lost_hole_reference_is_flagged_on_the_view() -> None:
    gone = dict(_rim(50, 30, 7.0))
    gone["end_a"] = {"x": 500.0, "y": 500.0, "z": 500.0}
    gone["midpoint"] = {"x": 486.0, "y": 500.0, "z": 500.0}
    gone["end_b"] = {"x": 500.0, "y": 500.0, "z": 500.0}
    gone["adjacent_faces"] = None
    gone["topo_name"] = None
    section = _section()
    section["cut_line"]["through"] = gone
    result = _result(evaluate_drawing_views(_request([], 8.0, section)), "section")
    assert result.error is not None
    assert result.error.code == "subshape_unresolved"


def test_a_slanted_line_is_the_typed_not_principal_error() -> None:
    section = _section(through=False)
    section["cut_line"]["b"] = {"x_mm": 108.0, "y_mm": 50.0}
    result = _result(evaluate_drawing_views(_request([], 8.0, section)), "section")
    assert result.error is not None
    assert result.error.code == "section_plane_not_principal"


# --- exports and determinism --------------------------------------------------------
def test_every_export_carries_the_callouts_and_the_section_letters() -> None:
    _, sheet = _sheet()
    svg = serialize_svg(sheet)
    for value in _EXPECTED.values():
        assert f">{value}</text>" in svg
    assert 'data-testid="drawing-section-line" data-label="A"' in svg
    assert ">SECTION A-A</text>" in svg
    pdf = serialize_pdf(sheet)
    assert b"4X \\3309 THRU" in pdf and b"SECTION A-A" in pdf
    doc = read_dxf(io.StringIO(serialize_dxf(sheet).decode("cp1252")))
    texts = {e.dxf.text for e in doc.modelspace().query("TEXT")}
    assert {"4X Ø9 THRU", "2X Ø6.6 x 5 DEEP", "Ø14 THRU", "A", "SECTION A-A"} <= texts


def test_the_sheet_composes_byte_identically_twice() -> None:
    _, first = _sheet()
    _, second = _sheet()
    assert serialize_svg(first) == serialize_svg(second)
    assert math.isfinite(first.width_mm)


def _golden_request() -> ComposeDrawingRequest:
    return ComposeDrawingRequest.model_validate_json(
        (_GOLDEN / "request.json").read_text(encoding="utf-8")
    )


def _golden_sheet() -> ComposedSheet:
    request = _golden_request()
    return place_sheet(
        evaluate_drawing_views(request), request.dimensions, request.layout
    )


def test_golden_request_is_the_bracket_of_this_module() -> None:
    assert _golden_request() == _request(_dimensions(), 8.0, _section())


@pytest.mark.parametrize("fmt", ["svg", "pdf", "dxf"])
def test_golden_sheet_is_byte_identical(fmt: str) -> None:
    sheet = _golden_sheet()
    if fmt == "svg":
        assert serialize_svg(sheet) == (_GOLDEN / "sheet.svg").read_text("utf-8")
    elif fmt == "pdf":
        assert serialize_pdf(sheet) == (_GOLDEN / "sheet.pdf").read_bytes()
    else:
        assert serialize_dxf(sheet) == (_GOLDEN / "sheet.dxf").read_bytes()


# --- number text (ISO 129-1 default; moved from test_drawings_compose) ----------
@pytest.mark.parametrize(
    ("dim_type", "value", "unit", "expected"),
    [
        # Dyadic ties: JS `toFixed` rounds half-UP, Python default rounds
        # half-to-even — the explicit-precision path must match the screen.
        ("linear", 0.0625, "mm", "0.063"),  # even→odd (half-even would give 0.062)
        ("diameter", 2.0625, "mm", "Ø2.063"),
        ("radius", 12.0625, "mm", "R12.063"),
    ],
)
def test_explicit_precision_rounds_half_up_like_tofixed(
    dim_type: str, value: float, unit: str, expected: str
) -> None:
    """An explicit precision stamps exactly that many places, half-up."""
    assert format_dimension_label(dim_type, value, unit, 3) == expected


@pytest.mark.parametrize(
    ("dim_type", "value", "unit", "precision", "expected"),
    [
        # The drafting default (ISO 129-1): 2 places, trailing zeros dropped.
        ("linear", 100.0, "mm", "auto", "100"),
        ("linear", 90.0000000001, "mm", "auto", "90"),
        ("diameter", 6.6, "mm", "auto", "Ø6.6"),
        ("radius", 2.125, "mm", "auto", "R2.13"),  # half-up at the 2nd place
        ("linear", 41.231056256, "mm", "auto", "41.23"),
        ("angular", 90.0, "deg", "auto", "90°"),
        ("angular", 22.25, "deg", "auto", "22.3°"),  # 1-dp tie, half-up
        ("linear", 0.004, "mm", "auto", "0"),
        # A dimension stored before precision existed prints as it always did:
        # 12.345 stays 12.345, never silently re-rounded to 12.35.
        ("linear", 12.345, "mm", None, "12.345"),
        ("linear", 40.0, "mm", None, "40.000"),
        ("angular", 90.0, "deg", None, "90.0°"),
        # An explicit precision keeps its zeros (a toleranced size reads 100.00).
        ("linear", 100.0, "mm", 2, "100.00"),
        ("linear", 100.0, "mm", 0, "100"),
        ("angular", 90.0, "deg", 1, "90.0°"),
    ],
)
def test_drafting_default_precision(
    dim_type: str,
    value: float,
    unit: str,
    precision: int | Literal["auto"] | None,
    expected: str,
) -> None:
    assert format_dimension_label(dim_type, value, unit, precision) == expected
