"""The hole's drill point and its "To" extent (HOLE-DRILL-POINT, RESEARCH §43).

Every volume is the closed form: a cylinder to the shoulder and, for a drill point
of included angle ``t``, a cone ``r / tan(t / 2)`` high below it. The block is
40 x 25 x H with its corner at the origin; holes start on its top face.
"""

import math
import uuid
from collections.abc import Sequence
from typing import Any

import pytest
from build123d import GeomType
from geometry.drawings.dimensioning import format_hole_callout
from geometry.drawings.measure_holes import hole_features, measure_hole
from geometry.features import evaluate_tree
from loft_wire.features import (
    EvaluateTreeRequest,
    HoleFeature,
    HoleParamsV1,
    feature_references,
)
from pydantic import ValidationError

_R = 4.0
_TIP = _R / math.tan(math.radians(59.0))
_CONE = math.pi * _R**2 * _TIP / 3.0


def _id(n: int) -> str:
    return str(uuid.UUID(int=n))


def _v(x: float, y: float, z: float) -> dict[str, float]:
    return {"x": x, "y": y, "z": z}


def _item(n: int, kind: str, params: dict[str, Any]) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": kind, "version": 1, "params": params}}


def _loop(n: int, points: Sequence[tuple[float, float]]) -> dict[str, Any]:
    ends = zip(points, [*points[1:], points[0]], strict=True)
    return _item(
        n,
        "sketch",
        {
            "plane": {"kind": "datum_plane", "plane": "XY"},
            "entities": [
                {
                    "id": f"e{i}",
                    "kind": "line",
                    "start": {"x": a[0], "y": a[1]},
                    "end": {"x": b[0], "y": b[1]},
                }
                for i, (a, b) in enumerate(ends)
            ],
            "constraints": [],
        },
    )


def _extrude(n: int, sketch: int, distance: float) -> dict[str, Any]:
    profile = {"kind": "feature", "feature_id": _id(sketch)}
    return _item(
        n,
        "extrude",
        {"profile": profile, "distance_mm": distance, "operation": "add"},
    )


def _block(height: float) -> list[dict[str, Any]]:
    return [_loop(1, [(0, 0), (40, 0), (40, 25), (0, 25)]), _extrude(2, 1, height)]


def _face(
    normal: tuple[float, float, float], at: tuple[float, float, float], area: float
) -> dict[str, Any]:
    return {
        "kind": "subshape",
        "feature_id": _id(2),
        "subshape_type": "face",
        "selector": {
            "selector_version": 1,
            "signature": {
                "normal": _v(*normal),
                "centroid": _v(*at),
                "area_mm2": area,
            },
        },
    }


def _hole(
    depth: dict[str, Any], height: float = 20.0, x: float = 20.0, **more: Any
) -> dict[str, Any]:
    return _item(
        9,
        "hole",
        {
            "face": _face((0, 0, 1), (20, 12.5, height), 1000),
            "position": _v(x, 12.5, height),
            "diameter_mm": 2 * _R,
            "depth": depth,
            **more,
        },
    )


def _run(features: list[dict[str, Any]]) -> Any:
    return evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {"part_id": _id(99), "tree_version": 1, "features": features}
        )
    )


def _volume(features: list[dict[str, Any]]) -> float:
    result = _run(features).result
    assert [f.error for f in result.features] == [None] * len(features)
    return float(result.properties.volume)


def _error(features: list[dict[str, Any]]) -> Any:
    return _run(features).result.features[-1].error


def _blind(depth: float, tip: float | None = 118.0) -> dict[str, Any]:
    point = {} if tip is None else {"tip_angle_deg": tip}
    return {"kind": "blind", "depth_mm": depth, **point}


def _to(target: dict[str, Any], tip: float | None = None) -> dict[str, Any]:
    point = {} if tip is None else {"tip_angle_deg": tip}
    return {"kind": "to", "target": target, **point}


_ORIGIN = {"kind": "datum_plane", "plane": "XY"}


def test_a_stored_hole_keeps_its_bytes_and_its_flat_bottom() -> None:
    stored = _hole({"kind": "blind", "depth_mm": 12.0})["feature"]["params"]
    dumped = HoleParamsV1.model_validate(stored).model_dump(mode="json")
    assert dumped["depth"] == {"kind": "blind", "depth_mm": 12.0}
    assert _volume([*_block(20), _hole(_blind(12, None))]) == pytest.approx(
        20000 - 192 * math.pi, abs=1e-9
    )


@pytest.mark.parametrize("angle", [0.0, 180.0, -118.0, 200.0])
def test_an_impossible_tip_angle_is_refused(angle: float) -> None:
    with pytest.raises(ValidationError):
        HoleParamsV1.model_validate(
            _hole(_blind(12, angle))["feature"]["params"],
        )


@pytest.mark.parametrize("angle", [60.0, 90.0, 118.0, 135.0, 179.0])
def test_the_depth_is_to_the_shoulder_for_every_angle(angle: float) -> None:
    cone = math.pi * _R**3 / math.tan(math.radians(angle / 2)) / 3
    assert _volume([*_block(20), _hole(_blind(8, angle))]) == pytest.approx(
        20000 - 128 * math.pi - cone, abs=1e-8
    )


