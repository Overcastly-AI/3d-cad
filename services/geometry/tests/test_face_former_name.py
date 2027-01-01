"""A joined face whose FIRST part is cut away (FACE-REF-FIRST-NAME-OUTLIVES).

A stands at x 0..5 and B at x 5..10, both y 0..8. Flush, their tops are one face,
called A's. A pocket over all of A leaves B's half, and what is called A's top is
then B's. A pick made on A's top is gone; a pick on what is left stores B's name;
and a pick saved before this rule, under A's name on B's half, still finds it on the
part as it was saved.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportPrivateUsage=false

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest
from geometry.kernel.cylinder_axis import (
    cylinder_face,
    cylinder_face_signature,
    resolve_cylinder_faces,
)
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import (
    SubshapeUnresolvedError,
    face_signature_dto,
    resolve_faces,
)
from geometry.kernel.naming import FaceName
from loft_wire.signatures import PlanarFaceSignature

sys.path.insert(0, str(Path(__file__).parent))

from test_face_refs_follow import (
    Tree,
    TreeEvaluation,
    _at,
    _feature,
    _rect,
    _ref,
    _solid,
    evaluate,
    pick_top,
)

A_TOP = "00000000-0000-0000-0000-000000000002:end"
B_TOP = "00000000-0000-0000-0000-000000000004:end"


def _pads(a: float, b: float, *, cut: bool) -> Tree:
    pocket = _at(3.0, 0, 0, 5, 8, n=20, up=9.0, op="cut")
    return [
        *_solid(1, _rect(0, 0, 5, 8), a),
        *_solid(3, _rect(5, 0, 10, 8), b),
        *(pocket if cut else []),
    ]


def _under_a_s_name(pick: PlanarFaceSignature) -> PlanarFaceSignature:
    """What was stored for this face before this rule."""
    return pick.model_copy(update={"topo_name": A_TOP})


def _top_x(built: TreeEvaluation, pick: PlanarFaceSignature) -> float:
    assert built.body is not None
    (face,) = resolve_faces(built.body, [pick], face_names=built.face_names())
    return round(face.center().X, 6)


def test_a_pick_on_the_part_that_was_cut_away_is_gone() -> None:
    pick = pick_top(_pads(4.0, 6.0, cut=False), 4.0)
    assert pick.topo_name == A_TOP
    assert _top_x(evaluate(_pads(6.0, 6.0, cut=False)), pick) == 5.0  # joined
    with pytest.raises(SubshapeUnresolvedError):
        _top_x(evaluate(_pads(6.0, 6.0, cut=True)), pick)


def test_a_new_pick_on_what_is_left_has_its_name_and_follows_it() -> None:
    pick = pick_top(_pads(6.0, 6.0, cut=True), 6.0)
    assert pick.topo_name == B_TOP
    for a, b in ((6.0, 6.0), (7.0, 7.0), (6.0, 7.0), (7.0, 6.0)):
        assert _top_x(evaluate(_pads(a, b, cut=True)), pick) == 7.5


def test_a_saved_pick_holds_on_the_part_as_saved_and_says_so_after_an_edit() -> None:
    pick = _under_a_s_name(pick_top(_pads(6.0, 6.0, cut=True), 6.0))
    assert _top_x(evaluate(_pads(6.0, 6.0, cut=True)), pick) == 7.5
    # 7 high, it could have been picked on A's top or on B's: nothing tells.
    with pytest.raises(SubshapeUnresolvedError):
        _top_x(evaluate(_pads(7.0, 7.0, cut=True)), pick)


def test_a_face_that_has_the_name_comes_before_one_that_had_it() -> None:
    """The bottom, say, answers to A's name now: then it is the picked face, not the
    one that had the name, even where that one has the stored shape."""
    pick = _under_a_s_name(pick_top(_pads(6.0, 6.0, cut=True), 6.0))
    built = evaluate(_pads(6.0, 6.0, cut=True))
    assert built.body is not None
    names = [
        A_TOP if name == "00000000-0000-0000-0000-000000000002:start" else name
        for name in built.face_names()
    ]
    assert names.count(A_TOP) == 1
    (found,) = resolve_faces(built.body, [pick], face_names=names)
    assert pytest.approx(0.0) == found.center().Z


def test_another_piece_does_not_answer_for_the_one_that_had_the_name() -> None:
    """The side y 10 of a low slab, a tall block on its end flush with that side, and
    a third block in front that splits it: the upper piece is the tall block's alone.
    Saved under the slab's name and resized, it is not the slab's own piece."""

    def built(x: float) -> TreeEvaluation:
        return evaluate(
            [
                *_solid(1, _rect(0, 10, 45, 45), 5.0),
                *_solid(3, _rect(x, 10, 55, 55), 25.0),
                *_solid(5, _rect(20, 0, 50, 15), 20.0),
            ]
        )

    drawn = built(30.0)
    assert drawn.body is not None
    (face, name) = next(
        (f, n)
        for f, n in zip(drawn.body.faces(), drawn.face_names(), strict=True)
        if getattr(n, "former", None) is not None and abs(f.center().Y - 10) < 1e-9
    )
    pick = face_signature_dto(face, name.former)  # pyright: ignore[reportOptionalMemberAccess, reportAttributeAccessIssue]
    assert pick is not None
    assert _top_x(drawn, pick) == round(face.center().X, 6)
    with pytest.raises(SubshapeUnresolvedError):
        _top_x(built(40.0), pick)


def test_a_cylinder_wall_joined_from_two_is_treated_alike() -> None:
    """A post 10 high under another of the same radius, up to 20: one wall, called
    the lower one's. The lower post is cut away."""
    circle = [{"id": "c", "kind": "circle", "center": {"x": 0, "y": 0}, "radius": 5.0}]
    posts = [*_solid(1, circle, 10.0), *_post_on_it(circle)]
    cutter = _solid(8, _rect(-9, -9, 9, 9), 10.0, operation="cut")
    whole, cut = evaluate(posts), evaluate([*posts, *cutter])
    assert whole.body is not None and cut.body is not None
    names = cut.face_names()
    (at,) = [i for i, f in enumerate(cut.body.faces()) if cylinder_face(f) is not None]
    former = getattr(names[at], "former", None)
    assert former is not None and names[at] != former
    new = cylinder_face_signature(cut.body.faces()[at], str(names[at]))
    assert new is not None
    for pick in (new, new.model_copy(update={"topo_name": former})):
        (found,) = resolve_cylinder_faces(cut.body, pick, names)
        assert pytest.approx(10.0) == found.start.Z
    (wall,) = [f for f in whole.body.faces() if cylinder_face(f) is not None]
    before = cylinder_face_signature(wall, former)
    assert before is not None
    with pytest.raises(SubshapeUnresolvedError):
        resolve_cylinder_faces(cut.body, before, names)


