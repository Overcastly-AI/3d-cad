"""Joints and Concentric mates picked on a cylindrical face (ASM-CYL-FACE-ORIGIN).

The analytic gate is the ``assembly-lead-screw-by-faces-m12-to-m14`` golden: the
A2 vice's lead screw jointed to its tapped hole by clicking the thread's face
and the hole's face at M12 x 120, rebuilt at M14 x 130. This suite proves the
golden's references ARE that pick and covers the rest of the contract:

- each end and the middle, inside and outside, with Z as the end's rim gives it;
- a diameter edit, a length edit, both, and a moved hole;
- partial cylinders, a bore in two halves and a bore a slot crosses;
- a face that is gone is an error, never a coaxial neighbour;
- Concentric takes a face on either side, mixed with a circular edge;
- nested parts, component patterns, mirrors and in-context hosts.

Picks are taken from the selection overlay with the part's face names, exactly
as the web takes them.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false
# pyright: reportPrivateUsage=false

from __future__ import annotations

import json
import math
import uuid
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, Literal

import numpy as np
import pytest
from build123d import Face, Plane, Solid, Wire
from geometry.assembly import AssemblyDefinitionError, evaluate_assembly
from geometry.assembly.joint_origins import resolve_joint_origin
from geometry.assembly.resolve import resolve_mate_geometry
from geometry.assembly.transform import Pose
from geometry.features import evaluate_tree
from geometry.kernel.cylinder_axis import _raised, cylinder_face_signature
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError
from geometry.kernel.overlay import selection_overlay
from geometry.kernel.types import BodyShape
from loft_wire.assemblies import (
    ConcentricMate,
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    MateAxisRef,
    nested_occurrence_id,
)
from loft_wire.features import EvaluateTreeRequest
from loft_wire.joints import JointMate, JointOrigin, JointValue
from loft_wire.signatures import CylindricalFaceSignature, EdgeSignature

TOL = 1e-9
#: A cross hole's extreme lies on a fitted intersection curve, not an exact one.
CURVE_TOL = 1e-6

_GOLDENS = Path(__file__).resolve().parent.parent / "goldens-assembly"
_GOLDEN = _GOLDENS / "assembly-lead-screw-by-faces-m12-to-m14/model.json"

_SKETCH = "00000000-0000-0000-0000-0000000000a1"
_SOLID = "00000000-0000-0000-0000-0000000000b1"
_HOLE = "00000000-0000-0000-0000-0000000000c1"
_BLOCK, _SCREW = 1, 2
_JOINT = 1001
_IDENTITY = (0.0, 0.0, 0.0, 1.0)

At = Literal["start", "mid", "end"]


def iid(n: int) -> uuid.UUID:
    return uuid.UUID(int=n)


# --- parts -------------------------------------------------------------------


def _feature(fid: str, kind: str, params: dict[str, Any]) -> dict[str, Any]:
    return {"id": fid, "feature": {"type": kind, "version": 1, "params": params}}


def _line(eid: str, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "line",
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _loop(points: list[tuple[float, float]], prefix: str = "e") -> list[dict[str, Any]]:
    return [
        _line(f"{prefix}{i + 1}", p, points[(i + 1) % len(points)])
        for i, p in enumerate(points)
    ]


def _sketch(entities: list[dict[str, Any]], plane: str = "XY") -> dict[str, Any]:
    return _feature(
        _SKETCH,
        "sketch",
        {
            "entities": entities,
            "constraints": [],
            "plane": {"kind": "datum_plane", "plane": plane},
        },
    )


def _prism(entities: list[dict[str, Any]], depth: float) -> list[dict[str, Any]]:
    return [
        _sketch(entities),
        _feature(
            _SOLID,
            "extrude",
            {
                "profile": {"kind": "feature", "feature_id": _SKETCH},
                "distance_mm": depth,
                "operation": "add",
                "direction": "normal",
                "merge": True,
            },
        ),
    ]


def block(thread: float = 12.0, *, hole_x: float = 30.0) -> list[dict[str, Any]]:
    """The vice's end block, 60 x 25 x 15 with its screw axis up: an M12 (or
    M14) tapped through hole at (30, 12.5)."""
    tap = {12.0: (10.2, 1.75), 14.0: (12.0, 2.0)}[thread]
    return [
        *_prism(_loop([(0, 0), (60, 0), (60, 25), (0, 25)]), 15.0),
        _feature(
            _HOLE,
            "hole",
            {
                "face": {
                    "kind": "subshape",
                    "feature_id": _SOLID,
                    "subshape_type": "face",
                    "selector": {
                        "selector_version": 1,
                        "signature": {
                            "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
                            "centroid": {"x": 30.0, "y": 12.5, "z": 15.0},
                            "area_mm2": 1500.0,
                        },
                    },
                },
                "position": {"x": hole_x, "y": 12.5, "z": 15.0},
                "diameter_mm": tap[0],
                "depth": {"kind": "through_all"},
                "thread": {
                    "standard": "iso_metric",
                    "nominal_diameter_mm": thread,
                    "pitch_mm": tap[1],
                },
            },
        ),
    ]


def screw(thread: float = 12.0, length: float = 120.0) -> list[dict[str, Any]]:
    """The lead screw, turned: journal r5 x 10, thread, head r10 x 15, on Z."""
    r, top = thread / 2, 10.0 + length
    points = [(0, 0), (5, 0), (5, 10), (r, 10), (r, top), (10, top), (10, top + 15)]
    return [
        _sketch(_loop([*points, (0, top + 15)]), "XZ"),
        _feature(
            _SOLID,
            "revolve",
            {
                "profile": {"kind": "feature", "feature_id": _SKETCH},
                "axis": {"kind": "sketch_line", "entity": "e8"},
                "angle_deg": 360.0,
                "operation": "add",
                "merge": True,
            },
        ),
    ]


def pin(radius: float = 1.5, length: float = 20.0) -> list[dict[str, Any]]:
    circle = {"id": "c1", "kind": "circle", "center": {"x": 0.0, "y": 0.0}}
    return _prism([{**circle, "radius": radius}], length)


# --- picking -----------------------------------------------------------------


def _built(features: list[dict[str, Any]]) -> tuple[BodyShape, list[str | None]]:
    evaluation = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {"part_id": str(iid(77)), "tree_version": 1, "features": features}
        )
    )
    assert evaluation.body is not None
    names = evaluation.face_names()
    assert names is not None
    return evaluation.body, names


def _walls(
    body: BodyShape, names: list[str | None] | None = None
) -> list[CylindricalFaceSignature]:
    overlay = selection_overlay(body, 0.1, None, names)
    return [f.cylinder for f in overlay.faces if f.cylinder is not None]


def pick(
    features: list[dict[str, Any]], radius: float, z: float | None = None
) -> CylindricalFaceSignature:
    """The one cylindrical face of that radius, starting at *z* when given."""
    found = [
        w
        for w in _walls(*_built(features))
        if w.radius_mm == pytest.approx(radius)
        and (z is None or (w.axis_start is not None and w.axis_start.z == z))
    ]
    assert len(found) == 1
    assert found[0].topo_name is not None
    return found[0]


def rim(features: list[dict[str, Any]], z: float) -> EdgeSignature:
    body, names = _built(features)
    (found,) = (
        e.signature
        for e in selection_overlay(body, 0.1, None, names).edges
        if e.signature.curve == "circle" and e.signature.midpoint.z == pytest.approx(z)
    )
    return found


def origin(
    signature: CylindricalFaceSignature, at: At, n: int = 1, *, flip: bool = False
) -> JointOrigin:
    return JointOrigin(
        instance_id=iid(n), kind="cylinder_axis", signature=signature, at=at, flip=flip
    )


def frame(
    body: BodyShape,
    signature: CylindricalFaceSignature,
    at: At,
    names: Sequence[str | None] | None = None,
) -> tuple[list[float], list[float]]:
    got = resolve_joint_origin(body, origin(signature, at), face_names=names)
    return [*got.origin.model_dump().values()], [*got.z.model_dump().values()]


def _approx(*values: float, tol: float = TOL) -> Any:
    return pytest.approx([float(v) for v in values], abs=tol)


# --- where an origin sits, and which way it points ------------------------------


def test_both_ends_and_the_middle_of_a_shaft_and_a_through_bore() -> None:
    bored = Solid.make_box(40, 40, 20) - Solid.make_cylinder(
        5, 20, Plane(origin=(12, 15, 0))
    )
    for body, x, y in ((Solid.make_cylinder(4, 20), 0, 0), (bored, 12, 15)):
        (wall,) = _walls(body)
        assert wall.concave is (x == 12)
        assert frame(body, wall, "start") == (_approx(x, y, 0), _approx(0, 0, -1))
        assert frame(body, wall, "mid") == (_approx(x, y, 10), _approx(0, 0, 1))
        assert frame(body, wall, "end") == (_approx(x, y, 20), _approx(0, 0, 1))


def test_an_end_points_as_its_rim_does() -> None:
    """A blind hole's floor looks back up the hole, as picking its rim gives, so
    a shaft's end seats on it (A2's journal in the jaw's blind hole)."""
    body = Solid.make_box(40, 40, 20) - Solid.make_cylinder(
        5, 12, Plane(origin=(20, 20, 8))
    )
    (wall,) = _walls(body)
    assert frame(body, wall, "start") == (_approx(20, 20, 8), _approx(0, 0, 1))
    assert frame(body, wall, "end") == (_approx(20, 20, 20), _approx(0, 0, 1))
    for edge in selection_overlay(body, 0.1).edges:
        if edge.signature.curve != "circle":
            continue
        at = "start" if edge.signature.midpoint.z == pytest.approx(8) else "end"
        by_rim = resolve_joint_origin(
            body,
            JointOrigin(
                instance_id=iid(1), kind="circle_centre", signature=edge.signature
            ),
        )
        by_wall = resolve_joint_origin(body, origin(wall, at))
        assert by_wall.model_dump() == by_rim.model_dump()


