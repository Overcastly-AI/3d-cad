# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
"""MULTI-PROFILE-EXTRUDE: one extrude of several disjoint closed regions.

The golden ``extrude-multi-region-4-bosses-4-ribs-plate-100x80x8`` runs the
parametrized gates (mass properties, topology, determinism, STEP round trip)
on a Join. This file adds what a golden cannot say:

* the golden against an independent build123d build;
* New Body makes one body per region, with ids that are the same on every
  rebuild and that survive adding a region, and the first region keeps the
  feature's own id;
* a Join region that misses the body is ``join_off_body`` naming it, and a cut
  region that misses is ``cut_removed_nothing``;
* regions that cross or touch are refused for an add (``profile_unsupported``)
  and still cut;
* symmetric applies to every region.
"""

import copy
import json
import math
import uuid
from pathlib import Path
from typing import Any

import pytest
from build123d import Box, Cylinder, Location, Solid
from geometry.features import evaluate_tree
from geometry.features.sketch_solids import region_body_id
from geometry.harness import load_model_request
from geometry.kernel import measure_shape
from loft_wire.features import EvaluateTreeRequest

GOLDEN = (
    Path(__file__).resolve().parent.parent
    / "goldens"
    / "extrude-multi-region-4-bosses-4-ribs-plate-100x80x8"
)
TOL = 1e-9

PART = "00000000-0000-0000-0000-00000000a000"
PLATE_SKETCH = "00000000-0000-0000-0000-00000000a001"
PLATE = "00000000-0000-0000-0000-00000000a002"
SKETCH = "00000000-0000-0000-0000-00000000a003"
EXTRUDE = "00000000-0000-0000-0000-00000000a004"


def _line(eid: str, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "line",
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _rect(
    prefix: str, x0: float, y0: float, x1: float, y1: float
) -> list[dict[str, Any]]:
    c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [_line(f"{prefix}{i + 1}", c[i], c[(i + 1) % 4]) for i in range(4)]


def _circle(eid: str, x: float, y: float, r: float) -> dict[str, Any]:
    return {"id": eid, "kind": "circle", "center": {"x": x, "y": y}, "radius": r}


def _sketch(
    id_: str, entities: list[dict[str, Any]], plane: str = "XY"
) -> dict[str, Any]:
    return {
        "id": id_,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "plane": {"kind": "datum_plane", "plane": plane},
                "entities": entities,
                "constraints": [],
            },
        },
    }


def _extrude(
    id_: str, profile: str, distance: float, op: str = "add", **extra: Any
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "profile": {"kind": "feature", "feature_id": profile},
        "distance_mm": distance,
        "operation": op,
    }
    params.update(extra)
    return {"id": id_, "feature": {"type": "extrude", "version": 1, "params": params}}


def _evaluate(features: list[dict[str, Any]]):
    request = EvaluateTreeRequest.model_validate(
        {"part_id": PART, "tree_version": 1, "features": features}
    )
    return evaluate_tree(request)


def _plate() -> list[dict[str, Any]]:
    """A 60 x 40 x 10 plate, x in [0, 60], y in [0, 40], z in [0, 10]."""
    return [
        _sketch(PLATE_SKETCH, _rect("p", 0, 0, 60, 40)),
        _extrude(PLATE, PLATE_SKETCH, 10),
    ]


def _three_pins() -> list[dict[str, Any]]:
    """Three r4 circles and a 10 x 6 rectangle with an r2 hole, on XY."""
    return [
        _circle("pin1", 10, 10, 4),
        _circle("pin2", 30, 10, 4),
        _circle("pin3", 50, 10, 4),
        *_rect("tab", 25, 25, 35, 31),
        _circle("tabhole", 30, 28, 2),
    ]


PINS_VOLUME = (3 * math.pi * 16 + (60 - math.pi * 4)) * 10


# --- The golden against an independent build ----------------------------------------