def _post_on_it(circle: list[dict[str, Any]]) -> Tree:
    return _at(10.0, 0, 0, 1, 1, n=5, up=10.0, op="add")[:1] + _solid(
        6, circle, 10.0, _ref(5)
    )


def test_saved_edges_of_what_is_left_still_resolve() -> None:
    built = evaluate(_pads(6.0, 6.0, cut=True))
    assert built.body is not None
    names = built.face_names()
    was = [getattr(n, "former", None) or (None if n is None else str(n)) for n in names]
    assert was != [None if n is None else str(n) for n in names]
    saved = annotated_edge_signatures(built.body, was)
    for edge, pick in zip(built.body.edges(), saved, strict=True):
        found = resolve_edge_durable(built.body, pick, face_names=names)
        assert found.edge.is_same(edge)


def test_what_is_made_on_the_face_keeps_its_name() -> None:
    """A fillet's face is named after its edge. Saved picks on it carry A's name, so
    the new rule must not rename it."""
    drawn = _pads(6.0, 6.0, cut=True)
    built = evaluate(drawn)
    assert built.body is not None
    edge, pick = next(
        (e, s)
        for e, s in zip(
            built.body.edges(),
            annotated_edge_signatures(built.body, built.face_names()),
            strict=True,
        )
        if abs(e.center().X - 10) < 1e-9 and abs(e.center().Z - 6) < 1e-9
    )
    assert pick.topo_name is not None and B_TOP in pick.topo_name
    assert edge.length == pytest.approx(8.0)
    ref = {
        "kind": "subshape",
        "feature_id": "00000000-0000-0000-0000-000000000004",
        "subshape_type": "edge",
        "selector": {
            "selector_version": 1,
            "signature": pick.model_dump(mode="json", exclude_none=True),
        },
    }
    blend = _feature(
        30, "fillet", radius_mm=1.0, edges={"kind": "edges", "refs": [ref]}
    )
    round_ = evaluate([*drawn, blend])
    assert [f.error for f in round_.result.features if f.error] == []
    made = [n for n in round_.face_names() if n is not None and ":fillet:" in n]
    assert len(made) == 1 and A_TOP in made[0] and B_TOP not in made[0]


def test_a_face_only_keeps_a_former_name_when_a_part_is_gone() -> None:
    whole = evaluate(_pads(6.0, 6.0, cut=False)).face_names()
    assert all(getattr(n, "former", None) is None for n in whole)
    cut = evaluate(_pads(6.0, 6.0, cut=True)).face_names()
    (top,) = [n for n in cut if n == B_TOP]
    assert isinstance(top, FaceName) and top.former == A_TOP