def test_ends_on_a_cone_take_the_side_it_faces() -> None:
    """A drilled hole's point looks back up the hole; a countersink looks out."""
    box = Solid.make_box(40, 40, 30)
    at = (20.0, 20.0, 8.0)
    drilled = (
        box
        - Solid.make_cylinder(5, 22, Plane(origin=at))
        - Solid.make_cone(0, 5, 3, Plane(origin=(20, 20, 5)))
    )
    (wall,) = _walls(drilled)
    assert frame(drilled, wall, "start") == (_approx(*at), _approx(0, 0, 1))
    sunk = (
        box
        - Solid.make_cylinder(5, 30, Plane(origin=(20, 20, 0)))
        - Solid.make_cone(5, 9, 4, Plane(origin=(20, 20, 26)))
    )
    (wall,) = _walls(sunk)
    assert frame(sunk, wall, "end") == (_approx(20, 20, 26), _approx(0, 0, 1))


def test_a_cross_hole_is_centred_on_the_shaft() -> None:
    """A2's handle: the cross hole meets the round head in a curved rim, and its
    middle is still the head's axis (the UV box alone is 3.5 microns off)."""
    body = Solid.make_cylinder(10, 15) - Solid.make_cylinder(
        4.1, 40, Plane(origin=(-20, 0, 7.5), z_dir=(1, 0, 0))
    )
    wall = next(w for w in _walls(body) if w.concave)
    at, z = frame(body, wall, "mid")
    assert at == _approx(0, 0, 7.5, tol=CURVE_TOL)
    assert z == _approx(1, 0, 0)
    assert frame(body, wall, "end")[0] == _approx(10, 0, 7.5, tol=CURVE_TOL)


