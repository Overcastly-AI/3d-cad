"""Tolerances on dimensions placed by picking: a section's sizes, a bore's walls, an
assembly's parts, with several sections on the sheet and a view at its own scale.

A tolerance is printed from the measured size, so the number under it has to be the one
the view draws, and the stacked figures must be clear of the dimension's own line and of
the hatching, in every file format.
"""

# pyright: reportPrivateUsage=false

from __future__ import annotations

import math
import re
import sys
import uuid
from pathlib import Path
from typing import Any

import pytest
from geometry.drawings import evaluate_drawing_views, place_sheet
from geometry.drawings.assembly_project import compose_drawing_evaluation
from geometry.drawings.compose import serialize_svg
from geometry.drawings.dim_label import text_half_extent
from geometry.drawings.text_break import value_box, value_break
from loft_wire.drawings import (
    ComposedDimLine,
    ComposedMeasuredDimension,
    ComposeDrawingRequest,
    ComposedSheet,
    ProjectedViewEdge,
)

sys.path.insert(0, str(Path(__file__).parent))
from test_drawings_compose_assembly import (
    _front_edges,
    _sheet,
    _twins,
    _upright,
    _with_dimension,
)
from test_drawings_section_dims import (
    _across,
    _bracket,
    _diameter,
    _flat_at,
    _pick,
    _request,
    _section,
    _upright_at,
)
from test_drawings_setup import _assert_every_output_prints

_A, _B = str(uuid.UUID(int=0xA)), str(uuid.UUID(int=0xB))
_DEVIATION = {"type": "deviation", "upper": 0.1, "lower": -0.05}
_LIMITS = {"type": "limits", "upper": 0.1, "lower": -0.05}
_FIT = {"type": "fit", "fit": "H7", "show": "deviations"}


def _two_sections(
    dims: list[tuple[str, dict[str, Any]]], *, plate: float = 8.0, b_scale: int = 1
) -> ComposeDrawingRequest:
    """The bracket's top view with section A through the bore (y = 30) and section B
    through a pair of its Ø9 holes (y = 10), B drawn at 1:``b_scale``."""
    raw: dict[str, Any] = _request(
        _bracket(plate), 30.0, views=("top", "section", "section")
    ).model_dump(mode="json")
    own = {"numerator": 1, "denominator": b_scale}
    line = raw["section_params"]["1"]
    low = {end: {**line["cut_line"][end], "y_mm": 10.0} for end in ("a", "b")}
    raw["section_params"] = {
        "1": {**line, "label": "A"},
        "2": {**line, "label": "B", "cut_line": {**line["cut_line"], **low}},
    }
    raw["view_ids"] = [str(uuid.UUID(int=1)), _A, _B]
    raw["view_scales"] = {"2": own}
    raw["layout"].update(size="A1", scale={"numerator": 1, "denominator": 1})
    for view, view_id in zip(raw["layout"]["views"], (None, _A, _B), strict=True):
        view.update(view_id=view_id, aligned=True)
    raw["layout"]["views"][2]["scale"] = own
    raw["dimensions"] = [
        {
            "id": str(uuid.UUID(int=i)),
            "view": "section",
            "view_id": view_id,
            "dimension": {"precision": "auto", **dimension},
        }
        for i, (view_id, dimension) in enumerate(dims)
    ]
    return ComposeDrawingRequest.model_validate(raw)


def _compose(request: ComposeDrawingRequest) -> ComposedSheet:
    return place_sheet(
        evaluate_drawing_views(request), request.dimensions, request.layout
    )


def _on(sheet: ComposedSheet, view_id: str) -> list[ComposedMeasuredDimension]:
    (view,) = [v for v in sheet.views if v.view_id == uuid.UUID(view_id)]
    assert all(isinstance(d, ComposedMeasuredDimension) for d in view.dimensions)
    return [d for d in view.dimensions if isinstance(d, ComposedMeasuredDimension)]


def _drawn_span(dim: ComposedMeasuredDimension) -> float:
    """How far apart (mm of paper) the two witnessed features are."""
    (line,) = [ln for ln in dim.lines if ln.role == "dimension"]
    return math.hypot(line.x2 - line.x1, line.y2 - line.y1)


def _inked(line: ComposedDimLine, dim: ComposedMeasuredDimension) -> list[float]:
    """The lengths along *line* at which it is drawn, a tenth of a millimetre apart."""
    length = math.hypot(line.x2 - line.x1, line.y2 - line.y1)
    dash = value_break(line, dim.text)
    steps = [i * 0.1 for i in range(int(length * 10) + 1)]
    if dash is None:
        return steps
    return [s for s in steps if s <= dash[0] or s >= dash[0] + dash[1]]


def _assert_figures_are_clear(dim: ComposedMeasuredDimension) -> None:
    """None of the dimension's own lines runs through any of its figures."""
    turn = math.radians(-dim.text.angle)
    half = text_half_extent(dim.text.value, dim.text.runs)
    for line in dim.lines:
        length = math.hypot(line.x2 - line.x1, line.y2 - line.y1)
        for s in _inked(line, dim) if length else []:
            dx = line.x1 + (line.x2 - line.x1) * s / length - dim.text.x
            dy = line.y1 + (line.y2 - line.y1) * s / length - dim.text.y
            u = dx * math.cos(turn) - dy * math.sin(turn)
            v = dx * math.sin(turn) + dy * math.cos(turn)
            # The box is the figures and a margin; the ink stays off the figures.
            assert abs(u) > half.x - 0.9 or abs(v) > half.y - 0.7, (dim.text.value, s)


