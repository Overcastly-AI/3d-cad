"""PATTERN-GRID wire contract (docs/RESEARCH.md §30).

The additions to the pattern params are additive: a stored pattern without them
validates, reads the old meaning, and re-serializes to the same bytes, so old
documents load unchanged with no ``param_version`` bump. The new fields carry
their own parse-time rules (the grid's work bound, the skip list's 422s) and the
picked axis joins the dependency graph.
"""

import json
import uuid
from typing import Any

import pytest
from loft_wire.features import (
    MAX_PATTERN_COUNT,
    CircularPatternParamsV1,
    CylinderFaceAxisRef,
    EdgeSubshapeRef,
    LinearPatternParamsV1,
    MirrorBodyScope,
    PatternBodyScope,
    PatternFeature,
    PatternParamsV1,
    feature_references,
    iter_feature_refs,
)
from pydantic import ValidationError

ANCHOR = uuid.UUID("00000000-0000-0000-0000-0000000000a1")

#: A linear pattern exactly as every document stored before PATTERN-GRID.
LEGACY_LINEAR: dict[str, Any] = {
    "pattern": {
        "kind": "linear",
        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
        "spacing_mm": 12.0,
        "count": 3,
    },
    "scope": {"kind": "body"},
}
LEGACY_CIRCULAR: dict[str, Any] = {
    "pattern": {
        "kind": "circular",
        "axis_point": {"x": 0.0, "y": 0.0, "z": 0.0},
        "axis_direction": {"x": 0.0, "y": 0.0, "z": 1.0},
        "angle_deg": 360.0,
        "count": 6,
    },
    "scope": {"kind": "body"},
}


@pytest.mark.parametrize("stored", [LEGACY_LINEAR, LEGACY_CIRCULAR])
def test_a_stored_pattern_round_trips_byte_identically(stored: dict[str, Any]) -> None:
    params = PatternParamsV1.model_validate(stored)
    assert params.model_dump(mode="json") == stored
    assert json.loads(params.model_dump_json()) == stored


@pytest.mark.parametrize("scope", [PatternBodyScope, MirrorBodyScope])
def test_whole_is_written_only_when_it_is_set(
    scope: type[PatternBodyScope] | type[MirrorBodyScope],
) -> None:
    """PATTERN-BODY-AFTER-CUT: a stored body scope has no ``whole`` and gains none."""
    assert scope.model_validate({"kind": "body"}).model_dump() == {"kind": "body"}
    new = {"kind": "body", "whole": True}
    assert scope.model_validate(new).model_dump() == new


def test_a_stored_linear_pattern_reads_the_single_row_meaning() -> None:
    linear = PatternParamsV1.model_validate(LEGACY_LINEAR).pattern
    assert isinstance(linear, LinearPatternParamsV1)
    assert linear.distance_type == "spacing"
    assert (linear.flip, linear.symmetric) == (False, False)
    assert linear.direction_2 is None
    assert linear.skip == []


def test_a_stored_circular_pattern_reads_the_typed_axis() -> None:
    circular = PatternParamsV1.model_validate(LEGACY_CIRCULAR).pattern
    assert isinstance(circular, CircularPatternParamsV1)
    assert circular.axis_ref is None
    assert circular.flip is False
    assert circular.skip == []


def _grid(**extra: Any) -> dict[str, Any]:
    return {
        "kind": "linear",
        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
        "spacing_mm": 20.0,
        "count": 4,
        "direction_2": {
            "direction": {"x": 0.0, "y": 1.0, "z": 0.0},
            "spacing_mm": 40.0,
            "count": 3,
            "distance_type": "extent",
        },
        **extra,
    }


def test_a_grid_round_trips_with_only_its_set_fields() -> None:
    grid = _grid(skip=[{"i": 1, "j": 1}, {"i": 3}])
    parsed = LinearPatternParamsV1.model_validate(grid)
    assert parsed.model_dump(mode="json") == {
        **grid,
        "skip": [{"i": 1, "j": 1}, {"i": 3}],
    }