@pytest.mark.parametrize("angle", [1e-9, 1e-3, 179.9999999, 179.9999999999])
def test_an_extreme_tip_angle_never_breaks_the_rebuild(angle: float) -> None:
    """Built right, or a typed error: a needle as long as the block is the bore
    gone through, and a tip too flat to measure is the flat bottom."""
    result = _run([*_block(20), _hole(_blind(8, angle))]).result
    assert result.features[-1].error is None
    gone = 20.0 if angle < 1 else 8.0
    assert result.properties.volume == pytest.approx(
        20000 - 16 * math.pi * gone, abs=0.1
    )


def test_only_the_full_diameter_has_to_fit() -> None:
    # 20 - 19 = 1 mm is left under the shoulder: the tip comes out as a frustum.
    small = _R - math.tan(math.radians(59.0))
    frustum = math.pi / 3 * (_R**2 + _R * small + small**2)
    assert _volume([*_block(20), _hole(_blind(19))]) == pytest.approx(
        20000 - 304 * math.pi - frustum, abs=1e-8
    )
    deep = _error([*_block(20), _hole(_blind(20.5))])
    assert deep.code == "hole_too_deep"
    edge = _error([*_block(20), _hole(_blind(8), x=2.0)])
    assert edge.code == "hole_too_deep"


def _l_part(step: float) -> list[dict[str, Any]]:
    """60 x 20 in plan with a *step* high shelf from x = 40, 25 along z."""
    outline = [(0, 0), (60, 0), (60, step), (40, step), (40, 20), (0, 20)]
    return [_loop(1, outline), _extrude(2, 1, 25)]


def _l_hole(depth: dict[str, Any]) -> dict[str, Any]:
    hole = _hole(depth)
    hole["feature"]["params"]["face"] = _face((0, 1, 0), (20, 20, 12.5), 1000)
    hole["feature"]["params"]["position"] = _v(20, 20, 12.5)
    return hole


def _corner(step: float) -> dict[str, Any]:
    edge = {
        "kind": "subshape",
        "feature_id": _id(2),
        "subshape_type": "edge",
        "selector": {
            "selector_version": 1,
            "signature": {
                "curve": "line",
                "end_a": _v(60, step, 0),
                "end_b": _v(60, step, 25),
                "midpoint": _v(60, step, 12.5),
                "length_mm": 25.0,
            },
        },
    }
    return {"kind": "vertex", "edge": edge, "end": "a"}


@pytest.mark.parametrize("step", [8.0, 5.0])
@pytest.mark.parametrize("to", ["face", "vertex"])
def test_to_ends_level_with_its_target(to: str, step: float) -> None:
    target = _face((0, 1, 0), (50, step, 12.5), 500) if to == "face" else _corner(step)
    whole = 25.0 * (800 + 20 * step)
    assert _volume([*_l_part(step), _l_hole(_to(target, 118.0))]) == pytest.approx(
        whole - 16 * math.pi * (20 - step) - _CONE, abs=1e-8
    )


def _offset_plane(n: int, z: float) -> dict[str, Any]:
    return _item(
        n, "datum", {"kind": "offset", "base": "XY", "offset_mm": z, "flip": False}
    )


def test_to_follows_the_part_when_it_grows() -> None:
    """The manifold's port: drilled from the top to the level of a cross passage,
    it still ends there when the block is made taller."""
    plane = {"kind": "feature", "feature_id": _id(3)}
    for height in (20.0, 30.0):
        tree = [*_block(height), _offset_plane(3, 6.0), _hole(_to(plane), height)]
        assert _volume(tree) == pytest.approx(
            1000 * height - 16 * math.pi * (height - 6), abs=1e-8
        )


def test_to_may_open_into_another_cut() -> None:
    """Drilled To the middle of a hole that crosses it, the full diameter is not
    all metal: the same depth typed as Blind is refused, To is not."""
    side = _item(
        4,
        "hole",
        {
            "face": _face((-1, 0, 0), (0, 12.5, 10), 500),
            "position": _v(0, 12.5, 10),
            "diameter_mm": 6.0,
            "depth": {"kind": "blind", "depth_mm": 30.0},
        },
    )
    plane = {"kind": "feature", "feature_id": _id(3)}
    base = [*_block(20), side, _offset_plane(3, 10.0)]
    assert _error([*base, _hole(_blind(10, None))]).code == "hole_too_deep"
    passage = 20000 - 9 * math.pi * 30
    both = _volume([*base, _hole(_to(plane))])
    # Half the passage crosses the bore: less than the whole bore goes.
    assert passage - 160 * math.pi < both < passage - 160 * math.pi + 6 * 8 * 3


