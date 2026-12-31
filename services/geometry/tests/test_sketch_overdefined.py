"""Over-defined sketches are named, never silent (SKETCH-OVERDEFINE).

The stepped shaft is the December benchmark's own failure, as stored: nine
typed lengths round a closed half profile, 30 = 15 + 2.5 + 2.5 + 10 by
coincidence, and no H on the top line. planegcs calls it fully defined, and an
edit of one length used to fail with "no conflict was diagnosed".
"""

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from geometry.features import evaluate_tree
from geometry.main import app
from geometry.sketch import PlanegcsSketchSolver, overdefined
from geometry.sketch.overdefined import diagnose_overdefinition
from geometry.sketch.planegcs_solver import plain_solve
from loft_wire.features import EvaluateTreeRequest
from loft_wire.sketch import SketchDefinition

SHAFT = [
    (0, 0),
    (30, 0),
    (30, 10),
    (15, 10),
    (15, 50),
    (12.5, 50),
    (12.5, 80),
    (10, 80),
    (10, 108),
    # As stored: the solver leaves a line with no H a hair off level, and that
    # hair is what hides the redundancy from planegcs's rank test.
    (0, 108.00000314484171),
]
TOP = "e9"


def _shaft(**sizes: float) -> dict[str, Any]:
    count = len(SHAFT)
    entities: list[dict[str, Any]] = []
    constraints: list[dict[str, Any]] = [
        {"kind": "fixed", "point": {"entity": "e1", "point": "start"}}
    ]
    for i, (x0, y0) in enumerate(SHAFT):
        x1, y1 = SHAFT[(i + 1) % count]
        name = f"e{i + 1}"
        entities.append(
            {
                "kind": "line",
                "id": name,
                "start": {"x": x0, "y": y0},
                "end": {"x": x1, "y": y1},
            }
        )
        following = f"e{(i + 1) % count + 1}"
        constraints.append(
            {
                "kind": "coincident",
                "a": {"entity": name, "point": "end"},
                "b": {"entity": following, "point": "start"},
            }
        )
        if name != "e10":
            length = round(abs(x1 - x0) + abs(y1 - y0), 3)
            constraints.append(
                {
                    "kind": "distance",
                    "entity": name,
                    "value_mm": sizes.get(name, length),
                }
            )
        if name != TOP:
            constraints.append(
                {"kind": "horizontal" if y0 == y1 else "vertical", "entity": name}
            )
    return {"entities": entities, "constraints": constraints}


def _named(sketch: dict[str, Any], indices: list[int]) -> set[tuple[str, float | None]]:
    return {
        (sketch["constraints"][i]["entity"], sketch["constraints"][i].get("value_mm"))
        for i in indices
        if sketch["constraints"][i]["kind"] == "distance"
    }


def test_a_coincidental_chain_is_over_defined_though_the_solver_passes_it() -> None:
    sketch = _shaft()
    definition = SketchDefinition.model_validate(sketch)
    # The solver's own word for it, which is why the check exists.
    assert PlanegcsSketchSolver().solve(definition).status == "converged"

    found = diagnose_overdefinition(definition)
    assert found is not None
    assert found.classification == "redundant"
    assert _named(sketch, found.constraints) == {
        ("e1", 30),
        ("e3", 15),
        ("e5", 2.5),
        ("e7", 2.5),
        ("e9", 10),
    }


def test_every_named_dimension_really_resolves_it_when_driven() -> None:
    sketch = _shaft()
    found = diagnose_overdefinition(SketchDefinition.model_validate(sketch))
    assert found is not None
    for index in found.constraints:
        if sketch["constraints"][index]["kind"] != "distance":
            continue
        constraints = [dict(c) for c in sketch["constraints"]]
        constraints[index]["driving"] = False
        driven = SketchDefinition.model_validate(
            {"entities": sketch["entities"], "constraints": constraints}
        )
        assert diagnose_overdefinition(driven) is None
        # Which is what makes the next edit work: a flange of 32, not 30.
        flange = next(i for i, c in enumerate(constraints) if c["kind"] == "distance")
        if index != flange:
            constraints[flange]["value_mm"] = 32.0
            edited = {"entities": sketch["entities"], "constraints": constraints}
            solved = PlanegcsSketchSolver().solve(
                SketchDefinition.model_validate(edited)
            )
            assert solved.status in ("converged", "underconstrained")


