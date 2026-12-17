"""SKETCH-OFFSET-CHAIN: the associative chain offset (SolidWorks' Offset
Entities, Fusion 360's Offset), from the 2D math to the solve and the endpoint.

Every expected coordinate here is worked by hand from the chain: a line moves
along its normal, an arc keeps its centre and changes its radius by the
distance, and a sharp corner meets where the two offset supports cross.
"""

import math
from typing import Any

import pytest
from fastapi.testclient import TestClient
from geometry.main import app
from geometry.sketch import PlanegcsSketchSolver
from geometry.sketch.offset_chain import (
    OffsetFailure,
    chain_from_seed,
    offset_curves,
)
from loft_wire.sketch import (
    SketchArc,
    SketchCircle,
    SketchDefinition,
    SketchEntity,
    SketchLine,
    SolvedSketch,
)

client = TestClient(app)
TOL = 1e-9


def _line(eid: str, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "line",
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _arc(
    eid: str, c: tuple[float, float], a: tuple[float, float], b: tuple[float, float]
) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "arc",
        "center": {"x": c[0], "y": c[1]},
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _rect() -> list[dict[str, Any]]:
    """A 20 x 10 rectangle; ``c`` runs against the loop, as drawn lines do."""
    return [
        _line("a", (0, 0), (20, 0)),
        _line("b", (20, 0), (20, 10)),
        _line("c", (0, 10), (20, 10)),
        _line("d", (0, 10), (0, 0)),
    ]


def _rounded() -> list[dict[str, Any]]:
    """A 20 x 10 rectangle with R2 corners, every join tangent."""
    return [
        _line("b", (2, 0), (18, 0)),
        _arc("br", (18, 2), (18, 0), (20, 2)),
        _line("r", (20, 2), (20, 8)),
        _arc("tr", (18, 8), (20, 8), (18, 10)),
        _line("t", (18, 10), (2, 10)),
        _arc("tl", (2, 8), (2, 10), (0, 8)),
        _line("l", (0, 8), (0, 2)),
        _arc("bl", (2, 2), (0, 2), (2, 0)),
    ]


def _entities(raw: list[dict[str, Any]]) -> list[SketchEntity]:
    return SketchDefinition.model_validate(
        {"entities": raw, "constraints": []}
    ).entities


def _curves(raw: list[dict[str, Any]]) -> list[SketchLine | SketchArc | SketchCircle]:
    out: list[SketchLine | SketchArc | SketchCircle] = []
    for e in _entities(raw):
        assert isinstance(e, SketchLine | SketchArc | SketchCircle)
        out.append(e)
    return out


def _xy(entity: SketchEntity, point: str) -> tuple[float, float]:
    p = getattr(entity, point)
    return (p.x, p.y)


def _close(a: tuple[float, float], b: tuple[float, float]) -> bool:
    return math.dist(a, b) <= TOL


# ---------------------------------------------------------------------------
# The 2D offset
# ---------------------------------------------------------------------------


def test_a_closed_rectangle_offsets_outward_with_sharp_corners() -> None:
    out = offset_curves(_curves(_rect()), 2.0, flip=False)
    a, b, c, d = out
    assert _close(_xy(a, "start"), (-2, -2)) and _close(_xy(a, "end"), (22, -2))
    assert _close(_xy(b, "start"), (22, -2)) and _close(_xy(b, "end"), (22, 12))
    # ``c`` keeps its own direction (left to right).
    assert _close(_xy(c, "start"), (-2, 12)) and _close(_xy(c, "end"), (22, 12))
    assert _close(_xy(d, "start"), (-2, 12)) and _close(_xy(d, "end"), (-2, -2))


def test_flip_offsets_a_closed_rectangle_inward() -> None:
    a, b, c, d = offset_curves(_curves(_rect()), 2.0, flip=True)
    assert _close(_xy(a, "start"), (2, 2)) and _close(_xy(a, "end"), (18, 2))
    assert _close(_xy(b, "start"), (18, 2)) and _close(_xy(b, "end"), (18, 8))
    assert _close(_xy(c, "start"), (2, 8)) and _close(_xy(c, "end"), (18, 8))
    assert _close(_xy(d, "start"), (2, 8)) and _close(_xy(d, "end"), (2, 2))


def test_the_side_does_not_depend_on_which_way_the_loop_runs() -> None:
    reversed_loop = list(reversed(_rect()))
    out = offset_curves(_curves(reversed_loop), 2.0, flip=False)
    d, c, b, a = out
    assert _close(_xy(a, "start"), (-2, -2)) and _close(_xy(b, "end"), (22, 12))
    assert _close(_xy(c, "start"), (-2, 12)) and _close(_xy(d, "end"), (-2, -2))


def test_a_rounded_rectangle_offsets_to_concentric_arcs() -> None:
    out = {e.id: e for e in offset_curves(_curves(_rounded()), 1.0, flip=True)}
    br = out["br"]
    assert isinstance(br, SketchArc)
    assert _close(_xy(br, "center"), (18, 2))
    assert _close(_xy(br, "start"), (18, 1)) and _close(_xy(br, "end"), (19, 2))
    assert _close(_xy(out["b"], "start"), (2, 1))
    assert _close(_xy(out["b"], "end"), (18, 1))
    assert _close(_xy(out["t"], "start"), (18, 9))
    # Outward the R2 corners grow to R3 about the same centres.
    grown = {e.id: e for e in offset_curves(_curves(_rounded()), 1.0, flip=False)}
    tl = grown["tl"]
    assert isinstance(tl, SketchArc)
    assert _close(_xy(tl, "start"), (2, 11)) and _close(_xy(tl, "end"), (-1, 8))


def test_an_inward_offset_past_a_corner_radius_collapses() -> None:
    with pytest.raises(OffsetFailure) as info:
        offset_curves(_curves(_rounded()), 2.5, flip=True)
    assert info.value.reason == "collapsed"


def test_a_lone_circle_grows_outward_and_shrinks_flipped() -> None:
    circle = _curves(
        [{"id": "o", "kind": "circle", "center": {"x": 1, "y": 2}, "radius": 5}]
    )
    (grown,) = offset_curves(circle, 2.0, flip=False)
    (shrunk,) = offset_curves(circle, 2.0, flip=True)
    assert isinstance(grown, SketchCircle) and isinstance(shrunk, SketchCircle)
    assert grown.radius == 7.0 and shrunk.radius == 3.0
    with pytest.raises(OffsetFailure):
        offset_curves(circle, 5.0, flip=True)


def test_an_open_chain_offsets_left_and_meets_at_its_sharp_corner() -> None:
    # An L: right along x, then up. Left of it is the inside of the bend, so
    # the two offsets are TRIMMED to their crossing.
    chain = _curves([_line("p", (0, 0), (10, 0)), _line("q", (10, 0), (10, 5))])
    p, q = offset_curves(chain, 1.0, flip=False)
    assert _close(_xy(p, "start"), (0, 1)) and _close(_xy(p, "end"), (9, 1))
    assert _close(_xy(q, "start"), (9, 1)) and _close(_xy(q, "end"), (9, 5))
    # Flipped, they are EXTENDED to their crossing outside the bend.
    p, q = offset_curves(chain, 1.0, flip=True)
    assert _close(_xy(p, "end"), (11, -1)) and _close(_xy(q, "start"), (11, -1))
    assert _close(_xy(q, "end"), (11, 5))


def test_a_line_meeting_an_arc_at_a_sharp_corner_joins_on_the_offset_circle() -> None:
    # A line along x into a quarter arc (R5 about (10, 5)) that turns sharply
    # down-and-back: the join is where the offset line crosses the offset circle.
    chain = _curves([_line("p", (0, 0), (10, 0)), _arc("q", (10, 5), (10, 0), (15, 5))])
    p, q = offset_curves(chain, 1.0, flip=False)
    # The arc's tangent at (10, 0) is +x: a tangent join, so both offsets
    # end where the naive ones do: (10, 1) on the line, R4 on the arc.
    assert _close(_xy(p, "end"), (10, 1))
    assert isinstance(q, SketchArc)
    assert _close(_xy(q, "start"), (10, 1)) and _close(_xy(q, "end"), (14, 5))
    # Rotate the line 45 degrees into a sharp corner at (10, 0).
    chain = _curves(
        [_line("p", (5, -5), (10, 0)), _arc("q", (10, 5), (10, 0), (15, 5))]
    )
    p, q = offset_curves(chain, 1.0, flip=False)
    end = _xy(p, "end")
    assert isinstance(q, SketchArc)
    assert _close(end, _xy(q, "start"))
    # On the offset line (1 mm left of y = x - 10) and on the R4 circle.
    assert abs((end[1] - end[0] + 10) / math.sqrt(2) - 1.0) <= TOL
    assert abs(math.dist(end, (10, 5)) - 4.0) <= TOL


def test_offsets_are_deterministic() -> None:
    first = offset_curves(_curves(_rounded()), 0.75, flip=True)
    second = offset_curves(_curves(_rounded()), 0.75, flip=True)
    assert [e.model_dump() for e in first] == [e.model_dump() for e in second]


# ---------------------------------------------------------------------------
# Chains
# ---------------------------------------------------------------------------


def test_a_click_selects_the_closed_loop_starting_at_the_clicked_curve() -> None:
    assert chain_from_seed(_entities(_rounded()), "r") == [
        "r", "tr", "t", "tl", "l", "bl", "b", "br",
    ]  # fmt: skip


def test_an_open_chain_runs_through_the_clicked_curve_in_its_direction() -> None:
    raw = [
        _line("p", (0, 0), (10, 0)),
        _line("q", (10, 0), (10, 5)),
        _line("r", (0, 5), (0, 0)),
        _line("lone", (30, 30), (40, 30)),
    ]
    assert chain_from_seed(_entities(raw), "p") == ["r", "p", "q"]
    assert chain_from_seed(_entities(raw), "p", chain=False) == ["p"]
    assert chain_from_seed(_entities(raw), "lone") == ["lone"]


def test_a_branch_stops_the_chain() -> None:
    raw = [
        _line("p", (0, 0), (10, 0)),
        _line("q", (10, 0), (10, 5)),
        _line("spur", (10, 0), (20, 0)),
    ]
    assert chain_from_seed(_entities(raw), "p") == ["p"]


# ---------------------------------------------------------------------------
# The solve: associative, fixed, sick
# ---------------------------------------------------------------------------


def _closed_rect_constraints() -> list[dict[str, Any]]:
    pairs = [("a", "end", "b", "start"), ("b", "end", "c", "end"),
             ("c", "start", "d", "start"), ("d", "end", "a", "start")]  # fmt: skip
    return [
        {
            "kind": "coincident",
            "a": {"entity": x, "point": xp},
            "b": {"entity": y, "point": yp},
        }
        for x, xp, y, yp in pairs
    ]


def _with_offset(width: float, *, flip: bool = False, value: float = 2.0) -> Any:
    raw = _rect()
    copies = [dict(e, id=f"{e['id']}.2") for e in raw]
    return {
        "entities": raw + copies,
        "constraints": [
            *_closed_rect_constraints(),
            {"kind": "horizontal", "entity": "a"},
            {"kind": "vertical", "entity": "b"},
            {"kind": "horizontal", "entity": "c"},
            {"kind": "vertical", "entity": "d"},
            {"kind": "fixed", "point": {"entity": "a", "point": "start"}},
            {"kind": "distance", "entity": "a", "value_mm": width, "name": "w"},
            {"kind": "distance", "entity": "b", "value_mm": 10.0},
            {
                "kind": "offset",
                "source": ["a", "b", "c", "d"],
                "entities": ["a.2", "b.2", "c.2", "d.2"],
                "value_mm": value,
                "flip": flip,
            },
        ],
    }


def _solve(raw: Any) -> SolvedSketch:
    return PlanegcsSketchSolver().solve(SketchDefinition.model_validate(raw))


def test_the_offset_follows_its_chain_when_a_dimension_changes() -> None:
    solved = _solve(_with_offset(30.0))
    assert solved.status == "converged" and solved.dof == 0
    by_id = {e.id: e for e in solved.entities}
    assert _close(_xy(by_id["a"], "end"), (30, 0))
    assert _close(_xy(by_id["a.2"], "end"), (32, -2))
    assert _close(_xy(by_id["b.2"], "end"), (32, 12))
    assert [s.state for s in solved.offsets] == ["ok"]
    (offset_dim,) = [d for d in solved.dimensions if d.constraint_index == 11]
    assert offset_dim.value_mm == pytest.approx(2.0, abs=TOL)


def test_the_offset_distance_takes_an_expression() -> None:
    raw = _with_offset(30.0)
    raw["constraints"][-1]["expression"] = "w / 10"
    by_id = {e.id: e for e in _solve(raw).entities}
    assert _close(_xy(by_id["a.2"], "start"), (-3, -3))


def test_offset_curves_add_no_degrees_of_freedom() -> None:
    raw = _with_offset(20.0)
    raw["constraints"] = [c for c in raw["constraints"] if c["kind"] != "fixed"]
    # Two DOF left (the rectangle's position); the four copies add none.
    assert _solve(raw).dof == 2


def test_a_sick_offset_keeps_its_stored_curves_and_the_sketch_solves() -> None:
    raw = _with_offset(20.0, flip=True, value=6.0)  # 10 tall, 6 in: collapses
    solved = _solve(raw)
    assert solved.status == "converged"
    assert [(s.state, s.reason) for s in solved.offsets] == [("sick", "collapsed")]
    by_id = {e.id: e for e in solved.entities}
    # Never silently moved: where they were stored (on the source).
    assert _close(_xy(by_id["a.2"], "start"), (0, 0))


def test_a_sketch_without_offsets_reports_none() -> None:
    raw = {"entities": _rect(), "constraints": _closed_rect_constraints()}
    solved = _solve(raw)
    assert solved.offsets == []
    assert "offsets" not in solved.model_dump(mode="json")


def test_an_offset_validates_its_shape() -> None:
    raw = _with_offset(20.0)
    raw["constraints"][-1]["entities"] = ["a.2"]
    with pytest.raises(ValueError, match="one curve per source"):
        SketchDefinition.model_validate(raw)
    raw = _with_offset(20.0)
    raw["constraints"][-1]["driving"] = False
    with pytest.raises(ValueError, match="always driving"):
        SketchDefinition.model_validate(raw)


# ---------------------------------------------------------------------------
# The endpoint
# ---------------------------------------------------------------------------


def test_the_endpoint_offsets_the_clicked_chain_and_returns_its_constraint() -> None:
    body = {"entities": _rounded(), "seed": "b", "distance_mm": 1.0, "flip": True}
    response = client.post("/api/v1/sketch/offset-chain", json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    ids = [e["id"] for e in result["entities"]]
    assert ids == ["b.2", "br.2", "r.2", "tr.2", "t.2", "tl.2", "l.2", "bl.2"]
    assert result["constraint"] == {
        "kind": "offset",
        "source": ["b", "br", "r", "tr", "t", "tl", "l", "bl"],
        "entities": ids,
        "value_mm": 1.0,
        "flip": True,
        "expression": None,
        "name": None,
        "driving": None,
    }
    assert result["entities"][0]["start"] == {"x": 2.0, "y": 1.0}
    # The commit solves to the same curves the preview showed.
    solved = _solve(
        {
            "entities": [*_rounded(), *result["entities"]],
            "constraints": [result["constraint"]],
        }
    )
    placed = {e.id: e.model_dump(mode="json") for e in solved.entities}
    for entity in result["entities"]:
        assert placed[entity["id"]] == entity


def test_the_endpoint_refuses_a_collapsing_distance_and_a_point() -> None:
    body = {"entities": _rounded(), "seed": "b", "distance_mm": 3.0, "flip": True}
    response = client.post("/api/v1/sketch/offset-chain", json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "sketch_degenerate_result"
    body = {
        "entities": [{"id": "p", "kind": "point", "position": {"x": 0, "y": 0}}],
        "seed": "p",
        "distance_mm": 1.0,
    }
    response = client.post("/api/v1/sketch/offset-chain", json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "sketch_unsupported_entity"
    body["seed"] = "nope"
    response = client.post("/api/v1/sketch/offset-chain", json=body)
    assert response.json()["error"]["code"] == "sketch_target_not_found"
