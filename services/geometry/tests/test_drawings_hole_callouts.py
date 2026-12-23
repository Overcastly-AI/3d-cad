"""Hole callout facts off the solid (DRAWINGS-DRAFTER review fixes).

Hand-built bodies, each with one obvious answer:

* a Ø6 hole 10 deep with a 118° drill point is BLIND, depth 10 (the cylinder,
  as SolidWorks and Fusion call it out), never THRU: the old probe sat in the
  cone's empty tip and printed "Ø6 THRU";
* the same hole with a flat bottom is blind, depth 10;
* two Ø6 holes 5 deep drilled toward each other from the two faces of a 20 mm
  block are TWO blind holes, 2X Ø6 x 5 DEEP (they were merged into one THRU);
* a real through hole is THRU.

Re-review (the reader is now positive-only: THRU and DEEP are each proven, or
the hole is refused, never guessed):

* a blind hole with a filleted bottom is blind, depth 10 to the floor (it read
  "Ø6 THRU": its floor touched only the fillet ring, never the walls);
* a through hole crossed by a larger or smaller cross bore is ONE hole, THRU
  (the cross bore split its wall and it read "2X Ø6 THRU");
* blind holes 5 deep from the top and 3 deep from the bottom on one axis read
  5 and 3 by which rim is picked (both read "Ø6 x 3 DEEP");
* a ball end, or a hole ending in a cross bore, is refused;
* a Hole feature reads its own depth (a counterbored blind hole, measured from
  the placement face) while the geometry agrees, and is refused once a later
  feature closed it.
"""

from __future__ import annotations

import math
import uuid
from typing import Any

import pytest
from build123d import Axis, Box, Cone, Cylinder, Edge, GeomType, Pos, Rot, Solid, Sphere
from geometry.drawings.dimensioning import format_hole_callout
from geometry.drawings.measure_holes import (
    HoleNotReadableError,
    hole_features,
    measure_hole,
)
from geometry.features import evaluate_tree
from geometry.kernel.faces import face_signature_dto
from loft_wire.features import EvaluateTreeRequest

_R = 3.0
_DEPTH = 10.0
_H = 20.0  # block height; the top face is z = 10, the bottom z = -10


def _block() -> Solid:
    return Box(40, 40, _H).solid()


def _rim(body: Solid, z: float) -> Edge:
    """The Ø6 hole's circular edge at height ``z``."""
    return next(
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE
        and abs(e.radius - _R) < 1e-6
        and abs(e.arc_center.Z - z) < 1e-6
    )


def _blind(point: bool) -> Solid:
    top = _H / 2
    bore = Pos(0, 0, top - _DEPTH / 2) * Cylinder(_R, _DEPTH)
    body = _block() - bore
    if point:
        tip = _R / math.tan(math.radians(59.0))
        cone = Pos(0, 0, top - _DEPTH - tip / 2) * Cone(0.0, _R, tip)
        body = body - cone
    return body.solid()


def test_a_drill_point_blind_hole_is_blind_not_thru() -> None:
    body = _blind(point=True)
    hole = measure_hole(body, _rim(body, _H / 2))
    assert (hole.thru, hole.depth_mm, hole.count) == (False, pytest.approx(10.0), 1)
    assert format_hole_callout(hole) == "Ø6 x 10 DEEP"


def test_a_flat_bottom_blind_hole_reads_its_depth() -> None:
    body = _blind(point=False)
    hole = measure_hole(body, _rim(body, _H / 2))
    assert format_hole_callout(hole) == "Ø6 x 10 DEEP"


def test_coaxial_blind_holes_from_opposite_faces_are_two_holes() -> None:
    depth = 5.0
    top = Pos(0, 0, _H / 2 - depth / 2) * Cylinder(_R, depth)
    bottom = Pos(0, 0, -_H / 2 + depth / 2) * Cylinder(_R, depth)
    body = (_block() - top - bottom).solid()
    hole = measure_hole(body, _rim(body, _H / 2))
    assert (hole.thru, hole.count) == (False, 2)
    assert format_hole_callout(hole) == "2X Ø6 x 5 DEEP"


