"""Changing a sheet after it is laid out: its size, its scale, a view's own scale and
alignment. A printed value never depends on any of them.

The part is the drafter bracket (``test_drawings_drafter``): 100 x 60 x 8 with four
Ø9 holes, a Ø30 boss, a Ø14 bore and two blind Ø6.6 holes.
"""

# pyright: reportPrivateUsage=false

from __future__ import annotations

import io
import sys
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from ezdxf.filemanagement import read as read_dxf
from geometry.drawings import evaluate_drawing_views, place_sheet, serialize_svg
from geometry.drawings.compose import serialize_dxf, serialize_pdf
from geometry.drawings.dimensioning import _annotation_text_rect
from geometry.drawings.fit import _geometry_box, fit_sheet, is_clear
from geometry.drawings.layout import SvgRect
from geometry.drawings.section_place import (
    annotation_ink,
    letter_box,
    overlap,
    segment_hits,
)
from loft_wire.drawings import (
    ComposedMeasuredDimension,
    ComposeDrawingRequest,
    ComposedSheet,
    ComposedView,
)

sys.path.insert(0, str(Path(__file__).parent))
from test_drawings_drafter import (
    _corner_arc,
    _dim,
    _dimensions,
    _request,
    _rim,
    _section,
    _straight,
)

Scale = tuple[int, int]


def _linear(**measurement: Any) -> dict[str, Any]:
    return {"type": "linear", "measurement": measurement}


def _every_dimension() -> list[dict[str, Any]]:
    """Each dimension type, linear mode, tolerance type and way to place a text."""
    left, front = _straight("x", 0.0), _straight("y", 0.0)
    a, b = _rim(10, 10, 4.5), _rim(90, 50, 4.5)
    bore, blind = _rim(50, 30, 7.0), _rim(30, 10, 3.3)
    beside = {"offset_mm": 0.0, "text_offset": {"x_mm": 30.0, "y_mm": -20.0}}
    return [
        *_dimensions(),
        _dim(10, {"type": "angular", "edge_a": left, "edge_b": front}),
        _dim(11, _linear(mode="edge_length", edge=left)),
        _dim(
            12,
            _linear(
                mode="point_to_point",
                a={"signature": left, "endpoint": "end_a"},
                b={"signature": front, "endpoint": "end_b"},
            ),
        ),
        *(
            _dim(
                13 + i,
                _linear(mode="centre_to_centre", a=a, b=b, orientation=way),
            )
            for i, way in enumerate(("aligned", "horizontal", "vertical"))
        ),
        _dim(16, {"type": "diameter", "edge": bore, "placement": beside}),
        _dim(17, {"type": "radius", "edge": _corner_arc(), "placement": beside}),
        _dim(
            18,
            {
                "type": "diameter",
                "edge": bore,
                "tolerance": {"type": "fit", "fit": "H7", "show": "deviations"},
            },
        ),
        _dim(
            19,
            {
                "type": "diameter",
                "edge": blind,
                "tolerance": {"type": "limits", "upper": 0.05, "lower": -0.1},
            },
        ),
        _dim(
            20,
            {
                **_linear(mode="edge_length", edge=front),
                "placement": {"offset_mm": -14.0},
                "tolerance": {"type": "deviation", "upper": 0.1, "lower": -0.05},
            },
        ),
        _dim(
            21,
            {
                "type": "angular",
                "edge_a": left,
                "edge_b": front,
                "tolerance": {"type": "symmetric", "plus_minus": 0.5, "unit": "deg"},
                "placement": beside,
            },
        ),
    ]


def _raw(
    dims: list[dict[str, Any]],
    *,
    scale: Scale = (1, 1),
    size: str = "A3",
    unit: str | None = None,
    sections: int = 1,
) -> dict[str, Any]:
    """The drafter's sheet as it is stored today: aligned views, its own scale."""
    raw: dict[str, Any] = _request(dims, 8.0, _section()).model_dump(mode="json")
    own = {"numerator": scale[0], "denominator": scale[1]}
    raw["scale"] = raw["layout"]["scale"] = own
    raw["layout"].update(size=size, dimension_unit=unit)
    raw["view_ids"] = [str(UUID(int=i + 1)) for i in range(5)]
    for view, view_id in zip(raw["layout"]["views"], raw["view_ids"], strict=True):
        view["aligned"] = True
        view["scale"] = own
        view["view_id"] = view_id if view["projection"] == "section" else None
    if sections == 0:
        raw["views"].pop()
        raw["view_ids"].pop()
        raw["layout"]["views"].pop()
        raw["section_params"] = {}
    return raw


def _compose(raw: dict[str, Any]) -> ComposedSheet:
    request = ComposeDrawingRequest.model_validate(raw)
    return place_sheet(
        evaluate_drawing_views(request),
        request.dimensions,
        request.layout,
        request.annotations,
    )


