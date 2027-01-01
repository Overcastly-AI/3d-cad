"""``scope: {"kind": "body", "whole": true}`` (PATTERN-BODY-AFTER-CUT, RESEARCH §42).

The tree is the golden ``body-pattern-and-mirror-after-cuts-54x60x10``: a 30 x 40 x
10 plate, x 0..30 and y -10..30, with an r4 hole at (12,20) and then an r2 hole at
(3,5). Every volume here is worked out by hand from that outline.
"""

import json
from math import pi
from pathlib import Path
from typing import Any

import pytest
from geometry.features import evaluate_tree
from loft_wire.features import EvaluateTreeRequest

MODEL = json.loads(
    (
        Path(__file__).resolve().parent.parent
        / "goldens/body-pattern-and-mirror-after-cuts-54x60x10/model.json"
    ).read_text()
)
PLATE = MODEL["features"][:4]
WHOLE = {"kind": "body", "whole": True}
#: The spellings a stored feature can have: none, null, and the one the web sent.
STORED: list[dict[str, Any]] = [{}, {"scope": None}, {"scope": {"kind": "body"}}]

ROW = {
    "kind": "linear",
    "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
    "spacing_mm": 24.0,
    "count": 2,
}
GRID = {
    **ROW,
    "direction_2": {
        "direction": {"x": 0.0, "y": 1.0, "z": 0.0},
        "spacing_mm": 40.0,
        "count": 2,
    },
}
#: Half a turn about the plate's own center, which lands it on itself.
RING = {
    "kind": "circular",
    "axis_point": {"x": 15.0, "y": 10.0, "z": 0.0},
    "axis_direction": {"x": 0.0, "y": 0.0, "z": 1.0},
    "angle_deg": 360.0,
    "count": 2,
}


def _pattern(geometry: dict[str, Any], scope: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": "00000000-0000-0000-0000-00000000cccc",
        "feature": {
            "type": "pattern",
            "version": 1,
            "params": {"pattern": geometry, **scope},
        },
    }


def _mirror(scope: dict[str, Any]) -> dict[str, Any]:
    plane = {"kind": "datum_plane", "plane": "XZ"}
    return {
        "id": "00000000-0000-0000-0000-00000000dddd",
        "feature": {
            "type": "mirror",
            "version": 1,
            "params": {"plane": plane, **scope},
        },
    }


def _request(*features: dict[str, Any]) -> EvaluateTreeRequest:
    return EvaluateTreeRequest.model_validate(
        {**MODEL, "features": [*PLATE, *features]}
    )


def _volume(*features: dict[str, Any]) -> float:
    result = evaluate_tree(_request(*features)).result
    assert [f.status for f in result.features] == ["ok"] * (len(PLATE) + len(features))
    assert result.properties is not None
    return result.properties.volume


@pytest.mark.parametrize(
    ("geometry", "whole", "stored"),
    [
        # 54 x 40, both r4 holes and the seed r2; the copied r2 is filled.
        pytest.param(ROW, 21600 - 360 * pi, 12000 - 240 * pi, id="row"),
        # 54 x 80, four r4 holes and the two r2 holes at x = 3. The stored rule
        # cuts (27,5) only: (3,45) and (27,45) are off the plate.
        pytest.param(GRID, 43200 - 720 * pi, 12000 - 240 * pi, id="grid"),
        # The turned copy fills both holes, and both of its own are filled.
        pytest.param(RING, 12000.0, 12000 - 240 * pi, id="ring"),
    ],
)
def test_a_pattern_right_after_a_cut(
    geometry: dict[str, Any], whole: float, stored: float
) -> None:
    assert _volume(_pattern(geometry, {"scope": WHOLE})) == pytest.approx(
        whole, abs=1e-8
    )
    for scope in STORED:
        assert _volume(_pattern(geometry, scope)) == pytest.approx(stored, abs=1e-8)


def test_a_mirror_right_after_a_cut() -> None:
    # 30 x 60 with the r4 hole and its image; the r2 holes fill each other.
    assert _volume(_mirror({"scope": WHOLE})) == pytest.approx(
        18000 - 320 * pi, abs=1e-8
    )
    # The stored rule cuts the r2 hole's image at (3,-5).
    for scope in STORED:
        assert _volume(_mirror(scope)) == pytest.approx(12000 - 240 * pi, abs=1e-8)


def test_a_stored_feature_keeps_its_bytes() -> None:
    """Nothing about the new field reaches a stored feature: the request (which every
    cache key and drawing address hashes) and the mesh are the same bytes, and
    ``whole: false`` is another spelling of the same thing."""
    spellings = [*STORED, {"scope": {"kind": "body", "whole": False}}]
    requests = [_request(_pattern(ROW, s), _mirror(s)) for s in spellings]
    assert {r.model_dump_json() for r in requests} == {requests[0].model_dump_json()}
    assert "whole" not in requests[0].model_dump_json()
    for item in requests[0].features[-2:]:
        params = item.feature.params.model_dump(mode="json")
        assert params["scope"] == {"kind": "body"}
    assert len({evaluate_tree(r).glb for r in requests}) == 1