def test_a_through_hole_is_thru() -> None:
    body = (_block() - Cylinder(_R, _H * 2)).solid()
    hole = measure_hole(body, _rim(body, _H / 2))
    assert (hole.thru, hole.depth_mm, hole.count) == (True, None, 1)
    assert format_hole_callout(hole) == "Ø6 THRU"


def test_a_through_hole_along_x_is_thru_whatever_the_axis() -> None:
    body = (_block() - Cylinder(_R, 80).rotate(Axis.Y, 90)).solid()
    rim = next(
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE and abs(e.arc_center.X - 20) < 1e-6
    )
    assert format_hole_callout(measure_hole(body, rim)) == "Ø6 THRU"


def _callout(body: Solid, z: float, r: float = _R) -> str:
    rim = next(
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE
        and abs(e.radius - r) < 1e-6
        and abs(e.arc_center.Z - z) < 1e-6
    )
    return format_hole_callout(measure_hole(body, rim))


def test_a_filleted_bottom_blind_hole_is_blind_to_its_floor() -> None:
    """Ø6 x 10 with a 1 mm corner fillet: the floor (a disc on the axis at z = 0)
    meets only the fillet, so the old wall-neighbour rule never found it."""
    body = _blind(point=False)
    floor = [
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE and abs(e.arc_center.Z) < 1e-6
    ]
    assert _callout(body.fillet(1.0, floor).solid(), _H / 2) == "Ø6 x 10 DEEP"


@pytest.mark.parametrize(("r", "cross"), [(3.0, 4.0), (2.0, 3.0)])
def test_a_cross_drilled_through_hole_is_one_hole(r: float, cross: float) -> None:
    """Ø6 through a Ø8 cross bore, and Ø4 through a Ø6: the cross bore splits the
    wall in two, but the axis between the pieces is empty, so it is one hole."""
    body = (
        _block() - Cylinder(r, _H * 2) - Rot(0, 90, 0) * Cylinder(cross, 80)
    ).solid()
    assert _callout(body, _H / 2, r) == f"Ø{2 * r:g} THRU"


def test_opposite_blind_holes_read_by_the_picked_rim() -> None:
    """5 deep from the top (z 5..10) and 3 deep from the bottom (z -10..-7)."""
    top = Pos(0, 0, _H / 2 - 2.5) * Cylinder(_R, 5.0)
    bottom = Pos(0, 0, -_H / 2 + 1.5) * Cylinder(_R, 3.0)
    body = (_block() - top - bottom).solid()
    assert _callout(body, _H / 2) == "Ø6 x 5 DEEP"
    assert _callout(body, -_H / 2) == "Ø6 x 3 DEEP"


def test_a_coaxial_hole_through_two_ears_is_one_hole() -> None:
    """A clevis: two 6 mm ears joined by a web, one Ø6 hole through both ears
    (one drill pass; the axis between them is open air)."""
    ears = Pos(0, 0, 7) * Box(40, 40, 6) + Pos(0, 0, -7) * Box(40, 40, 6)
    web = Pos(0, -17, 0) * Box(40, 6, 20)
    body = (ears + web - Cylinder(_R, 40)).solid()
    assert _callout(body, 10.0) == "Ø6 THRU"


@pytest.mark.parametrize("bottom", ["ball", "cross bore"])
def test_an_unproven_bottom_is_refused(bottom: str) -> None:
    """A ball end, or a hole that ends in a cross bore: neither is a recognised
    bottom nor an open exit, so the callout is refused, not guessed."""
    body = _block() - Pos(0, 0, 5) * Cylinder(_R, 10)
    if bottom == "ball":
        body = body - Sphere(_R)
    else:
        body = body - Rot(0, 90, 0) * Cylinder(4.0, 80)
    with pytest.raises(HoleNotReadableError):
        _callout(body.solid(), _H / 2)


# --- Hole features ------------------------------------------------------------------
_PART = uuid.UUID("00000000-0000-0000-0000-0000000c0de0")
_SK, _EX, _HOLE = (f"00000000-0000-0000-0000-0000000000d{i}" for i in range(1, 4))


_DATUM = "00000000-0000-0000-0000-0000000000d8"