@pytest.fixture(scope="module")
def picked() -> dict[str, dict[str, Any]]:
    """What clicks on each section store."""
    a, b = _section(_bracket()), _section(_bracket(), 10.0)

    def thick(edges: list[ProjectedViewEdge], x: float) -> dict[str, Any]:
        return _across(_pick(edges, _flat_at(0, x)), _pick(edges, _flat_at(8.0, x)))

    return {
        "a thickness": thick(a, 20.0),
        "a bore": _diameter(_pick(a, _upright_at(43.0))),
        "b thickness": thick(b, 50.0),
        "b hole": _diameter(_pick(b, _upright_at(5.5))),
        "b pitch": _across(_pick(b, _upright_at(5.5)), _pick(b, _upright_at(85.5))),
    }


def test_tolerances_print_on_the_sizes_picked_on_each_section(
    picked: dict[str, dict[str, Any]],
) -> None:
    dims = [
        (_A, {**picked["a thickness"], "tolerance": _DEVIATION}),
        (_A, {**picked["a bore"], "tolerance": _FIT}),
        (_B, {**picked["b thickness"], "tolerance": _LIMITS}),
        (_B, {**picked["b hole"], "tolerance": _DEVIATION}),
        (_B, {**picked["b pitch"], "tolerance": _LIMITS}),
    ]
    for plate, scale in ((8.0, 1), (8.0, 2), (10.0, 2)):
        sheet = _compose(_two_sections(dims, plate=plate, b_scale=scale))
        t = f"{plate:.0f}"
        assert [d.text.value for d in _on(sheet, _A)] == [
            f"{t} +0.10/-0.05",
            "Ø14 H7 (+0.018/0)",
        ]
        on_b = _on(sheet, _B)
        assert [d.text.value for d in on_b] == [
            f"{t}.10/{plate - 0.05:.2f}",
            "Ø9 +0.10/-0.05",
            "80.10/79.95",
        ]
        # Drawn at the view's own scale, measured at none.
        spans = [_drawn_span(d) * scale for d in on_b]
        assert spans == pytest.approx([plate, 9.0, 80.0], abs=1e-6)
        _assert_every_output_prints(sheet)
        for dim in [*_on(sheet, _A), *on_b]:
            assert not dim.foreshortened
            _assert_figures_are_clear(dim)


def test_the_hatching_clears_the_whole_stack(
    picked: dict[str, dict[str, Any]],
) -> None:
    """Hatching stops for the figures, deviations included, not for one line's
    height only."""
    dims = [(_A, {**picked["a bore"], "tolerance": _FIT})]
    sheet = _compose(_two_sections(dims))
    (dim,) = _on(sheet, _A)
    w, h = value_box(dim.text)
    half = text_half_extent(dim.text.value, dim.text.runs)
    assert h > 2 * half.y - 1.4 > 3.0
    svg = serialize_svg(sheet)
    [clearing] = re.findall(
        r'<rect [^>]*width="([^"]+)" height="([^"]+)"[^>]*rotate', svg
    )
    assert [float(n) for n in clearing] == pytest.approx([w, h], abs=1e-3)


def test_a_basic_size_keeps_its_frame_whole(picked: dict[str, dict[str, Any]]) -> None:
    dims = [(_A, {**picked["a bore"], "tolerance": {"type": "basic"}})]
    sheet = _compose(_two_sections(dims))
    (dim,) = _on(sheet, _A)
    assert [ln.role for ln in dim.lines].count("box") == 4
    drawn = serialize_svg(sheet).split('data-testid="drawing-dimension"')[1]
    drawn = drawn[: drawn.index("</g>")]
    whole = [ln for ln in re.findall("<line [^>]*>", drawn) if "dasharray" not in ln]
    assert len(whole) >= 4


def test_a_tolerance_prints_on_an_assembly_distance() -> None:
    pair = _twins((1, -40.0), (2, 0.0))
    edges = _front_edges(pair)
    payload = _with_dimension(pair, _upright(edges, -45.0), _upright(edges, 5.0))
    payload["dimensions"][0]["id"] = str(uuid.UUID(int=1))
    payload["dimensions"][0]["dimension"].update(precision="auto", tolerance=_LIMITS)
    sheet = _sheet(payload)
    ((dim,),) = [v.dimensions for v in sheet.views]
    assert isinstance(dim, ComposedMeasuredDimension)
    assert dim.text.value == "50.10/49.95"
    _assert_figures_are_clear(dim)
    _assert_every_output_prints(sheet)


def test_an_assembly_view_at_its_own_scale_measures_the_same() -> None:
    pair = _twins((1, -40.0), (2, 0.0))
    edges = _front_edges(pair)
    payload = _with_dimension(pair, _upright(edges, -45.0), _upright(edges, 5.0))
    payload["view_scales"] = {"0": {"numerator": 1, "denominator": 2}}
    request = ComposeDrawingRequest.model_validate(payload)
    result = compose_drawing_evaluation(request)
    ((front,), (dim,)) = result.views, result.dimensions
    assert dim.measured.value == pytest.approx(50.0, abs=1e-9)
    xs = [x for e in front.edges for x in (e.start.x_mm, e.end.x_mm)]
    assert max(xs) - min(xs) == pytest.approx(25.0, abs=1e-6)
