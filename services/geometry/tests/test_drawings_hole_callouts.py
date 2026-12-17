"""Hole callout facts off the solid (DRAWINGS-DRAFTER review fixes).

Hand-built bodies, each with one obvious answer:

* a Ø6 hole 10 deep with a 118° drill point is BLIND, depth 10 (the cylinder,
  as SolidWorks and Fusion call it out), never THRU: the old probe sat in the
  cone's empty tip and printed "Ø6 THRU";
* the same hole with a flat bottom is blind, depth 10;
* two Ø6 holes 5 deep drilled toward each other from the two faces of a 20 mm
  block are TWO blind holes, 2X Ø6 x 5 DEEP (they were merged into one THRU);
* a real through hole is THRU.
"""

from __future__ import annotations

import math

import pytest
from build123d import Axis, Box, Cone, Cylinder, Edge, GeomType, Pos, Solid
from geometry.drawings.dimensioning import format_hole_callout
from geometry.drawings.measure_holes import measure_hole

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