def _rect(fid: str) -> dict[str, Any]:
    pts = [(-20.0, -20.0), (20.0, -20.0), (20.0, 20.0), (-20.0, 20.0)]
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "construction": False,
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(zip(pts, pts[1:] + pts[:1], strict=True))
    ]
    return {
        "id": fid,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "entities": lines,
                "constraints": [],
                "plane": {"kind": "datum_plane", "plane": "XY"},
            },
        },
    }


def _extrude(fid: str, sketch: str, d: float, direction: str) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": sketch},
                "distance_mm": d,
                "operation": "add",
                "direction": direction,
            },
        },
    }


def _evaluate(features: list[dict[str, Any]]) -> Any:
    request = EvaluateTreeRequest.model_validate(
        {"part_id": _PART, "tree_version": 1, "features": features}
    )
    return request, evaluate_tree(request)


def _hole_tree(depth: dict[str, Any], kind: dict[str, Any]) -> list[dict[str, Any]]:
    block = [_rect(_SK), _extrude(_EX, _SK, 20.0, "normal")]
    _, evaluation = _evaluate(block)
    top = next(
        sig
        for face in evaluation.body.faces()
        if (sig := face_signature_dto(face)) is not None
        and sig.normal.z > 0.99
        and abs(sig.centroid.z - 20.0) < 1e-6
    )
    hole = {
        "id": _HOLE,
        "feature": {
            "type": "hole",
            "version": 1,
            "params": {
                "face": {
                    "kind": "subshape",
                    "feature_id": _EX,
                    "subshape_type": "face",
                    "selector": {
                        "selector_version": 1,
                        "signature": top.model_dump(mode="json"),
                    },
                },
                "position": {"x": 0.0, "y": 0.0, "z": 20.0},
                "diameter_mm": 6.0,
                "depth": depth,
                "type": kind,
            },
        },
    }
    return [*block, hole]


def _feature_callout(features: list[dict[str, Any]], z: float, r: float = _R) -> str:
    request, evaluation = _evaluate(features)
    body = evaluation.body
    rim = next(
        e
        for e in body.edges()
        if e.geom_type == GeomType.CIRCLE
        and abs(e.radius - r) < 1e-6
        and abs(e.arc_center.Z - z) < 1e-6
    )
    hole = measure_hole(
        body, rim, evaluation.described_face_names(), hole_features(request.features)
    )
    return format_hole_callout(hole)


def test_a_counterbored_blind_hole_feature_reads_its_own_depth() -> None:
    """Ø6 x 10 from the top face under a Ø11 x 4 counterbore: the feature's depth
    (from the face, as the Hole Wizard calls it out), not the 6 of bare wall;
    the geometry alone would not know where the depth starts and refuses."""
    features = _hole_tree(
        {"kind": "blind", "depth_mm": 10.0},
        {"kind": "counterbore", "cbore_diameter_mm": 11.0, "cbore_depth_mm": 4.0},
    )
    assert _feature_callout(features, 16.0) == "Ø6 x 10 DEEP, CBORE Ø11 x 4 DEEP"
    _, evaluation = _evaluate(features)
    rim = next(
        e
        for e in evaluation.body.edges()
        if e.geom_type == GeomType.CIRCLE
        and abs(e.radius - _R) < 1e-6
        and abs(e.arc_center.Z - 16.0) < 1e-6
    )
    with pytest.raises(HoleNotReadableError):
        measure_hole(evaluation.body, rim)


def test_a_through_hole_feature_a_later_feature_closed_is_refused() -> None:
    """A through-all Ø6, then a 5 mm plate added under the block: the exit is now
    a flat floor, so the feature's THRU is stale and the callout is refused."""
    features = _hole_tree({"kind": "through_all"}, {"kind": "simple"})
    assert _feature_callout(features, 20.0) == "Ø6 THRU"
    plate = [_rect("00000000-0000-0000-0000-0000000000d4")]
    plate.append(
        _extrude(
            "00000000-0000-0000-0000-0000000000d5",
            "00000000-0000-0000-0000-0000000000d4",
            5.0,
            "reverse",
        )
    )
    with pytest.raises(HoleNotReadableError):
        _feature_callout([*features, *plate], 20.0)


