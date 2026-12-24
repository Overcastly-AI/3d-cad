"""Web ends and corners that land on metal already in the body: outer walls,
dividers, bosses and earlier webs, at any angle, for all three sides (RIB-WEB).

The expected volume never asks the kernel. Every web is a prism 18 high in a
tray, so it needs an area, and a web that stops at the first thing its line
meets has a plain one: slice it lengthwise. The slice at a distance v from the
line runs from the nearest obstacle behind to the nearest ahead, so the area is
the integral of those lengths over the thickness. A corner splits along its
bisector into two such webs, each a convex polygon.

Every joined body must have two faces at every edge, and survive STEP.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportPrivateUsage=false

import math
import random
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build123d import Location, Plane, Solid, Vector, export_step, import_step
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from geometry.kernel.rib_errors import RibError
from numpy.polynomial.legendre import leggauss
from test_rib_joints import (
    HEIGHT,
    SIDES,
    Line,
    Point,
    _check_manifold,
    _lines,
    _reach,
    _taken,
    _tray,
)

#: What a ray meets: from a point along a unit direction, how far to the
#: obstacle's near side (infinity when it misses).
Obstacle = Callable[[Point, Point], float]


def _plate(at: Point, degrees: float, width: float) -> Obstacle:
    """An endless plate *width* thick about the line through *at*."""
    n = (-math.sin(math.radians(degrees)), math.cos(math.radians(degrees)))

    def ahead(p: Point, d: Point) -> float:
        off = (p[0] - at[0]) * n[0] + (p[1] - at[1]) * n[1]
        rate = d[0] * n[0] + d[1] * n[1]
        if off * rate >= 0:
            return math.inf
        return (abs(off) - width / 2) / abs(rate)

    return ahead


def _post(at: Point, radius: float) -> Obstacle:
    def ahead(p: Point, d: Point) -> float:
        x, y = p[0] - at[0], p[1] - at[1]
        along = -(x * d[0] + y * d[1])
        miss = abs(x * d[1] - y * d[0])
        if along < 0 or miss >= radius:
            return math.inf
        return along - math.sqrt(radius**2 - miss**2)

    return ahead


OUTSIDE = [
    _plate((1, 30), 90, 2),
    _plate((99, 30), 90, 2),
    _plate((50, 1), 0, 2),
    _plate((50, 59), 0, 2),
]


def _area(
    line: Line,
    side: str,
    t: float,
    clear: Point,
    walls: list[Obstacle],
    wider: float = 0.0,
) -> float:
    """The web along *line* (as Loft takes it), sliced both ways from *clear*, a
    point on it whose whole width is free. Infinite if a slice meets nothing.
    *wider* is what a draft has added to each side at this depth."""
    (a, b), (c, e) = line
    size = math.hypot(c - a, e - b)
    d = ((c - a) / size, (e - b) / size)
    _, right = _reach(side, t)
    right, t = right + wider, t + 2 * wider
    count = 2000
    total = 0.0
    for k in range(count):
        v = -right + t * (k + 0.5) / count
        p = (clear[0] - d[1] * v, clear[1] + d[0] * v)
        total += min(w(p, d) for w in walls) + min(w(p, (-d[0], -d[1])) for w in walls)
    return total * t / count


def _widening(draft: float, depth: float = HEIGHT) -> float:
    """What a draft adds to each side of a web *depth* down."""
    return depth * math.tan(math.radians(draft))


def _mean(section: Callable[[float], float], draft: float) -> float:
    """The mean, over the web's height, of its ``section`` where a draft has
    moved each side out by so much (Gauss, eight levels)."""
    if draft == 0:
        return section(0.0)
    nodes, weights = leggauss(8)
    foot = _widening(draft)
    return sum(
        float(w) / 2 * section(foot * (float(x) + 1) / 2)
        for x, w in zip(nodes, weights, strict=True)
    )


def _web(
    body: Any, lines: list[Line], side: Any, t: float, draft: float = 0.0
) -> tuple[Any, float]:
    """The body with the web joined, watertight and through STEP, and what it
    added."""
    spec = RibSpec("normal", t, side, None, False, draft)
    tool = build_rib(Plane((0, 0, 20)), _lines(*lines), spec, body)
    joined = join_rib(body, tool.solids, body.volume).shape
    _check_manifold(joined)
    return joined, joined.volume - body.volume


def _solid(shape: Any) -> Any:
    return shape.solids()[0]


def _divided(at: Point, degrees: float, width: float) -> Any:
    """The tray with a full-height divider through *at*."""
    plate = Solid.make_box(200, width, 28, Plane((-100, -width / 2, 0)))
    placed = plate.moved(Location((at[0], at[1], 2), (0, 0, degrees)))
    inner = Solid.make_box(97, 57, 28, Plane((1.5, 1.5, 2)))
    return _tray().fuse(_solid(placed & inner)).solids()[0]


def _posted(at: Point, radius: float) -> Any:
    return (
        _tray()
        .fuse(Solid.make_cylinder(radius, 28, Plane((at[0], at[1], 2))))
        .solids()[0]
    )


def _go(at: Point, degrees: float, by: float) -> Point:
    a = math.radians(degrees)
    return (at[0] + by * math.cos(a), at[1] + by * math.sin(a))


#: How a rib may be refused here: never as an opening, for there is none.
Case = tuple[Any, list[Line], str, float, float, set[str]]


def _end_case(kind: str, rng: random.Random, draft: float = 0.0) -> Case:
    """One line, from the open to a landing at (50, 30): body, lines, side,
    thickness, expected (mean) area, and the refusals that would also be right."""
    side, t = rng.choice(SIDES), rng.choice([1.0, 2.0, 4.0])
    at = (50.0, 30.0)
    tilt = rng.uniform(0, 180)
    lean = rng.uniform(-68, 68)
    refusals: set[str] = set()
    if kind == "post":
        radius = rng.choice([3.0, 5.0, 8.0])
        body, wall = _posted(at, radius), _post(at, radius)
        way = tilt * 2
        # Its centre, its rim, short of it, or off to one side within it.
        into = rng.choice([radius, 0.0, -0.4])
        off = rng.choice([0.0, 0.3 * radius])
        rim = _go(_go(at, way + 90, off), way, math.sqrt(radius**2 - off**2))
        end = _go(rim, way + 180, into)
    else:
        width = rng.choice([1.0, 2.0, 3.0])
        way = tilt + 90 + lean
        if kind == "web":
            own = rng.choice(SIDES)
            stem = _taken((_go(at, tilt, -12), _go(at, tilt, 12)))
            left, right = _reach(own, width)
            along = math.degrees(
                math.atan2(stem[1][1] - stem[0][1], stem[1][0] - stem[0][0])
            )
            body, _ = _web(_tray(), [stem], own, width)
            middle = _go(at, along + 90, (left - right) / 2)
            wall, near = _plate(middle, tilt, width), None
            end = at
        else:
            body, wall = _divided(at, tilt, width), _plate(at, tilt, width)
            near = width / 2 / math.cos(math.radians(lean))
            end = _go(at, way, rng.choice([near, near + 0.4, 0.0, -near]))
    start = _go(end, way, 21)
    clear = _go(end, way, 20)
    line = _taken((start, end))
    area = _mean(lambda e: _area(line, side, t, clear, [*OUTSIDE, wall], e), draft)
    foot = _widening(draft)
    left, right = (reach + foot for reach in _reach(side, t))
    if kind == "post":
        # A slice that misses the post: the web is wide enough to go round it.
        d = (math.cos(math.radians(way + 180)), math.sin(math.radians(way + 180)))
        for v in (left, -right):
            sense = 1.0 if line[1] == end else -1.0
            p = (clear[0] - d[1] * v * sense, clear[1] + d[0] * v * sense)
            if wall(p, d) == math.inf:
                area = math.nan
                refusals = {"rib_ends_open", "rib_line_contact"}
    return body, [(start, end)], side, t, area, refusals


def _corner_case(kind: str, rng: random.Random, draft: float = 0.0) -> Case:
    """Two lines meeting on or in a wall."""
    side, t = rng.choice(SIDES), rng.choice([1.0, 2.0, 4.0])
    if kind == "outer":
        face, tilt, width, body = (50.0, 58.0), 0.0, 2.0, _tray()
        wall = OUTSIDE[3]
    else:
        tilt, width = rng.uniform(-30, 30), rng.choice([1.0, 2.0])
        centre = (50.0, 44.0)
        body, wall = _divided(centre, tilt, width), _plate(centre, tilt, width)
        face = _go(centre, tilt - 90, width / 2)
    depth = rng.choice([0.0, 0.0, 0.4, width / 2])
    tip = _go(face, tilt + 90, depth)
    first = rng.uniform(200, 290)
    second = rng.uniform(first + 35, 345)
    a, b = _go(tip, tilt + first, 24), _go(tip, tilt + second, 24)
    chain = [(a, tip), (tip, b)] if a < b else [(b, tip), (tip, a)]
    splits = tilt + (first + second) / 2
    bisector = _plate(tip, splits, 0.0)
    outs = (tilt + first, tilt + second) if a < b else (tilt + second, tilt + first)
    walls = [*OUTSIDE, wall, bisector]

    def section(e: float) -> float:
        return sum(
            _area(leg, side, t, _go(tip, out, 23), walls, e)
            for leg, out in zip(chain, outs, strict=True)
        )

    area = _mean(section, draft)
    # With the thickness inside the corner, its tip only touches the wall.
    inside = side == "other_side" and depth == 0
    return body, chain, side, t, area, {"rib_line_contact"} if inside else set()


def _run(
    case: Case, step: Path | None = None, draft: float = 0.0, rel: float = 1e-5
) -> str:
    body, lines, side, t, area, refusals = case
    try:
        joined, added = _web(body, lines, side, t, draft)
    except RibError as exc:
        assert exc.code in refusals, (exc.code, str(exc))
        return exc.code
    if refusals:
        return "built"  # clean, by _web; there is no one right volume
    assert added == pytest.approx(HEIGHT * area, rel=rel)
    if step is not None:
        export_step(joined, step)
        back = import_step(step).solids()
        assert len(back) == 1
        assert back[0].volume == pytest.approx(joined.volume, rel=1e-7)
    return "exact"


@pytest.mark.parametrize("seed", range(16))
@pytest.mark.parametrize("kind", ["divider", "web", "post"])
def test_an_end_stops_at_the_first_metal(kind: str, seed: int, tmp_path: Path) -> None:
    _run(_end_case(kind, random.Random(f"{kind}{seed}")), tmp_path / "part.step")


@pytest.mark.parametrize("seed", range(16))
@pytest.mark.parametrize("kind", ["outer", "divider"])
def test_a_corner_on_a_wall_joins_it(kind: str, seed: int, tmp_path: Path) -> None:
    _run(_corner_case(kind, random.Random(f"{kind}{seed}")), tmp_path / "part.step")


def _double_tee(
    stagger: float,
    tilts: tuple[float, float],
    side: str,
    t: float,
    draft: float = 0.0,
    short: float = 0.0,
) -> Case:
    """A stem at x = 50 with an arm on either side, *stagger* apart along it and
    each tilted from square. Both stop at the stem's near face, so the area is
    the stem's and each arm's own. The right arm is drawn *short* of the line."""
    arms = [
        (_go((50.0, 30.0), 180 + tilts[0], 17), (50.0, 30.0)),
        (
            _go((50.0, 30.0 + stagger), tilts[1], short),
            _go((50.0, 30.0 + stagger), tilts[1], 17),
        ),
    ]
    clear = (arms[0][0], arms[1][1])
    left, right = _reach(side, t)
    middle = (50.0 - (left - right) / 2, 30.0)

    def section(e: float) -> float:
        walls = [*OUTSIDE, _plate(middle, 90, t + 2 * e)]
        return 56 * (t + 2 * e) + sum(
            _area(_taken(arm), side, t, at, walls, e)
            for arm, at in zip(arms, clear, strict=True)
        )

    lines: list[Line] = [((50, 12), (50, 48)), *arms]
    return _tray(), lines, side, t, _mean(section, draft), set()


@pytest.mark.parametrize(
    ("stagger", "tilts", "side", "t", "short"),
    [
        (1.0, (-45.0, 0.0), "one_side", 2.0, 0.0),  # 1.5 mm^2 was missing
        (-0.5, (0.0, 0.0), "one_side", 2.0, 0.0),  # was refused as too short
        (1.0, (0.0, 40.0), "other_side", 2.0, 0.0),
        (0.6, (30.0, -30.0), "symmetric", 4.0, 0.0),
        (2.0, (-50.0, 10.0), "one_side", 2.0, 1.5),  # stops at the stem, not at
        (1.5, (50.0, 0.0), "other_side", 2.0, 1.5),  # the other arm's end
    ],
)
def test_arms_on_both_sides_stop_at_the_stem(
    stagger: float, tilts: tuple[float, float], side: str, t: float, short: float
) -> None:
    for draft in (0.0, 5.0):
        case = _double_tee(stagger, tilts, side, t, draft, short)
        assert _run(case, None, draft) == "exact"


@pytest.mark.parametrize("seed", range(12))
def test_random_arms_on_both_sides_of_a_stem(seed: int, tmp_path: Path) -> None:
    rng = random.Random(f"tee{seed}")
    side, t = rng.choice(SIDES), rng.choice([1.0, 2.0, 4.0])
    tilts = (rng.uniform(-45, 45), rng.uniform(-45, 45))
    case = _double_tee(rng.uniform(-3, 3) * t, tilts, side, t)
    assert _run(case, tmp_path / "part.step") == "exact"


def _astride(
    width: float,
    stagger: float,
    tilts: tuple[float, float],
    side: str,
    t: float,
    draft: float = 0.0,
) -> Case:
    """Two arms drawn to the centre line of a divider already in the body, one
    from each side, *stagger* apart: each lands on its own face of it."""
    tips = ((50.0, 30.0), (50.0, 30.0 + stagger))
    ways = (tilts[0], 180 + tilts[1])
    arms = [(tip, _go(tip, way, 17)) for tip, way in zip(tips, ways, strict=True)]
    walls = [*OUTSIDE, _plate((50.0, 30.0), 90, width)]

    def section(e: float) -> float:
        return sum(_area(_taken(arm), side, t, arm[1], walls, e) for arm in arms)

    body = _divided((50.0, 30.0), 90, width)
    return body, arms, side, t, _mean(section, draft), set()


@pytest.mark.parametrize("draft", [0.0, 5.0])
@pytest.mark.parametrize(
    ("width", "stagger", "tilts", "side", "t"),
    [
        (2.0, 0.5, (0, 0), "symmetric", 2.0),  # all refused as too short
        (2.0, 1.0, (0, 0), "one_side", 2.0),
        (2.0, 2.0, (0, 0), "symmetric", 2.0),
        (1.5, 1.5, (45, 0), "symmetric", 3.0),
        (1.5, -3.0, (45, 0), "one_side", 3.0),  # left a nub behind the divider
        (1.0, -2.0, (45, 0), "one_side", 2.0),
        (1.0, 0.5, (30, 30), "other_side", 3.0),
        (1.0, 1.0, (-40, -41), "one_side", 4.0),  # nearly one line, corners through
    ],
)
def test_arms_either_side_of_a_divider_land_on_it(
    width: float,
    stagger: float,
    tilts: tuple[float, float],
    side: str,
    t: float,
    draft: float,
    tmp_path: Path,
) -> None:
    case = _astride(width, stagger, tilts, side, t, draft)
    assert _run(case, tmp_path / "part.step", draft) == "exact"


@pytest.mark.parametrize("seed", range(10))
def test_random_arms_either_side_of_a_divider(seed: int) -> None:
    rng = random.Random(f"astride{seed}")
    t, draft = rng.choice([1.0, 2.0, 3.0]), rng.choice([0.0, 5.0, 15.0])
    tilts = (rng.uniform(-45, 45), rng.uniform(-45, 45))
    stagger, width = rng.uniform(-3, 3) * t, rng.choice([1.0, 1.5, 3.0])
    case = _astride(width, stagger, tilts, rng.choice(SIDES), t, draft)
    assert _run(case, None, draft) == "exact"


# --- the review's own cases -------------------------------------------------


def test_a_second_web_stops_at_the_first() -> None:
    """Web 1 fills x 28..30. The second, drawn to its far side, spans the 26
    from the outer wall to x = 28, on a slope of 20 across to 12 down."""
    first, _ = _web(_tray(), [((30, 10), (30, 50))], "one_side", 2.0)
    joined, added = _web(first, [((10, 42), (30, 30))], "one_side", 2.0)
    assert added == pytest.approx(HEIGHT * 2 * 26 * math.hypot(20, 12) / 20, rel=1e-9)
    assert not joined.is_inside(Vector(60, 13, 10))  # was solid


def test_a_corner_on_a_wall_keeps_the_joint_it_had() -> None:
    """A saved rib: its tip stands on the wall, its thickness inside. Beside the
    two mitred legs, each square end keeps its triangle at the tip, 2 by
    2 / tan(angle), and one of them is what meets the wall."""
    tip = (30.0, 58.0)
    chain: list[Line] = [((30, 2), tip), (tip, (60, 40))]
    slope = math.degrees(math.atan2(-18, 30))
    bisector = _plate(tip, (270 + 360 + slope) / 2, 0.0)
    legs = sum(
        _area(leg, "other_side", 2.0, clear, [*OUTSIDE, bisector])
        for leg, clear in zip(chain, [(30.0, 30.0), (50.0, 46.0)], strict=True)
    )
    triangles = 4 / math.tan(math.radians(90 + slope))
    joined, added = _web(_tray(), chain, "other_side", 2.0)
    assert added == pytest.approx(HEIGHT * (legs + triangles), rel=1e-6)
    assert joined.volume == pytest.approx(34280.468, abs=1e-3)


@pytest.mark.parametrize("side", SIDES)
def test_an_even_corner_on_a_wall(side: str) -> None:
    chain: list[Line] = [((30, 38), (50, 58)), ((50, 58), (70, 38))]
    if side == "other_side":  # inside the corner: only its tip would touch
        with pytest.raises(RibError, match="along an edge") as refused:
            _web(_tray(), chain, side, 2.0)
        assert refused.value.code == "rib_line_contact"
        return
    bisector = _plate((50, 58), 90, 0.0)
    legs = sum(
        _area(leg, side, 2.0, clear, [*OUTSIDE, bisector])
        for leg, clear in zip(chain, [(40.0, 48.0), (60.0, 48.0)], strict=True)
    )
    _, added = _web(_tray(), chain, side, 2.0)
    assert added == pytest.approx(HEIGHT * legs, rel=1e-5)


def test_a_web_tangent_to_a_boss_is_refused() -> None:
    body = _posted((50, 30), 4)
    with pytest.raises(RibError, match="only touches a round boss") as refused:
        _web(body, [((20, 35), (80, 35))], "symmetric", 2.0)
    assert refused.value.code == "rib_line_contact"
    # A hair closer it overlaps, and a hair further it stands clear.
    for y in (34.9, 35.1):
        _web(body, [((20, y), (80, y))], "symmetric", 2.0)


def test_only_an_opening_is_called_one() -> None:
    """A corner drawn 1 mm into the 2 mm wall, 4 thick on the outside: its
    mitre would come out through the wall, and stops there instead."""
    chain: list[Line] = [((30, 38), (50, 59)), ((50, 59), (70, 38))]
    bisector = _plate((50, 59), 90, 0.0)
    legs = sum(
        _area(leg, "one_side", 4.0, clear, [*OUTSIDE, bisector])
        for leg, clear in zip(chain, [(35.0, 43.25), (65.0, 43.25)], strict=True)
    )
    _, added = _web(_tray(), chain, "one_side", 4.0)
    assert added == pytest.approx(HEIGHT * legs, rel=1e-5)
    # Drawn right through the wall, it hangs outside: no opening either.
    out: list[Line] = [((30, 38), (50, 70)), ((50, 70), (70, 38))]
    with pytest.raises(RibError) as refused:
        _web(_tray(), out, "symmetric", 2.0)
    assert refused.value.code == "rib_misses_body"


def _rib(body: Any, line: Line, side: Any = "symmetric") -> None:
    spec = RibSpec("parallel", 2.0, side, None, False)
    tool = build_rib(Plane.XZ, _lines(line), spec, body)
    join_rib(body, tool.solids, body.volume)


def test_a_rib_over_a_hole_names_the_hole() -> None:
    """An L bracket, 20 wide about the sketch plane, with a hole in its base."""
    base = Solid.make_box(40, 20, 5, Plane((0, -10, 0)))
    bracket = base.fuse(Solid.make_box(5, 20, 40, Plane((0, -10, 0)))).solids()[0]
    line: Line = ((5, 30), (30, 5))
    _rib(bracket, line)
    for radius, y in ((3.0, 0.0), (0.5, 0.0), (0.5, 0.9)):
        hole = Solid.make_cylinder(radius, 20, Plane((18, y, -5)))
        with pytest.raises(RibError, match="hole in the floor") as refused:
            _rib((bracket - hole).solids()[0], line)
        assert refused.value.code == "rib_opening"
    # Beside a base too narrow for it, half the rib's end meets nothing.
    narrow = Solid.make_box(40, 20, 5, Plane((0, 0.5, 0)))
    thin = narrow.fuse(Solid.make_box(5, 20, 40, Plane((0, -10, 0)))).solids()[0]
    with pytest.raises(RibError) as refused:
        _rib(thin, line)
    assert refused.value.code == "rib_ends_open"
