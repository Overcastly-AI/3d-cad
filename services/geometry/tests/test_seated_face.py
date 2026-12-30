"""Where an ``on_face`` datum's face is, on the wire (``FeatureResult.seated_face``).

The plane's zero stays at the picked point; the face's center does not. The
sketcher snapped to the first under the name of the second.
"""

import uuid
from typing import Any

import pytest
from geometry.features import evaluate_tree
from loft_wire.features import EvaluateTreeRequest, FeatureResult

SKETCH, BLOCK, DATUM = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


def _feature(feature_id: uuid.UUID, kind: str, params: dict[str, Any]) -> Any:
    return {
        "id": str(feature_id),
        "feature": {"type": kind, "version": 1, "params": params},
    }


def _datum_on_top_of(
    width: float, height: float, *, picked_at: float, offset: float = 0.0
) -> FeatureResult:
    """A *width* x 60 block, and a plane on the top of the 100 x 60 x 20 one."""
    corners = [(0.0, 0.0), (width, 0.0), (width, 60.0), (0.0, 60.0)]
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(zip(corners, corners[1:] + corners[:1], strict=True))
    ]
    signature = {
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": picked_at, "y": 30.0, "z": 20.0},
        "area_mm2": picked_at * 2 * 60.0,
    }
    request = {
        "part_id": str(uuid.uuid4()),
        "tree_version": 1,
        "features": [
            _feature(
                SKETCH,
                "sketch",
                {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": lines,
                    "constraints": [],
                },
            ),
            _feature(
                BLOCK,
                "extrude",
                {
                    "profile": {"kind": "feature", "feature_id": str(SKETCH)},
                    "distance_mm": height,
                    "operation": "add",
                },
            ),
            _feature(
                DATUM,
                "datum",
                {
                    "kind": "on_face",
                    "offset_mm": offset,
                    "face": {
                        "kind": "subshape",
                        "feature_id": str(BLOCK),
                        "subshape_type": "face",
                        "selector": {"selector_version": 1, "signature": signature},
                    },
                },
            ),
        ],
    }
    parsed = EvaluateTreeRequest.model_validate(request)
    sketch, block, datum = evaluate_tree(parsed).result.features
    # A rebuild served from the cache says the same.
    assert evaluate_tree(parsed).result.features[-1] == datum
    assert "seated_face" not in sketch.model_dump()
    assert "seated_face" not in block.model_dump()
    return datum


@pytest.mark.parametrize(
    ("width", "height", "offset", "origin", "center"),
    [
        pytest.param(100, 20, 0, (50, 30, 20), (50, 30, 20), id="as picked"),
        pytest.param(60, 20, 0, (50, 30, 20), (30, 30, 20), id="narrower"),
        pytest.param(100, 30, 0, (50, 30, 30), (50, 30, 30), id="taller"),
        pytest.param(60, 20, 5, (50, 30, 25), (30, 30, 20), id="with an offset"),
    ],
)
def test_the_zero_stays_and_the_center_follows_the_face(
    width: float,
    height: float,
    offset: float,
    origin: tuple[float, ...],
    center: tuple[float, ...],
) -> None:
    datum = _datum_on_top_of(width, height, picked_at=50.0, offset=offset)
    assert datum.status == "ok", datum.error
    seat = datum.seated_face
    assert seat is not None
    for at, expected in ((seat.origin, origin), (seat.center, center)):
        assert (at.x, at.y, at.z) == pytest.approx(expected, abs=1e-7)
    assert (seat.normal.x, seat.normal.y, seat.normal.z) == pytest.approx((0, 0, 1))
