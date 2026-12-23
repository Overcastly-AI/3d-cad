"""Fillet/chamfer edge selectors: the rules are additive, old params unchanged."""

from typing import Any

import pytest
from loft_wire.features import (
    BetweenEdgesSelector,
    ChamferParamsV1,
    FeatureEdgesSelector,
    FilletFeature,
    FilletParamsV1,
    PickedEdgesSelector,
    feature_references,
)
from pydantic import ValidationError

EDGE_REF: dict[str, Any] = {
    "kind": "subshape",
    "feature_id": "00000000-0000-0000-0000-000000000001",
    "subshape_type": "edge",
    "selector": {
        "selector_version": 1,
        "signature": {
            "curve": "line",
            "end_a": {"x": 0.0, "y": 0.0, "z": 10.0},
            "end_b": {"x": 40.0, "y": 0.0, "z": 10.0},
            "midpoint": {"x": 20.0, "y": 0.0, "z": 10.0},
            "length_mm": 40.0,
        },
    },
}
FACE_REF: dict[str, Any] = {
    "kind": "subshape",
    "feature_id": "00000000-0000-0000-0000-000000000002",
    "subshape_type": "face",
    "selector": {
        "selector_version": 1,
        "signature": {
            "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
            "centroid": {"x": 5.0, "y": 5.0, "z": 2.0},
            "area_mm2": 100.0,
        },
    },
}


def _feature(n: int) -> dict[str, str]:
    return {"kind": "feature", "feature_id": f"00000000-0000-0000-0000-00000000000{n}"}


@pytest.mark.parametrize(
    "edges",
    [
        {"kind": "all_edges"},
        {"kind": "axis_parallel", "axis": "Z"},
        {"kind": "edges", "refs": [EDGE_REF]},
    ],
)
def test_params_stored_before_the_rules_load_and_dump_unchanged(
    edges: dict[str, Any],
) -> None:
    stored = {"radius_mm": 2.0, "edges": edges}
    params = FilletParamsV1.model_validate(stored)
    assert params.model_dump(mode="json", exclude_unset=True) == stored
    if isinstance(params.edges, PickedEdgesSelector):
        assert params.edges.tangent_chain is False


def test_the_rules_validate_with_their_defaults() -> None:
    between = FilletParamsV1.model_validate(
        {
            "radius_mm": 0.5,
            "edges": {
                "kind": "between",
                "a": {"features": [_feature(3)]},
                "b": {"faces": [FACE_REF]},
            },
        }
    ).edges
    assert isinstance(between, BetweenEdgesSelector)
    assert between.convexity == "all"
    own = ChamferParamsV1.model_validate(
        {
            "distance_mm": 1.0,
            "edges": {
                "kind": "feature_edges",
                "source": {"features": [_feature(3)]},
                "convexity": "concave",
            },
        }
    ).edges
    assert isinstance(own, FeatureEdgesSelector)


def test_a_rule_side_names_something() -> None:
    with pytest.raises(ValidationError, match="at least one feature or face"):
        FilletParamsV1.model_validate(
            {
                "radius_mm": 1.0,
                "edges": {"kind": "feature_edges", "source": {}},
            }
        )


def test_a_rules_features_and_faces_are_dependencies() -> None:
    envelope = FilletFeature.model_validate(
        {
            "type": "fillet",
            "version": 1,
            "params": {
                "radius_mm": 1.0,
                "edges": {
                    "kind": "between",
                    "a": {"features": [_feature(3), _feature(4)]},
                    "b": {"faces": [FACE_REF]},
                },
            },
        }
    )
    slots = [ref.slot for ref in feature_references(envelope)]
    assert slots == [
        "edges.a.features[0]",
        "edges.a.features[1]",
        "edges.b.faces[0]",
    ]
