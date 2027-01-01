"""A pick whose face is gone does not land on a mirrored or patterned copy.

The body cannot name every face a copy made. Such a face fits the shape of a pick on
its twin, so the matcher must count it AMONG the faces that fit, not after striking
out the named ones: one left over is not one that was found. Main says "ambiguous"
in each of these cases; the fix of FACE-REF-JUMP said nothing and used the copy.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportPrivateUsage=false

import sys
from pathlib import Path
from typing import Any

import pytest
from build123d import Vector
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import FaceResolutionError, planar_faces, resolve_faces
from loft_wire.signatures import PlanarFaceSignature

sys.path.insert(0, str(Path(__file__).parent))

from test_face_refs_follow import (
    Tree,
    _errors,
    _feature,
    _id,
    _rect,
    _ref,
    _solid,
    _volume,
    evaluate,
    face_ref,
)
from test_joined_face_every_feature import LINEAR, _plane


def _box(n: int, *at: float, op: str = "add") -> Tree:
    x0, y0, z0, x1, y1, z1 = at
    on = _ref(n - 1)
    return [
        _plane(n - 1, z0),
        *_solid(n, _rect(x0, y0, x1, y1), z1 - z0, on, operation=op),
    ]


def _pick_at(tree: Tree, *center: float) -> PlanarFaceSignature:
    built = evaluate(tree)
    assert built.body is not None
    face = min(
        planar_faces(built.body, built.face_names()),
        key=lambda r: (r.face.center() - Vector(*center)).length,
    )
    assert (face.face.center() - Vector(*center)).length < 1e-6
    assert face.name is not None
    return face.signature.model_copy(update={"topo_name": str(face.name)})


def _draft(pick: PlanarFaceSignature, base: str, offset: float) -> dict[str, Any]:
    neutral = {"kind": "datum", "base": base, "offset_mm": offset}
    faces = {"kind": "faces", "refs": [face_ref(pick)]}
    return _feature(90, "draft", faces=faces, angle_deg=2.0, neutral_plane=neutral)


#: A plate with a pocket, the plate patterned 20 along X: the copy of the pocket's
#: floor has no name.
PATTERNED = [
    *_box(2, 0, 0, 0, 20, 8, 6),
    *_box(12, 2, 2, 3, 5, 6, 9, op="cut"),
    _feature(20, "pattern", pattern={**LINEAR, "spacing_mm": 20.0}),
]
POCKET = _box(32, 10, 2, 3, 14, 6, 9, op="cut")
DEEPER = _box(42, 10, 2, 1, 14, 6, 9, op="cut")
FLOOR = _pick_at([*PATTERNED, *POCKET], 12, 4, 3)


def test_the_pocket_a_draft_stood_on_is_drafted() -> None:
    drawn = evaluate([*PATTERNED, *POCKET, _draft(FLOOR, "XZ", 2.0)])
    assert _errors(drawn) == []
    assert _volume(drawn) == pytest.approx(1803.352, abs=1e-3)


@pytest.mark.parametrize(
    ("after", "volume"),
    [([], 1848.0), ([*POCKET, *DEEPER], 1768.0)],
    ids=["pocket deleted", "deeper pocket over it"],
)
def test_a_deleted_pocket_does_not_hand_its_draft_to_a_patterned_one(
    after: Tree, volume: float
) -> None:
    edited = evaluate([*PATTERNED, *after, _draft(FLOOR, "XZ", 2.0)])
    assert _errors(edited) == ["subshape_ambiguous"]
    assert _volume(edited) == pytest.approx(volume, abs=1e-6)


def _mirrored(second: float) -> Tree:
    return [
        *_box(2, 5, 0, 0, 10, 8, 3),
        *_box(12, 10, 0, 0, 15, 8, second),
        *_box(22, 0, 0, 0, 5, 8, 3),
        *_box(32, 0, 0, 2, 5, 8, 9, op="cut"),
        _feature(40, "mirror", plane={"kind": "datum_plane", "plane": "YZ"}),
    ]


def test_a_pad_made_flush_with_another_does_not_hand_its_pick_to_the_mirror() -> None:
    """The first pad's top with the name that was stored for it before FACE-REF-JUMP,
    the third pad's, which is cut down. The second pad is then lowered to it."""
    pick = _pick_at(_mirrored(4.0), 7.5, 4, 3)
    pick = pick.model_copy(update={"topo_name": f"{_id(23)}:end"})
    built = evaluate(_mirrored(3.0))
    assert built.body is not None
    try:
        (face,) = resolve_faces(built.body, [pick], face_names=built.face_names())
    except FaceResolutionError:
        return
    assert face.center().X > 0


