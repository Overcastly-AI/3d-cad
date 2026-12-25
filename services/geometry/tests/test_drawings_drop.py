"""A dimension prints where it was dropped (DRAW-DROP).

The web sends a drop as a distance from ``offset_anchor`` and the way it went; the
sheet must carry the dimension line there, for every kind, on every side of the view,
in a section and at any scale, on screen, in the SVG and in the PDF.
"""

# pyright: reportPrivateUsage=false

from __future__ import annotations

import math
import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from ezdxf.document import Drawing
from geometry.drawings import evaluate_drawing_views, place_sheet
from geometry.drawings.compose import serialize_dxf, serialize_pdf, serialize_svg
from loft_wire.drawings import (
    ComposedMeasuredDimension,
    ComposeDrawingRequest,
    ComposedSheet,
    ProjectedViewEdge,
)

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_drawings_section_dims as bench

_TOL = 1e-6


def _hole(edges: list[ProjectedViewEdge], x: float, y: float) -> ProjectedViewEdge:
    return next(
        e
        for e in edges
        if e.dimensionable
        and e.visible
        and e.primitive == "circle"
        and e.center is not None
        and math.hypot(e.center.x_mm - x, e.center.y_mm - y) < _TOL
        and e.radius is not None
        and abs(e.radius - 4.5) < _TOL
    )


def _linear(mode: str, **refs: Any) -> dict[str, Any]:
    return {"type": "linear", "measurement": {"mode": mode, **refs}}


