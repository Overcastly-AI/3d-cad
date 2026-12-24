"""Where the lines of a web meet: slanted tees, corners and crossings, with the
thickness on either side of the line (RIB-WEB).

Every web here is a prism of height 18 in the 96 x 56 cavity of a tray, so its
volume is 18 times an area worked out by hand. One fact gives them all: a strip
of width t cut off by two straight lines, at whatever slant, has area t times
the length of its MIDLINE between them. So

* a tee's arm is t x its midline from the stem's near face to the wall;
* a corner is t x the midlines of its two legs, which meet at a corner too;
* a crossing is both strips less the t x t / sin(angle) they share.

And every result must be a solid a printer or a mill can make: closed, with
exactly two faces at each edge.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false

import math
import time
from typing import Any

import pytest
from build123d import Plane, Solid, Vector
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from geometry.kernel.rib_errors import MAX_RIB_LINES, RibError
from loft_wire.sketch import Point2D, SketchArc, SketchLine
from OCP.BRep import BRep_Tool
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape

Point = tuple[float, float]
Line = tuple[Point, Point]

HEIGHT = 18.0
SIDES = ("symmetric", "one_side", "other_side")
STEM: Line = ((30, 10), (30, 50))


def _tray() -> Solid:
    """100 x 60 x 30 with 2 mm walls and floor."""
    outside = Solid.make_box(100, 60, 30)
    return (outside - Solid.make_box(96, 56, 40, Plane((2, 2, 2)))).solids()[0]


def _lines(*ends: Line) -> list[Any]:
    return [
        SketchLine(
            kind="line",
            id=f"e{i}",
            start=Point2D(x=float(a[0]), y=float(a[1])),
            end=Point2D(x=float(b[0]), y=float(b[1])),
        )
        for i, (a, b) in enumerate(ends)
    ]


def _joined(
    entities: list[Any], side: Any, t: float = 2.0, body: Any = None
) -> tuple[Any, float]:
    """The tray with the web in it, and the volume the web added."""
    body = body or _tray()
    spec = RibSpec("normal", t, side, None, False)
    tool = build_rib(Plane((0, 0, 20)), entities, spec, body)
    joined = join_rib(body, tool.solids, body.volume).shape
    _check_manifold(joined)
    return joined, joined.volume - body.volume


def _check_manifold(shape: Any) -> None:
    solids = shape.solids()
    assert len(solids) == 1
    assert solids[0].is_valid
    faces = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape.wrapped, TopAbs_EDGE, TopAbs_FACE, faces)
    for i in range(1, faces.Extent() + 1):
        edge = TopoDS.Edge_s(faces.FindKey(i))
        if not BRep_Tool.Degenerated_s(edge):
            assert faces.FindFromIndex(i).Extent() == 2


# --- the hand calculation ---------------------------------------------------


def _reach(side: str, t: float) -> tuple[float, float]:
    """How far a web reaches left and right of a line taken left to right (or
    upward)."""
    return {"symmetric": (t / 2, t / 2), "one_side": (t, 0), "other_side": (0, t)}[side]


def _taken(line: Line) -> Line:
    """The line as Loft takes it: toward +x, or +y when it is upright."""
    (a, b), (c, d) = line
    return line if (c, d) > (a, b) else ((c, d), (a, b))


def _midline(line: Line, side: str, t: float) -> tuple[Point, Point]:
    """A point of the web's midline and its direction."""
    (a, b), (c, d) = _taken(line)
    size = math.hypot(c - a, d - b)
    u, v = (c - a) / size, (d - b) / size
    left, right = _reach(side, t)
    m = (left - right) / 2
    return (a - v * m, b + u * m), (u, v)


def _to_wall(p: Point, d: Point) -> float:
    """How far from *p* along *d* the cavity's wall is. (No line below runs into a
    corner of the cavity, where the strip would end on two walls.)"""
    out: list[float] = []
    for at, along, low, high in ((p[0], d[0], 2, 98), (p[1], d[1], 2, 58)):
        if abs(along) > 1e-12:
            out.append(((high if along > 0 else low) - at) / along)
    return min(out)


def _meet(p: Point, d: Point, q: Point, e: Point) -> float:
    """How far along *d* from *p* the line through *q* along *e* is met."""
    return ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0])


