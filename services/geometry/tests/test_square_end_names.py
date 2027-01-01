"""An extrude that ends SQUARE on its face always had names, so a reference stored
before sweeps and trimmed extrudes had theirs was written with them, and is read so.

A blind boss A and a boss B that ends on a flat face stand on a plate, and A is picked.
Then they trade places. The pick's shape is now where B is, and only B's name says it is
not A. Left out of the earlier names, B took the pick, and the chamfer moved to it with
no error. With a second region of the same extrude ending on a slope, that region's
names are new and B's are not.
"""

import sys
from pathlib import Path
from typing import Any

import pytest
from geometry.features import evaluate_tree
from geometry.features.tree import TreeEvaluation
from geometry.kernel.edges import annotated_edge_signatures
from geometry.kernel.names_then import FaceNamesNow, nameless_then, names_any

sys.path.insert(0, str(Path(__file__).parent))
from loft_wire.features import EvaluateTreeRequest
from test_colors_before_sweep_names import Tree, evaluate

Spot = tuple[float, float, float, float]
LEFT: Spot = (0.0, 0.0, 10.0, 15.0)
RIGHT: Spot = (40.0, 0.0, 50.0, 15.0)
FAR: Spot = (80.0, 0.0, 90.0, 15.0)
#: Over the slope, when there is one.
SLOPE: Spot = (110.0, 0.0, 120.0, 10.0)


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{n:012x}"


def _of(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _feature(n: int, of: str, /, **params: Any) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": of, "version": 1, "params": params}}


def _lines(points: list[tuple[float, float]], tag: str) -> list[dict[str, Any]]:
    ends = zip(points, [*points[1:], points[0]], strict=True)
    return [
        {
            "id": f"{tag}{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(ends, 1)
    ]


def _drawn(spot: Spot, is_round: bool, tag: str = "e") -> list[dict[str, Any]]:
    x0, y0, x1, y1 = spot
    if is_round:
        center = {"x": (x0 + x1) / 2, "y": (y0 + y1) / 2}
        return [{"id": tag, "kind": "circle", "center": center, "radius": 5.0}]
    return _lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], tag)


def _sketch(n: int, plane: Any, entities: list[dict[str, Any]]) -> dict[str, Any]:
    return _feature(n, "sketch", plane=plane, entities=entities, constraints=[])


def _level(n: int, z: float) -> dict[str, Any]:
    return _feature(n, "datum", kind="offset", base="XY", offset_mm=z)


def _extrude(n: int, sketch: int, **more: Any) -> dict[str, Any]:
    params = {"operation": "add", "direction": "normal", "distance_mm": 10.0} | more
    return _feature(n, "extrude", profile=_of(sketch), **params)


def _part(kind: str, a: Spot, b: Spot) -> Tree:
    """A plate 10 thick with A blind and B up to a flat face, both 10 high, or both
    cut 6 deep. ``mixed`` has B hang from a plane 20 up to the next body below, with a
    second region over a slope."""
    is_round, cut = kind.startswith("round"), kind == "round hole"
    plate = [
        _sketch(
            1,
            {"kind": "datum_plane", "plane": "XZ"},
            _lines([(-50, 0), (150, 0), (150, 5), (100, 10), (-50, 10)], "p"),
        ),
        _extrude(2, 1, distance_mm=100.0, extent="symmetric"),
        _level(3, 10.0),
        _level(4, 4.0 if cut else 20.0),
    ]
    change = {"operation": "cut" if cut else "add"}
    blind = [
        _sketch(10, _of(3), _drawn(a, is_round)),
        _extrude(
            12,
            10,
            **change,
            distance_mm=6.0 if cut else 10.0,
            direction="reverse" if cut else "normal",
        ),
    ]
    if kind == "mixed":
        both = [*_drawn(b, False), *_drawn(SLOPE, False, "s")]
        ended = [
            _sketch(20, _of(4), both),
            _extrude(22, 20, extent="to_next", direction="reverse"),
        ]
    else:
        ended = [
            _sketch(20, _of(3), _drawn(b, is_round)),
            _extrude(22, 20, **change, extent="to_face", to_face=_of(4)),
        ]
    return [*plate, *blind, *ended]


def _top_edge_of_a(built: TreeEvaluation) -> dict[str, Any]:
    """An edge of A's own end, as it is stored."""
    assert built.body is not None
    signatures = annotated_edge_signatures(built.body, built.face_names())
    picked = next(
        s for s in signatures if s.topo_name and f"{_id(12)}:end" in s.topo_name
    )
    return picked.model_dump(mode="json", exclude_none=True)


