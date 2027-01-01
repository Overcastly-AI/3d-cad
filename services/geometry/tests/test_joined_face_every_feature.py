"""A joined face, any feature, then one of its two parts cut away.

Pads A (x 0..5) and B (x 5..10), y 0..8, have flush tops: one face with two names.
Whatever stands between the join and the cut, a pick on the part that is cut away is
gone; it is never the other part. That was wrong twice, by two paths (a pocket at
once, and a draft in between), so EVERY feature that can change a body is run
here: a new one in ``BODY_AFFECTING_FEATURE_TYPES`` fails
:func:`test_every_feature_is_here` until it is added.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportPrivateUsage=false

from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from build123d import Vector
from geometry.kernel.edges import annotated_edge_signatures
from geometry.kernel.faces import (
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    planar_faces,
    resolve_faces,
)
from loft_wire.features import BODY_AFFECTING_FEATURE_TYPES
from loft_wire.signatures import PlanarFaceSignature

sys.path.insert(0, str(Path(__file__).parent))

from test_face_refs_follow import (
    Tree,
    TreeEvaluation,
    _feature,
    _id,
    _rect,
    _ref,
    _solid,
    evaluate,
    face_ref,
)

TOP = 4.0
CIRCLE = [{"id": "c", "kind": "circle", "center": {"x": 5, "y": 4}, "radius": 1.0}]


def _line(n: str, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    ends = {"start": {"x": a[0], "y": a[1]}, "end": {"x": b[0], "y": b[1]}}
    return {"id": n, "kind": "line", **ends}


def _plane(n: int, z: float, base: str = "XY") -> dict[str, Any]:
    params = {"kind": "offset", "base": base, "offset_mm": z}
    return {"id": _id(n), "feature": {"type": "datum", "version": 1, "params": params}}


def _sketch(n: int, on: Any, entities: list[dict[str, Any]]) -> dict[str, Any]:
    return _feature(n, "sketch", plane=on, entities=entities, constraints=[])


def pads(a: float = TOP, b: float = TOP) -> Tree:
    return [*_solid(1, _rect(0, 0, 5, 8), a), *_solid(3, _rect(5, 0, 10, 8), b)]


def sheet(a: float = TOP, b: float = TOP) -> Tree:
    """The same two, A being a sheet metal flange."""
    flange = {"profile": _ref(1), "thickness_mm": a, "bend_radius_mm": 1.0}
    return [
        _sketch(1, {"kind": "datum_plane", "plane": "XY"}, _rect(0, 0, 5, 8)),
        _feature(2, "sheet_metal_base_flange", **flange),
        *_solid(3, _rect(5, 0, 10, 8), b),
    ]


def _pick(built: TreeEvaluation, up: int, z: float) -> PlanarFaceSignature:
    """What is stored for the one face at height *z* that looks up (or down)."""
    assert built.body is not None
    (face,) = [
        r
        for r in planar_faces(built.body, built.face_names())
        if r.plane.z_dir.Z * up > 0.99 and abs(r.plane.origin.Z - z) < 1e-9
    ]
    return face.signature.model_copy(update={"topo_name": str(face.name)})


def _top(built: TreeEvaluation) -> PlanarFaceSignature:
    return _pick(built, 1, TOP)


def _edge(tree: Tree, *middle: float) -> dict[str, Any]:
    built = evaluate(tree)
    assert built.body is not None
    signatures = annotated_edge_signatures(built.body, built.face_names())
    wanted = Vector(*middle)
    (at,) = [
        i
        for i, e in enumerate(built.body.edges())
        if (e.position_at(0.5) - wanted).length < 1e-6
    ]
    signature = signatures[at].model_dump(mode="json", exclude_none=True)
    return {
        "kind": "subshape",
        "feature_id": _id(2),
        "subshape_type": "edge",
        "selector": {"selector_version": 1, "signature": signature},
    }


def _round(kind: str, **size: float) -> Callable[[Tree], Tree]:
    edges = {"kind": "axis_parallel", "axis": "Z"}
    return lambda _: [_feature(50, kind, edges=edges, **size)]


def _shell(joined: Tree) -> Tree:
    pick = _pick(evaluate(joined), -1, 0.0)
    faces = {"kind": "faces", "refs": [face_ref(pick)]}
    return [_feature(50, "shell", thickness_mm=0.5, faces=faces)]


def _draft(joined: Tree) -> Tree:
    return [
        _feature(
            50,
            "draft",
            faces={"kind": "faces", "refs": [face_ref(_top(evaluate(joined)))]},
            angle_deg=2.0,
            neutral_plane={"kind": "datum", "base": "YZ", "offset_mm": 0.0},
        )
    ]


def _hole(joined: Tree) -> Tree:
    return [
        _feature(
            50,
            "hole",
            face=face_ref(_top(evaluate(joined))),
            position={"x": 5, "y": 4, "z": TOP},
            diameter_mm=1.0,
            depth={"kind": "blind", "depth_mm": 2.0},
        )
    ]


def _flange(joined: Tree, *middle: float) -> Tree:
    return [
        _feature(
            50,
            "sheet_metal_edge_flange",
            edge=_edge(joined, *middle),
            flange_length_mm=12.0,
            bend_angle_deg=90.0,
        )
    ]


def _relief(joined: Tree) -> Tree:
    first = _flange(joined, 0, 4, TOP)
    second = _flange([*joined, *first], 5, 0, TOP)
    second = [{**second[0], "id": _id(51)}]
    bends = {"bend_a": _ref(50), "bend_b": _ref(51)}
    return [*first, *second, _feature(52, "sheet_metal_corner_relief", **bends)]


#: Every one touches or copies the joined top, across the line between the parts.
AFTER: dict[str, tuple[str, Callable[[Tree], Tree]]] = {
    "extrude": ("extrude", lambda _: _solid(50, _rect(4, 3, 6, 5), 6.0)),
    "extrude, cut": (
        "extrude",
        lambda _: [
            _plane(49, 3.0),
            *_solid(50, _rect(4, 3, 6, 5), 9.0, _ref(49), operation="cut"),
        ],
    ),
    "extrude, taken off again": (
        "extrude",
        lambda _: [
            *_solid(50, _rect(4, 3, 6, 5), 6.0),
            _plane(52, TOP),
            *_solid(53, _rect(3, 2, 7, 6), 9.0, _ref(52), operation="cut"),
        ],
    ),
    "revolve": (
        "revolve",
        lambda _: [
            _plane(49, -4.0, "XZ"),
            _sketch(
                50,
                _ref(49),
                [
                    _line("ax", (5, 2), (5, 6)),
                    _line("a", (5, 6), (6, 6)),
                    _line("b", (6, 6), (6, 2)),
                    _line("c", (6, 2), (5, 2)),
                ],
            ),
            _feature(
                51,
                "revolve",
                profile=_ref(50),
                axis={"kind": "sketch_line", "entity": "ax"},
                angle_deg=360.0,
                operation="add",
            ),
        ],
    ),
    "sweep": (
        "sweep",
        lambda _: [
            _plane(49, 2.0),
            _sketch(50, _ref(49), CIRCLE),
            _plane(51, -4.0, "XZ"),
            _sketch(52, _ref(51), [_line("p", (5, 2), (5, 7))]),
            _feature(53, "sweep", profile=_ref(50), path=_ref(52), operation="add"),
        ],
    ),
    "pipe": (
        "pipe",
        lambda _: [
            _plane(49, -4.0, "XZ"),
            _sketch(50, _ref(49), [_line("p", (5, 2), (5, 7))]),
            _feature(
                51,
                "pipe",
                path=[{"kind": "sketch_curve", "sketch": _ref(50), "entity": "p"}],
                outer_diameter_mm=2.0,
                operation="add",
                merge=True,
            ),
        ],
    ),
    "loft": (
        "loft",
        lambda _: [
            _plane(49, 2.0),
            _sketch(50, _ref(49), CIRCLE),
            _plane(51, 7.0),
            _sketch(52, _ref(51), [{**CIRCLE[0], "radius": 0.5}]),
            _feature(53, "loft", profiles=[_ref(50), _ref(52)], operation="add"),
        ],
    ),
    "rib": (
        "rib",
        lambda _: [
            *_solid(46, _rect(1, 3, 2, 5), 7.0),
            *_solid(48, _rect(8, 3, 9, 5), 7.0),
            _plane(50, 6.0),
            _sketch(51, _ref(50), [_line("r", (2, 4), (8, 4))]),
            _feature(52, "rib", profile=_ref(51), thickness_mm=0.5, direction="normal"),
        ],
    ),
    "fillet": ("fillet", _round("fillet", radius_mm=1.0)),
    "chamfer": ("chamfer", _round("chamfer", distance_mm=1.0)),
    "shell": ("shell", _shell),
    "draft": ("draft", _draft),
    "hole": ("hole", _hole),
    "pattern": (
        "pattern",
        lambda _: [
            _feature(
                50,
                "pattern",
                pattern={
                    "kind": "linear",
                    "direction": {"x": 0, "y": 1, "z": 0},
                    "spacing_mm": 8.0,
                    "count": 3,
                },
            )
        ],
    ),
    "mirror": (
        "mirror",
        lambda _: [
            _feature(50, "mirror", plane={"kind": "datum_plane", "plane": "XZ"})
        ],
    ),
    "boolean": (
        "boolean",
        lambda _: [
            *_solid(50, _rect(3, 2, 7, 6), 6.0, merge=False),
            _feature(52, "boolean", operation="union", target=_ref(2), tool=_ref(51)),
        ],
    ),
    "sheet_metal_edge_flange": (
        "sheet_metal_edge_flange",
        lambda joined: _flange(joined, 0, 4, TOP),
    ),
    "sheet_metal_hem": (
        "sheet_metal_hem",
        lambda joined: [
            _feature(
                50,
                "sheet_metal_hem",
                edge=_edge(joined, 0, 4, TOP),
                hem_type="closed",
                length_mm=3.0,
            )
        ],
    ),
    "sheet_metal_corner_relief": ("sheet_metal_corner_relief", _relief),
}

#: These start a body of their own and never touch the joined one. (The base flange
#: is one of the two parts in the sheet metal cases.)
STARTS_A_BODY = {"import", "sheet_metal_base_flange"}


def test_every_feature_is_here() -> None:
    covered = {kind for kind, _ in AFTER.values()}
    assert covered | STARTS_A_BODY == BODY_AFFECTING_FEATURE_TYPES


LINEAR = {
    "kind": "linear",
    "direction": {"x": 1, "y": 0, "z": 0},
    "spacing_mm": 10.0,
    "count": 2,
}
CIRCULAR = {
    "kind": "circular",
    "axis_point": {"x": 10, "y": 4, "z": 0},
    "axis_direction": {"x": 0, "y": 0, "z": 1},
    "angle_deg": 360.0,
    "count": 2,
}
BOTH = {"kind": "features", "features": [_ref(2), _ref(4)]}
MIRRORED = {"plane": {"kind": "datum_plane", "plane": "YZ"}}

#: Copies of the two pads beside them, made before the feature and flush with them:
#: a copy is never the part that was cut away, and the body cannot name all of them.
COPIES: dict[str, dict[str, Any]] = {
    "mirrored body": {"kind": "mirror", **MIRRORED},
    "patterned body": {"kind": "pattern", "pattern": LINEAR},
    "circular body": {"kind": "pattern", "pattern": CIRCULAR},
    "mirrored pads": {"kind": "mirror", **MIRRORED, "scope": BOTH},
    "patterned pads": {"kind": "pattern", "pattern": LINEAR, "scope": BOTH},
    "circular pad": {
        "kind": "pattern",
        "pattern": CIRCULAR,
        "scope": {"kind": "features", "features": [_ref(4)]},
    },
}
#: The sheet metal ones need a free edge where the copies are.
AMONG_COPIES = [
    (name, copies)
    for name, (kind, _) in AFTER.items()
    if not kind.startswith("sheet")
    for copies in COPIES
]


def _tree(name: str, copies: str | None = None) -> tuple[Callable[..., Tree], Tree]:
    kind, build = AFTER[name]
    start = sheet if kind.startswith("sheet") else pads
    if copies is None:
        return start, build(start())
    made = [_feature(40, **COPIES[copies])]
    return start, [*made, *build([*start(), *made])]


def _cut(x0: float, x1: float, above: float = -30.0) -> Tree:
    """Everything between *x0* and *x1* that is higher than *above*."""
    box = _rect(x0, -40, x1, 40)
    return [_plane(90, above), *_solid(91, box, 80.0, _ref(90), operation="cut")]


def _resolve(built: TreeEvaluation, pick: PlanarFaceSignature) -> list[float]:
    assert [f.error for f in built.result.features if f.error] == []
    assert built.body is not None
    (face,) = resolve_faces(built.body, [pick], face_names=built.face_names())
    box = face.bounding_box()
    return [box.min.X, box.max.X]


@pytest.mark.parametrize("name", AFTER)
def test_the_second_part_cut_away_is_gone(name: str) -> None:
    start, between = _tree(name)
    pick = _pick(evaluate(start(TOP, TOP + 2)), 1, TOP + 2)
    joined = evaluate([*start(), *between])
    try:
        low, high = _resolve(joined, pick)
        assert high > 5.0, "found, but not where B is"
        assert low < high
    except (SubshapeUnresolvedError, SubshapeAmbiguousError):
        pass  # the feature took it apart, or tilted it: said so
    cut = evaluate([*start(), *between, *_cut(5.0, 60.0)])
    with pytest.raises((SubshapeUnresolvedError, SubshapeAmbiguousError)):
        _resolve(cut, pick)


@pytest.mark.parametrize("name", [n for n in AFTER if n != "draft"])
def test_the_first_part_cut_away_is_gone(name: str) -> None:
    """A, whose name the joined face has. Not after a draft: the top is another
    plane then, and nothing says which part of it was A's (the BACKLOG has it)."""
    start, between = _tree(name)
    pick = _top(evaluate(start(TOP, TOP + 2)))
    cut = evaluate([*start(), *between, *_cut(-60.0, 5.0)])
    with pytest.raises((SubshapeUnresolvedError, SubshapeAmbiguousError)):
        _resolve(cut, pick)


@pytest.mark.parametrize(("name", "copies"), AMONG_COPIES)
def test_a_copy_does_not_stand_in_for_the_part_cut_away(name: str, copies: str) -> None:
    start, between = _tree(name, copies)
    higher = evaluate(start(TOP, TOP + 2))
    first, second = _top(higher), _pick(higher, 1, TOP + 2)
    parts = [(second, 5.0, 10.0)]
    if name != "draft":  # as above
        parts.append((first, 0.0, 5.0))
    for pick, x0, x1 in parts:
        # A floor stays, so that the body is still one.
        cut = evaluate([*start(), *between, *_cut(x0, x1, above=1.0)])
        with pytest.raises((SubshapeUnresolvedError, SubshapeAmbiguousError)):
            _resolve(cut, pick)