def test_to_the_far_face_or_past_it_goes_through() -> None:
    through = 20000 - 320 * math.pi
    assert _volume([*_block(20), _hole(_to(_ORIGIN, 118.0))]) == pytest.approx(
        through, abs=1e-8
    )
    past = {"kind": "feature", "feature_id": _id(3)}
    tree = [*_block(20), _offset_plane(3, -1e9), _hole(_to(past, 118.0))]
    assert _volume(tree) == pytest.approx(through, abs=1e-8)


def test_a_target_the_hole_cannot_reach_is_refused() -> None:
    along = {"kind": "datum_plane", "plane": "XZ"}
    assert _error([*_block(20), _hole(_to(along))]).code == "extent_face_unreachable"
    behind = {"kind": "feature", "feature_id": _id(3)}
    for z in (20.0, 25.0):
        tree = [*_block(20), _offset_plane(3, z), _hole(_to(behind))]
        assert _error(tree).code == "extent_face_unreachable"


def test_a_lost_target_is_named() -> None:
    gone = _corner(5.0)
    gone["edge"]["selector"]["signature"]["length_mm"] = 3.0
    gone["edge"]["selector"]["signature"]["end_b"] = _v(60, 5, 3)
    gone["edge"]["selector"]["signature"]["midpoint"] = _v(60, 5, 1.5)
    error = _error([*_l_part(8), _l_hole(_to(gone))])
    assert error.code == "subshape_unresolved"
    assert error.message.startswith("This hole lost the vertex it is drilled to.")
    missing = _to({"kind": "feature", "feature_id": _id(77)})
    assert _error([*_block(20), _hole(missing)]).code == "reference_unresolved"


def test_a_target_is_a_dependency_of_the_hole() -> None:
    def slots(depth: dict[str, Any]) -> list[tuple[str, frozenset[str]]]:
        params = HoleParamsV1.model_validate(_hole(depth)["feature"]["params"])
        found = feature_references(HoleFeature(type="hole", version=1, params=params))
        return [(r.slot, r.allowed_types) for r in found]

    assert [s for s, _ in slots(_blind(5))] == ["face"]
    assert [s for s, _ in slots(_to(_ORIGIN))] == ["face"]
    datum = slots(_to({"kind": "feature", "feature_id": _id(3)}))
    assert datum[1] == ("depth.target", frozenset({"datum"}))
    assert slots(_to(_corner(8)))[1][0] == "depth.target"


def test_a_pattern_and_a_mirror_copy_the_drill_point() -> None:
    one = 64 * math.pi + _CONE
    hole = _hole(_blind(4), x=10.0)
    pattern = _item(
        10,
        "pattern",
        {
            "pattern": {
                "kind": "linear",
                "direction": _v(1, 0, 0),
                "spacing_mm": 10.0,
                "count": 2,
            },
            "scope": {"kind": "features", "features": [_ref(9)]},
        },
    )
    assert _volume([*_block(20), hole, pattern]) == pytest.approx(
        20000 - 2 * one, abs=1e-8
    )
    plane = _item(
        3, "datum", {"kind": "offset", "base": "YZ", "offset_mm": 20.0, "flip": False}
    )
    mirror = _item(
        11,
        "mirror",
        {"plane": _ref(3), "scope": {"kind": "features", "features": [_ref(9)]}},
    )
    assert _volume([*_block(20), plane, hole, mirror]) == pytest.approx(
        20000 - 2 * one, abs=1e-8
    )


def _ref(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _callout(features: list[dict[str, Any]], radius: float = _R) -> str:
    tree = _run(features)
    assert tree.result.features[-1].error is None
    body = tree.body
    rim = next(
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE and abs(e.radius - radius) < 1e-6
    )
    items = EvaluateTreeRequest.model_validate(
        {"part_id": _id(99), "tree_version": 1, "features": features}
    ).features
    return format_hole_callout(
        measure_hole(body, rim, tree.described_face_names(), hole_features(items))
    )


_CBORE = {"kind": "counterbore", "cbore_diameter_mm": 12.0, "cbore_depth_mm": 3.0}


@pytest.mark.parametrize(
    ("depth", "more", "text"),
    [
        (_blind(12), {}, "Ø8 x 12 DEEP"),
        # The tip came out: still a 19 deep hole, never THRU and never refused.
        (_blind(19), {}, "Ø8 x 19 DEEP"),
        (_to(_ref(3)), {}, "Ø8 x 14 DEEP"),
        (_to(_ref(3), 118.0), {}, "Ø8 x 14 DEEP"),
        (_to(_ORIGIN), {}, "Ø8 THRU"),
    ],
)
def test_the_callout_reads_the_shoulder(
    depth: dict[str, Any], more: dict[str, Any], text: str
) -> None:
    tree = [*_block(20), _offset_plane(3, 6.0), _hole(depth, **more)]
    assert _callout(tree) == text


def test_a_counterbored_to_hole_is_called_out_from_its_face() -> None:
    plane = [*_block(20), _offset_plane(3, 6.0)]
    to = _callout([*plane, _hole(_to(_ref(3), 118.0), type=_CBORE)])
    assert to == _callout([*plane, _hole(_blind(14), type=_CBORE)])
    assert "x 14 DEEP" in to