def test_a_mirrored_body_keeps_bore_and_shaft_apart() -> None:
    bored = Solid.make_cylinder(10, 20) - Solid.make_cylinder(5, 20)
    sides = {w.radius_mm: w.concave for w in _walls(bored.mirror(Plane.YZ))}
    assert sides == {10.0: False, 5.0: True}


# --- edits ---------------------------------------------------------------------


def _strip(signature: CylindricalFaceSignature) -> CylindricalFaceSignature:
    """The pick as an imported part gives it: no history name."""
    return signature.model_copy(update={"topo_name": None})


@pytest.mark.parametrize(
    ("thread", "length"), [(12.0, 120.0), (14.0, 120.0), (12.0, 95.0), (14.0, 130.0)]
)
def test_the_thread_survives_a_diameter_and_a_length_edit(
    thread: float, length: float
) -> None:
    picked = pick(screw(), 6.0)
    body, names = _built(screw(thread, length))
    assert frame(body, picked, "start", names)[0] == _approx(0, 0, 10)
    assert frame(body, picked, "end", names)[0] == _approx(0, 0, 10 + length)


def test_an_unnamed_face_never_moves_its_point() -> None:
    """Without a name the axis plus the extent (a diameter edit) still
    identifies the face. A longer shaft looks like a neighbouring piece, so the
    joint holds only at the end that stayed; with both changed nothing holds."""
    picked = _strip(pick(screw(), 6.0))
    wider, _ = _built(screw(14.0, 120.0))
    assert frame(wider, picked, "end")[0] == _approx(0, 0, 130)
    shorter, _ = _built(screw(12.0, 95.0))
    assert frame(shorter, picked, "start")[0] == _approx(0, 0, 10)
    moved: list[tuple[At, str]] = [("end", "end"), ("mid", "middle")]
    for at, where in moved:
        with pytest.raises(AssemblyDefinitionError, match=f"the {where} it was picked"):
            frame(shorter, picked, at)
    body, _ = _built(screw(14.0, 130.0))
    with pytest.raises(AssemblyDefinitionError, match="no longer exists") as caught:
        frame(body, picked, "end")
    assert isinstance(caught.value.__cause__, SubshapeUnresolvedError)


def test_a_moved_hole_is_followed() -> None:
    picked = pick(block(), 5.1)
    body, names = _built(block(14.0, hole_x=41.0))
    assert frame(body, picked, "end", names) == (
        _approx(41, 12.5, 15),
        _approx(0, 0, 1),
    )


