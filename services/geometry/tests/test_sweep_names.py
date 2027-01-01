"""A picked face of a sweep, a twist or a trimmed extrude stays that face.

These solids had no face names, so a pick was found by its shape alone and could
move to another face after an edit, with the feature reporting ``ok``: the wall
of a rounded-rectangle loop moved to its neighbor when the loop grew 1.3 times.
Each test edits a sketch and says where the picked face must be from the edited
sizes, worked by hand; no expectation reads a name back, except where the name
itself is the contract (a twist turned on keeps the straight one's names).
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from build123d import Axis, Edge, Face, GeomType, Vector
from geometry.features import evaluate_tree
from geometry.features.evaluate import TreeEvaluation
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import (
    SubshapeUnresolvedError,
    face_signature_dto,
    resolve_faces,
)
from geometry.kernel.naming import FaceName
from loft_wire.features import EvaluateTreeRequest

Tree = list[dict[str, Any]]
Point = tuple[float, float]
_LOOP = (
    Path(__file__).resolve().parent.parent
    / "goldens"
    / "sweep-closed-rounded-rect-loop-140x100-rc20-rect10x6"
    / "model.json"
)


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{n:012x}"


def _feature(n: int, of: str, /, **params: Any) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": of, "version": 1, "params": params}}


def _ref(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _at(p: Point) -> dict[str, float]:
    return {"x": p[0], "y": p[1]}


def _line(eid: str, a: Point, b: Point) -> dict[str, Any]:
    return {"id": eid, "kind": "line", "start": _at(a), "end": _at(b)}


def _sketch(
    n: int, entities: list[dict[str, Any]], plane: Any = "XY"
) -> dict[str, Any]:
    on = {"kind": "datum_plane", "plane": plane} if isinstance(plane, str) else plane
    return _feature(n, "sketch", plane=on, entities=entities, constraints=[])


def _box(w: float, h: float, hole: float = 0.0) -> list[dict[str, Any]]:
    """A *w* x *h* rectangle about the origin (e0 bottom, e1 right, e2 top, e3
    left), with a hole of radius *hole* in it."""
    c = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    out = [_line(f"e{i}", c[i], c[(i + 1) % 4]) for i in range(4)]
    if hole:
        out.append({"id": "c", "kind": "circle", "center": _at((0, 0)), "radius": hole})
    return out


def _sweep(
    profile: list[dict[str, Any]], path: list[dict[str, Any]], **more: Any
) -> Tree:
    """*profile* on XY, swept along *path* on XZ (its x is X, its y is Z)."""
    return [
        _sketch(1, profile),
        _sketch(2, path, "XZ"),
        _feature(3, "sweep", profile=_ref(1), path=_ref(2), operation="add", **more),
    ]


def evaluate(features: Tree) -> TreeEvaluation:
    built = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {"part_id": str(uuid.UUID(int=9)), "tree_version": 1, "features": features}
        )
    )
    assert [f.error for f in built.result.features if f.error] == []
    assert built.body is not None
    return built


def _where(face: Face) -> tuple[float, float, float]:
    at = face.center()
    return round(at.X, 3), round(at.Y, 3), round(at.Z, 3)


def _on(built: TreeEvaluation, at: tuple[float, float, float]) -> Face:
    assert built.body is not None
    (face,) = [f for f in built.body.faces() if _where(f) == at]
    return face


def _name(built: TreeEvaluation, face: Face) -> str | None:
    assert built.body is not None
    return next(
        n
        for f, n in zip(built.body.faces(), built.face_names(), strict=True)
        if f.is_same(face)
    )


def follow(
    before: TreeEvaluation, at: tuple[float, float, float], after: TreeEvaluation
) -> tuple[float, float, float]:
    """Where the face picked at *at* on *before* is found on *after*."""
    face = _on(before, at)
    signature = face_signature_dto(face, _name(before, face))
    assert signature is not None and after.body is not None
    found = resolve_faces(after.body, [signature], face_names=after.face_names())
    return _where(found[0])


# --- the closed loop that jumped -------------------------------------------------


def _loop(width: float) -> TreeEvaluation:
    """The golden rounded-rectangle loop, its overall width (140) set to *width*."""
    model = json.loads(_LOOP.read_text())
    constraint = model["features"][1]["feature"]["params"]["constraints"][14]
    assert constraint["value_mm"] > 0
    constraint["value_mm"] *= width
    return evaluate(model["features"])


def _side(face: Face, middle: Vector) -> tuple[Any, ...]:
    """What a face of the loop IS, whatever its size: its kind, the way it faces,
    and, seen from the *middle* of the loop, inside or outside and which corner."""
    out, normal = face.center() - middle, face.normal_at()
    kind = str(face.geom_type)
    if face.geom_type == GeomType.PLANE:
        way = (round(normal.X), round(normal.Y), round(normal.Z))
        return kind, way, normal.dot(out) > 0
    return kind, out.X > 0, out.Y > 0, normal.dot(out) > 0


def _edge_side(edge: Edge, faces: list[Face], middle: Vector) -> tuple[Any, ...]:
    ends = [_side(f, middle) for f in faces if any(edge.is_same(e) for e in f.edges())]
    return tuple(sorted(ends, key=repr))


@pytest.mark.parametrize("factor", [1.3, 0.8])
def test_every_face_and_edge_of_a_closed_sweep_is_followed(factor: float) -> None:
    before, after = _loop(1.0), _loop(factor)
    assert before.body is not None and after.body is not None
    names = before.face_names()
    assert None not in names and len(set(names)) == len(names) == 18
    faces, now = before.body.faces(), after.body.faces()
    at, moved = (b.bounding_box().center() for b in (before.body, after.body))
    assert len({_side(face, at) for face in faces}) == 18
    for face, name in zip(faces, names, strict=True):
        signature = face_signature_dto(face, name)
        if signature is None:
            continue  # only a planar face can be picked
        (found,) = resolve_faces(after.body, [signature], face_names=after.face_names())
        assert _side(found, moved) == _side(face, at), name
    picks = annotated_edge_signatures(before.body, names)
    for edge, pick in zip(before.body.edges(), picks, strict=True):
        found_edge = resolve_edge_durable(
            after.body, pick, face_names=after.face_names()
        ).edge
        assert _edge_side(found_edge, now, moved) == _edge_side(edge, faces, at), (
            pick.topo_name
        )


def test_an_old_pick_with_no_name_still_resolves_on_the_unchanged_part() -> None:
    built = _loop(1.0)
    assert built.body is not None
    for face in built.body.faces():
        signature = face_signature_dto(face, None)
        if signature is not None:
            (found,) = resolve_faces(
                built.body, [signature], face_names=built.face_names()
            )
            assert found.is_same(face)
    for edge, pick in zip(
        built.body.edges(),
        annotated_edge_signatures(built.body, [None] * 18),
        strict=True,
    ):
        assert resolve_edge_durable(
            built.body, pick, face_names=built.face_names()
        ).edge.is_same(edge)


# --- open sweeps -----------------------------------------------------------------


def _bent(up: float, along: float, *, turned: bool = False) -> list[dict[str, Any]]:
    """A path up Z to *up*, then along X by *along*; *turned* draws it backwards."""
    legs = [("p1", (0.0, 0.0), (0.0, up)), ("p2", (0.0, up), (along, up))]
    if turned:
        legs = [(eid, b, a) for eid, a, b in reversed(legs)]
    return [_line(eid, a, b) for eid, a, b in legs]


def test_the_sides_and_caps_of_a_mitred_sweep_follow_both_sketches() -> None:
    # A 10 x 8 bar with an r2 bore, up 40 and along 60: outer walls of the first
    # leg at x -5 and 5; the second leg's top and bottom at z 45 and 35.
    before = evaluate(_sweep(_box(10, 8, 2), _bent(40, 60)))
    assert before.body is not None
    assert None not in before.face_names()
    # Section 12 x 8, up 60 and along 30: walls at x -6 and 6, top 66, bottom 54.
    after = evaluate(_sweep(_box(12, 8, 2), _bent(60, 30)))
    # The leg's wall at x -5 runs z 0..45 (center 22.5), then x -6, z 0..66 (33).
    assert follow(before, (-5, 0, 22.5), after) == (-6, 0, 33)
    assert follow(before, (5, 0, 17.5), after) == (6, 0, 27)
    # Top: x -5..60 (27.5) at z 45, then x -6..30 (12) at z 66.
    assert follow(before, (27.5, 0, 45), after) == (12, 0, 66)
    assert follow(before, (0, 0, 0), after) == (0, 0, 0)
    assert follow(before, (60, 0, 40), after) == (30, 0, 60)


def test_the_start_is_on_the_profile_whichever_way_the_path_is_drawn() -> None:
    before = evaluate(_sweep(_box(10, 8), _bent(40, 60)))
    after = evaluate(_sweep(_box(10, 8), _bent(40, 60, turned=True)))
    for at in ((0, 0, 0), (60, 0, 40), (-5, 0, 22.5), (27.5, 0, 45)):
        assert follow(before, at, after) == at


def test_a_leg_added_to_the_path_keeps_the_picks_on_the_first() -> None:
    before = evaluate(_sweep(_box(10, 8), _bent(40, 60)[:1]))
    after = evaluate(_sweep(_box(10, 8), _bent(40, 60)))
    assert follow(before, (-5, 0, 20), after) == (-5, 0, 22.5)
    assert follow(before, (0, 0, 40), after) == (60, 0, 40)  # the end moved on


def test_a_leg_taken_away_loses_its_faces_and_no_other_answers() -> None:
    before = evaluate(_sweep(_box(10, 8), _bent(40, 60)))
    after = evaluate(_sweep(_box(10, 8), _bent(40, 60)[:1]))
    with pytest.raises(SubshapeUnresolvedError):
        follow(before, (27.5, 0, 45), after)


def test_caps_of_a_profile_part_way_along_its_path_do_not_swap() -> None:
    def rod(down: float, up: float, *, turned: bool = False) -> TreeEvaluation:
        ends = ((0.0, -down), (0.0, up))
        return evaluate(
            _sweep(_box(10, 8), [_line("p", *(reversed(ends) if turned else ends))])
        )

    before, after = rod(10, 30), rod(30, 10)
    assert follow(before, (0, 0, -10), after) == (0, 0, -30)
    assert follow(before, (0, 0, 30), after) == (0, 0, 10)
    # The same line drawn from its other end, under the same id.
    turned = rod(10, 30, turned=True)
    for cap in ((0, 0, -10), (0, 0, 30)):
        assert follow(before, cap, turned) == cap
        assert follow(turned, cap, before) == cap


def test_a_flat_along_the_whole_path_outlives_every_path_curve() -> None:
    """The bar's flat at y -4 is one face along both legs. It and its edge on the
    start stay picked when a leg goes, and when the path is drawn anew."""
    bent = evaluate(_sweep(_box(10, 8), _bent(40, 60)))
    one = evaluate(_sweep(_box(10, 8), _bent(40, 60)[:1]))
    redrawn = [leg | {"id": f"new-{leg['id']}"} for leg in _bent(40, 60)]
    again = evaluate(_sweep(_box(10, 8), redrawn))
    for before, after in ((bent, one), (one, bent), (bent, again)):
        assert before.body is not None and after.body is not None
        (flat,) = [f for f in before.body.faces() if f.normal_at().Y < -0.9]
        found = follow(before, _where(flat), after)
        assert found[1] == -4
        picks = annotated_edge_signatures(before.body, before.face_names())
        (pick,) = [
            pick
            for edge, pick in zip(before.body.edges(), picks, strict=True)
            if pytest.approx(0) == edge.center().Z and edge.center().Y < -3.9
        ]
        got = resolve_edge_durable(after.body, pick, face_names=after.face_names()).edge
        assert _near(got.center(), (0, -4, 0))


def test_the_end_edge_of_the_flat_stays_picked_when_a_leg_goes() -> None:
    """Where one path curve is left, the flat is called after that, and answers to
    its name along the whole path."""
    before = evaluate(_sweep(_box(10, 8), _bent(40, 60)))
    after = evaluate(_sweep(_box(10, 8), _bent(40, 60)[:1]))
    assert before.body is not None and after.body is not None
    picks = annotated_edge_signatures(before.body, before.face_names())
    (pick,) = [
        pick
        for edge, pick in zip(before.body.edges(), picks, strict=True)
        if _near(edge.center(), (60, -4, 40))
    ]
    got = resolve_edge_durable(after.body, pick, face_names=after.face_names()).edge
    assert _near(got.center(), (0, -4, 40))


def test_a_leg_cut_away_takes_its_name_off_the_flat_side() -> None:
    """Up 30, then 40 along: the side facing -Y is one flat face on both legs, which
    meet on the diagonal from (5, 25) to (-5, 35). A cut from z 25 up takes all of
    the second leg: its name is gone from the flat, and the first leg's is not."""
    tree = _sweep(_box(10, 10), _bent(30, 40))
    whole = evaluate(tree)
    flat = next(
        f
        for f in _faces(whole)
        if f.normal_at(f.center()).Y < -0.99  # the only one that way
    )
    name = _name(whole, flat)
    signature = face_signature_dto(flat, None)
    assert isinstance(name, FaceName) and signature is not None
    first, second = (
        next(n for n in {str(name), *name.aliases} if n.endswith(f":e0:{leg}"))
        for leg in ("p1", "p2")
    )
    cutter = [
        _feature(6, "datum", kind="offset", base="XY", offset_mm=25.0),
        _sketch(4, _box(200, 200), _ref(6)),
        _feature(
            5,
            "extrude",
            profile=_ref(4),
            operation="cut",
            direction="normal",
            distance_mm=200.0,
        ),
    ]
    cut = evaluate([*tree, *cutter])
    assert cut.body is not None
    names = cut.face_names()
    pick = signature.model_copy(update={"topo_name": first})
    (left,) = resolve_faces(cut.body, [pick], face_names=names)
    assert left.area == pytest.approx(10 * 25)
    with pytest.raises(SubshapeUnresolvedError):
        gone = signature.model_copy(update={"topo_name": second})
        resolve_faces(cut.body, [gone], face_names=names)