Block = tuple[str | float, ...]


def _blocks(*blocks: Block) -> Tree:
    """``add``/``cut`` and two corners, or a copy of the body or of block ``of``."""
    out: Tree = []
    for i, (kind, *at) in enumerate(blocks):
        n = 10 * i + 2
        numbers = [float(value) for value in at]
        if kind in ("add", "cut"):
            out += _box(n, *numbers, op=str(kind))
            continue
        *numbers, of = numbers
        scope: dict[str, Any] = {}
        if of >= 0:
            only = {"kind": "features", "features": [_ref(int(10 * of + 3))]}
            scope = {"scope": only}
        if kind == "mirror y":
            plane = {"kind": "datum_plane", "plane": "XZ"}
            out.append(_feature(n, "mirror", plane=plane, **scope))
            continue
        if kind == "ring":
            about = {
                "kind": "circular",
                "axis_point": {"x": 0, "y": 0, "z": 0},
                "axis_direction": {"x": 0, "y": 0, "z": 1},
                "angle_deg": 360.0,
                "count": int(numbers[0]),
            }
        else:
            about = {**LINEAR, "spacing_mm": numbers[0], "count": int(numbers[1])}
            if kind == "row y":
                about["direction"] = {"x": 0, "y": 1, "z": 0}
        out.append(_feature(n, "pattern", pattern=about, **scope))
    return out