def test_an_edit_that_turns_the_axis_keeps_its_ends() -> None:
    """Start and end follow the STORED sense, not whichever end is now lower in
    (x, y, z)."""
    leaning = Plane(origin=(0, 0, 0), z_dir=(0.1, 0, 1))
    back = Plane(origin=(0, 0, 0), z_dir=(-0.1, 0, 1))
    signature = cylinder_face_signature(_side(Solid.make_cylinder(4, 20, leaning)))
    assert signature is not None
    signature = signature.model_copy(update={"topo_name": "f:side"})
    body = Solid.make_cylinder(4, 20, back)
    names = ["f:side" if f == _side(body) else None for f in body.faces()]
    at, _z = frame(body, signature, "start", names)
    assert at == _approx(0, 0, 0)


def _side(body: Solid) -> Any:
    return next(f for f in body.faces() if cylinder_face_signature(f) is not None)


# --- gone, partial and split ---------------------------------------------------


def _stepped(*steps: tuple[float, float]) -> Solid:
    """A shaft of (radius, length) steps up Z."""
    z, body = 0.0, None
    for radius, length in steps:
        step = Solid.make_cylinder(radius, length, Plane(origin=(0, 0, z)))
        body = step if body is None else body + step
        z += length
    assert isinstance(body, Solid)
    return body


def test_a_deleted_step_never_falls_to_its_coaxial_neighbours() -> None:
    shaft = _stepped((5, 10), (8, 30), (5, 10))
    first = next(w for w in _walls(shaft) if w.axis_start and w.axis_start.z == 0)
    with pytest.raises(AssemblyDefinitionError, match="no longer exists"):
        frame(Solid.make_cylinder(8, 40), first, "start")
    # The far journal has the same radius and axis, and is still not it.
    without = _stepped((8, 40), (5, 10))
    with pytest.raises(AssemblyDefinitionError, match="no longer exists"):
        frame(without, first, "start")


def test_a_face_the_body_names_differently_is_refused() -> None:
    """Another feature's hole standing exactly where the picked one was."""
    picked = pick(block(), 5.1)
    body, names = _built(block())
    renamed = [
        None if n is None else n.replace(_HOLE, "00000000-0000-0000-0000-0000000000c9")
        for n in names
    ]
    with pytest.raises(AssemblyDefinitionError, match="no longer exists"):
        frame(body, picked, "start", renamed)


def test_a_bore_and_a_shaft_on_one_axis_are_told_apart() -> None:
    """A tube's outside grows; its bore has the same axis and the same extent."""
    tube = Solid.make_cylinder(10, 20) - Solid.make_cylinder(5, 20)
    grown = Solid.make_cylinder(12, 20) - Solid.make_cylinder(6, 20)
    outside = next(w for w in _walls(tube) if not w.concave)
    assert frame(grown, outside, "end") == (_approx(0, 0, 20), _approx(0, 0, 1))


def test_a_half_round_gives_its_own_axis() -> None:
    """A slot's end: 180 degrees of wall, axis at the end's centre."""
    slot = Solid.make_cylinder(5, 10, Plane(origin=(10, 20, 0))) + Solid.make_box(
        20, 10, 10, Plane(origin=(10, 15, 0))
    )
    body = Solid.make_box(60, 40, 10) - slot
    (wall,) = _walls(body)
    assert frame(body, wall, "end") == (_approx(10, 20, 10), _approx(0, 0, 1))


def _plate_with_bore() -> Solid:
    body = Solid.make_box(40, 40, 20) - Solid.make_cylinder(
        5, 20, Plane(origin=(20, 20, 0))
    )
    assert isinstance(body, Solid)
    return body


def test_a_bore_in_two_halves_is_one_axis() -> None:
    """A keyway through both sides leaves two walls that agree on every point."""
    whole = _plate_with_bore()
    halves = whole - Solid.make_box(20, 2, 20, Plane(origin=(10, 19, 0)))
    assert len(_walls(halves)) == 2
    for wall in (*_walls(whole), *_walls(halves)):
        assert frame(halves, wall, "end") == (_approx(20, 20, 20), _approx(0, 0, 1))


def test_a_bore_a_slot_crosses() -> None:
    """The slot leaves two bores on one axis. Each is pickable by itself. A pick
    made before the slot keeps an outer end, which is still there; its middle is
    not, so a joint refuses that. The axis is certain, so Concentric keeps it."""
    whole = _plate_with_bore()
    crossed = whole - Solid.make_box(40, 40, 6, Plane(origin=(0, 0, 7)))
    lower, upper = sorted(_walls(crossed), key=lambda w: w.centroid.z)
    assert frame(crossed, lower, "end") == (_approx(20, 20, 7), _approx(0, 0, 1))
    assert frame(crossed, upper, "start") == (_approx(20, 20, 13), _approx(0, 0, -1))

    (before,) = _walls(whole)
    assert frame(crossed, before, "start")[0] == _approx(20, 20, 0)
    assert frame(crossed, before, "end")[0] == _approx(20, 20, 20)
    with pytest.raises(AssemblyDefinitionError, match="middle it was picked at"):
        frame(crossed, before, "mid")
    axis = resolve_mate_geometry(
        crossed, MateAxisRef(instance_id=iid(1), signature=before)
    ).model_dump()
    assert [axis["point"]["x"], axis["point"]["y"]] == _approx(20, 20)
    assert [*axis["direction"].values()] == _approx(0, 0, 1)


