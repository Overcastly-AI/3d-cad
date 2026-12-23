"""Several drill points in one Hole (SolidWorks Hole Wizard positions).

Moved out of ``test_hole.py`` (file-size gate); it reuses that file's 40x25x10
block fixtures. One feature, one size: every point drills, a point off the
face fails the whole feature, and a one-point hole's stored bytes are
unchanged by ``extra_positions``.
"""

import math
import sys
from pathlib import Path
from typing import Any

from loft_wire.features import HoleParamsV1

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_hole import (
    EXTRUDE_ID,
    HOLE_ID,
    SKETCH_ID,
    THROUGH,
    TOP_FACE,
    _approx,  # pyright: ignore[reportPrivateUsage]
    _post,  # pyright: ignore[reportPrivateUsage]
    _request,  # pyright: ignore[reportPrivateUsage]
    block_sketch,
    extrude_add,
    hole_input,
)


def _multi_point_hole(
    points: list[tuple[float, float, float]], diameter_mm: float
) -> dict[str, Any]:
    entry = hole_input(HOLE_ID, TOP_FACE, points[0], diameter_mm, THROUGH)
    entry["feature"]["params"]["extra_positions"] = [
        {"x": x, "y": y, "z": z} for x, y, z in points[1:]
    ]
    return entry


def test_multi_point_hole_drills_every_point_with_one_size() -> None:
    """Two points, one feature: the volume loses two bores of the one diameter."""
    result = _post(
        _request(
            [
                block_sketch(SKETCH_ID),
                extrude_add(EXTRUDE_ID, SKETCH_ID, 10.0),
                _multi_point_hole([(10.0, 12.5, 10.0), (30.0, 12.5, 10.0)], 6.0),
            ]
        )
    )
    assert [r.status for r in result.features] == ["ok", "ok", "ok"]
    assert result.properties is not None
    assert result.properties.volume == _approx(40 * 25 * 10 - 2 * math.pi * 9 * 10)
    assert result.properties.topology.faces == 8


def test_multi_point_hole_with_one_point_off_the_body_is_typed_error() -> None:
    """Each point is checked on its own: one off the face fails the feature
    (hole_off_body) rather than silently drilling only the others."""
    result = _post(
        _request(
            [
                block_sketch(SKETCH_ID),
                extrude_add(EXTRUDE_ID, SKETCH_ID, 10.0),
                _multi_point_hole([(10.0, 12.5, 10.0), (100.0, 100.0, 10.0)], 6.0),
            ]
        )
    )
    assert [r.status for r in result.features] == ["ok", "ok", "error"]
    assert result.features[2].error is not None
    assert result.features[2].error.code == "hole_off_body"


def test_single_point_hole_omits_extra_positions_from_its_dump() -> None:
    """A one-point hole's stored bytes are unchanged by the new field."""
    params = HoleParamsV1.model_validate(
        hole_input(HOLE_ID, TOP_FACE, (20.0, 12.5, 10.0), 6.0, THROUGH)["feature"][
            "params"
        ]
    )
    assert "extra_positions" not in params.model_dump(mode="json")
    assert params.positions() == [params.position]