def test_a_duplicate_dimension_and_a_contradiction() -> None:
    line = [
        {
            "kind": "line",
            "id": "a",
            "start": {"x": 0, "y": 0},
            "end": {"x": 20, "y": 0},
        }
    ]
    points = {
        "kind": "point_distance",
        "a": {"entity": "a", "point": "start"},
        "b": {"entity": "a", "point": "end"},
        "direction": "aligned",
    }

    def check(value: float, driving: bool = True) -> Any:
        return diagnose_overdefinition(
            SketchDefinition.model_validate(
                {
                    "entities": line,
                    "constraints": [
                        {"kind": "distance", "entity": "a", "value_mm": 20},
                        {**points, "value_mm": value, "driving": driving},
                    ],
                }
            )
        )

    same = check(20)
    assert (same.classification, same.constraints) == ("redundant", [0, 1])
    other = check(25)
    assert (other.classification, other.constraints) == ("conflicting", [0, 1])
    assert check(20, driving=False) is None


def test_two_separate_conflicts_name_the_first_whole() -> None:
    """No single deletion fixes both, so "remove one and retry" finds nothing."""
    entities = [
        {
            "kind": "line",
            "id": name,
            "start": {"x": 0, "y": y},
            "end": {"x": 20, "y": y},
        }
        for name, y in (("a", 0), ("b", 10))
    ]
    constraints = [
        {"kind": "distance", "entity": name, "value_mm": value}
        for name in ("a", "b")
        for value in (20, 30)
    ]
    found = diagnose_overdefinition(
        SketchDefinition.model_validate(
            {"entities": entities, "constraints": constraints}
        )
    )
    assert found is not None
    assert (found.classification, found.constraints) == ("conflicting", [0, 1])


def _holes(count: int, last_x: float) -> dict[str, Any]:
    """Holes placed from the origin, and a spacing that repeats two of them."""
    origin = {"entity": "ax", "point": "start"}
    entities: list[dict[str, Any]] = [
        {
            "kind": "line",
            "id": "ax",
            "construction": True,
            "start": {"x": 0, "y": 0},
            "end": {"x": 100, "y": 0},
        }
    ]
    constraints: list[dict[str, Any]] = [
        {"kind": "fixed", "point": {"entity": "ax", "point": end}}
        for end in ("start", "end")
    ]

    def spacing(a: dict[str, str], hole: int, direction: str, value: float) -> None:
        constraints.append(
            {
                "kind": "point_distance",
                "a": a,
                "b": {"entity": f"c{hole}", "point": "center"},
                "direction": direction,
                "value_mm": value,
            }
        )

    for i in range(count):
        x, y = 10.0 * (i + 1), 10.0 + i % 7
        entities.append(
            {"kind": "circle", "id": f"c{i}", "center": {"x": x, "y": y}, "radius": 2}
        )
        constraints.append({"kind": "diameter", "entity": f"c{i}", "value_mm": 4})
        spacing(origin, i, "horizontal", x)
        spacing(origin, i, "vertical", y)
    spacing({"entity": "c0", "point": "center"}, count - 1, "horizontal", last_x)
    return {"entities": entities, "constraints": constraints}