def _view(sheet: ComposedSheet, projection: str) -> ComposedView:
    return next(v for v in sheet.views if v.projection == projection)


def _measured(sheet: ComposedSheet) -> dict[int, ComposedMeasuredDimension]:
    return {
        int(str(d.dimension_id)[-12:]): d
        for v in sheet.views
        for d in v.dimensions
        if isinstance(d, ComposedMeasuredDimension)
    }


def _printed(sheet: ComposedSheet) -> dict[int, list[str]]:
    return {
        n: [r.text for r in d.text.runs] or [d.text.value]
        for n, d in _measured(sheet).items()
    }


def _assert_every_output_prints(sheet: ComposedSheet) -> None:
    svg = serialize_svg(sheet)
    pdf = serialize_pdf(sheet).decode("latin-1")
    dxf = read_dxf(io.StringIO(serialize_dxf(sheet).decode("cp1252")))
    in_dxf = [e.dxf.text for e in dxf.modelspace().query("TEXT")]
    for runs in _printed(sheet).values():
        for text in runs:
            escaped = text.replace("(", "\\(").replace(")", "\\)")
            octal = "".join(c if ord(c) < 128 else f"\\{ord(c):03o}" for c in escaped)
            assert f">{text}</text>" in svg
            assert f"({octal}) Tj" in pdf
            assert text in in_dxf


# --- values ------------------------------------------------------------------------


@pytest.mark.parametrize("unit", ["mm", "in"])
def test_a_printed_value_never_depends_on_the_scale(unit: str) -> None:
    dims = _every_dimension()
    drawn = _compose(_raw(dims, unit=unit, size="A1"))
    full = _printed(drawn)
    assert len(full) == len(dims)
    if unit == "mm":
        assert full[1] == ["100"]
        assert full[10] == ["90°"]
        assert full[14] == ["80"]
        assert full[15] == ["40"]
        assert _measured(drawn)[18].text.value == "Ø14 H7 (+0.018/0)"
    for scale in ((1, 2), (2, 1), (1, 5)):
        sheet = _compose(_raw(dims, unit=unit, size="A1", scale=scale))
        assert _printed(sheet) == full, scale
        assert sheet.scale_label == f"{scale[0]}:{scale[1]}"
        _assert_every_output_prints(sheet)


def test_a_view_with_its_own_scale_says_so_and_keeps_its_values() -> None:
    dims = _every_dimension()
    raw = _raw(dims, size="A2")
    full = _compose(raw)
    half = {"numerator": 1, "denominator": 2}
    raw["view_scales"] = {"1": half}
    raw["layout"]["views"][1]["scale"] = half
    sheet = _compose(raw)
    assert _printed(sheet) == _printed(full)
    assert sheet.scale_label == "1:1"
    top = _view(sheet, "top")
    assert (top.label, top.scale_label) == ("TOP (1:2)", "1:2")
    assert _view(sheet, "front").scale_label is None
    box, was = _geometry_box(top), _geometry_box(_view(full, "top"))
    assert box is not None and was is not None
    assert box.max_x - box.min_x == pytest.approx((was.max_x - was.min_x) / 2)
    _assert_every_output_prints(sheet)
    svg, pdf = serialize_svg(sheet), serialize_pdf(sheet).decode("latin-1")
    assert "TOP (1:2)" in svg and "TOP \\(1:2\\)" in pdf
    # The cutting line runs through the bore at the parent's scale.
    line = top.section_lines[0]
    y = top.anchor.y_mm
    assert all(abs(s.y1 - y) < 1e-6 for s in line.thick)


def test_a_placed_text_keeps_its_distance_from_the_feature() -> None:
    def offsets(**setup: Any) -> list[tuple[float, float]]:
        placed = _measured(_compose(_raw(_every_dimension(), **setup)))
        out: list[tuple[float, float]] = []
        for n in (16, 17, 21):
            dim = placed[n]
            assert dim.text_anchor is not None
            out.append(
                (dim.text.x - dim.text_anchor.x_mm, dim.text.y - dim.text_anchor.y_mm)
            )
        return out

    for setup in ({"size": "A4"}, {"size": "A1", "scale": (2, 1)}, {"scale": (1, 5)}):
        for dx, dy in offsets(**setup):
            assert (dx, dy) == (pytest.approx(30.0), pytest.approx(-20.0))


# --- alignment ---------------------------------------------------------------------


def _pin(raw: dict[str, Any], i: int, x: float, y: float, aligned: bool = True) -> None:
    raw["layout"]["views"][i].update(
        auto_place=False, aligned=aligned, position={"x_mm": x, "y_mm": y}
    )


