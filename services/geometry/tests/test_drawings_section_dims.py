"""Dimensions on a section view (DRAW-SECTION-DIM): stable references, true numbers.

Every edge of a section used to be handed out as an edge of the CUT body, which no
dimension could ever find on the part: a section could not be dimensioned at all.
These tests author each dimension from the section as drawn (what a click stores),
then change the part or the cutting line and measure again. The rule they hold: the
number is the new true size, or the dimension says its reference is lost. It is
never a number that means something else.
"""

from __future__ import annotations

import math
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from geometry.drawings import evaluate_drawing_views, place_sheet
from geometry.drawings.compose import serialize_dxf, serialize_pdf, serialize_svg
from loft_wire.drawing_section import is_section_cut_edge
from loft_wire.drawings import (
    ComposedMeasuredDimension,
    ComposeDrawingRequest,
    ComposedSheet,
    MeasuredDimension,
    ProjectedViewEdge,
)

_GOLDEN = Path(__file__).parent / "compose_section_dims_goldens"
_PART = uuid.UUID("00000000-0000-0000-0000-00000005ec00")
_TOL = 1e-6


def _id(n: int) -> str:
    return str(uuid.UUID(int=0x5EC000 + n))


def _polygon(points: list[tuple[float, float]]) -> list[dict[str, Any]]:
    return [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "construction": False,
            "start": {"x": a[0], "y": a[1]},
            "end": {
                "x": points[(i + 1) % len(points)][0],
                "y": points[(i + 1) % len(points)][1],
            },
        }
        for i, a in enumerate(points)
    ]


def _box(x0: float, y0: float, x1: float, y1: float) -> list[dict[str, Any]]:
    return _polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def _circle(x: float, y: float, r: float) -> list[dict[str, Any]]:
    return [
        {
            "id": "c1",
            "kind": "circle",
            "construction": False,
            "center": {"x": x, "y": y},
            "radius": r,
        }
    ]


def _solid(
    n: int, entities: list[dict[str, Any]], height: float, operation: str = "add"
) -> list[dict[str, Any]]:
    """A sketch on XY and its extrude, feature ids ``n`` and ``n + 1``."""
    return [
        {
            "id": _id(n),
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": entities,
                    "constraints": [],
                },
            },
        },
        {
            "id": _id(n + 1),
            "feature": {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": _id(n)},
                    "distance_mm": height,
                    "operation": operation,
                    "direction": "normal",
                },
            },
        },
    ]


def _bracket(
    plate: float = 8.0, *, bore: float = 7.0, boss_x: float = 50.0, pitch: float = 80.0
) -> list[dict[str, Any]]:
    """The benchmark bracket: plate 100 x 60, Ø30 boss 25 high with a Ø14 bore, and
    four Ø9 holes: one, patterned in x, then mirrored about y = 30."""
    return [
        *_solid(1, _box(0, 0, 100, 60), plate),
        *_solid(3, _circle(boss_x, 30, 15), 25.0),
        *_solid(5, _circle(boss_x, 30, bore), 50.0, "cut"),
        *_solid(7, _circle(10, 10, 4.5), 50.0, "cut"),
        {
            "id": _id(9),
            "feature": {
                "type": "pattern",
                "version": 1,
                "params": {
                    "pattern": {
                        "kind": "linear",
                        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                        "spacing_mm": pitch,
                        "count": 2,
                    }
                },
            },
        },
        {
            "id": _id(10),
            "feature": {
                "type": "datum",
                "version": 1,
                # The XZ datum's normal is -Y.
                "params": {"base": "XZ", "offset_mm": -30.0, "flip": False},
            },
        },
        {
            "id": _id(11),
            "feature": {
                "type": "mirror",
                "version": 1,
                "params": {
                    "plane": {"kind": "feature", "feature_id": _id(10)},
                    "scope": {
                        "kind": "features",
                        "features": [
                            {"kind": "feature", "feature_id": _id(n)} for n in (8, 9)
                        ],
                    },
                },
            },
        },
    ]