def _tee(arm: Line, side: str, t: float) -> float:
    """The area of the upright STEM (wall to wall) and an *arm* that starts on
    it: the arm's first point is the one on the stem."""
    left, right = _reach(side, t)
    toward = 1.0 if arm[1][0] > arm[0][0] else -1.0
    near_face = STEM[0][0] + (right if toward > 0 else -left)
    p, d = _midline(arm, side, t)
    out = (d[0] * toward, d[1] * toward)
    return 56 * t + t * (_to_wall(p, out) - (near_face - p[0]) / out[0])


# --- tees -------------------------------------------------------------------


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("toward", [1, -1])
@pytest.mark.parametrize("degrees", [-65, -40, -26.565, -10, 0, 10, 30, 40, 65])
def test_a_slanted_tee_closes(degrees: float, toward: int, side: str) -> None:
    angle = math.radians(degrees)
    end = (30 + toward * 15 * math.cos(angle), 30 + 15 * math.sin(angle))
    arm = ((30.0, 30.0), end)
    _, added = _joined(_lines(STEM, arm), side)
    assert added == pytest.approx(HEIGHT * _tee(arm, side, 2.0), rel=1e-9)


def test_the_tee_of_the_review() -> None:
    """(30,10)-(30,50) and (30,30)-(60,15), one side: by hand. The stem lies at
    x 28..30, the arm above its line. The arm's midline is y = 30 + sqrt(5)/2 -
    (x - 30)/2, so it runs from x = 30 to y = 2, at x = 86 + sqrt(5)."""
    joined, added = _joined(_lines(STEM, ((30, 30), (60, 15))), "one_side")
    length = (56 + math.sqrt(5)) * math.sqrt(5) / 2
    assert added == pytest.approx(18 * (2 * 56 + 2 * length), rel=1e-9)
    assert joined.is_inside(Vector(30.3, 31, 10))  # was an open wedge
    other, _ = _joined(_lines(STEM, ((10, 40), (30, 30))), "one_side")
    assert not other.is_inside(Vector(30.3, 30.9, 10))  # was a corner poking out


# --- corners and crossings --------------------------------------------------


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("degrees", [-140, -120, -90, -60, -20, 20, 60, 90, 120, 140])
def test_a_corner_closes(degrees: float, side: str) -> None:
    """A leg from the left wall to (50, 30), turning there by *degrees*."""
    turn = math.radians(degrees)
    corner = (50.0, 30.0)
    along = (math.cos(turn), math.sin(turn))
    tip = (50 + 12 * along[0], 30 + 12 * along[1])
    left, right = _reach(side, 2.0)
    m = (left - right) / 2
    # The midlines: y = 30 + m, and the second leg moved m to ITS left.
    p, q = (50.0, 30.0 + m), (50 - along[1] * m, 30 + along[0] * m)
    first = _meet(p, (1, 0), q, along)
    second = _meet(q, along, p, (1, 0))
    area = 2 * (48 + first) + 2 * (_to_wall(q, along) - second)
    _, added = _joined(_lines(((20, 30), corner), (corner, tip)), side)
    assert added == pytest.approx(HEIGHT * area, rel=1e-9)


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("degrees", [20, 50, 90, 130, 160])
def test_a_crossing_closes(degrees: float, side: str) -> None:
    angle = math.radians(degrees)
    c, s = 14 * math.cos(angle), 14 * math.sin(angle)
    flat, slant = ((35.0, 30.0), (65.0, 30.0)), ((50 - c, 30 - s), (50 + c, 30 + s))
    p, d = _midline(slant, side, 2.0)
    length = _to_wall(p, d) + _to_wall(p, (-d[0], -d[1]))
    area = 2 * 96 + 2 * length - 4 / math.sin(angle)
    _, added = _joined(_lines(flat, slant), side)
    assert added == pytest.approx(HEIGHT * area, rel=1e-9)


# --- the rest of what an end can land on ------------------------------------