def test_projected_views_stay_in_line_with_the_front_view() -> None:
    raw = _raw([], size="A2", sections=0)
    _pin(raw, 0, 150.0, 120.0)
    _pin(raw, 1, 300.0, 260.0)
    _pin(raw, 2, 400.0, 300.0)
    sheet = _compose(raw)
    front, top, right = (_view(sheet, p) for p in ("front", "top", "right"))
    assert top.anchor.x_mm == pytest.approx(front.anchor.x_mm)
    assert right.anchor.y_mm == pytest.approx(front.anchor.y_mm)
    assert top.anchor.y_mm == pytest.approx(420 - 260)
    assert right.anchor.x_mm == pytest.approx(400)
    assert [v.aligned_axis for v in (front, top, right)] == [None, "x", "y"]
    _pin(raw, 1, 300.0, 260.0, aligned=False)
    free = _view(_compose(raw), "top")
    assert (free.anchor.x_mm, free.aligned_axis) == (pytest.approx(300.0), None)


def test_a_view_returned_to_its_place_sits_beside_a_front_view_that_was_moved() -> None:
    raw = _raw([], size="A2", sections=0)
    _pin(raw, 0, 200.0, 120.0)
    sheet = _compose(raw)
    boxes = {v.projection: _geometry_box(v) for v in sheet.views}
    front, top, right = (boxes[p] for p in ("front", "top", "right"))
    assert front is not None and top is not None and right is not None
    assert front.min_y - top.max_y == pytest.approx(24.0)
    assert right.min_x - front.max_x == pytest.approx(24.0)
    assert sheet.layout_issues == []


def test_a_section_shares_its_parents_line() -> None:
    raw = _raw([], size="A2")
    _pin(raw, 4, 90.0, 60.0)
    sheet = _compose(raw)
    section, top = _view(sheet, "section"), _view(sheet, "top")
    assert section.aligned_axis == "x"
    assert section.anchor.x_mm == pytest.approx(top.anchor.x_mm)
    _pin(raw, 4, 90.0, 60.0, aligned=False)
    assert _view(_compose(raw), "section").anchor.x_mm == pytest.approx(90.0)


# --- sections and their marks ------------------------------------------------------


@pytest.mark.parametrize("size", ["A3", "A2", "ANSI_B"])
@pytest.mark.parametrize("convention", ["third_angle", "first_angle"])
def test_a_new_section_lands_clear_of_everything(size: str, convention: str) -> None:
    raw = _raw(_dimensions(), size=size, scale=(1, 2) if size != "A2" else (1, 1))
    raw["layout"]["projection"] = convention
    sheet = _compose(raw)
    section = _view(sheet, "section")
    box = _geometry_box(section)
    assert box is not None
    assert section.aligned_axis == "x"
    for view in sheet.views:
        if view is not section:
            other = _geometry_box(view)
            assert other is not None and not overlap(box, other), view.projection
    others = annotation_ink([v for v in sheet.views if v is not section])
    assert not others.hits(box)
    tb = sheet.title_block
    assert not overlap(box, SvgRect(tb.x, tb.y, tb.x + tb.width, tb.y + tb.height))
    assert not [i for i in sheet.layout_issues if "section" in i.views]


@pytest.mark.parametrize("scale", [(1, 1), (1, 2), (2, 1)])
def test_section_letters_and_arrows_clear_the_view_and_its_dimensions(
    scale: Scale,
) -> None:
    top = _view(_compose(_raw(_dimensions(), size="A1", scale=scale)), "top")
    outline = _geometry_box(top)
    assert outline is not None
    [line] = top.section_lines
    texts = [
        _annotation_text_rect(d)
        for d in top.dimensions
        if isinstance(d, ComposedMeasuredDimension)
    ]
    strokes = [
        (ln.x1, ln.y1, ln.x2, ln.y2)
        for d in top.dimensions
        if isinstance(d, ComposedMeasuredDimension)
        for ln in d.lines
    ]
    marks = [letter_box(p) for p in line.letters]  # type: ignore[arg-type]
    marks += [
        SvgRect(
            min(s.x1, s.x2) - 0.3,
            min(s.y1, s.y2) - 0.3,
            max(s.x1, s.x2) + 0.3,
            max(s.y1, s.y2) + 0.3,
        )
        for s in [*line.thick, *line.shafts]
    ]
    assert len(line.letters) == 2
    for mark in marks:
        assert not overlap(mark, outline)
        assert not any(overlap(mark, t) for t in texts)
        assert not any(segment_hits(*s, mark) for s in strokes)


# --- fit ---------------------------------------------------------------------------


def _fit(raw: dict[str, Any]) -> tuple[Any, ComposeDrawingRequest]:
    request = ComposeDrawingRequest.model_validate(raw)

    def compose(evaluation: Any, layout: Any, notes: Any, dims: Any) -> ComposedSheet:
        return place_sheet(evaluation, dims, layout, notes)

    return fit_sheet(request, evaluate_drawing_views(request), compose), request


