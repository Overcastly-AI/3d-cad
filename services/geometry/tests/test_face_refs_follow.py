"""A picked face is the face its name says, or it is gone (FACE-REF-JUMP).

The defect: below the exact tier, the shared face match believed the shape over
the history name when the two disagreed. So a reference moved to ANOTHER face and
the feature reported ``ok``. Fusion 360 and SolidWorks follow the picked face, or
say that it is lost.

The part is a block with two tops, made by two extrudes from the XY plane:

* ``STEP``: A over x 0..30 is 10 high, B over x 30..60 is 12 high, both y 0..40.
  B's top is picked. SWAPPED makes A 12 and B 10: A's top now lies in the plane
  B's top was picked in, and B's top is at z 10.
* ``ISLAND``: A over x 0..60 is 10 high, B is a 20 x 20 island on it, 12 high. A's
  top is picked. COVERED grows B to A's whole outline: A's top is gone, and B's
  top has the outline A's had.

Every reader of a picked face is held to both: a sketch plane, a hole, a shell, a
draft, an extrude to a face, a fillet between faces, a mate, a joint and an
edge known by its two faces. All expected numbers are worked by hand.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false

from __future__ import annotations

import math
import uuid
from collections.abc import Callable
from typing import Any

import pytest
from geometry.assembly.joint_origins import resolve_joint_origin
from geometry.assembly.protocol import AssemblyDefinitionError, ResolvedFace
from geometry.assembly.resolve import resolve_mate_geometry
from geometry.features import evaluate_tree
from geometry.features.evaluate import TreeEvaluation
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import (
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    planar_faces,
    resolve_faces,
)
from loft_wire.assembly_mates import MateFaceRef
from loft_wire.features import EvaluateTreeRequest
from loft_wire.joints import JointOrigin
from loft_wire.signatures import PlanarFaceSignature

Tree = list[dict[str, Any]]
XY = {"kind": "datum_plane", "plane": "XY"}


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{n:012x}"


def _ref(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _feature(n: int, kind: str, **params: Any) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": kind, "version": 1, "params": params}}


def _rect(x0: float, y0: float, x1: float, y1: float) -> list[dict[str, Any]]:
    at = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [
        {
            "id": f"e{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": at[(i + 1) % 4][0], "y": at[(i + 1) % 4][1]},
        }
        for i, a in enumerate(at)
    ]


def _circle(x: float, y: float, r: float) -> list[dict[str, Any]]:
    return [{"id": "c", "kind": "circle", "center": {"x": x, "y": y}, "radius": r}]


def _solid(
    n: int, entities: list[dict[str, Any]], height: float, plane: Any = XY, **more: Any
) -> Tree:
    params = {"operation": "add", "direction": "normal", "distance_mm": height, **more}
    return [
        _feature(n, "sketch", plane=plane, entities=entities, constraints=[]),
        _feature(n + 1, "extrude", profile=_ref(n), **params),
    ]


def step(a: float, b: float) -> Tree:
    return [*_solid(1, _rect(0, 0, 30, 40), a), *_solid(3, _rect(30, 0, 60, 40), b)]


def island(*b: float) -> Tree:
    return [*_solid(1, _rect(0, 0, 60, 40), 10.0), *_solid(3, _rect(*b), 12.0)]


STEP, SWAPPED = step(10.0, 12.0), step(12.0, 10.0)
ISLAND, COVERED = island(20, 10, 40, 30), island(0, 0, 60, 40)


def evaluate(features: Tree) -> TreeEvaluation:
    return evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {"part_id": _id(0xE0), "tree_version": 1, "features": features}
        )
    )


def pick_top(features: Tree, z: float) -> PlanarFaceSignature:
    """What the overlay stores for the one upward face at height *z*."""
    built = evaluate(features)
    assert built.body is not None
    (face,) = [
        r
        for r in planar_faces(built.body, built.face_names())
        if r.plane.z_dir.Z > 0.99 and abs(r.plane.origin.Z - z) < 1e-9
    ]
    assert face.name is not None
    return face.signature.model_copy(update={"topo_name": str(face.name)})


B_TOP = pick_top(STEP, 12.0)
LOW_TOP = pick_top(STEP, 10.0)
A_TOP = pick_top(ISLAND, 10.0)


def face_ref(signature: PlanarFaceSignature) -> dict[str, Any]:
    assert signature.topo_name is not None
    return {
        "kind": "subshape",
        "feature_id": signature.topo_name.split(":")[0],
        "subshape_type": "face",
        "selector": {
            "selector_version": 1,
            "signature": signature.model_dump(mode="json", exclude_none=True),
        },
    }


def _tops(built: TreeEvaluation) -> dict[float, float]:
    """The area facing up at each height."""
    assert built.body is not None
    out: dict[float, float] = {}
    for r in planar_faces(built.body):
        if r.plane.z_dir.Z > 0.99999:
            z = round(r.plane.origin.Z, 6)
            out[z] = out.get(z, 0.0) + r.signature.area_mm2
    return out


def _volume(built: TreeEvaluation) -> float:
    assert built.result.properties is not None
    return built.result.properties.volume


# --- the readers: what each adds to the tree, and what must be true of it ------------

Use = tuple[Tree, Callable[[TreeEvaluation, float], None]]


def _datum(face: PlanarFaceSignature) -> Tree:
    return [
        {
            "id": _id(10),
            "feature": {
                "type": "datum",
                "version": 1,
                "params": {"kind": "on_face", "face": face_ref(face), "offset_mm": 0.0},
            },
        },
        *_solid(11, _circle(0, 0, 3), 5.0, _ref(10)),
    ]


def sketch_on(face: PlanarFaceSignature) -> Use:
    def check(built: TreeEvaluation, z: float) -> None:
        assert built.body is not None
        tops = _tops(built)
        assert tops[round(z + 5.0, 6)] == pytest.approx(math.pi * 9)

    return _datum(face), check


def hole_in(face: PlanarFaceSignature) -> Use:
    c = face.centroid
    at = {"x": c.x, "y": 5.0, "z": c.z}
    hole = _feature(
        10,
        "hole",
        face=face_ref(face),
        position=at,
        diameter_mm=6.0,
        depth={"kind": "blind", "depth_mm": 3.0},
    )

    def check(built: TreeEvaluation, z: float) -> None:
        assert _tops(built)[round(z - 3.0, 6)] == pytest.approx(math.pi * 9)
        assert _volume(built) == pytest.approx(1200 * 22 - math.pi * 27)

    return [hole], check


def shell_open_at(face: PlanarFaceSignature) -> Use:
    """The kernel cannot open the LOWER of the two steps (a fresh pick fails the
    same way), so this one is checked where the picked step ends up the higher."""
    shell = _feature(
        10,
        "shell",
        thickness_mm=1.0,
        faces={"kind": "faces", "refs": [face_ref(face)]},
    )

    def check(built: TreeEvaluation, z: float) -> None:
        # The opened top is a rim now; the other top is whole.
        tops = _tops(built)
        assert tops[z] < 200.0
        assert tops[22.0 - z] == pytest.approx(1200.0)

    return [shell], check


def draft_of(face: PlanarFaceSignature) -> Use:
    draft = _feature(
        10,
        "draft",
        faces={"kind": "faces", "refs": [face_ref(face)]},
        angle_deg=2.0,
        neutral_plane={"kind": "datum", "base": "YZ", "offset_mm": 45.0},
    )

    def check(built: TreeEvaluation, z: float) -> None:
        # The tilted top is not level any more; the other one still is.
        tops = _tops(built)
        assert z not in tops
        assert tops[22.0 - z] == pytest.approx(1200.0)

    return [draft], check


def extrude_to(face: PlanarFaceSignature) -> Use:
    post = _solid(
        10,
        _circle(100, 20, 4),
        1.0,
        extent="to_face",
        to_face=face_ref(face),
        merge=False,
    )

    def check(built: TreeEvaluation, z: float) -> None:
        assert _tops(built)[z] == pytest.approx(math.pi * 16 + 1200.0)

    return post, check


def fillet_around(face: PlanarFaceSignature) -> Use:
    fillet = _feature(
        10,
        "fillet",
        radius_mm=1.0,
        edges={
            "kind": "feature_edges",
            "source": {"faces": [face_ref(face)]},
            "convexity": "convex",
        },
    )

    def check(built: TreeEvaluation, z: float) -> None:
        tops = _tops(built)
        assert tops[z] < 1200.0 - 50.0
        assert tops[22.0 - z] == pytest.approx(1200.0)

    return [fillet], check


FEATURES = [sketch_on, hole_in, shell_open_at, draft_of, extrude_to, fillet_around]


@pytest.mark.parametrize("use", FEATURES, ids=lambda f: f.__name__)
def test_a_feature_follows_its_face_when_another_takes_its_place(
    use: Callable[[PlanarFaceSignature], Use],
) -> None:
    more, check = use(B_TOP)
    cases = [(STEP, 12.0), (SWAPPED, 10.0)]
    if use is shell_open_at:
        more, check = use(LOW_TOP)
        cases = [(SWAPPED, 12.0)]
    for tree, z in cases:
        built = evaluate([*tree, *more])
        assert [r.error for r in built.result.features if r.error] == []
        check(built, z)


@pytest.mark.parametrize("use", FEATURES[:-1], ids=lambda f: f.__name__)
def test_a_feature_says_its_face_is_gone_when_another_covers_it(
    use: Callable[[PlanarFaceSignature], Use],
) -> None:
    more, _ = use(A_TOP)
    built = evaluate([*COVERED, *more])
    codes = [r.error.code for r in built.result.features if r.error]
    assert codes[:1] == ["subshape_unresolved"]


def test_a_fillet_around_a_face_that_is_gone_takes_no_other() -> None:
    """The rule used the plane the face was picked in when the face was gone, and
    that plane holds another face here: A's top, once B is only 5 high and under
    a third block."""
    more, _ = fillet_around(B_TOP)
    gone = [
        *step(12.0, 5.0),
        *_solid(5, _rect(30, 0, 60, 40), 8.0),
    ]
    built = evaluate([*gone, *more])
    assert _tops(built) == {12.0: pytest.approx(1200.0), 8.0: pytest.approx(1200.0)}
    last = built.result.features[-1]
    assert last.error is not None or last.warning is not None


# --- the readers outside the feature tree --------------------------------------------


def _joint_z(tree: Tree, face: PlanarFaceSignature) -> float:
    built = evaluate(tree)
    assert built.body is not None
    origin = JointOrigin(
        instance_id=uuid.UUID(int=1), kind="face_centre", signature=face
    )
    frame = resolve_joint_origin(built.body, origin, face_names=built.face_names())
    return float(frame.origin.z)


def _mate_z(tree: Tree, face: PlanarFaceSignature) -> float:
    built = evaluate(tree)
    assert built.body is not None
    ref = MateFaceRef(instance_id=uuid.UUID(int=1), signature=face)
    found = resolve_mate_geometry(built.body, ref, face_names=built.face_names())
    assert isinstance(found, ResolvedFace)
    return found.point.z


READERS = [_joint_z, _mate_z]


@pytest.mark.parametrize("read", READERS, ids=["joint", "mate"])
def test_a_joint_and_a_mate_follow_the_face_or_say_it_is_gone(
    read: Callable[[Tree, PlanarFaceSignature], float],
) -> None:
    assert read(STEP, B_TOP) == pytest.approx(12.0)
    assert read(SWAPPED, B_TOP) == pytest.approx(10.0)
    assert read(ISLAND, A_TOP) == pytest.approx(10.0)
    with pytest.raises(AssemblyDefinitionError):
        read(COVERED, A_TOP)


def test_an_edge_follows_its_two_faces() -> None:
    """Each edge of B's top, through the swap. The wall between the two steps is
    A's after it, so the edge B's top shared with it is gone."""
    before, after = evaluate(STEP), evaluate(SWAPPED)
    assert before.body is not None
    assert after.body is not None
    tried = 0
    for sig in annotated_edge_signatures(before.body, before.face_names()):
        if {sig.end_a.z, sig.end_b.z} != {12.0} or sig.adjacent_faces is None:
            continue
        tried += 1
        try:
            edge = resolve_edge_durable(
                after.body, sig, face_names=after.face_names()
            ).edge
        except SubshapeUnresolvedError:
            assert sig.end_a.x == sig.end_b.x == 30.0  # the wall between them
            continue
        at = edge.position_at(0.5)
        assert pytest.approx(10.0) == at.Z
        assert at.X >= 30.0
    assert tried == 4


# --- a face whose name is on no face of its own --------------------------------------


def _slot(*over: float) -> Tree:
    """A slot over the given rectangle, down to z 8."""
    datum = {"kind": "offset", "base": "XY", "offset_mm": 8.0}
    return [
        {"id": _id(9), "feature": {"type": "datum", "version": 1, "params": datum}},
        *_solid(5, _rect(*over), 50.0, _ref(9), operation="cut"),
    ]


@pytest.mark.parametrize("first", [True, False], ids=["the body's", "the tool's"])
def test_a_face_that_became_flush_with_another_answers_to_both_names(
    first: bool,
) -> None:
    """Both steps 12 high: one top, 60 x 40, that is A's and B's. The face can
    carry one name, and it must still answer to the other."""
    flush = evaluate(step(12.0, 12.0))
    assert flush.body is not None
    face = LOW_TOP if first else B_TOP
    (found,) = resolve_faces(flush.body, [face], face_names=flush.face_names())
    assert pytest.approx(12.0) == found.center().Z
    assert found.area == pytest.approx(2400.0)


def test_a_merged_face_split_again_gives_the_piece_that_was_picked() -> None:
    """The flush top cut in two by a slot at x 28..32. B's top was x 30..60, so what
    is left of it is x 32..60: 28 x 40."""
    built = evaluate([*step(12.0, 12.0), *_slot(28, -5, 32, 45)])
    assert built.body is not None
    (found,) = resolve_faces(built.body, [B_TOP], face_names=built.face_names())
    assert pytest.approx(46.0) == found.center().X
    assert found.area == pytest.approx(1120.0)


def test_the_named_face_comes_before_an_unnamed_one_at_the_stored_place() -> None:
    """The picked top is now 10 high, and a face no name reached lies exactly where
    it was (z 12, same outline and area)."""
    built = evaluate(STEP)
    assert built.body is not None
    names = [
        None
        if name == B_TOP.topo_name
        else (B_TOP.topo_name if name == LOW_TOP.topo_name else name)
        for name in built.face_names()
    ]
    (found,) = resolve_faces(built.body, [B_TOP], face_names=names)
    assert pytest.approx(10.0) == found.center().Z


def _at(z: float, *over: float, n: int, up: float, op: str) -> Tree:
    datum = {"kind": "offset", "base": "XY", "offset_mm": z}
    return [
        {"id": _id(n), "feature": {"type": "datum", "version": 1, "params": datum}},
        *_solid(n + 1, _rect(*over), up, _ref(n), operation=op),
    ]


def _pads(b_high: float, pocket_from: float) -> Tree:
    """A x 0..5, 4 high; B x 5..10; both y 0..8; a pocket from z 3 up to x 10."""
    return [
        *_solid(1, _rect(0, 0, 5, 8), 4.0),
        *_solid(3, _rect(5, 0, 10, 8), b_high),
        *_at(3.0, pocket_from, 0, 10, 8, n=20, up=5.0, op="cut"),
    ]


def test_a_part_cut_out_of_a_joined_face_takes_its_name_along() -> None:
    """B's top, opened by a shell, is made flush with A's; then the pocket takes all
    of B's half. B's top is gone: the shell says so and does not open A's."""
    drawn = _pads(6.0, 8.0)
    shell = _feature(
        10,
        "shell",
        thickness_mm=0.5,
        faces={"kind": "faces", "refs": [face_ref(pick_top(drawn, 6.0))]},
    )
    assert _errors(evaluate([*drawn, shell])) == []
    built = evaluate([*_pads(4.0, 5.0), shell])
    assert _errors(built) == ["subshape_unresolved"]
    assert _volume(built) == pytest.approx(5 * 8 * 4 + 5 * 8 * 3)  # 280, unshelled


