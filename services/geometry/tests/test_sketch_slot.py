# pyright: reportPrivateUsage=false
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false
"""SKETCH-SLOT: the slot the web's Slot tool draws (``sketch/slot.ts``).

A construction center line, two sides and two end arcs, held by four endpoint
tangents, one equal and two coincidents. The degrees of freedom are the real
solver's count, and every expected number is worked by hand.
"""

import math
from typing import Any

import pytest
from build123d import Plane
from fastapi.testclient import TestClient
from geometry.kernel.extrude import build_profile_faces, extrude_face
from geometry.main import app
from geometry.sketch import PlanegcsSketchSolver, SketchDefinition, SolvedSketch
from loft_wire.sketch import SketchArc, SketchCircle, SketchEntity, SketchLine

from .test_sketch_offset_chain import _arc, _line

client = TestClient(app)
TOL = 1e-7

P = tuple[float, float]


def _slot(a: P, b: P, width: float) -> list[dict[str, Any]]:
    d = math.dist(a, b)
    nx, ny = -(b[1] - a[1]) / d * width / 2, (b[0] - a[0]) / d * width / 2
    a_right, a_left = (a[0] - nx, a[1] - ny), (a[0] + nx, a[1] + ny)
    b_right, b_left = (b[0] - nx, b[1] - ny), (b[0] + nx, b[1] + ny)
    return [
        {**_line("e1", a, b), "construction": True},
        _line("e2", a_right, b_right),
        _arc("e3", b, b_right, b_left),
        _line("e4", b_left, a_left),
        _arc("e5", a, a_left, a_right),
    ]


def _ties() -> list[dict[str, Any]]:
    loop = ["e2", "e3", "e4", "e5"]
    return [
        *(
            {"kind": "tangent", "a": a, "b": b, "a_point": "end", "b_point": "start"}
            for a, b in zip(loop, [*loop[1:], loop[0]], strict=True)
        ),
        {"kind": "equal", "a": "e3", "b": "e5"},
        *(
            {
                "kind": "coincident",
                "a": {"entity": "e1", "point": end},
                "b": {"entity": arc, "point": "center"},
            }
            for end, arc in (("start", "e5"), ("end", "e3"))
        ),
    ]


def _center_distance(mm: float) -> dict[str, Any]:
    return {"kind": "distance", "entity": "e1", "value_mm": mm}


def _width(mm: float) -> dict[str, Any]:
    return {
        "kind": "point_line_distance",
        "point": {"entity": "e4", "point": "start"},
        "line": "e2",
        "value_mm": mm,
    }


def _solve(
    entities: list[dict[str, Any]], constraints: list[dict[str, Any]]
) -> SolvedSketch:
    solved = PlanegcsSketchSolver().solve(
        SketchDefinition.model_validate(
            {"entities": entities, "constraints": constraints}
        )
    )
    assert solved.conflicting_constraints == []
    assert solved.redundant_constraints == []
    return solved


def _is_slot(entities: list[SketchEntity], distance: float, width: float) -> None:
    center, right, far, left, near = entities[:5]
    assert isinstance(center, SketchLine)
    assert isinstance(right, SketchLine)
    assert isinstance(left, SketchLine)
    assert isinstance(far, SketchArc)
    assert isinstance(near, SketchArc)
    for line in (center, right, left):
        assert math.hypot(
            line.end.x - line.start.x, line.end.y - line.start.y
        ) == pytest.approx(distance, abs=TOL)
    for arc in (far, near):
        for end in (arc.start, arc.end):
            assert math.hypot(
                end.x - arc.center.x, end.y - arc.center.y
            ) == pytest.approx(width / 2, abs=TOL)


@pytest.mark.parametrize(("a", "b"), [((0, 0), (40, 0)), ((3, 7), (27, 39))])
def test_only_place_angle_length_and_width_are_free(a: P, b: P) -> None:
    drawn = _slot(a, b, 10)
    assert _solve(drawn, _ties()).dof == 5
    sized = _solve(drawn, [*_ties(), _center_distance(50), _width(12)])
    assert sized.dof == 3
    _is_slot(sized.entities, 50, 12)