def test_the_grid_total_is_the_work_bound_not_each_direction() -> None:
    # 25 x 21 = 525 > 500, though each count is far under the ceiling.
    with pytest.raises(ValidationError, match="525 instances"):
        LinearPatternParamsV1.model_validate(
            {
                "kind": "linear",
                "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                "spacing_mm": 1.0,
                "count": 25,
                "direction_2": {
                    "direction": {"x": 0.0, "y": 1.0, "z": 0.0},
                    "spacing_mm": 1.0,
                    "count": 21,
                },
            }
        )


def test_a_symmetric_direction_counts_both_sides_against_the_bound() -> None:
    row = {
        "kind": "linear",
        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
        "spacing_mm": 1.0,
        "count": MAX_PATTERN_COUNT // 2 + 1,
        "symmetric": True,
    }
    with pytest.raises(ValidationError, match="instances in all"):
        LinearPatternParamsV1.model_validate(row)
    LinearPatternParamsV1.model_validate({**row, "count": MAX_PATTERN_COUNT // 2})


@pytest.mark.parametrize(
    ("skip", "message"),
    [
        ([{"i": 0, "j": 0}], "the seed"),
        ([{"i": 0}], "the seed"),
        ([{"i": 2}, {"i": 2, "j": 0}], "more than once"),
    ],
)
def test_skip_refuses_the_seed_and_duplicates(
    skip: list[dict[str, int]], message: str
) -> None:
    with pytest.raises(ValidationError, match=message):
        LinearPatternParamsV1.model_validate(_grid(skip=skip))


def test_a_circular_skip_has_no_second_index() -> None:
    with pytest.raises(ValidationError, match="j = 0"):
        CircularPatternParamsV1.model_validate(
            {**LEGACY_CIRCULAR["pattern"], "skip": [{"i": 2, "j": 1}]}
        )


def _circular_feature(axis_ref: dict[str, Any]) -> PatternFeature:
    return PatternFeature.model_validate(
        {
            "type": "pattern",
            "version": 1,
            "params": {
                "pattern": {**LEGACY_CIRCULAR["pattern"], "axis_ref": axis_ref},
                "scope": {"kind": "body"},
            },
        }
    )


CYLINDER_REF: dict[str, Any] = {
    "kind": "cylinder_face",
    "anchor": {"kind": "feature", "feature_id": str(ANCHOR)},
    "signature": {
        "axis_origin": {"x": 30.0, "y": 30.0, "z": 10.0},
        "axis_dir": {"x": 0.0, "y": 0.0, "z": 1.0},
        "radius_mm": 10.0,
        "centroid": {"x": 30.0, "y": 30.0, "z": 15.0},
    },
}
EDGE_REF: dict[str, Any] = {
    "kind": "subshape",
    "feature_id": str(ANCHOR),
    "subshape_type": "edge",
    "selector": {
        "selector_version": 1,
        "signature": {
            "curve": "line",
            "end_a": {"x": 0.0, "y": 0.0, "z": 0.0},
            "end_b": {"x": 0.0, "y": 0.0, "z": 10.0},
            "midpoint": {"x": 0.0, "y": 0.0, "z": 5.0},
            "length_mm": 10.0,
        },
    },
}


@pytest.mark.parametrize("axis_ref", [CYLINDER_REF, EDGE_REF])
def test_a_picked_axis_is_a_dependency_on_its_feature(axis_ref: dict[str, Any]) -> None:
    feature = _circular_feature(axis_ref)
    pattern = feature.params.pattern
    assert isinstance(pattern, CircularPatternParamsV1)
    assert isinstance(pattern.axis_ref, CylinderFaceAxisRef | EdgeSubshapeRef)
    slots = [(r.slot, r.ref.feature_id) for r in feature_references(feature)]
    assert slots == [("pattern.axis_ref", ANCHOR)]
    assert [r.feature_id for r in iter_feature_refs(feature)] == [ANCHOR]


def test_an_origin_axis_pick_is_no_dependency() -> None:
    feature = _circular_feature({"kind": "origin_axis", "axis": "Z"})
    assert feature_references(feature) == ()