@pytest.mark.parametrize(("extra", "word"), [(0, "redundant"), (3, "conflicting")])
def test_a_large_sketch_names_the_group_round_the_added_dimension(
    extra: float, word: str
) -> None:
    count = 400
    sketch = _holes(count, 10.0 * (count - 1) + extra)
    found = diagnose_overdefinition(SketchDefinition.model_validate(sketch))
    assert found is not None
    assert found.classification == word
    # Hole 0 and the last one from the origin, and the spacing between them.
    assert found.constraints == [3, 2 + 3 * (count - 1) + 1, 2 + 3 * count]


def test_holes_dimensioned_from_a_rounded_corners_sharp() -> None:
    """The ring once left out the sharp's second line, so its sketch was malformed."""
    count = 60
    sketch = _holes(count, 10.0 * (count - 1) + 3)
    sketch["entities"] += [
        {
            "kind": "line",
            "id": name,
            "start": {"x": x0, "y": y0},
            "end": {"x": x1, "y": y1},
        }
        for name, x0, y0, x1, y1 in (("b", 5, 0, 700, 0), ("l", 0, 200, 0, 5))
    ]
    sharp = {"entity": "b", "point": "start", "sharp": "l"}
    for constraint in sketch["constraints"]:
        if constraint["kind"] == "point_distance" and constraint["a"] in (
            {"entity": "ax", "point": "start"},
        ):
            constraint["a"] = sharp
    sketch["constraints"] += [
        {"kind": "fixed", "point": {"entity": name, "point": end}}
        for name in ("b", "l")
        for end in ("start", "end")
    ]
    found = diagnose_overdefinition(SketchDefinition.model_validate(sketch))
    assert found is not None
    assert found.classification == "conflicting"
    assert found.constraints == [3, 2 + 3 * (count - 1) + 1, 2 + 3 * count]