def _faces(built: TreeEvaluation) -> list[Face]:
    assert built.body is not None
    return list(built.body.faces())


def _near(at: Vector, want: tuple[float, float, float]) -> bool:
    return (at - Vector(*want)).length < 1e-6


# --- twists ----------------------------------------------------------------------


def _twist(angle: float | None) -> Tree:
    more = {} if angle is None else {"twist_angle_deg": angle}
    return _sweep(_box(20, 20, 3), [_line("p", (0, 0), (0, 30))], **more)


def _extrusion(angle: float | None) -> Tree:
    more = {} if angle is None else {"twist_angle_deg": angle}
    return [
        _sketch(1, _box(20, 20, 3)),
        _feature(
            3,
            "extrude",
            profile=_ref(1),
            distance_mm=30.0,
            operation="add",
            direction="normal",
            **more,
        ),
    ]


@pytest.mark.parametrize("tree", [_twist, _extrusion])
def test_a_twist_keeps_the_names_of_the_straight_solid(tree: Any) -> None:
    straight, twisted = evaluate(tree(None)), evaluate(tree(30.0))
    names = twisted.face_names()
    assert None not in names
    assert sorted(map(str, names)) == sorted(map(str, straight.face_names()))
    # Turned 30 degrees over 30 mm, a side is at half the turn at half height, so
    # its center has turned 15 degrees from the straight side's.
    assert straight.body is not None and twisted.body is not None
    sides = {str(n): f for f, n in zip(twisted.body.faces(), names, strict=True)}
    for face, name in zip(straight.body.faces(), straight.face_names(), strict=True):
        at, now = face.center(), sides[str(name)].center()
        assert abs(at.Z - now.Z) < 0.01
        if face.geom_type == GeomType.PLANE and abs(face.normal_at().Z) < 0.5:
            turned = at.rotate(Axis.Z, 15.0)
            assert (turned - now).length < 0.5, name