# --- re-review 2: an end is open only when the whole wall gets out ------------------
def test_a_counterbore_made_by_cuts_reads_its_floor_not_thru() -> None:
    """Ø10 x 10 counterbore over a Ø6 through hole in a 20 mm block: the
    centreline under the Ø10 is clear (the Ø6 runs on), but its floor stops the
    wall, so the Ø10 is 10 deep, never "Ø10 THRU". The Ø6 is THRU."""
    body = (_block() - Pos(0, 0, 5) * Cylinder(5, 10) - Cylinder(_R, _H)).solid()
    assert _callout(body, _H / 2, 5.0) == "Ø10 x 10 DEEP"
    assert _callout(body, 0.0, 5.0) == "Ø10 x 10 DEEP"
    assert _callout(body, -_H / 2) == "Ø6 THRU"


def test_a_step_down_to_a_smaller_hole_is_the_bigger_hole_s_floor() -> None:
    """Ø6 x 10 from the top, then Ø4 on through: the Ø6 stops at the step
    (Ø6 x 10 DEEP, it read "Ø6 THRU"); the Ø4 runs out of the bottom."""
    body = (
        _block() - Pos(0, 0, 5) * Cylinder(_R, 10) - Pos(0, 0, -5) * Cylinder(2, 10)
    ).solid()
    assert _callout(body, _H / 2) == "Ø6 x 10 DEEP"
    assert _callout(body, -_H / 2, 2.0) == "Ø4 THRU"


@pytest.mark.parametrize(("z", "r"), [(20.0, 5.5), (16.0, 5.5), (16.0, _R), (0.0, _R)])
def test_a_counterbored_through_hole_feature_reads_the_cbore_from_any_rim(
    z: float, r: float
) -> None:
    """A through-all Ø6 under a Ø11 x 4 counterbore: either counterbore rim
    (named by the feature, not a `:wall`) and either bore rim read the Hole
    Wizard callout, never "Ø11 THRU"."""
    features = _hole_tree(
        {"kind": "through_all"},
        {"kind": "counterbore", "cbore_diameter_mm": 11.0, "cbore_depth_mm": 4.0},
    )
    assert _feature_callout(features, z, r) == "Ø6 THRU, CBORE Ø11 x 4 DEEP"


def test_a_countersunk_hole_feature_reads_the_csk_from_its_mouth() -> None:
    features = _hole_tree(
        {"kind": "through_all"},
        {"kind": "countersink", "csink_diameter_mm": 12.0, "csink_angle_deg": 90.0},
    )
    assert _feature_callout(features, 20.0, 6.0) == "Ø6 THRU, CSK Ø12 x 90°"
    assert _feature_callout(features, 0.0) == "Ø6 THRU, CSK Ø12 x 90°"


@pytest.mark.parametrize(
    "depth", [{"kind": "through_all"}, {"kind": "blind", "depth_mm": 10.0}]
)
@pytest.mark.parametrize(
    "kind",
    [
        {"kind": "counterbore", "cbore_diameter_mm": 11.0, "cbore_depth_mm": 4.0},
        {"kind": "countersink", "csink_diameter_mm": 12.0, "csink_angle_deg": 90.0},
    ],
)
def test_a_recess_a_later_cut_made_shallower_is_refused(
    depth: dict[str, Any], kind: dict[str, Any]
) -> None:
    """The top 2 mm is milled off after the hole: the recess is 2 mm shallower
    (and a blind hole 8 deep, not 10), so the feature's numbers are stale. The
    bore's own wall is untouched, so only the recess can tell."""
    sketch, cut = (f"00000000-0000-0000-0000-0000000000d{i}" for i in (6, 7))
    top = _rect(sketch)
    top["feature"]["params"]["plane"] = {"kind": "feature", "feature_id": _DATUM}
    datum = {
        "id": _DATUM,
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {
                "kind": "offset",
                "base": "XY",
                "offset_mm": 18.0,
            },
        },
    }
    mill = _extrude(cut, sketch, 5.0, "normal")
    mill["feature"]["params"]["operation"] = "cut"
    _, milled = _evaluate([*_hole_tree(depth, kind), datum, top, mill])
    top_z = milled.body.bounding_box().max.Z
    assert top_z == pytest.approx(18.0, abs=1e-6)
    wall_top = 16.0 if kind["kind"] == "counterbore" else 17.0
    with pytest.raises(HoleNotReadableError):
        _feature_callout([*_hole_tree(depth, kind), datum, top, mill], wall_top)