@pytest.mark.parametrize("y", [10.0, 10.3, 11.0, 50.0])
def test_a_tee_at_its_stems_tip_closes(y: float) -> None:
    """The stem is drawn from y = 10 and runs on to the wall, so an arm drawn
    on its tip, or nearer to it than its own thickness, still closes. (On the
    very tip the two lines are one chain with a corner: the stem ends there.)"""
    arm: Line = ((30, y), (60, y))
    _, added = _joined(_lines(STEM, arm), "symmetric")
    corner = y in (10.0, 50.0)
    # Corner: the stem from its mitre at y = 9 (51) to the far wall is 49 long.
    stem = 49 if corner else 56
    assert added == pytest.approx(18 * 2 * (stem + 98 - 31), rel=1e-9)


def _half_segment(r: float, face: float) -> float:
    """The part of a disc of radius *r* beyond x = *face*, above its axis."""
    return r * r / 2 * math.acos(face / r) - face / 2 * math.sqrt(r * r - face**2)


@pytest.mark.parametrize(
    ("side", "area"),
    [
        # Radii 9..11 and 8..10, both still curving where they meet the stem's
        # near face, 6 and 7 from the centre.
        ("symmetric", _half_segment(11, 6) - _half_segment(9, 6)),
        ("other_side", _half_segment(10, 7) - _half_segment(8, 7)),
        # Radii 10..12, and the face is the stem's own line, 5 from the centre:
        # the whole 60 degrees, then straight on. That last bit is a right
        # triangle, 2 across and 1 / sin(60) along.
        ("one_side", (144 - 100) / 2 * math.pi / 3 + 1 / math.sin(math.pi / 3)),
    ],
)
def test_an_arc_lands_on_a_stem(side: str, area: float) -> None:
    """An arc about (25, 20) of radius 10, from the stem at 60 degrees round to
    (35, 20), then on down to the wall: 18 long."""
    arc = SketchArc(
        kind="arc",
        id="arm",
        center=Point2D(x=25, y=20),
        start=Point2D(x=35, y=20),
        end=Point2D(x=30, y=20 + math.sqrt(75)),
    )
    _, added = _joined([*_lines(STEM), arc], side)
    assert added == pytest.approx(HEIGHT * (2 * 56 + area + 2 * 18), rel=1e-9)


# --- lattices ---------------------------------------------------------------


def _lattice(count: int) -> tuple[list[Any], float]:
    """*count* lines, three across for two along, each 2 mm short of the walls
    at both ends, and the area of the 1 mm webs on them."""
    across = round(0.6 * count)
    along = count - across
    lines: list[Line] = []
    for i in range(across):
        x = 2 + 96 * (i + 1) / (across + 1)
        lines.append(((x, 4), (x, 56)))
    for i in range(along):
        y = 2 + 56 * (i + 1) / (along + 1)
        lines.append(((4, y), (96, y)))
    return _lines(*lines), 56 * across + 96 * along - across * along


def test_the_largest_lattice_is_built_in_time() -> None:
    """About 12 s of CPU where it was written; it took over 10 minutes while each
    end was cut by every web at once. The gateway gives up at 90 s."""
    entities, area = _lattice(MAX_RIB_LINES)
    start = time.process_time()
    _, added = _joined(entities, "symmetric", 1.0)
    assert time.process_time() - start < 60
    assert added == pytest.approx(HEIGHT * area, rel=1e-9)


def test_a_larger_lattice_is_refused_at_once() -> None:
    entities, _ = _lattice(MAX_RIB_LINES + 1)
    with pytest.raises(RibError, match=r"41 lines.*at most 40") as refused:
        _joined(entities, "symmetric", 1.0)
    assert refused.value.code == "rib_too_many_lines"


# --- openings ---------------------------------------------------------------


@pytest.mark.parametrize(
    ("x", "y", "radius"),
    [(50, 30, 3), (50, 30, 0.5), (50, 31.2, 0.5), (20, 30, 3), (10, 30, 3)],
    ids=["across", "inside", "nicked", "at the drawn end", "under the run-on"],
)
def test_a_hole_in_the_floor_is_named(x: float, y: float, radius: float) -> None:
    hole = Solid.make_cylinder(radius, 10, Plane((x, y, -3)))
    body = (_tray() - hole).solids()[0]
    with pytest.raises(RibError, match="hole in the floor") as refused:
        _joined(_lines(((20, 30), (80, 30))), "symmetric", body=body)
    assert refused.value.code == "rib_opening"