# --- an extrude ended on a tilted or a curved face --------------------------------


def _to_tilted(angle: float, width: float) -> TreeEvaluation:
    """A *width* x 8 post from XY to a plane tilted by *angle* about the line
    z = 20 along X."""
    hinge = _line("hinge", (-10, 20), (10, 20)) | {"construction": True}
    tilt = _feature(
        2,
        "datum",
        kind="angle",
        line={"kind": "sketch_line", "sketch": _ref(1), "entity": "hinge"},
        reference={"kind": "datum_plane", "plane": "XY"},
        angle_deg=angle,
    )
    return evaluate(
        [
            _sketch(1, [hinge], "XZ"),
            tilt,
            _sketch(3, _box(width, 8)),
            _feature(
                4,
                "extrude",
                profile=_ref(3),
                distance_mm=10.0,
                operation="add",
                direction="normal",
                extent="to_face",
                to_face=_ref(2),
            ),
        ]
    )


def _faces_to(built: TreeEvaluation) -> dict[str, Face]:
    """The post's faces by the way each points; its top is the tilted one."""
    assert built.body is not None
    out: dict[str, Face] = {}
    for face in built.body.faces():
        n = face.normal_at()
        if abs(n.Z) > 0.5:
            out["top" if n.Z > 0 else "bottom"] = face
        else:
            out[f"{round(n.X)},{round(n.Y)}"] = face
    return out


