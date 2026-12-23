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

from __future__ import annotations

import uuid
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any, Literal

import numpy as np
import pytest
from build123d import Plane, Solid
from geometry.assembly import AssemblyDefinitionError, evaluate_assembly
from geometry.assembly.joint_origins import resolve_joint_origin
from geometry.assembly.resolve import resolve_mate_geometry
from geometry.assembly.transform import Pose
from geometry.features import evaluate_tree
from geometry.kernel.cylinder_axis import cylinder_face_signature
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


def test_an_unnamed_face_survives_either_edit_but_not_both() -> None:
    """Without a name the axis plus the extent, or plus the radius, still
    identifies the face; with both changed nothing does, and it says so."""
    picked = _strip(pick(screw(), 6.0))
    for thread, length in ((14.0, 120.0), (12.0, 95.0)):
        body, _ = _built(screw(thread, length))
        assert frame(body, picked, "end")[0] == _approx(0, 0, 10 + length)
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
    made before the slot has no single end any more, so a joint refuses it; the
    axis is still certain, so Concentric keeps it."""
    whole = _plate_with_bore()
    crossed = whole - Solid.make_box(40, 40, 6, Plane(origin=(0, 0, 7)))
    lower, upper = sorted(_walls(crossed), key=lambda w: w.centroid.z)
    assert frame(crossed, lower, "end") == (_approx(20, 20, 7), _approx(0, 0, 1))
    assert frame(crossed, upper, "start") == (_approx(20, 20, 13), _approx(0, 0, -1))

    (before,) = _walls(whole)
    with pytest.raises(AssemblyDefinitionError, match="split into 2 pieces") as caught:
        frame(crossed, before, "end")
    assert isinstance(caught.value.__cause__, SubshapeAmbiguousError)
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


def test_the_golden_stores_the_m12_pick_at_m14() -> None:
    stored = EvaluateAssemblyRequest.model_validate_json(_GOLDEN.read_text("utf-8"))
    assert stored == EvaluateAssemblyRequest.model_validate(vice(14.0, 130.0))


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
