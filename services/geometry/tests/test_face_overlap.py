"""Do two faces on one surface share area: planes, curved faces, slivers.

The names of a joined face rest on this (`geometry.kernel.naming`), so it must be
right where samples miss (a sliver) and where faces only touch.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportMissingTypeStubs=false
# pyright: reportAttributeAccessIssue=false

from __future__ import annotations

import pytest
from build123d import (
    Axis,
    Box,
    Cylinder,
    Edge,
    Face,
    GeomType,
    Pos,
    Solid,
    Sphere,
    Torus,
    Wire,
)
from geometry.kernel import face_overlap
from geometry.kernel.face_overlap import Region, overlap
from OCP.Standard import Standard_Failure


def _plate(x0: float, y0: float, x1: float, y1: float) -> Face:
    corners = [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)]
    return Face(Wire.make_polygon(corners, close=True))


def _curved(part: object, kind: GeomType) -> Face:
    (face,) = [f for f in part.faces() if f.geom_type == kind]  # pyright: ignore[reportAttributeAccessIssue]
    return face


def _both(a: Face, b: Face) -> bool:
    got = overlap(Region(a.wrapped), Region(b.wrapped))
    assert got == overlap(Region(b.wrapped), Region(a.wrapped)), (
        "the order must not matter"
    )
    return got


@pytest.mark.parametrize(
    ("other", "shared"),
    [
        ((5, 0, 15, 8), True),
        ((10, 0, 20, 8), False),  # one common edge
        ((10, 8, 20, 16), False),  # one common corner
        ((9.99, 7.9, 20, 16), True),  # 0.01 x 0.1 mm: no sample falls in it
        ((-1000, 7.95, 1000, 9), True),  # a 0.05 mm strip of a long face
        ((30, 0, 40, 8), False),
    ],
)
def test_flat_faces(other: tuple[float, float, float, float], shared: bool) -> None:
    assert _both(_plate(0, 0, 10, 8), _plate(*other)) is shared


def test_a_face_in_the_hole_of_another_shares_nothing() -> None:
    ring = Face(Wire.make_circle(10), [Wire.make_circle(4)])
    assert not _both(ring, Face(Wire.make_circle(4)))
    assert _both(ring, Face(Wire.make_circle(4.05)))


@pytest.mark.parametrize(
    ("lift", "shared"), [(0.0, True), (9.9, True), (10.0, False), (25.0, False)]
)
def test_walls_of_one_cylinder(lift: float, shared: bool) -> None:
    low = _curved(Cylinder(5, 10), GeomType.CYLINDER)
    high = _curved(Pos(0, 0, lift) * Cylinder(5, 10), GeomType.CYLINDER)
    assert _both(low, high) is shared


def test_opposite_halves_of_one_cylinder_share_nothing() -> None:
    post = Cylinder(5, 10)
    left = _curved(post - Pos(5, 0, 0) * Box(10, 20, 20), GeomType.CYLINDER)
    right = _curved(post - Pos(-5, 0, 0) * Box(10, 20, 20), GeomType.CYLINDER)
    more = _curved(post - Pos(-5.1, 0, 0) * Box(10, 20, 20), GeomType.CYLINDER)
    assert not _both(left, right)
    assert _both(left, more)


@pytest.mark.parametrize(
    ("part", "kind"), [(Sphere(5), GeomType.SPHERE), (Torus(10, 3), GeomType.TORUS)]
)
def test_halves_of_a_sphere_and_a_torus(part: object, kind: GeomType) -> None:
    cut = Pos(0, 0, 10) * Box(60, 60, 20)
    low = _curved(part - cut, kind)  # pyright: ignore[reportOperatorIssue]
    high = _curved(part & cut, kind)  # pyright: ignore[reportOperatorIssue]
    whole = _curved(part, kind)
    assert not _both(low, high)
    assert _both(low, whole) and _both(high, whole)


def test_free_form_walls() -> None:
    """Two parts of ONE spline wall, cut apart at a height."""
    curve = Edge.make_spline([(0, 0, 0), (5, 3, 0), (10, 0, 0)])
    section = Face(Wire([curve, Edge.make_line((10, 0, 0), (0, 0, 0))]))
    wall = Solid.extrude(section, Axis.Z.direction * 10)
    low = wall - Pos(5, 0, 9) * Box(30, 30, 10)
    high = wall & Pos(5, 0, 9) * Box(30, 30, 10)
    assert low is not None and high is not None
    a, b = (max(p.faces(), key=lambda f: f.area) for p in (low, high))
    assert not _both(a, b)
    assert _both(a, max(wall.faces(), key=lambda f: f.area))


def test_neither_face_is_changed() -> None:
    a, b = _plate(0, 0, 10, 8), _plate(9.99, 7.9, 20, 16)
    before = [(f.area, len(f.edges()), f.bounding_box().max.X) for f in (a, b)]
    assert overlap(Region(a.wrapped), Region.kept(b.wrapped))
    assert before == [(f.area, len(f.edges()), f.bounding_box().max.X) for f in (a, b)]


def test_a_failure_in_the_kernel_is_no_overlap(monkeypatch: pytest.MonkeyPatch) -> None:
    """The name is dropped; the rebuild goes on."""

    def fails(*_: object) -> float:
        raise Standard_Failure("the boolean failed")

    monkeypatch.setattr(face_overlap, "_shared_area", fails)
    a, b = _plate(0, 0, 10, 8), _plate(9.99, 7.9, 20, 16)
    assert not overlap(Region(a.wrapped), Region(b.wrapped))