def test_the_name_goes_when_the_earlier_part_is_the_one_raised() -> None:
    """The reverse: B stays 6 high and A is raised to 6; the pocket takes B."""
    pick = pick_top(_pads(6.0, 8.0), 6.0)
    raised = [
        *_solid(1, _rect(0, 0, 5, 8), 6.0),
        *_solid(3, _rect(5, 0, 10, 8), 6.0),
        *_at(3.0, 5, 0, 10, 8, n=20, up=5.0, op="cut"),
    ]
    built = evaluate(raised)
    assert built.body is not None
    with pytest.raises(SubshapeUnresolvedError):
        resolve_faces(built.body, [pick], face_names=built.face_names())


def test_a_joined_wall_filled_at_one_end_loses_that_cut_s_name() -> None:
    """Two cuts from z 3 in a 10 x 8 x 6 block: x 0..4 at y 0..4, and x 0..5 at
    y 4..8, whose end wall x 5 is picked. Made 4 long, the two end walls are one;
    a rib over the second cut's end hides its half, and the pick is gone."""

    def cuts(second: float) -> Tree:
        return [
            *_solid(1, _rect(0, 0, 10, 8), 6.0),
            *_at(3.0, 0, 0, 4, 4, n=20, up=20.0, op="cut"),
            *_at(3.0, 0, 4, second, 8, n=30, up=20.0, op="cut"),
        ]

    drawn = evaluate(cuts(5.0))
    assert drawn.body is not None
    (wall,) = [
        r
        for r in planar_faces(drawn.body, drawn.face_names())
        if abs(r.plane.origin.X - 5) < 1e-9 and r.plane.z_dir.X < -0.9
    ]
    pick = wall.signature.model_copy(update={"topo_name": str(wall.name)})
    flush = evaluate(cuts(4.0))
    assert flush.body is not None
    (found,) = resolve_faces(flush.body, [pick], face_names=flush.face_names())
    assert pytest.approx(4.0) == found.center().X
    filled = evaluate([*cuts(4.0), *_solid(40, _rect(0, 4, 5, 8), 6.0)])
    assert filled.body is not None
    with pytest.raises(SubshapeUnresolvedError):
        resolve_faces(filled.body, [pick], face_names=filled.face_names())


def _errors(built: TreeEvaluation) -> list[str]:
    return [f.error.code for f in built.result.features if f.error]


def test_a_split_face_resolves_by_its_pieces_and_no_other_face() -> None:
    """A slot along B's top cuts it in two while A rises to B's old height. The two
    pieces are equally B's top, so the pick is ambiguous; it is never A's top."""
    built = evaluate([*step(12.0, 10.0), *_slot(30, 18, 65, 22)])
    assert built.body is not None
    with pytest.raises(SubshapeAmbiguousError):
        resolve_faces(built.body, [B_TOP], face_names=built.face_names())