def test_a_placed_level_and_sized_slot_is_fully_defined() -> None:
    solved = _solve(
        _slot((0, 0), (40, 0), 10),
        [
            *_ties(),
            {"kind": "horizontal", "entity": "e1"},
            {"kind": "fixed", "point": {"entity": "e1", "point": "start"}},
            _center_distance(40),
            _width(16),
        ],
    )
    assert solved.dof == 0
    _is_slot(solved.entities, 40, 16)


def test_an_end_moved_on_its_own_takes_the_slot_with_it() -> None:
    moved = _slot((0, 0), (40, 0), 10)
    moved[0]["end"] = {"x": 60.0, "y": 25.0}
    held = {"kind": "fixed", "point": {"entity": "e1", "point": "start"}}
    solved = _solve(moved, [*_ties(), held, _width(10)])
    _is_slot(solved.entities, 65, 10)


def _area(entities: list[SketchEntity]) -> float:
    faces = build_profile_faces(Plane.XY, entities)
    tools = [extrude_face(face, Plane.XY, 1, False) for face in faces]
    body = tools[0]
    for tool in tools[1:]:
        fused = body.fuse(tool)
        solids = fused.solids() if not isinstance(fused, list) else fused
        if len(solids) > 1:
            return sum(t.volume for t in tools)
        body = solids[0]
    return body.volume


SLOT_AREA = 40 * 10 + math.pi * 10**2 / 4


def test_it_is_one_profile_alone_beside_and_across_another_loop() -> None:
    slot = _solve(_slot((0, 0), (40, 0), 10), _ties()).entities

    def circle(x: float) -> SketchCircle:
        return SketchCircle.model_validate(
            {"id": "c", "kind": "circle", "center": {"x": x, "y": 0}, "radius": 10}
        )

    assert len(build_profile_faces(Plane.XY, slot)) == 1
    assert _area(slot) == pytest.approx(SLOT_AREA, abs=1e-6)
    assert _area([*slot, circle(80)]) == pytest.approx(
        SLOT_AREA + math.pi * 100, abs=1e-6
    )
    # Across the middle: what they share is a 20 disc between y = -5 and 5.
    shared = 2 * (5 * math.sqrt(75) + 100 * math.asin(0.5))
    assert _area([*slot, circle(20)]) == pytest.approx(
        SLOT_AREA + math.pi * 100 - shared, abs=1e-6
    )


def _post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    response = client.post(f"/api/v1/sketch/{path}", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_offset_takes_the_whole_slot() -> None:
    drawn = _slot((0, 0), (40, 0), 10)
    answer = _post("offset-chain", {"entities": drawn, "seed": "e3", "distance_mm": 2})
    assert len(answer["constraint"]["source"]) == 4
    solved = _solve(
        [*drawn, *answer["entities"]], [*_ties(), answer["constraint"], _width(14)]
    )
    copies = [e for e in solved.entities[5:] if isinstance(e, SketchArc)]
    for arc in copies:
        assert math.hypot(
            arc.start.x - arc.center.x, arc.start.y - arc.center.y
        ) == pytest.approx(9, abs=TOL)


def test_mirror_and_trim_take_its_curves() -> None:
    drawn = _slot((10, 0), (40, 0), 10)
    axis = {**_line("m", (0, -20), (0, 20)), "construction": True}
    ids = ["e1", "e2", "e3", "e4", "e5"]
    copies = _post(
        "mirror",
        {
            "entities": [*drawn, axis],
            "targets": ids,
            "axis": {"kind": "entity", "entity": "m"},
        },
    )["entities"]
    assert len(copies) == 5
    copied = SketchDefinition.model_validate({"entities": copies, "constraints": []})
    assert _area(copied.entities) == pytest.approx(30 * 10 + math.pi * 25, abs=1e-6)
    # Cut one side where a line crosses it: the piece toward the far end goes.
    cutter = _line("k", (25, -20), (25, 20))
    left = _post(
        "trim",
        {
            "entities": [*drawn, cutter],
            "target": "e2",
            "pick": {"x": 35, "y": -5},
        },
    )["entities"]
    side = next(e for e in left if e["id"] == "e2")
    assert side["start"]["x"] == pytest.approx(10)
    assert side["end"]["x"] == pytest.approx(25)