def _request(
    features: list[dict[str, Any]],
    y: float = 30.0,
    dims: list[dict[str, Any]] | None = None,
    views: tuple[str, ...] = ("top", "section"),
) -> ComposeDrawingRequest:
    line = {
        "parent": "top",
        "a": {"x_mm": -8.0, "y_mm": y},
        "b": {"x_mm": 108.0, "y_mm": y},
    }
    return ComposeDrawingRequest.model_validate(
        {
            "part_id": str(_PART),
            "tree_version": 1,
            "features": features,
            "views": list(views),
            "scale": {"numerator": 1, "denominator": 1},
            "dimensions": dims or [],
            "section_params": {str(views.index("section")): {"cut_line": line}},
            "layout": {
                "size": "A3",
                "orientation": "landscape",
                "projection": "third_angle",
                "title": "Sectioned bracket",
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


def _section(
    features: list[dict[str, Any]], y: float = 30.0
) -> list[ProjectedViewEdge]:
    view = evaluate_drawing_views(_request(features, y)).views[1]
    assert view.error is None, view.error
    return view.edges


def _pick(
    edges: list[ProjectedViewEdge], where: Callable[[ProjectedViewEdge], bool]
) -> ProjectedViewEdge:
    found = [e for e in edges if e.dimensionable and where(e)]
    assert len(found) == 1, [(e.start, e.end) for e in found]
    return found[0]


def _flat_at(
    z: float, near_x: float | None = None
) -> Callable[[ProjectedViewEdge], bool]:
    """A horizontal edge at height *z*, whose span holds *near_x*."""

    def where(e: ProjectedViewEdge) -> bool:
        lo, hi = sorted((e.start.x_mm, e.end.x_mm))
        return (
            e.primitive == "line"
            and abs(e.start.y_mm - z) < _TOL
            and abs(e.end.y_mm - z) < _TOL
            and (near_x is None or lo < near_x < hi)
        )

    return where


def _upright_at(x: float) -> Callable[[ProjectedViewEdge], bool]:
    return lambda e: (
        e.primitive == "line"
        and abs(e.start.x_mm - x) < _TOL
        and abs(e.end.x_mm - x) < _TOL
    )


def _sig(edge: ProjectedViewEdge) -> dict[str, Any]:
    assert edge.source_edge is not None
    return edge.source_edge.model_dump(mode="json")


def _dim(n: int, dimension: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": _id(100 + n),
        "view": "section",
        "dimension": {"precision": "auto", **dimension},
    }


def _across(a: ProjectedViewEdge, b: ProjectedViewEdge) -> dict[str, Any]:
    return {
        "type": "linear",
        "measurement": {"mode": "edge_to_edge", "edge_a": _sig(a), "edge_b": _sig(b)},
    }


def _length(e: ProjectedViewEdge) -> dict[str, Any]:
    return {"type": "linear", "measurement": {"mode": "edge_length", "edge": _sig(e)}}


def _diameter(e: ProjectedViewEdge) -> dict[str, Any]:
    return {"type": "diameter", "edge": _sig(e)}


def _end(e: ProjectedViewEdge, right_or_top: bool) -> dict[str, Any]:
    """The clicked end of *e*, as the client names it."""
    start = (e.start.x_mm, e.start.y_mm) > (e.end.x_mm, e.end.y_mm)
    is_a = e.start_is_end_a if start == right_or_top else not e.start_is_end_a
    return {"signature": _sig(e), "endpoint": "end_a" if is_a else "end_b"}


def _measure(
    dims: list[dict[str, Any]], features: list[dict[str, Any]], y: float = 30.0
) -> list[MeasuredDimension]:
    listed = [_dim(i, d) for i, d in enumerate(dims)]
    result = evaluate_drawing_views(_request(features, y, listed))
    return [d.measured for d in result.dimensions]


def _read(measured: list[MeasuredDimension]) -> list[float | str | None]:
    return [
        m.error.code if m.error is not None else round(m.value or 0.0, 6)
        for m in measured
    ]


@pytest.fixture(scope="module")
def authored() -> dict[str, dict[str, Any]]:
    """Every size of the bracket's section through its bore, as clicked at 8 mm."""
    edges = _section(_bracket())
    bottom, top = _pick(edges, _flat_at(0.0, 20.0)), _pick(edges, _flat_at(8.0, 20.0))
    boss_top = _pick(edges, _flat_at(25.0, 40.0))
    left = _pick(edges, _upright_at(0.0))
    bore_wall, boss_wall = (
        _pick(edges, _upright_at(43.0)),
        _pick(edges, _upright_at(35)),
    )
    return {
        "thickness": _across(bottom, top),
        "height": _across(bottom, boss_top),
        "bore": _diameter(bore_wall),
        "boss": _diameter(boss_wall),
        "side": _length(left),
        "depth": _length(bore_wall),
        "floor": _length(bottom),
        "offset": {
            "type": "linear",
            "measurement": {
                "mode": "point_to_point",
                "a": _end(bottom, False),
                "b": _end(boss_top, True),
                "orientation": "horizontal",
            },
        },
    }


def test_every_edge_the_plane_made_can_be_dimensioned() -> None:
    edges = _section(_bracket())
    outline = [e for e in edges if e.primitive == "line" and e.source_edge is not None]
    assert outline
    assert all(is_section_cut_edge(e.source_edge) for e in outline if e.source_edge)
    # The four walls the plane cuts along an axis offer a diameter; nothing else does.
    walls = sorted(e.start.x_mm for e in edges if e.round_wall)
    assert walls == pytest.approx([35.0, 43.0, 57.0, 65.0], abs=_TOL)


def test_the_section_reads_the_hand_values(authored: dict[str, Any]) -> None:
    values = _read(_measure(list(authored.values()), _bracket()))
    assert values == [8.0, 25.0, 14.0, 30.0, 8.0, 25.0, 43.0, 43.0]


def test_every_size_follows_a_model_edit(authored: dict[str, Any]) -> None:
    """Plate 8 -> 10, bore Ø14 -> Ø16, boss moved 5 mm: every number is the new one,
    including the bottom edge whose length and end both moved. Only a bore that moved
    AND changed size at once is lost: it may be another circle drawn under the id."""
    dims = list(authored.values())
    assert _read(_measure(dims, _bracket(10.0))) == [
        *(10.0, 25.0, 14.0, 30.0, 10.0, 25.0, 43.0, 43.0)
    ]
    assert _read(_measure(dims, _bracket(10.0, bore=8.0))) == [
        *(10.0, 25.0, 16.0, 30.0, 10.0, 25.0, 42.0, 42.0)
    ]
    assert _read(_measure(dims, _bracket(10.0, boss_x=55.0))) == [
        *(10.0, 25.0, 14.0, 30.0, 10.0, 25.0, 48.0, 48.0)
    ]
    gone = "subshape_unresolved"
    both = _read(_measure(dims, _bracket(10.0, bore=8.0, boss_x=55.0)))
    assert both == [10.0, 25.0, gone, 30.0, 10.0, gone, gone, gone]


def test_a_moved_cut_reads_true_or_says_lost(authored: dict[str, Any]) -> None:
    """The line moves off the axis (y = 32), then to the mounting holes (y = 10).

    Heights still read. The diameters are no longer on the view: the walls are drawn
    13.42 and 29.73 apart, and neither number is a diameter of anything."""
    off_axis = _read(_measure(list(authored.values()), _bracket(), 32.0))
    half = math.sqrt(7.0**2 - 2.0**2)
    lost = "dimension_not_placeable"
    assert off_axis[:4] == [8.0, 25.0, lost, lost]
    assert off_axis[4:] == pytest.approx([8.0, 25.0, 50 - half, 50 - half], abs=1e-6)
    holes = _read(_measure(list(authored.values()), _bracket(), 10.0))
    gone = "subshape_unresolved"
    # The bottom edge is there, in pieces: its thickness reads, its length is lost.
    assert holes == [8.0, gone, gone, gone, 8.0, gone, gone, gone]


@pytest.mark.parametrize(("x", "y"), [(10, 10), (90, 10), (10, 50), (90, 50)])
def test_a_patterned_or_mirrored_hole_is_dimensioned(x: float, y: float) -> None:
    """The seed, the pattern's copy, the mirror's, and the mirrored copy."""
    edges = _section(_bracket(), y)
    wall = _pick(edges, _upright_at(x - 4.5))
    assert wall.round_wall
    dims = [_diameter(wall), _length(wall)]
    assert _read(_measure(dims, _bracket(), y)) == [9.0, 8.0]
    assert _read(_measure(dims, _bracket(10.0), y)) == [9.0, 10.0]


def test_a_copy_that_moved_is_never_read_off_another_hole() -> None:
    """The pattern's pitch goes 80 -> 70. The copy at x = 90 is gone; the dimension
    either follows its copy to x = 80 or is lost, never the seed's number by luck."""
    edges = _section(_bracket(), 10.0)
    seed, copy = _pick(edges, _upright_at(5.5)), _pick(edges, _upright_at(85.5))
    between = _across(seed, copy)
    assert _read(_measure([between], _bracket(), 10.0)) == [80.0]
    (after,) = _read(_measure([between], _bracket(pitch=70.0), 10.0))
    assert after in (70.0, "subshape_unresolved")


def test_a_deleted_hole_leaves_a_lost_dimension() -> None:
    wall = _pick(_section(_bracket()), _upright_at(43.0))
    without = [f for f in _bracket() if f["id"] not in (_id(5), _id(6))]
    (lost,) = _measure([_diameter(wall)], without)
    assert lost.error is not None
    assert lost.error.code == "subshape_unresolved"
    assert lost.value is None


def test_a_section_that_cannot_be_drawn_loses_its_dimensions(
    authored: dict[str, Any],
) -> None:
    values = _read(_measure([authored["thickness"]], _bracket(), 200.0))
    assert values == ["dimension_not_placeable"]


# --- edges seen behind the plane --------------------------------------------------
def _step(height: float = 30.0) -> list[dict[str, Any]]:
    """A 40 x 40 x 10 base with a block standing at its back (y 25 to 35)."""
    return [
        *_solid(1, _box(0, 0, 40, 40), 10.0),
        *_solid(3, _box(10, 25, 20, 35), height),
    ]


def test_an_edge_behind_the_plane_is_the_parts_own_edge() -> None:
    """The block stands 15 mm behind the cut. Its height above the base's cut bottom
    edge is 30 as drawn, not the 33.5 between the two edges in space."""
    edges = _section(_step(), 10.0)
    top, bottom = _pick(edges, _flat_at(30.0)), _pick(edges, _flat_at(0.0))
    assert top.source_edge is not None
    assert not is_section_cut_edge(top.source_edge)
    points = {
        "type": "linear",
        "measurement": {
            "mode": "point_to_point",
            "a": _end(bottom, False),
            "b": _end(top, False),
            "orientation": "aligned",
        },
    }
    dims = [_across(bottom, top), _length(top), points]
    assert _read(_measure(dims, _step(), 10.0)) == [30.0, 10.0, round(1000**0.5, 6)]
    # The model edit is followed, and so is the line moved towards the block.
    assert _read(_measure(dims[:2], _step(34.0), 10.0)) == [34.0, 10.0]
    assert _read(_measure(dims[:2], _step(), 20.0)) == [30.0, 10.0]


# --- angles, circles and callouts ---------------------------------------------------
def test_an_angle_reads_what_the_section_draws() -> None:
    """A ramp cut square across: 60 deg at the toe, and 120 deg between the ramp and
    the top, which is what the arc on the sheet spans."""

    def ramp(run: float) -> list[dict[str, Any]]:
        # A profile drawn on XZ, extruded along that datum's normal (-Y).
        body = _solid(1, _polygon([(0, 0), (40, 0), (40, 20), (run, 20)]), 30.0)
        body[0]["feature"]["params"]["plane"] = {"kind": "datum_plane", "plane": "XZ"}
        return body

    features, y = ramp(20.0 / math.tan(math.radians(60.0))), -15.0
    edges = _section(features, y)
    toe = _pick(edges, _flat_at(0.0))
    top = _pick(edges, _flat_at(20.0))
    slope = _pick(
        edges,
        lambda e: (
            abs(e.start.x_mm - e.end.x_mm) > 1
            and e.start != e.end
            and abs(e.start.y_mm - e.end.y_mm) > 1
        ),
    )

    def angle(a: ProjectedViewEdge, b: ProjectedViewEdge) -> dict[str, Any]:
        return {"type": "angular", "edge_a": _sig(a), "edge_b": _sig(b)}

    dims = [angle(toe, slope), angle(top, slope)]
    assert _read(_measure(dims, features, y)) == [60.0, 120.0]
    assert _read(_measure(dims, ramp(20.0), y)) == [45.0, 135.0]


def test_a_cut_circle_is_a_diameter_and_a_callout() -> None:
    """A level cut through the plate sees every bore as a circle. The callout is read
    off the whole hole, never off the half the section kept."""
    level = {
        "id": _id(20),
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"base": "XY", "offset_mm": 4.0, "flip": False},
        },
    }

    def request(plate: float, dims: list[dict[str, Any]]) -> ComposeDrawingRequest:
        made = _request([*_bracket(plate), level], dims=dims).model_dump(mode="json")
        made["section_params"] = {
            "1": {"plane": {"kind": "feature", "feature_id": _id(20)}}
        }
        return ComposeDrawingRequest.model_validate(made)

    edges = evaluate_drawing_views(request(8.0, [])).views[1].edges
    bore = _pick(edges, lambda e: e.primitive == "circle" and e.radius == 7.0)
    assert bore.hole_rim is True
    dims = [
        _dim(1, _diameter(bore)),
        _dim(2, {"type": "hole_callout", "edge": _sig(bore)}),
    ]
    for plate in (8.0, 10.0):
        found = evaluate_drawing_views(request(plate, dims)).dimensions
        assert [d.measured.value for d in found] == pytest.approx([14.0, 14.0])
        hole = found[1].measured.hole
        assert hole is not None
        assert (hole.count, hole.thru) == (1, True)


def test_only_a_hole_offers_a_callout() -> None:
    top = evaluate_drawing_views(_request(_bracket())).views[0]
    rims = {
        round(e.radius, 3): e.hole_rim
        for e in top.edges
        if e.primitive == "circle" and e.visible and e.radius is not None
    }
    assert rims == {4.5: True, 7.0: True, 15.0: False}


# --- on the sheet -------------------------------------------------------------------
def _sheet_dims(authored: dict[str, Any]) -> list[dict[str, Any]]:
    names = ("thickness", "height", "bore", "boss")
    return [_dim(i, authored[name]) for i, name in enumerate(names)]


def _place(request: ComposeDrawingRequest) -> ComposedSheet:
    return place_sheet(
        evaluate_drawing_views(request), request.dimensions, request.layout
    )


def test_section_dimensions_are_drawn_on_the_section(authored: dict[str, Any]) -> None:
    for plate, thickness in ((8.0, "8"), (10.0, "10")):
        sheet = _place(_request(_bracket(plate), dims=_sheet_dims(authored)))
        section = next(v for v in sheet.views if v.projection == "section")
        stamped = [
            d for d in section.dimensions if isinstance(d, ComposedMeasuredDimension)
        ]
        assert [d.text.value for d in stamped] == [thickness, "25", "Ø14", "Ø30"]
        assert [d.dimension_type for d in stamped] == [
            *("linear", "linear", "diameter", "diameter")
        ]
        assert all(len(d.arrows) == 2 for d in stamped)


def test_golden_request_is_the_section_of_this_module(
    authored: dict[str, Any],
) -> None:
    stored = ComposeDrawingRequest.model_validate_json(
        (_GOLDEN / "request.json").read_text(encoding="utf-8")
    )
    assert stored == _request(_bracket(), dims=_sheet_dims(authored))


@pytest.mark.parametrize("fmt", ["svg", "pdf", "dxf"])
def test_golden_sheet_is_byte_identical(fmt: str) -> None:
    request = ComposeDrawingRequest.model_validate_json(
        (_GOLDEN / "request.json").read_text(encoding="utf-8")
    )
    write: dict[str, Callable[[ComposedSheet], str | bytes]] = {
        "svg": serialize_svg,
        "pdf": serialize_pdf,
        "dxf": serialize_dxf,
    }
    made = write[fmt](_place(request))
    data = made.encode() if isinstance(made, str) else made
    assert data == (_GOLDEN / f"sheet.{fmt}").read_bytes()
