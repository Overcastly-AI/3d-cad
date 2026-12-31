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