def _kinds() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Every kind with a dimension line, and every kind that is a placed text."""
    result = evaluate_drawing_views(bench._request(bench._bracket()))
    top, cut = result.views[0].edges, result.views[1].edges
    left, right = (
        bench._pick(top, bench._upright_at(0.0)),
        bench._pick(top, bench._upright_at(100.0)),
    )
    front, back = (
        bench._pick(top, bench._flat_at(0.0)),
        bench._pick(top, bench._flat_at(60.0)),
    )
    a, b = _hole(top, 10, 10), _hole(top, 90, 50)
    ways = ("horizontal", "vertical", "aligned")
    on_top = [
        *(bench._length(e) for e in (left, right, front, back)),
        bench._across(left, right),
        bench._across(right, left),
        bench._across(front, back),
        _linear("edge_to_centre", edge=bench._sig(left), centre=bench._sig(b)),
        _linear("edge_to_centre", edge=bench._sig(back), centre=bench._sig(a)),
        *(
            _linear(
                "centre_to_centre", a=bench._sig(a), b=bench._sig(b), orientation=way
            )
            for way in ways
        ),
        *(
            _linear(
                "point_to_point",
                a=bench._end(front, False),
                b=bench._end(back, True),
                orientation=way,
            )
            for way in ways
        ),
    ]
    floor, boss_top = (
        bench._pick(cut, bench._flat_at(0.0, 20.0)),
        bench._pick(cut, bench._flat_at(25.0, 40.0)),
    )
    in_section = [
        bench._across(floor, bench._pick(cut, bench._flat_at(8.0, 20.0))),
        bench._across(floor, boss_top),
        bench._across(
            bench._pick(cut, bench._upright_at(0.0)),
            bench._pick(cut, bench._upright_at(100.0)),
        ),
        bench._diameter(bench._pick(cut, bench._upright_at(43.0))),
        bench._length(floor),
        bench._length(bench._pick(cut, bench._upright_at(0.0))),
        _linear(
            "point_to_point",
            a=bench._end(floor, False),
            b=bench._end(boss_top, True),
            orientation="horizontal",
        ),
    ]
    texts = [
        bench._diameter(a),
        {"type": "radius", "edge": bench._sig(a)},
        {"type": "hole_callout", "edge": bench._sig(a)},
        {"type": "angular", "edge_a": bench._sig(left), "edge_b": bench._sig(front)},
    ]
    listed = [{**bench._dim(i, d), "view": "top"} for i, d in enumerate(on_top)]
    listed += [bench._dim(len(listed) + i, d) for i, d in enumerate(in_section)]
    return listed, [
        {**bench._dim(80 + i, d), "view": "top"} for i, d in enumerate(texts)
    ]


def _placed(request: ComposeDrawingRequest, evaluation: Any) -> ComposedSheet:
    return place_sheet(evaluation, request.dimensions, request.layout)


def _measured(sheet: ComposedSheet) -> dict[str, ComposedMeasuredDimension]:
    found: dict[str, ComposedMeasuredDimension] = {}
    for view in sheet.views:
        for dim in view.dimensions:
            assert isinstance(dim, ComposedMeasuredDimension), dim
            found[str(dim.dimension_id)] = dim
    return found


def _ends(dim: ComposedMeasuredDimension) -> tuple[float, float, float, float]:
    line = next(ln for ln in dim.lines if ln.role == "dimension")
    return line.x1, line.y1, line.x2, line.y2


_NUM = r"(-?[\d.]+)"


def _printed(sheet: ComposedSheet) -> dict[str, list[tuple[float, ...]]]:
    """Every straight line of the SVG and of the PDF, in sheet mm (y down)."""
    svg = re.findall(
        rf'<line x1="{_NUM}" y1="{_NUM}" x2="{_NUM}" y2="{_NUM}"', serialize_svg(sheet)
    )
    stream = serialize_pdf(sheet).decode("latin-1")
    pdf = re.findall(rf"n {_NUM} {_NUM} m {_NUM} {_NUM} l S", stream)
    pt = 72 / 25.4  # the page is drawn y down already
    return {
        "svg": [tuple(map(float, ln)) for ln in svg],
        "pdf": [tuple(float(n) / pt for n in ln) for ln in pdf],
    }


@pytest.mark.parametrize("denominator", [1, 2])
def test_a_dimension_line_prints_where_it_was_dropped(denominator: int) -> None:
    kinds, _ = _kinds()

    def ask(dims: list[dict[str, Any]]) -> ComposeDrawingRequest:
        body = bench._request(bench._bracket(), dims=dims).model_dump(mode="json")
        body["scale"] = {"numerator": 1, "denominator": denominator}
        return ComposeDrawingRequest.model_validate(body)

    request = ask(kinds)
    evaluation = evaluate_drawing_views(request)
    auto = _measured(_placed(request, evaluation))
    assert len(auto) == len(kinds)

    for side in (1, -1):
        # The offset's sign and its direction are one fact: either way round.
        for sign in (1, -1):
            for distance in (18.4, 46.0):
                dropped: list[dict[str, Any]] = []
                want: dict[str, tuple[float, float, float, float]] = {}
                for dim in kinds:
                    x1, y1, x2, y2 = _ends(auto[dim["id"]])
                    at = auto[dim["id"]].offset_anchor
                    assert at is not None
                    length = math.hypot(x2 - x1, y2 - y1)
                    nx, ny = side * (y2 - y1) / length, side * (x1 - x2) / length
                    hx, hy = (x2 - x1) / 2, (y2 - y1) / 2
                    cx, cy = at.x_mm + nx * distance, at.y_mm + ny * distance
                    want[dim["id"]] = (cx - hx, cy - hy, cx + hx, cy + hy)
                    placement = {
                        "offset_mm": sign * distance,
                        "offset_toward": {"x_mm": sign * nx, "y_mm": sign * ny},
                    }
                    dropped.append(
                        {
                            **dim,
                            "dimension": {**dim["dimension"], "placement": placement},
                        }
                    )
                sheet = _placed(ask(dropped), evaluation)
                printed = _printed(sheet)
                for name, dim in _measured(sheet).items():
                    assert _ends(dim) == pytest.approx(want[name], abs=1e-6), name
                    for where, lines in printed.items():
                        assert any(
                            max(abs(p - q) for p, q in zip(ln, want[name], strict=True))
                            < 0.01
                            for ln in lines
                        ), (where, name)


def test_a_dimension_line_is_in_the_dxf_where_it_was_dropped(
    read_dxf: Callable[[bytes], Drawing],
) -> None:
    kinds, _ = _kinds()
    dropped = [
        {
            **dim,
            "dimension": {
                **dim["dimension"],
                "placement": {
                    "offset_mm": 27.5,
                    "offset_toward": {"x_mm": -0.6, "y_mm": -0.8},
                },
            },
        }
        for dim in kinds
    ]
    request = bench._request(bench._bracket(), dims=dropped)
    sheet = _placed(request, evaluate_drawing_views(request))
    drawn = [
        (e.dxf.start.x, e.dxf.start.y, e.dxf.end.x, e.dxf.end.y)
        for e in read_dxf(serialize_dxf(sheet)).modelspace()
        if e.dxftype() == "LINE"
    ]
    for dim in _measured(sheet).values():
        x1, y1, x2, y2 = _ends(dim)
        # DXF is y up.
        want = (x1, sheet.height_mm - y1, x2, sheet.height_mm - y2)
        assert any(
            max(abs(p - q) for p, q in zip(ln, want, strict=True)) < 0.01
            for ln in drawn
        ), dim.dimension_id


def test_a_placed_text_prints_where_it_was_dropped() -> None:
    _, kinds = _kinds()
    for dx, dy in ((25.0, -14.0), (-25.0, -14.0), (-25.0, 14.0), (25.0, 14.0)):
        dims = [
            {
                **dim,
                "dimension": {
                    **dim["dimension"],
                    "placement": {"text_offset": {"x_mm": dx, "y_mm": dy}},
                },
            }
            for dim in kinds
        ]
        request = bench._request(bench._bracket(), dims=dims)
        placed = _measured(_placed(request, evaluate_drawing_views(request)))
        assert len(placed) == len(kinds)
        for dim in placed.values():
            assert dim.text_anchor is not None and dim.offset_anchor is None
            assert (dim.text.x, dim.text.y) == pytest.approx(
                (dim.text_anchor.x_mm + dx, dim.text_anchor.y_mm + dy), abs=1e-6
            )


def test_an_offset_without_a_direction_is_away_from_the_view_centre() -> None:
    """What every drawing stored before ``offset_toward`` carries."""
    kinds, _ = _kinds()
    left = {**kinds[0]["dimension"], "placement": {"offset_mm": 20.0}}
    request = bench._request(bench._bracket(), dims=[{**kinds[0], "dimension": left}])
    (dim,) = _measured(_placed(request, evaluate_drawing_views(request))).values()
    assert dim.offset_anchor is not None
    assert _ends(dim)[0] == pytest.approx(dim.offset_anchor.x_mm - 20.0, abs=1e-6)