@pytest.mark.parametrize(
    ("before", "after", "picked"),
    [
        (
            _blocks(
                ("add", 0, 0, 0, 5, 8, 3),
                ("row y", 3, 2, -1),
                ("add", 5, 0, 0, 10, 8, 3),
                ("add", 10, 0, 0, 15, 8, 4),
                ("cut", 5, 0, 2, 10, 8, 9),
            ),
            _blocks(
                ("add", 0, 0, 0, 5, 8, 3),
                ("row y", 3, 2, -1),
                ("add", 5, 0, 0, 10, 8, 2),
                ("add", 10, 0, 0, 15, 8, 4),
                ("cut", 10, 0, 2, 15, 8, 9),
            ),
            (5, 4, 2),
        ),
        (
            _blocks(
                ("add", 0, 0, 0, 8, 8, 4),
                ("add", 4, 6, 0, 8, 8, 6),
                ("ring", 4, 0),
                ("cut", 0, 0, 2, 5, 6, 3),
                ("add", 2, 2, 3, 8, 3, 6),
                ("add", 4, 0, 0, 10, 8, 3),
                ("cut", 0, 0, 3, 8, 8, 9),
            ),
            _blocks(
                ("add", 0, 0, 0, 8, 8, 3),
                ("add", 4, 6, 0, 8, 8, 6),
                ("ring", 4, 0),
                ("cut", 0, 0, 2, 5, 6, 4),
                ("add", 2, 2, 3, 8, 3, 6),
                ("add", 4, 0, 0, 10, 8, 3),
                ("cut", 0, 0, 3, 8, 8, 9),
            ),
            (4, 0, 4),
        ),
        (
            _blocks(
                ("add", 5, 0, 0, 10, 8, 4),
                ("row y", 8, 2, 0),
                ("add", 0, 0, 0, 5, 8, 4),
                ("cut", 0, 0, 2, 5, 8, 9),
            ),
            _blocks(
                ("add", 5, 0, 0, 10, 8, 4),
                ("row", 5, 3, 0),
                ("add", 0, 0, 0, 5, 8, 4),
                ("cut", 0, 0, 2, 4, 8, 9),
            ),
            (5, 8, 1),
        ),
        (
            _blocks(
                ("add", 0, 0, 0, 5, 6, 3),
                ("mirror y", 0),
                ("add", 5, 0, 0, 10, 3, 2),
                ("add", 0, 0, 0, 5, 8, 4),
            ),
            _blocks(
                ("add", 0, 0, 0, 5, 6, 3),
                ("mirror y", 0),
                ("add", 5, 0, 0, 10, 3, 2),
                ("add", 5, 0, 0, 10, 8, 4),
                ("add", 2, 0, 0, 5, 3, 3),
            ),
            (5, 0, 3.5),
        ),
    ],
    ids=[
        "the floor is joined elsewhere",
        "one neighbor has no name",
        "a joined wall meets its neighbor higher up",
        "a joined wall meets its neighbor lower down",
    ],
)
def test_an_edge_that_is_gone_is_not_another_one(
    before: Tree, after: Tree, picked: tuple[float, float, float]
) -> None:
    """In the first, a level face elsewhere took the pocket's floor in and answers to
    its name, and had none of its edges. In the second, one neighbor is found by its
    name alone and the other, which has none, by its shape: they meet elsewhere. In the
    last two, a wall joined of two features answers to the picked edge's names on a
    stretch the pick never covered."""
    old, new = evaluate(before), evaluate(after)
    assert _errors(old) == _errors(new) == []
    assert old.body is not None and new.body is not None
    picks = annotated_edge_signatures(old.body, old.face_names())
    (pick,) = [
        pick
        for pick in picks
        if (Vector(*pick.midpoint.model_dump().values()) - Vector(*picked)).length
        < 1e-6
    ]
    with pytest.raises(FaceResolutionError):
        resolve_edge_durable(new.body, pick, face_names=new.face_names())


@pytest.mark.parametrize(
    ("before", "after", "picked"),
    [
        (
            _blocks(
                ("add", 5, 0, 0, 10, 8, 4),
                ("add", 0, 0, 0, 5, 8, 4),
                ("row", 10, 2, -1),
                ("cut", 5, 0, 2, 10, 8, 9),
                ("cut", 0, 0, 2, 2, 6, 3),
            ),
            _blocks(
                ("add", 0, 0, 0, 10, 8, 4),
                ("add", 0, 0, 0, 5, 8, 4),
                ("row", 10, 2, -1),
                ("cut", 5, 0, 2, 10, 8, 9),
                ("cut", 0, 0, 2, 2, 6, 3),
            ),
            (15, 4, 4),
        ),
        (
            _blocks(
                ("add", 0, 0, 0, 5, 8, 4),
                ("add", 0, 2, 4, 4, 3, 6),
                ("row", 5, 2, 0),
                ("ring", 4, -1),
            ),
            _blocks(
                ("add", -2, 0, 0, 3, 8, 4),
                ("add", 0, 2, 4, 4, 3, 6),
                ("row", 5, 3, 0),
                ("ring", 4, -1),
            ),
            (9, 0, 2),
        ),
    ],
    ids=["the face in its place has another name", "only a piece facing away is left"],
)
def test_a_piece_with_the_first_name_is_no_answer_beside_a_rival(
    before: Tree, after: Tree, picked: tuple[float, float, float]
) -> None:
    pick, built = _pick_at(before, *picked), evaluate(after)
    if picked == (9, 0, 2):  # stored for the copy before FACE-REF-JUMP
        pick = pick.model_copy(update={"topo_name": f"{_id(3)}:side:e0"})
    assert _errors(built) == []
    assert built.body is not None
    with pytest.raises(FaceResolutionError):
        resolve_faces(built.body, [pick], face_names=built.face_names())