@pytest.mark.parametrize("kind", ["box", "round", "round hole", "mixed"])
@pytest.mark.parametrize(
    ("a", "b"), [(RIGHT, LEFT), (FAR, LEFT)], ids=["swapped", "B where A was"]
)
def test_a_chamfer_on_a_stays_on_a(kind: str, a: Spot, b: Spot) -> None:
    edge = _top_edge_of_a(evaluate(_part(kind, LEFT, RIGHT)))
    ref = {
        "kind": "subshape",
        "feature_id": _id(22),
        "subshape_type": "edge",
        "selector": {"selector_version": 1, "signature": edge},
    }
    chamfer = _feature(
        30, "chamfer", distance_mm=1.0, edges={"kind": "edges", "refs": [ref]}
    )
    built = evaluate([*_part(kind, a, b), chamfer])
    assert [row.error for row in built.result.features if row.error] == []
    assert built.body is not None
    (made,) = [
        face.center()
        for face, name in zip(built.body.faces(), built.face_names(), strict=True)
        if name is not None and name.startswith(_id(30))
    ]
    assert a[0] - 1.1 <= made.X <= a[2] + 1.1


def test_only_the_region_that_was_trimmed_had_no_names() -> None:
    names = evaluate(_part("mixed", LEFT, RIGHT)).face_names()
    assert isinstance(names, FaceNamesNow)
    now, told = (
        {name for name in every if name and name.startswith(_id(22))}
        for every in (names, names.earlier)
    )
    assert told == {name for name in now if ":e" in name}
    assert len(told) < len(now)
    assert names_any(f"{_id(22)}:side:s1", names.nameless)
    assert not names_any(f"{_id(22)}:side:s12", names.nameless)
    square = evaluate(_part("box", LEFT, RIGHT)).face_names()
    assert nameless_then(square) == frozenset()


def _two_regions(flat: Spot | None, slope: Spot | None) -> Tree:
    """``mixed``, its region ``e`` at *flat* and its region ``s`` at *slope*."""
    tree = _part("mixed", LEFT, RIGHT)
    (sketch,) = (one for one in tree if one["id"] == _id(20))
    sketch["feature"]["params"]["entities"] = [
        *(_drawn(flat, False) if flat else ()),
        *(_drawn(slope, False, "s") if slope else ()),
    ]
    return tree


def _edges_of_s(built: TreeEvaluation) -> list[dict[str, Any]]:
    """The edges of the region ``s``, as picked while it ended on the slope."""
    assert built.body is not None
    signatures = annotated_edge_signatures(built.body, built.face_names())
    return [
        s.model_dump(mode="json", exclude_none=True)
        for s in signatures
        if s.topo_name and f"{_id(22)}:side:s" in s.topo_name
    ]


def _chamfered(tree: Tree, edge: dict[str, Any]) -> TreeEvaluation:
    """*tree* with a chamfer on *edge*, which may fail."""
    ref = {
        "kind": "subshape",
        "feature_id": _id(22),
        "subshape_type": "edge",
        "selector": {"selector_version": 1, "signature": edge},
    }
    edges = {"kind": "edges", "refs": [ref]}
    chamfer = _feature(30, "chamfer", distance_mm=1.0, edges=edges)
    request = {"part_id": _id(9), "tree_version": 1, "features": [*tree, chamfer]}
    return evaluate_tree(EvaluateTreeRequest.model_validate(request))


def test_a_region_picked_on_the_slope_is_followed_onto_the_flat() -> None:
    """Its names are new ones, though today it ends square and the other does not."""
    for edge in _edges_of_s(evaluate(_two_regions(RIGHT, SLOPE))):
        built = _chamfered(_two_regions(SLOPE, RIGHT), edge)
        assert built.body is not None
        made = [
            face.center().X
            for face, name in zip(built.body.faces(), built.face_names(), strict=True)
            if name is not None and name.startswith(_id(30))
        ]
        # The edges on the slope itself have no like on the flat.
        at_the_top = edge["end_a"]["z"] == edge["end_b"]["z"] == 20.0
        assert made or not at_the_top, edge
        assert all(RIGHT[0] - 1.1 <= x <= RIGHT[2] + 1.1 for x in made), edge


def test_a_region_picked_on_the_slope_and_deleted_is_gone() -> None:
    """With a third region still on the slope, the earlier names are still carried."""
    before, after = _two_regions(RIGHT, SLOPE), _two_regions(RIGHT, None)
    third = _drawn((125.0, 0.0, 135.0, 10.0), False, "t")
    for tree in (before, after):
        (sketch,) = (one for one in tree if one["id"] == _id(20))
        sketch["feature"]["params"]["entities"] += third
    for edge in _edges_of_s(evaluate(before)):
        built = _chamfered(after, edge)
        assert [r.error.code for r in built.result.features if r.error] == [
            "subshape_unresolved"
        ], edge
