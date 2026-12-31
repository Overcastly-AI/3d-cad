"""Bend directions on a hemmed, relieved tray, and a part with a second body.

The blank is drawn from the side its bend table calls "up", so folding it as labeled
must give the part. A hem that keeps turning the way its wall turned has the wall's
direction, whichever way the tray opens.
"""

import uuid
from typing import Any

import pytest
from build123d import Box, Compound, Pos, Vector
from geometry.features.evaluate import evaluate_tree
from geometry.features.tree import TreeEvaluation
from geometry.sheet_metal import FlatPattern, UnfoldStarError, unfold_sheet_metal
from loft_wire.features import EvaluateTreeRequest

_W, _H, _T, _R, _LEG = 60.0, 40.0, 2.0, 3.0, 30.0
_AXES = {
    "XY": (Vector(1, 0, 0), Vector(0, 1, 0)),
    "XZ": (Vector(1, 0, 0), Vector(0, 0, 1)),
    "YZ": (Vector(0, 1, 0), Vector(0, 0, 1)),
}


def _id(n: int) -> str:
    return str(uuid.UUID(int=n))


def _ref(n: int) -> dict[str, str]:
    return {"kind": "feature", "feature_id": _id(n)}


def _evaluate(features: list[tuple[str, dict[str, Any]]]) -> TreeEvaluation:
    request = {
        "part_id": _id(99),
        "tree_version": 1,
        "linear_deflection": 0.1,
        "features": [
            {"id": _id(i), "feature": {"type": kind, "version": 1, "params": params}}
            for i, (kind, params) in enumerate(features, start=1)
        ],
    }
    result = evaluate_tree(EvaluateTreeRequest.model_validate(request))
    assert [f.error for f in result.result.features if f.error] == []
    return result


def _tray(plane: str, *, down: bool, hem: bool, angle: float = 90.0) -> TreeEvaluation:
    """Two flanges (+u and +v sides), a corner relief, a hem on the +v flange."""
    u, v = _AXES[plane]
    corners = [(0.0, 0.0), (_W, 0.0), (_W, _H), (0.0, _H)]
    ends = list(zip(corners, corners[1:] + corners[:1], strict=True))
    lines = [
        {
            "id": f"e{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(ends)
    ]
    features: list[tuple[str, dict[str, Any]]] = [
        (
            "sketch",
            {
                "plane": {"kind": "datum_plane", "plane": plane},
                "entities": lines,
                "constraints": [],
            },
        ),
        (
            "sheet_metal_base_flange",
            {
                "profile": _ref(1),
                "thickness_mm": _T,
                "bend_radius_mm": _R,
                "k_factor": 0.44,
            },
        ),
    ]
    base = _evaluate(features).body
    assert base is not None
    n = u.cross(v)
    n = n if base.center().dot(n) > 0 else n * -1
    skin, up = (0.0, n * -1) if down else (_T, n)

    def at(p: tuple[float, float]) -> Vector:
        return u * p[0] + v * p[1] + n * skin

    def edge(a: Vector, b: Vector, source: int) -> dict[str, Any]:
        a, b = sorted((a, b), key=lambda q: (round(q.X, 6), round(q.Y, 6), q.Z))
        mid = (a + b) * 0.5
        names = ("end_a", "end_b", "midpoint")
        signature: dict[str, Any] = {
            name: {"x": q.X, "y": q.Y, "z": q.Z}
            for name, q in zip(names, (a, b, mid), strict=True)
        }
        signature |= {
            "subshape_type": "edge",
            "curve": "line",
            "length_mm": (a - b).length,
        }
        return {
            "kind": "subshape",
            "feature_id": _id(source),
            "subshape_type": "edge",
            "selector": {"selector_version": 1, "signature": signature},
        }

    for a, b in (((_W, 0.0), (_W, _H)), ((0.0, _H), (_W, _H))):
        flange = {"edge": edge(at(a), at(b), 2), "flange_length_mm": _LEG}
        features.append(("sheet_metal_edge_flange", flange | {"bend_angle_deg": angle}))
    if hem:
        rim = v * _R + up * (_R + _LEG)
        params = {
            "edge": edge(at((0.0, _H)) + rim, at((_W, _H)) + rim, 4),
            "hem_type": "open",
            "length_mm": 6.0,
            "bend_radius_mm": 1.0,
        }
        features.append(("sheet_metal_hem", params))
    features.append(
        ("sheet_metal_corner_relief", {"bend_a": _ref(3), "bend_b": _ref(4)})
    )
    return _evaluate(features)


def _unfold(e: TreeEvaluation, live: Any = None) -> FlatPattern:
    assert e.body is not None and e.sheet_metal_defaults is not None
    return unfold_sheet_metal(
        e.unfold_body or e.body,
        e.bend_provenance,
        e.sheet_metal_defaults.thickness_mm,
        e.sheet_metal_defaults.k_factor,
        reliefs=e.corner_reliefs or None,
        live_body=live or e.body,
    )


@pytest.mark.parametrize("plane", sorted(_AXES))
@pytest.mark.parametrize("down", [False, True])
def test_a_hem_that_rolls_on_has_its_walls_direction(plane: str, down: bool) -> None:
    bends = _unfold(_tray(plane, down=down, hem=True)).bends
    assert sorted(round(b.angle_deg) for b in bends) == [90, 90, 180]
    assert len({b.direction for b in bends}) == 1


def test_a_second_body_does_not_stop_the_flat_pattern() -> None:
    tray = _tray("XY", down=False, hem=False)
    assert tray.body is not None
    both = Compound([*(Pos(200, 0, 0) * Box(50, 50, 50)).solids(), *tray.body.solids()])
    assert _unfold(tray, both).content_hash() == _unfold(tray).content_hash()


def test_a_relief_beside_a_flange_off_90_degrees_is_named() -> None:
    with pytest.raises(UnfoldStarError, match="only between two 90° flanges"):
        _unfold(_tray("XY", down=False, hem=False, angle=60.0))