def test_the_work_is_capped_whatever_the_size(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 450-line conflict once took eight whole solves, 80 s, to say nothing."""
    spent: list[int] = []

    def solve(part: SketchDefinition, values: dict[int, float], *, walk: bool) -> Any:
        spent.append(overdefined.solve_cost(len(part.entities)))
        return plain_solve(part, values, walk=walk)

    monkeypatch.setattr(overdefined, "plain_solve", solve)
    for sides in (24, 48, 60, 450):
        spent.clear()
        ring = _ring(sides)
        definition = SketchDefinition.model_validate(ring)
        overdefined.diagnose_overdefinition(definition, [2 * sides])
        assert 0 < sum(spent) <= overdefined.DIAGNOSIS_WORK_UNITS


def _ring(sides: int) -> dict[str, Any]:
    """A closed staircase with every riser dimensioned, one of them wrong."""
    corners = [(0.0, 0.0)]
    for _ in range(sides // 2 - 1):
        x, y = corners[-1]
        corners += [(x + 5, y), (x + 5, y + 3)]
    corners.append((0.0, corners[-1][1]))
    entities: list[dict[str, Any]] = []
    joins: list[dict[str, Any]] = []
    levels: list[dict[str, Any]] = []
    sizes: list[dict[str, Any]] = []
    for i, (x0, y0) in enumerate(corners):
        following = (i + 1) % len(corners)
        x1, y1 = corners[following]
        ends = {"start": {"x": x0, "y": y0}, "end": {"x": x1, "y": y1}}
        entities.append({"kind": "line", "id": f"e{i}", **ends})
        joins.append(
            {
                "kind": "coincident",
                "a": {"entity": f"e{i}", "point": "end"},
                "b": {"entity": f"e{following}", "point": "start"},
            }
        )
        kind = "horizontal" if y0 == y1 else "vertical"
        levels.append({"kind": kind, "entity": f"e{i}"})
        if kind == "vertical":
            wrong = 4 if following == 0 else 0
            size = abs(y1 - y0) + wrong
            sizes.append({"kind": "distance", "entity": f"e{i}", "value_mm": size})
    return {"entities": entities, "constraints": joins + levels + sizes}


def test_a_nearly_flat_triangle_is_valid() -> None:
    """1 um short of flat: a nudge must not be what breaks it."""
    base, side = 19.999, 10.0
    apex = {"x": base / 2, "y": (side**2 - (base / 2) ** 2) ** 0.5}
    corners = [{"x": 0, "y": 0}, {"x": base, "y": 0}, apex]
    entities = [
        {"kind": "line", "id": f"e{i}", "start": at, "end": corners[(i + 1) % 3]}
        for i, at in enumerate(corners)
    ]
    constraints: list[dict[str, Any]] = [
        {
            "kind": "coincident",
            "a": {"entity": f"e{i}", "point": "end"},
            "b": {"entity": f"e{(i + 1) % 3}", "point": "start"},
        }
        for i in range(3)
    ]
    constraints += [
        {"kind": "distance", "entity": f"e{i}", "value_mm": size}
        for i, size in enumerate((base, side, side))
    ]
    definition = SketchDefinition.model_validate(
        {"entities": entities, "constraints": constraints}
    )
    assert diagnose_overdefinition(definition) is None


def test_an_origin_or_axis_pin_is_never_the_users_fault() -> None:
    """Symmetric about an axis pinned at both ends repeats a pin (datum.ts)."""
    entities = [
        {
            "kind": "line",
            "id": "axis",
            "construction": True,
            "start": {"x": 0, "y": -10},
            "end": {"x": 0, "y": 10},
        },
        {
            "kind": "line",
            "id": "a",
            "start": {"x": -5, "y": 3},
            "end": {"x": 5, "y": 3},
        },
    ]
    constraints: list[dict[str, Any]] = [
        {"kind": "fixed", "point": {"entity": "axis", "point": end}}
        for end in ("start", "end")
    ]
    constraints.append(
        {
            "kind": "symmetric",
            "a": {"entity": "a", "point": "start"},
            "b": {"entity": "a", "point": "end"},
            "line": "axis",
        }
    )
    assert (
        diagnose_overdefinition(
            SketchDefinition.model_validate(
                {"entities": entities, "constraints": constraints}
            )
        )
        is None
    )


def test_a_failed_sketch_names_its_dimensions_in_the_tree() -> None:
    sketch = _shaft(e3=14.0)
    result = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {
                "part_id": str(uuid.uuid4()),
                "tree_version": 1,
                "features": [
                    {
                        "id": str(uuid.uuid4()),
                        "feature": {
                            "type": "sketch",
                            "version": 1,
                            "params": {
                                "plane": {"kind": "datum_plane", "plane": "XZ"},
                                **sketch,
                            },
                        },
                    }
                ],
            }
        )
    )
    error = result.result.features[0].error
    assert error is not None
    assert error.code == "sketch_conflicting"
    assert "30 mm, 14 mm, 2.5 mm, 2.5 mm, 10 mm" in error.message
    assert error.sketch_diagnosis is not None
    assert _named(sketch, error.sketch_diagnosis.conflicting_constraints) == {
        ("e1", 30),
        ("e3", 14),
        ("e5", 2.5),
        ("e7", 2.5),
        ("e9", 10),
    }


@pytest.mark.parametrize("sizes", [{}, {"e3": 14.0}])
def test_the_endpoint_is_deterministic(sizes: dict[str, float]) -> None:
    client = TestClient(app)
    first = client.post("/api/v1/sketch/check", json=_shaft(**sizes))
    assert first.status_code == 200
    assert first.json()["classification"] == ("conflicting" if sizes else "redundant")
    assert (
        client.post("/api/v1/sketch/check", json=_shaft(**sizes)).content
        == first.content
    )


def test_a_malformed_sketch_is_a_422() -> None:
    body = {
        "entities": [],
        "constraints": [{"kind": "distance", "entity": "nope", "value_mm": 1}],
    }
    response = TestClient(app).post("/api/v1/sketch/check", json=body)
    assert response.status_code == 422
    assert "sketch_invalid" in response.text