def test_an_offered_fit_really_fits() -> None:
    dims = _dimensions()
    raw = _raw(dims, size="A4", scale=(2, 1))
    assert not is_clear(_compose(raw))
    fit, _ = _fit(raw)
    assert not fit.fits
    for option in (fit.by_size, fit.by_scale):
        assert option is not None
        scale = (option.scale.numerator, option.scale.denominator)
        taken = _raw(dims, size=option.size, scale=scale)
        assert is_clear(_compose(taken))
    assert fit.by_size is not None and fit.by_size.scale.numerator == 2
    assert fit.by_scale is not None and fit.by_scale.size == "A4"


def _note(raw: dict[str, Any], x: float, y: float) -> None:
    position = {"x_mm": x, "y_mm": y}
    raw["annotations"] = [
        {"type": "note", "text": "HEAT TREAT 58-62 HRC", "position": position}
    ]


def _far_bore(dx: float, dy: float) -> dict[str, Any]:
    offset = {"x_mm": dx, "y_mm": dy}
    edge = _rim(50, 30, 7.0)
    placement = {"text_offset": offset}
    return _dim(1, {"type": "diameter", "edge": edge, "placement": placement})


def test_a_fit_never_puts_a_note_off_the_sheet_or_over_the_title_block() -> None:
    """At 1:2 the bracket fits A4; a note in A3's lower right corner does not."""
    raw = _raw([], scale=(1, 2))
    fit, _ = _fit(raw)
    assert fit.by_size is not None and fit.by_size.size == "A4"
    _note(raw, 330.0, 230.0)
    fit, _ = _fit(raw)
    assert fit.fits
    assert fit.by_size is None or fit.by_size.size == "A3"
    # Beside the views it goes along.
    _note(raw, 75.0, 60.0)
    fit, _ = _fit(raw)
    assert fit.by_size is not None and fit.by_size.size == "A4"


def test_a_far_text_stops_at_the_border_and_is_back_on_larger_paper() -> None:
    dims = [_far_bore(195.0, 0.0)]
    large = _measured(_compose(_raw(dims, size="A1", scale=(1, 2))))[1]
    assert large.text_anchor is not None
    assert large.text.x - large.text_anchor.x_mm == pytest.approx(195.0)
    small = _compose(_raw(dims, size="A4", scale=(1, 2)))
    text = _annotation_text_rect(_measured(small)[1])
    assert text.max_x == pytest.approx(small.width_mm - small.margin_mm)
    assert "off_sheet" not in [i.code for i in small.layout_issues]


@pytest.mark.parametrize(
    ("at", "code", "says"),
    [
        ((380.0, 100.0), "off_sheet", "PAST THE RIGHT BORDER"),
        ((100.0, 11.0), "off_sheet", "PAST THE TOP BORDER"),
        ((345.0, 270.0), "views_overlap", "RUNS INTO THE TITLE BLOCK"),
    ],
)
def test_a_note_off_the_border_or_on_the_title_block_is_reported(
    at: tuple[float, float], code: str, says: str
) -> None:
    raw = _raw([], scale=(1, 2))
    assert _compose(raw).layout_issues == []
    _note(raw, *at)
    [issue] = _compose(raw).layout_issues
    assert (issue.code, issue.views) == (code, [])
    assert issue.message.startswith('NOTE "HEAT TREAT 58-62 HRC" RUNS')
    assert says in issue.message


def test_a_dimension_or_section_mark_off_the_sheet_is_reported() -> None:
    old = _far_bore(0.0, 0.0)
    old["dimension"]["placement"] = {"text_pos": {"x_mm": 415.0, "y_mm": 60.0}}
    [issue] = _compose(_raw([old], scale=(1, 2))).layout_issues
    assert (issue.code, issue.views) == ("off_sheet", ["top"])
    assert issue.message.startswith("DIMENSION Ø14 RUNS")
    raw = _raw([], scale=(1, 2))
    # The front view by the left border: the top view's cutting line ends past it.
    _pin(raw, 0, 36.0, 120.0)
    messages = [i.message for i in _compose(raw).layout_issues]
    assert any(m.startswith("SECTION MARK A RUNS") for m in messages), messages


def test_a_sheet_that_fits_is_left_alone() -> None:
    fit, _ = _fit(_raw(_dimensions(), size="A2"))
    assert fit.fits


def test_an_old_sheet_composes_as_it_did() -> None:
    """Without the new fields there is no trace of them on the sheet."""
    request = _request(_dimensions(), 8.0, _section())
    raw = request.model_dump(mode="json")
    assert "aligned" not in str(raw) and "view_scales" not in raw
    sheet = _compose(raw).model_dump(mode="json")
    for view in sheet["views"]:
        assert "aligned_axis" not in view and "scale_label" not in view