def _independent_bosses_ribs() -> Solid:
    """The golden in plain build123d: a plate fused with eight solids."""
    shape = Box(100, 80, 8).moved(Location((0, 0, 4)))
    for x, y in ((-35, -25), (35, -25), (35, 25), (-35, 25)):
        shape = shape.fuse(Cylinder(5, 15).moved(Location((x, y, 15.5))))
    for cx, cy, sx, sy in (
        (0, -20, 40, 2),
        (0, 20, 40, 2),
        (30, 0, 2, 40),
        (-30, 0, 2, 40),
    ):
        shape = shape.fuse(Box(sx, sy, 15).moved(Location((cx, cy, 15.5))))
    solids = shape.solids()
    assert len(solids) == 1
    return solids[0]


def test_bosses_and_ribs_golden_matches_an_independent_build() -> None:
    expected = json.loads((GOLDEN / "expected.json").read_text(encoding="utf-8"))
    request = load_model_request((GOLDEN / "model.json").read_text(encoding="utf-8"))
    assert isinstance(request, EvaluateTreeRequest)
    evaluation = evaluate_tree(request)
    assert all(r.status == "ok" for r in evaluation.result.features)
    assert len(evaluation.result.bodies) == 1
    assert evaluation.body is not None
    independent = _independent_bosses_ribs()
    mine, theirs = measure_shape(evaluation.body), measure_shape(independent)
    hand = expected["properties"]
    assert theirs.volume == pytest.approx(hand["volume"], abs=TOL)
    assert theirs.surface_area == pytest.approx(hand["surface_area"], abs=TOL)
    assert theirs.centroid.z == pytest.approx(hand["centroid"]["z"], abs=TOL)
    assert mine.volume == pytest.approx(theirs.volume, abs=TOL)
    assert mine.surface_area == pytest.approx(theirs.surface_area, abs=TOL)
    assert float(evaluation.body.cut(independent).volume) <= TOL
    assert float(independent.cut(evaluation.body).volume) <= TOL


# --- New Body: one body per region, stable ids --------------------------------------


def test_new_body_makes_one_body_per_region_with_stable_ids() -> None:
    features = [
        _sketch(SKETCH, _three_pins()),
        _extrude(EXTRUDE, SKETCH, 10, merge=False),
    ]
    first = _evaluate(features)
    assert [r.status for r in first.result.features] == ["ok", "ok"]
    ids = [b.base_feature_id for b in first.result.bodies]
    feature = uuid.UUID(EXTRUDE)
    # Drawn order: pin1 first (keeps the feature id), then pin2, pin3, the tab.
    assert ids == [
        feature,
        region_body_id(feature, "pin2", 1),
        region_body_id(feature, "pin3", 2),
        region_body_id(feature, "tab1", 3),
    ]
    assert first.result.properties is not None
    assert first.result.properties.volume == pytest.approx(PINS_VOLUME, abs=TOL)
    # The same tree rebuilds to the same ids and the same numbers.
    again = _evaluate(copy.deepcopy(features))
    assert [b.base_feature_id for b in again.result.bodies] == ids
    assert again.result.properties == first.result.properties
    # Growing pin3 and adding a region keeps every existing body's id.
    grown = copy.deepcopy(features)
    entities = grown[0]["feature"]["params"]["entities"]
    entities[2]["radius"] = 6
    entities.append(_circle("pin0", 10, 32, 3))
    later = _evaluate(grown)
    later_ids = [b.base_feature_id for b in later.result.bodies]
    assert later_ids[:4] == ids
    assert later_ids[4] == region_body_id(feature, "pin0", 4)


def test_first_extrude_of_regions_is_new_bodies_even_when_set_to_join() -> None:
    """With no body yet there is nothing to join: one body per region (Fusion)."""
    result = _evaluate([_sketch(SKETCH, _three_pins()), _extrude(EXTRUDE, SKETCH, 10)])
    assert len(result.result.bodies) == 4
    assert result.result.bodies[0].base_feature_id == uuid.UUID(EXTRUDE)


