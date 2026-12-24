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
from geometry.sketch import PlanegcsSketchSolver
from geometry.sketch.overdefined import diagnose_overdefinition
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