def test_an_extrude_to_a_tilted_plane_has_the_names_of_a_blind_one() -> None:
    before, after = _to_tilted(30, 10), _to_tilted(-20, 14)
    assert None not in before.face_names()
    was, now = _faces_to(before), _faces_to(after)
    assert len(was) == len(now) == 6
    for way, face in was.items():
        signature = face_signature_dto(face, _name(before, face))
        assert signature is not None and after.body is not None
        (found,) = resolve_faces(after.body, [signature], face_names=after.face_names())
        assert found.is_same(now[way]), way


def test_an_extrude_to_a_curved_face_names_its_sides_and_its_end() -> None:
    built = evaluate(
        [
            _sketch(
                1,
                [{"id": "c", "kind": "circle", "center": _at((0, 50)), "radius": 20.0}],
                "XZ",
            ),
            _feature(
                2,
                "extrude",
                profile=_ref(1),
                distance_mm=60.0,
                operation="add",
                direction="normal",
                extent="symmetric",
            ),
            _sketch(3, _box(10, 8)),
            _feature(
                4,
                "extrude",
                profile=_ref(3),
                distance_mm=10.0,
                operation="add",
                direction="normal",
                extent="to_next",
                merge=False,
            ),
        ]
    )
    post = built.bodies[uuid.UUID(_id(4))]
    names = built.body_face_names(uuid.UUID(_id(4)))
    ends = {
        str(name).split(":", 1)[1]: face
        for face, name in zip(post.faces(), names, strict=True)
    }
    assert set(ends) == {"side:e0", "side:e1", "side:e2", "side:e3", "start", "end"}
    assert ends["end"].geom_type == GeomType.CYLINDER
    assert _where(ends["start"]) == (0, 0, 0)
    assert pytest.approx(5) == ends["side:e1"].center().X