def test_a_piece_that_is_gone_never_falls_to_its_sibling() -> None:
    crossed = _plate_with_bore() - Solid.make_box(40, 40, 6, Plane(origin=(0, 0, 7)))
    _lower, upper = sorted(_walls(crossed), key=lambda w: w.centroid.z)
    names = [f"f:side/{i:032x}" for i in range(len(crossed.faces()))]
    index = next(
        i
        for i, f in enumerate(crossed.faces())
        if (s := cylinder_face_signature(f)) is not None
        and s.centroid == upper.centroid
    )
    upper = upper.model_copy(update={"topo_name": names[index]})
    body = Solid.make_box(40, 40, 7) - Solid.make_cylinder(
        5, 7, Plane(origin=(20, 20, 0))
    )
    with pytest.raises(AssemblyDefinitionError, match="no longer exists"):
        frame(body, upper, "start", [f"f:side/{99:032x}"] * len(body.faces()))


def _slotted(low: float | None, high: float = 0.0) -> list[dict[str, Any]]:
    """A 60 x 30 x 20 block bored Ø10 at (15, 15), a slot across it *low* to
    *high* up Z (``None``: no slot)."""
    ids = [f"00000000-0000-0000-0000-0000000d{n:04d}" for n in range(6)]

    def sketch(n: int, entities: list[dict[str, Any]], plane: str) -> dict[str, Any]:
        return {**_sketch(entities, plane), "id": ids[n]}

    def cut(n: int, depth: float, direction: str) -> dict[str, Any]:
        params = {
            "profile": {"kind": "feature", "feature_id": ids[n - 1]},
            "distance_mm": depth,
            "operation": "cut",
            "direction": direction,
            "merge": True,
        }
        return _feature(ids[n], "extrude", params)

    circle = {"id": "c1", "kind": "circle", "center": {"x": 15.0, "y": 15.0}}
    features = [
        *_prism(_loop([(0, 0), (60, 0), (60, 30), (0, 30)]), 20.0),
        sketch(0, [{**circle, "radius": 5.0}], "XY"),
        cut(1, 20.0, "normal"),
    ]
    if low is None:
        return features
    outline = _loop([(8, low), (22, low), (22, high), (8, high)])
    return [*features, sketch(2, outline, "XZ"), cut(3, 60.0, "reverse")]


def _axis_at(
    body: BodyShape, wall: CylindricalFaceSignature, names: list[str | None]
) -> list[float]:
    got = resolve_mate_geometry(
        body, MateAxisRef(instance_id=iid(1), signature=wall), face_names=names
    ).model_dump()
    assert [abs(c) for c in got["direction"].values()] == _approx(0, 0, 1)
    return [got["point"]["x"], got["point"]["y"]]


@pytest.mark.parametrize("named", [True, False])
@pytest.mark.parametrize(
    ("slot", "kept"),
    [
        # The upper piece (z 13 to 20) is gone; the lower one is now 0 to 15.
        ((15.0, 20.0), {("lower", "start")}),
        # No slot: the bore is whole, and only its outer ends were ever there.
        ((None, 0.0), {("lower", "start"), ("upper", "end")}),
    ],
)
def test_a_piece_holds_only_the_end_that_is_still_there(
    named: bool, slot: tuple[float | None, float], kept: set[tuple[str, At]]
) -> None:
    lower, upper = sorted(_walls(*_built(_slotted(7, 13))), key=lambda w: w.centroid.z)
    assert "/" in (upper.topo_name or "")
    body, names = _built(_slotted(*slot))
    for piece, wall in (("lower", lower), ("upper", upper)):
        picked = wall if named else _strip(wall)
        ends: list[At] = ["start", "mid", "end"]
        for at in ends:
            if (piece, at) in kept:
                z = 0.0 if at == "start" else 20.0
                assert frame(body, picked, at, names)[0] == _approx(15, 15, z)
            else:
                with pytest.raises(AssemblyDefinitionError, match="no longer there"):
                    frame(body, picked, at, names)
        assert _axis_at(body, picked, names) == _approx(15, 15)


def test_a_moved_slot_moves_the_pieces_it_cuts() -> None:
    lower, upper = sorted(_walls(*_built(_slotted(7, 13))), key=lambda w: w.centroid.z)
    body, names = _built(_slotted(4, 9))
    assert frame(body, lower, "end", names)[0] == _approx(15, 15, 4)
    assert frame(body, upper, "start", names)[0] == _approx(15, 15, 9)


