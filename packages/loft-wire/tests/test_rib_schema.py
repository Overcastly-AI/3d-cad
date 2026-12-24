"""The rib feature's wire contract (RIB-WEB)."""

import uuid
from typing import Any

import pytest
from loft_wire.body_types import (
    BASE_BODY_AFFECTING_FEATURE_TYPES,
    BODY_AFFECTING_FEATURE_TYPES,
)
from loft_wire.features import FEATURE_REGISTRY, RibFeature, feature_references
from loft_wire.rib import RibParamsV1
from pydantic import ValidationError

SKETCH = uuid.UUID(int=7)


def _params(**more: Any) -> dict[str, Any]:
    profile = {"kind": "feature", "feature_id": str(SKETCH)}
    return {"profile": profile, "thickness_mm": 3.0, **more}


def test_the_defaults_are_a_symmetric_rib_to_next() -> None:
    params = RibParamsV1.model_validate(_params())
    assert (params.direction, params.side, params.extent, params.flip) == (
        "parallel",
        "symmetric",
        "to_next",
        False,
    )
    # A rib saved before there was a draft loads as one without.
    assert (params.draft_angle_deg, params.thickness_at) == (0.0, "top")


def test_a_rib_changes_a_body_but_cannot_start_one() -> None:
    assert "rib" in FEATURE_REGISTRY.models()
    assert "rib" in BODY_AFFECTING_FEATURE_TYPES
    assert "rib" not in BASE_BODY_AFFECTING_FEATURE_TYPES


def test_it_references_its_sketch() -> None:
    feature = RibFeature.model_validate(
        {"type": "rib", "version": 1, "params": _params()}
    )
    assert [slot.ref.feature_id for slot in feature_references(feature)] == [SKETCH]


@pytest.mark.parametrize(
    "bad",
    [
        {"thickness_mm": 0},
        {"thickness_mm": -1},
        {"distance_mm": 0},
        {"direction": "sideways"},
        {"side": "left"},
        {"extent": "through_all"},
        {"draft_angle_deg": -1},
        {"draft_angle_deg": 30.5},
        {"thickness_at": "middle"},
    ],
)
def test_bad_values_are_refused(bad: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        RibParamsV1.model_validate(_params(**bad))