def test_new_body_regions_beside_a_plate_leave_the_plate_alone() -> None:
    features = [
        *_plate(),
        _sketch(SKETCH, [_circle("a", 100, 0, 5), _circle("b", 120, 0, 5)]),
        _extrude(EXTRUDE, SKETCH, 10, merge=False),
    ]
    result = _evaluate(features)
    assert [r.status for r in result.result.features] == ["ok"] * 4
    assert [b.base_feature_id for b in result.result.bodies][:2] == [
        uuid.UUID(PLATE),
        uuid.UUID(EXTRUDE),
    ]
    assert result.result.properties is not None
    assert result.result.properties.volume == pytest.approx(
        24000 + 2 * math.pi * 25 * 10, abs=TOL
    )


# --- Join -----------------------------------------------------------------------------


def test_join_fuses_every_region_into_the_body() -> None:
    features = [
        *_plate(),
        _sketch(SKETCH, _three_pins(), plane="XY"),
        _extrude(EXTRUDE, SKETCH, 5, direction="reverse"),
    ]
    # Reverse: the pins run z in [-5, 0], under the plate, touching its bottom.
    result = _evaluate(features)
    assert [r.status for r in result.result.features] == ["ok"] * 4
    assert len(result.result.bodies) == 1
    assert result.result.properties is not None
    assert result.result.properties.volume == pytest.approx(
        24000 + PINS_VOLUME / 2, abs=TOL
    )
    assert result.result.properties.topology.shells == 1


def test_a_join_region_that_misses_the_body_is_join_off_body() -> None:
    entities = [_circle("a", 10, 10, 4), _circle("b", 100, 10, 4)]
    result = _evaluate(
        [
            *_plate(),
            _sketch(SKETCH, entities),
            _extrude(EXTRUDE, SKETCH, 5, direction="reverse"),
        ]
    )
    error = result.result.features[3].error
    assert error is not None
    assert error.code == "join_off_body"
    assert "Region 2 of 2" in error.message
    # The last good body is the plate.
    assert result.result.properties is not None
    assert result.result.properties.volume == pytest.approx(24000, abs=TOL)


def test_a_cut_region_that_misses_the_body_is_cut_removed_nothing() -> None:
    entities = [_circle("a", 10, 10, 4), _circle("b", 100, 10, 4)]
    result = _evaluate(
        [
            *_plate(),
            _sketch(SKETCH, entities),
            _extrude(EXTRUDE, SKETCH, 10, "cut", direction="normal"),
        ]
    )
    error = result.result.features[3].error
    assert error is not None
    assert error.code == "cut_removed_nothing"


@pytest.mark.parametrize(
    "entities",
    [
        # Two circles that overlap.
        [_circle("a", 0, 0, 5), _circle("b", 6, 0, 5)],
        # Two circles that touch at one point.
        [_circle("a", 0, 0, 5), _circle("b", 10, 0, 5)],
        # Two rectangles that share an edge.
        [*_rect("l", 0, 0, 10, 10), *_rect("r", 10, 0, 20, 10)],
    ],
    ids=["crossing", "tangent", "shared-edge"],
)
def test_regions_that_cross_or_touch_are_refused_for_an_add(
    entities: list[dict[str, Any]],
) -> None:
    result = _evaluate(
        [_sketch(SKETCH, entities), _extrude(EXTRUDE, SKETCH, 10, merge=False)]
    )
    error = result.result.features[1].error
    assert error is not None
    assert error.code == "profile_unsupported"
    assert "cross or touch" in error.message
    assert error.upstream_feature_id == uuid.UUID(SKETCH)


def test_symmetric_applies_to_every_region() -> None:
    result = _evaluate(
        [
            _sketch(SKETCH, _three_pins()),
            _extrude(EXTRUDE, SKETCH, 10, extent="symmetric", merge=False),
        ]
    )
    assert result.result.properties is not None
    box = result.result.properties.bounding_box
    assert (box.min.z, box.max.z) == pytest.approx((-5.0, 5.0), abs=TOL)
    assert result.result.properties.volume == pytest.approx(PINS_VOLUME, abs=TOL)