def test_an_unnamed_piece_still_splits_the_face() -> None:
    """A slot leaves a whole pick its outer ends and no middle; and a piece the
    body cannot name counts, or the named one would answer for the whole bore."""
    (whole,) = _walls(*_built(_slotted(None)))
    body, names = _built(_slotted(7, 13))
    upper = max(
        (i for i, n in enumerate(names) if n is not None and "side:c1/" in n),
        key=lambda i: body.faces()[i].center().Z,
    )
    for held in (names, [None if i == upper else n for i, n in enumerate(names)]):
        assert frame(body, whole, "start", held)[0] == _approx(15, 15, 0)
        assert frame(body, whole, "end", held)[0] == _approx(15, 15, 20)
        with pytest.raises(AssemblyDefinitionError, match="split into 2") as caught:
            frame(body, whole, "mid", held)
        assert isinstance(caught.value.__cause__, SubshapeAmbiguousError)


def test_a_pattern_copy_never_takes_its_seeds_place() -> None:
    """Moving the hole one spacing puts an unnamed copy where it stood; the pick
    follows the hole."""
    golden = "goldens/pattern-cut-hole-feature-3x-60x60x10/model.json"

    def plate(x: float) -> list[dict[str, Any]]:
        features = json.loads((_GOLDENS.parent / golden).read_text("utf-8"))["features"]
        features[2]["feature"]["params"]["position"]["x"] = x
        features[3]["feature"]["params"]["pattern"]["count"] = 2
        return features

    (seed,) = (w for w in _walls(*_built(plate(0.0))) if w.topo_name is not None)
    body, names = _built(plate(20.0))
    assert any(w.centroid.x == pytest.approx(0, abs=TOL) for w in _walls(body, names))
    assert frame(body, seed, "end", names)[0] == _approx(20, 0, 10)
    assert _axis_at(body, seed, names) == _approx(20, 0)


# --- slanted ends ---------------------------------------------------------------


@pytest.mark.parametrize("bore", [False, True])
def test_a_mitred_end_is_exact_wherever_the_seam_is(bore: bool) -> None:
    """A plane tilted t about the axis point (0, 0, 50) cuts a radius-20 cylinder
    between 50 - 20 tan t and 50 + 20 tan t. The peak of the rim is swept across
    the seam and its opposite, where a sampled search once stopped short."""
    for tilt in (15.0, 45.0):
        for turn in (-7.5, -4.0, -0.5, 0.0, 0.5, 4.0, 7.5, 97.0, 173.0, 180.0, 187.0):
            t, a = math.radians(tilt), math.radians(turn)
            normal = (math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t))
            half = Plane(origin=(0, 0, 50), z_dir=normal)
            cutter = Solid.extrude(Face(Wire.make_circle(300, half)), half.z_dir * 200)
            body = Solid.make_cylinder(20, 100)
            if bore:
                block = Solid.make_box(100, 100, 100, Plane(origin=(-50, -50, 0)))
                body = block - body
            (wall,) = _walls(body - cutter)
            assert wall.axis_end is not None
            peak = 50 + 20 * math.tan(t)
            assert wall.axis_end.z == pytest.approx(peak, abs=TOL), (tilt, turn)


def test_a_peak_across_the_seam_of_a_sampled_curve() -> None:
    """The search other curves use: the peak one side of a closed curve's seam."""
    for shift in (-0.03, -0.01, 0.0, 0.01, 0.03):

        def height(t: float, shift: float = shift) -> float:
            return math.cos(math.tau * (t - shift))

        values = [height(i / 24) for i in range(25)]
        assert _raised(height, values, -2.0, True) == pytest.approx(1.0, abs=TOL)


# --- assemblies ----------------------------------------------------------------


def _instance(
    n: int,
    key: str,
    features: list[dict[str, Any]],
    position: tuple[float, float, float] = (0.0, 0.0, 0.0),
    *,
    grounded: bool = False,
) -> dict[str, Any]:
    return {
        "instance_id": str(iid(n)),
        "part_key": key,
        "features": features,
        "placement": {
            "position": dict(zip("xyz", position, strict=True)),
            "orientation": dict(zip("xyzw", _IDENTITY, strict=True)),
        },
        "grounded": grounded,
    }


def _mate(mate: JointMate | ConcentricMate) -> dict[str, Any]:
    return {
        "mate_id": str(iid(_JOINT)),
        "order_index": 0,
        "mate": mate.model_dump(mode="json"),
    }


def vice(thread: float, length: float, **extra: Any) -> dict[str, Any]:
    """The block and the lead screw, jointed by the faces picked at M12 x 120:
    the hole's top end to the thread's head end, a revolute at 0 degrees."""
    joint = JointMate(
        motion="revolute",
        a=origin(pick(block(), 5.1), "end", _BLOCK),
        b=origin(pick(screw(), 6.0), "end", _SCREW),
        value=JointValue(rot_deg=0.0),
    )
    size = f"m{thread:g}x{length:g}"
    return {
        "assembly_id": str(iid(0x42)),
        "version": 1,
        "instances": [
            {
                **_instance(_BLOCK, f"block@{size}", block(thread), grounded=True),
                "name": "End block <1>",
            },
            {
                **_instance(_SCREW, f"screw@{size}", screw(thread, length), (90, 0, 0)),
                "name": "Lead screw <1>",
            },
        ],
        "mates": [_mate(joint)],
        "linear_deflection": 0.1,
        **extra,
    }


