"""Colors stored before sweeps, twists and trimmed extrudes named their faces.

``fixtures/colors_before_sweep_names.json`` holds, for each part here, what was
stored for every face by the code of before (b73aa096): a mark, or the name of the
face it was joined to. Each must still color that face, and no other, on a plain
rebuild. Never capture it again: the code that wrote it is gone.
"""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from geometry.appearance import place
from geometry.features import evaluate_tree
from geometry.features.evaluate import reset_rebuild_cache
from geometry.features.tree import TreeEvaluation
from loft_wire.face_appearances import FaceAppearance
from loft_wire.features import EvaluateTreeRequest

STORED = Path(__file__).parent / "fixtures" / "colors_before_sweep_names.json"

Tree = list[dict[str, Any]]
Where = tuple[float, float, float]


def _id(n: int) -> str:
    return str(uuid.UUID(int=n))


def _f(n: int, of: str, /, **params: Any) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": of, "version": 1, "params": params}}


def _ref(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _poly(*points: tuple[float, float], closed: bool = True) -> Tree:
    at = [{"x": x, "y": y} for x, y in points]
    ends = [*at[1:], at[0]] if closed else at[1:]
    return [
        {"id": f"e{i}", "kind": "line", "start": a, "end": b}
        for i, (a, b) in enumerate(zip(at, ends, strict=False))
    ]


def _box(x0: float, y0: float, x1: float, y1: float) -> Tree:
    return _poly((x0, y0), (x1, y0), (x1, y1), (x0, y1))


def _sketch(n: int, entities: Tree, plane: Any = "XY") -> dict[str, Any]:
    on = {"kind": "datum_plane", "plane": plane} if isinstance(plane, str) else plane
    return _f(n, "sketch", plane=on, entities=entities, constraints=[])


def _extrude(n: int, sketch: int, height: float, /, **more: Any) -> dict[str, Any]:
    params = {"operation": "add", "direction": "normal"} | more
    return _f(n, "extrude", profile=_ref(sketch), distance_mm=height, **params)


def _sweep(operation: str = "add") -> Tree:
    """A 10 x 8 bar, up 40 and then along 60."""
    return [
        _sketch(1, _box(-5, -4, 5, 4)),
        _sketch(2, _poly((0, 0), (0, 40), (60, 40), closed=False), "XZ"),
        _f(3, "sweep", profile=_ref(1), path=_ref(2), operation=operation),
    ]


def _mirror(base: str, offset: float) -> Tree:
    return [
        _f(20, "datum", kind="offset", base=base, offset_mm=offset),
        _f(21, "mirror", plane=_ref(20)),
    ]


def _pattern(scope: int | None = None, /, **along: float) -> Tree:
    direction = {"x": 0.0, "y": 0.0, "z": 0.0} | {k: 1.0 for k in along}
    (step,) = along.values()
    pattern = {"kind": "linear", "direction": direction, "spacing_mm": step, "count": 2}
    of: dict[str, Any] = (
        {}
        if scope is None
        else {"scope": {"kind": "features", "features": [_ref(scope)]}}
    )
    return [_f(21, "pattern", pattern=pattern, **of)]


def _twist() -> Tree:
    return [_sketch(1, _box(-5, -4, 5, 4)), _extrude(3, 1, 30.0, twist_angle_deg=30.0)]


def _to_plane() -> Tree:
    """A bar cut off by a plane tilted about the line at z 30."""
    hinge = [e | {"construction": True} for e in _poly((-10, 30), (10, 30))[:1]]
    line = {"kind": "sketch_line", "sketch": _ref(7), "entity": "e0"}
    base = {"kind": "datum_plane", "plane": "XY"}
    return [
        _sketch(7, hinge, "XZ"),
        _f(8, "datum", kind="angle", line=line, reference=base, angle_deg=20.0),
        _sketch(1, _box(-5, -4, 5, 4)),
        _extrude(3, 1, 10.0, extent="to_face", to_face=_ref(8)),
    ]


def _block(x0: float, y0: float, x1: float, y1: float, top: float = 10.0) -> Tree:
    return [_sketch(10, _box(x0, y0, x1, y1)), _extrude(11, 10, top)]


PARTS: dict[str, Tree] = {
    "mirrored about its foot": [*_sweep(), *_mirror("XY", 0.0)],
    "mirrored about its side": [*_sweep(), *_mirror("XZ", 4.0)],
    "pattern overlapping in Y": [*_sweep(), *_pattern(y=6.0)],
    "pattern touching in Y": [*_sweep(), *_pattern(y=8.0)],
    "twist, pattern touching": [*_twist(), *_pattern(z=30.0)],
    "twist, mirrored about its foot": [*_twist(), *_mirror("XY", 0.0)],
    "to a plane, mirrored about its foot": [*_to_plane(), *_mirror("XY", 0.0)],
    "to a plane, pattern touching": [*_to_plane(), *_pattern(x=10.0)],
    "swept cut, pattern overlapping": [
        *_block(-30, -20, 90, 20, 60.0),
        *_sweep("cut"),
        *_pattern(3, y=6.0),
    ],
    "swept cut, mirrored": [
        *_block(-30, -4, 90, 20, 60.0),
        *_sweep("cut"),
        *_mirror("XZ", 4.0),
    ],
    "flush with one side of a block": [*_block(-5, -20, 30, 20), *_sweep()],
    "flush with three sides of a block": [*_block(-5, -4, 5, 20), *_sweep()],
    "a block set flush on it": [*_sweep(), *_block(-5, -20, 30, 20)],
    "flush with a block, chamfered": [
        *_sweep(),
        *_block(-5, -20, 30, 20),
        _f(
            12,
            "chamfer",
            edges={"kind": "axis_parallel", "axis": "Z"},
            distance_mm=0.5,
        ),
    ],
    "flush with a block, mirrored": [
        *_block(-5, -4, 30, 20),
        *_sweep(),
        *_mirror("YZ", -25.0),
    ],
    "flush with a block, patterned": [
        *_block(-5, -4, 30, 20),
        *_sweep(),
        *_pattern(y=24.0),
    ],
    "mirrored, then cut": [
        *_sweep(),
        *_mirror("XY", 0.0),
        _sketch(30, _box(2, 10, 50, 20), "XZ"),
        _extrude(31, 30, 100.0, operation="cut", extent="symmetric"),
    ],
}


def evaluate(features: Tree) -> TreeEvaluation:
    request = {"part_id": _id(9), "tree_version": 1, "features": features}
    built = evaluate_tree(EvaluateTreeRequest.model_validate(request))
    assert [f.error for f in built.result.features if f.error] == []
    assert built.body is not None
    return built


def wheres(built: TreeEvaluation) -> list[Where]:
    assert built.body is not None
    at = [face.center() for face in built.body.faces()]
    return [(round(p.X, 3) + 0.0, round(p.Y, 3) + 0.0, round(p.Z, 3) + 0.0) for p in at]


def _check(name: str, built: TreeEvaluation) -> None:
    stored = json.loads(STORED.read_text())[name]
    assert stored
    entries = [
        FaceAppearance(**face, finish="custom", color="#c0392b") for _, face in stored
    ]
    at = wheres(built)
    for (where, _), entry in zip(
        stored, place(built, [], entries).entries, strict=True
    ):
        shown = [at[i] for i in entry.faces]
        assert (entry.state, shown) == ("shown", [tuple(where)])


@pytest.mark.parametrize("name", PARTS)
def test_every_color_of_before_shows_on_a_plain_rebuild(name: str) -> None:
    reset_rebuild_cache()
    _check(name, evaluate(PARTS[name]))


@pytest.mark.parametrize("name", PARTS)
def test_every_color_of_before_shows_on_a_resumed_rebuild(name: str) -> None:
    reset_rebuild_cache()
    evaluate(PARTS[name][:-1])
    _check(name, evaluate(PARTS[name]))