def _solve(model: dict[str, Any]) -> EvaluateAssemblyResult:
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    assert result.mate_errors == []
    return result


def _dof(result: EvaluateAssemblyResult) -> int:
    assert result.diagnosis is not None
    return result.diagnosis.remaining_dof


def _pose(result: EvaluateAssemblyResult, instance_id: uuid.UUID) -> Pose:
    (row,) = (i for i in result.instances if i.instance_id == instance_id)
    return Pose.from_placement(row.placement)


def _assert_at(pose: Pose, *position: float) -> None:
    assert [*pose.t] == _approx(*position)
    assert np.allclose(pose.matrix(), np.eye(3), rtol=0.0, atol=TOL)


def _comparable(node: Any) -> Any:
    """`node` with each cylinder's axis point moved to the foot nearest the
    part's origin, and floats rounded. Where along the axis OCCT puts that point
    follows the tool that cut the hole, and says nothing about the pick."""
    if isinstance(node, list):
        return [_comparable(item) for item in node]
    if isinstance(node, float):
        return round(node, 9) + 0.0
    if not isinstance(node, dict):
        return node
    row = dict(node)
    if row.get("surface") == "cylinder" and row.get("axis_origin"):
        at, along = row["axis_origin"], row["axis_dir"]
        shift = sum(at[k] * along[k] for k in "xyz")
        row["axis_origin"] = {k: at[k] - shift * along[k] for k in "xyz"}
    return {key: _comparable(value) for key, value in row.items()}


def test_the_golden_stores_the_m12_pick_at_m14() -> None:
    """The golden keeps the pick as it was saved when a hole's tool still
    started far above its face: saved parts hold such picks, and they must go on
    resolving (the golden run proves that)."""
    stored = EvaluateAssemblyRequest.model_validate_json(_GOLDEN.read_text("utf-8"))
    built = EvaluateAssemblyRequest.model_validate(vice(14.0, 130.0))
    assert _comparable(stored.model_dump()) == _comparable(built.model_dump())


@pytest.mark.parametrize(("thread", "length"), [(12.0, 120.0), (14.0, 130.0)])
def test_the_lead_screw_seats_on_the_block(thread: float, length: float) -> None:
    result = _solve(vice(thread, length))
    _assert_at(_pose(result, iid(_SCREW)), 30.0, 12.5, 15.0 - 10.0 - length)
    assert _dof(result) == 1


def _concentric(
    a: CylindricalFaceSignature | EdgeSignature,
    b: CylindricalFaceSignature | EdgeSignature,
) -> dict[str, Any]:
    return _mate(
        ConcentricMate(
            a=MateAxisRef(instance_id=iid(_BLOCK), signature=a),
            b=MateAxisRef(instance_id=iid(_SCREW), signature=b),
        )
    )


@pytest.mark.parametrize("sides", ["face-face", "face-edge", "edge-face"])
def test_concentric_mixes_faces_and_rims(sides: str) -> None:
    a_kind, b_kind = sides.split("-")
    a = pick(block(), 5.1) if a_kind == "face" else rim(block(), 15.0)
    b = pick(screw(), 6.0) if b_kind == "face" else rim(screw(), 0.0)
    result = _solve({**vice(14.0, 130.0), "mates": [_concentric(a, b)]})
    pose = _pose(result, iid(_SCREW))
    for z in (0.0, 145.0):
        got = pose.apply_point(np.array([0.0, 0.0, z]))
        # Iterative, and read 145 mm along the axis: the tilt the solver stops
        # at (SATISFIED_TOL, 1e-7) is worth up to 1.5e-5 mm there.
        assert [*got[:2]] == pytest.approx([30.0, 12.5], abs=1.5e-5)
    assert _dof(result) == 2


def test_a_deleted_hole_is_a_typed_error_for_a_joint_and_a_mate() -> None:
    model = vice(12.0, 120.0)
    model["instances"][0]["features"] = block()[:2]
    model["instances"][0]["part_key"] = "end-block@no-hole"
    mate = _concentric(pick(block(), 5.1), pick(screw(), 6.0))
    for mates in (model["mates"], [mate]):
        result = evaluate_assembly(
            EvaluateAssemblyRequest.model_validate({**model, "mates": mates})
        )
        (error,) = result.mate_errors
        assert error.error.code == "subshape_unresolved"
        assert "The bore (Ø10.2)" in error.error.message


def test_a_hole_inside_a_sub_assembly() -> None:
    """The block is a part of a rigid sub-assembly lifted by (5, 0, 40)."""
    model = vice(14.0, 130.0)
    hole_side = model["instances"][0]
    frame_id = iid(50)
    lifted = _instance(50, "frame@1", [], (5.0, 0.0, 40.0), grounded=True)
    lifted["sub_assembly"] = {
        "assembly_id": str(iid(51)),
        "version": 1,
        "instances": [hole_side],
    }
    model["instances"][0] = lifted
    model["mates"][0]["mate"]["a"]["instance_id"] = str(
        nested_occurrence_id(frame_id, iid(_BLOCK))
    )
    _assert_at(_pose(_solve(model), iid(_SCREW)), 35.0, 12.5, 40.0 - 125.0)


def test_pattern_copies_and_mirror_twins_follow_a_part_placed_by_its_face() -> None:
    seed = [str(iid(_SCREW))]
    model = vice(
        14.0,
        130.0,
        patterns=[
            {
                "pattern_id": str(iid(60)),
                "order_index": 0,
                "pattern": {
                    "type": "linear",
                    "seed_instance_ids": seed,
                    "direction": {"kind": "origin_axis", "axis": "y"},
                    "count": 2,
                    "spacing_mm": 50.0,
                },
            }
        ],
        mirrors=[
            {
                "mirror_id": str(iid(61)),
                "order_index": 0,
                "mirror": {
                    "seed_instance_ids": seed,
                    "plane": {"kind": "origin_plane", "plane": "yz"},
                },
            }
        ],
    )
    result = _solve(model)
    (mesh,) = (
        r.part_mesh_glb_id for r in result.instances if r.instance_id == iid(_SCREW)
    )
    rows = [r for r in result.instances if r.part_mesh_glb_id == mesh]
    where: list[Callable[[Pose], np.ndarray]] = [
        lambda pose: pose.apply_point(np.array([0.0, 0.0, 0.0])),
        lambda pose: pose.apply_point(np.array([0.0, 0.0, 155.0])),
    ]
    for at, z in zip(where, (-125.0, 30.0), strict=True):
        points = sorted([*at(Pose.from_placement(r.placement))] for r in rows)
        assert points[0] == _approx(-30, 12.5, z)
        assert points[1] == _approx(30, 12.5, z)
        assert points[2] == _approx(30, 62.5, z)


@pytest.mark.parametrize("rail_y", [45.0, 47.0])
def test_a_hole_made_in_context_is_followed_where_it_lands(rail_y: float) -> None:
    """A pin in the plate's projected hole. The rail moves, its link moves the
    hole on the second solve, and the pin goes with it."""
    golden = _GOLDENS / "assembly-in-context-rail-plate/model.json"
    model = EvaluateAssemblyRequest.model_validate_json(
        golden.read_text("utf-8")
    ).model_dump(mode="json")
    plate = model["instances"][2]
    walls = _walls(*_built(plate["features"]))
    hole = max(walls, key=lambda w: w.centroid.y)
    model["instances"][0]["placement"]["position"]["y"] = rail_y
    model["instances"].append(_instance(_SCREW, "pin@1", pin()))
    joint = JointMate(
        motion="rigid",
        a=origin(hole, "end").model_copy(
            update={"instance_id": uuid.UUID(plate["instance_id"])}
        ),
        b=origin(pick(pin(), 1.5), "end", _SCREW, flip=True),
    )
    model["mates"] = [_mate(joint)]
    result = _solve(model)
    assert [*_pose(result, iid(_SCREW)).t[:2]] == _approx(212.5, rail_y)


def test_a_joint_by_faces_is_deterministic() -> None:
    first = _solve(vice(14.0, 130.0)).model_dump_json()
    assert _solve(vice(14.0, 130.0)).model_dump_json() == first


_AXIS_POINT = {"x": 30.0, "y": 12.5, "z": 0.0}


@pytest.mark.parametrize(
    "damage",
    [
        {"axis_start": _AXIS_POINT, "axis_end": _AXIS_POINT},
        {"axis_end": None},
        {"concave": None},
        {"axis_end": {"x": 30.0, "y": 12.5, "z": math.inf}},
        {"axis_start": {"x": math.nan, "y": 12.5, "z": 0.0}},
        {"axis_end": {"x": 30.0, "y": 12.5, "z": 1e300}},
    ],
)
@pytest.mark.parametrize("kind", ["joint", "concentric"])
def test_a_damaged_stored_axis_costs_only_its_own_mate(
    kind: str, damage: dict[str, Any]
) -> None:
    model = vice(12.0, 120.0)
    if kind == "concentric":
        model["mates"] = [_concentric(pick(block(), 5.1), pick(screw(), 6.0))]
    model["mates"][0]["mate"]["a"]["signature"].update(damage)
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    (error,) = result.mate_errors
    assert error.error.code == "subshape_unresolved"
    assert "damaged" in error.error.message
    assert len(result.instances) == 2
    assert all(row.error is None for row in result.instances)
