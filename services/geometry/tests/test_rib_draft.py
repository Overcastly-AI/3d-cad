"""Draft on Rib and Web (RIB-DRAFT): a rib that widens toward its foot.

The expected volumes never ask the kernel. A drafted web is a stack of plain
ones: at a depth h its two flanks stand h tan(draft) further out, and its section
there is the section :mod:`test_rib_joints` and :mod:`test_rib_landings` work
out by hand for a web of that width. The volume is the integral of those
sections. A section is a quadratic in h where its corners do not change, so
three levels (Simpson) give it exactly; where a slice moves from one obstacle to
another, more levels give it closely.

Every joined body must have two faces at every edge, and survive STEP.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportPrivateUsage=false

import math
import random
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_rib_landings as landings
from build123d import (
    Face,
    Location,
    Plane,
    Solid,
    Vector,
    Wire,
    export_step,
    import_step,
)
from geometry.features.tree import reset_rebuild_cache
from geometry.kernel import measure_shape
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from geometry.kernel.rib_errors import MAX_RIB_LINES, MAX_STEEP_LINES, RibError
from loft_wire.sketch import Point2D, SketchArc
from test_rib import SLOPE, _cavity, _evaluate, _web, fid, line
from test_rib import _bracket as _bracket_tree
from test_rib_joints import (
    HEIGHT,
    SIDES,
    STEM,
    Line,
    Point,
    _check_manifold,
    _half_segment,
    _lattice,
    _lines,
    _meet,
    _midline,
    _reach,
    _to_wall,
    _tray,
)
from test_rib_preview import _preview, _soup_volume

ANGLES = (0.5, 3.0, 10.0)


def _joined(
    entities: list[Any],
    side: Any,
    draft: float,
    t: float = 2.0,
    body: Any = None,
    plane: Plane | None = None,
    **more: Any,
) -> tuple[Any, float]:
    body = body or _tray()
    options: dict[str, Any] = {"direction": "normal", "depth": None, "flip": False}
    spec = RibSpec(thickness=t, side=side, draft=draft, **(options | more))
    tool = build_rib(plane or Plane((0, 0, 20)), entities, spec, body)
    joined = join_rib(body, tool.solids, body.volume).shape
    _check_manifold(joined)
    return joined, joined.volume - body.volume


def _stacked(
    section: Callable[[float], float], draft: float, height: float = HEIGHT
) -> float:
    """The volume whose section, where each flank has moved out by e, is
    ``section(e)``: exact for a quadratic."""
    e = height * math.tan(math.radians(draft))
    return height * (section(0.0) + 4 * section(e / 2) + section(e)) / 6


# --- where the lines of a web meet ------------------------------------------


def _tee(arm: Line, side: str, t: float, e: float) -> float:
    left, right = _reach(side, t)
    toward = 1.0 if arm[1][0] > arm[0][0] else -1.0
    near_face = STEM[0][0] + (right + e if toward > 0 else -left - e)
    p, d = _midline(arm, side, t)
    out = (d[0] * toward, d[1] * toward)
    wide = t + 2 * e
    return 56 * wide + wide * (_to_wall(p, out) - (near_face - p[0]) / out[0])


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("draft", ANGLES)
@pytest.mark.parametrize("toward", [1, -1])
@pytest.mark.parametrize("degrees", [-35, -26.565, 0, 10, 35])
def test_a_drafted_tee_closes(
    degrees: float, toward: int, draft: float, side: str
) -> None:
    angle = math.radians(degrees)
    end = (30 + toward * 15 * math.cos(angle), 30 + 15 * math.sin(angle))
    arm = ((30.0, 30.0), end)
    _, added = _joined(_lines(STEM, arm), side, draft)
    expected = _stacked(lambda e: _tee(arm, side, 2.0, e), draft)
    assert added == pytest.approx(expected, rel=1e-9)


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("draft", ANGLES)
@pytest.mark.parametrize("degrees", [-140, -90, -20, 20, 60, 90, 120, 140])
def test_a_drafted_corner_closes(degrees: float, draft: float, side: str) -> None:
    turn = math.radians(degrees)
    corner = (50.0, 30.0)
    along = (math.cos(turn), math.sin(turn))
    tip = (50 + 12 * along[0], 30 + 12 * along[1])
    left, right = _reach(side, 2.0)
    m = (left - right) / 2
    p, q = (50.0, 30.0 + m), (50 - along[1] * m, 30 + along[0] * m)
    midlines = 48 + _meet(p, (1, 0), q, along)
    midlines += _to_wall(q, along) - _meet(q, along, p, (1, 0))
    _, added = _joined(_lines(((20, 30), corner), (corner, tip)), side, draft)
    expected = _stacked(lambda e: (2 + 2 * e) * midlines, draft)
    assert added == pytest.approx(expected, rel=1e-9)


@pytest.mark.parametrize("draft", [0.001, 0.01, 0.1])
def test_a_corner_that_hardly_turns_hardly_drafted(draft: float) -> None:
    """Its outside mitre is thinner than the kernel can tell apart: left out."""
    for y in (30.0001, 30.2):
        lines = _lines(((20, 30), (50, 30)), ((50, 30), (80, y)))
        _, plain = _joined(lines, "one_side", 0.0)
        _, added = _joined(lines, "one_side", draft)
        more = _stacked(lambda e: 96 * 2 * e, draft)
        assert added - plain == pytest.approx(more, rel=1e-3)


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("draft", ANGLES)
@pytest.mark.parametrize("degrees", [20, 50, 90, 130])
def test_a_drafted_crossing_closes(degrees: float, draft: float, side: str) -> None:
    angle = math.radians(degrees)
    c, s = 14 * math.cos(angle), 14 * math.sin(angle)
    flat, slant = ((35.0, 30.0), (65.0, 30.0)), ((50 - c, 30 - s), (50 + c, 30 + s))
    p, d = _midline(slant, side, 2.0)
    length = _to_wall(p, d) + _to_wall(p, (-d[0], -d[1]))

    def section(e: float) -> float:
        wide = 2 + 2 * e
        return wide * (96 + length) - wide**2 / math.sin(angle)

    _, added = _joined(_lines(flat, slant), side, draft)
    assert added == pytest.approx(_stacked(section, draft), rel=1e-9)


@pytest.mark.parametrize("draft", [1.0, 3.0])
def test_a_drafted_arc_lands_on_a_stem(draft: float) -> None:
    """The arc of test_rib_joints: radii 9..11 about a point 6 short of the
    stem's near face, then 18 straight on down to the wall."""
    arc = SketchArc(
        kind="arc",
        id="arm",
        center=Point2D(x=25, y=20),
        start=Point2D(x=35, y=20),
        end=Point2D(x=30, y=20 + math.sqrt(75)),
    )

    def section(e: float) -> float:
        bend = _half_segment(11 + e, 6 + e) - _half_segment(9 - e, 6 + e)
        return (2 + 2 * e) * (56 + 18) + bend

    _, added = _joined([*_lines(STEM), arc], "symmetric", draft)
    assert added == pytest.approx(HEIGHT * landings._mean(section, draft), rel=1e-9)


def _strips(lines: list[Line], t: float, e: float) -> float:
    """The area the endless strips about *lines* cover in the cavity, none of
    them steep: at each x, the union of their spans of y."""
    count = 20_000
    x = 2 + 96 * (np.arange(count) + 0.5) / count
    spans: list[Any] = []
    for (a, b), (c, d) in lines:
        slope = (d - b) / (c - a)
        half = (t / 2 + e) * math.hypot(1, slope)
        mid = b + slope * (x - a)
        spans.append((np.clip(mid - half, 2, 58), np.clip(mid + half, 2, 58)))
    lows = np.stack([low for low, _ in spans])
    highs = np.stack([high for _, high in spans])
    order = np.argsort(lows, axis=0)
    lows = np.take_along_axis(lows, order, axis=0)
    highs = np.take_along_axis(highs, order, axis=0)
    covered, top = np.zeros(count), np.full(count, 2.0)
    for low, high in zip(lows, highs, strict=True):
        covered += np.maximum(0.0, high - np.maximum(low, top))
        top = np.maximum(top, high)
    return float(covered.sum()) * 96 / count


@pytest.mark.parametrize("seed", range(8))
def test_a_drafted_net_of_crossing_webs(seed: int) -> None:
    """No two ends are near each other, so that every line runs to the walls."""
    rng = random.Random(f"net{seed}")
    ends = [10.0, 20.0, 30.0, 40.0, 50.0]
    lines: list[Line] = [
        ((rng.uniform(4, 6), a), (rng.uniform(94, 96), b + rng.uniform(-1, 1)))
        for a, b in zip(ends, rng.sample(ends, 5), strict=True)
    ]
    draft, t = rng.choice([0.5, 1.0, 3.0]), rng.choice([1.0, 2.0])
    _, added = _joined(_lines(*lines), "symmetric", draft, t)
    mean = landings._mean(lambda e: _strips(lines, t, e), draft)
    assert added == pytest.approx(HEIGHT * mean, rel=1e-5)


def test_the_largest_drafted_lattice_is_built_in_time() -> None:
    entities, _ = _lattice(MAX_RIB_LINES)
    across = round(0.6 * MAX_RIB_LINES)
    along = MAX_RIB_LINES - across

    def section(e: float) -> float:
        wide = 1 + 2 * e
        whole = 56 * across + 96 * along
        return wide * whole - wide**2 * across * along

    start = time.process_time()
    _, added = _joined(entities, "symmetric", 1.0, 1.0)
    assert time.process_time() - start < 60
    assert added == pytest.approx(_stacked(section, 1.0), rel=1e-9)


def test_a_dense_web_with_a_steep_draft_is_refused_at_once() -> None:
    entities, _ = _lattice(MAX_STEEP_LINES + 1)
    start = time.process_time()
    with pytest.raises(RibError, match=r"26 lines.*at most 25") as refused:
        _joined(entities, "symmetric", 12.0, 1.0)
    assert time.process_time() - start < 2
    assert refused.value.code == "rib_too_many_lines"


# --- ends and corners on walls, dividers, bosses and earlier webs -----------


@pytest.mark.parametrize("seed", range(8))
@pytest.mark.parametrize("draft", [1.0, 5.0])
@pytest.mark.parametrize("kind", ["divider", "web", "post"])
def test_a_drafted_end_stops_at_the_first_metal(
    kind: str, draft: float, seed: int, tmp_path: Path
) -> None:
    case = landings._end_case(kind, random.Random(f"{kind}{seed}"), draft)
    landings._run(case, tmp_path / "part.step", draft, 1e-4)


@pytest.mark.parametrize("seed", range(8))
@pytest.mark.parametrize("draft", [1.0, 5.0])
@pytest.mark.parametrize("kind", ["outer", "divider"])
def test_a_drafted_corner_on_a_wall_joins_it(
    kind: str, draft: float, seed: int, tmp_path: Path
) -> None:
    case = landings._corner_case(kind, random.Random(f"{kind}{seed}"), draft)
    landings._run(case, tmp_path / "part.step", draft, 1e-4)


@pytest.mark.parametrize(
    ("kind", "width", "side", "t", "apex", "draft", "depth"),
    [
        ("divider", 1.0, "symmetric", 1.5, 60, 20.0, 0.0),
        ("divider", 1.5, "symmetric", 1.0, 40, 30.0, 0.75),
        ("divider", 1.0, "one_side", 1.0, 80, 30.0, 0.5),
        ("outer", 2.0, "one_side", 1.0, 40, 10.0, 0.0),
        ("outer", 2.0, "symmetric", 1.0, 100, 30.0, 1.0),
    ],
)
def test_a_wide_foot_leaves_nothing_behind_its_wall(
    kind: str,
    width: float,
    side: str,
    t: float,
    apex: float,
    draft: float,
    depth: float,
) -> None:
    """A V with its tip *depth* into a wall whose near face is at y = 40, or 58
    for the tray's own. Behind the wall the corner's square ends come out as
    before, but on feet many times the web's thickness wide: they were taken for
    a strip the wall had cut off lengthwise, and stayed."""
    face = 40.0 if kind == "divider" else 58.0
    middle = (50.0, face + width / 2)
    body = _tray() if kind == "outer" else landings._divided(middle, 0, width)
    tip = (50.0, face + depth)
    ends = [landings._go(tip, 270 + turn * apex / 2, 20) for turn in (-1, 1)]
    clear = [landings._go(tip, 270 + turn * apex / 2, 32) for turn in (-1, 1)]
    chain: list[Line] = [(ends[0], tip), (tip, ends[1])]
    walls = [
        *landings.OUTSIDE,
        landings._plate(middle, 0, width),
        landings._plate(tip, 90, 0.0),
    ]

    def section(e: float) -> float:
        return sum(
            landings._area(leg, side, t, at, walls, e)
            for leg, at in zip(chain, clear, strict=True)
        )

    area = landings._mean(section, draft)
    landings._run((body, chain, side, t, area, set()), None, draft, 1e-4)


def test_a_corner_that_reaches_its_wall_only_lower_down() -> None:
    """Drawn into a divider, its outside mitre comes back out on the near side
    only where the draft has widened it; that piece owns none of the top."""
    case = landings._corner_case("divider", random.Random("cdivider1250"), 5.0)
    assert landings._run(case, None, 5.0) == "exact"


# --- a rib in the sketch plane ----------------------------------------------


def _bracket(width: float = 20.0) -> Solid:
    """Base 40 x 5 and wall 5 x 40, *width* deep about the XZ plane."""
    base = Solid.make_box(40, width, 5, Plane((0, -width / 2, 0)))
    wall = Solid.make_box(5, width, 40, Plane((0, -width / 2, 0)))
    return base.fuse(wall).solids()[0]


def _under(outline: list[Point], ridge: Point) -> tuple[float, float]:
    """The area of a polygon (x, z), and how deep its centroid is below *ridge*
    along (-1, -1): the way a rib on a 45 degree chord grows."""
    area = mx = mz = 0.0
    for (a, b), (c, d) in zip(outline, [*outline[1:], outline[0]], strict=True):
        cross = a * d - c * b
        area += cross / 2
        mx, mz = mx + (a + c) * cross / 6, mz + (b + d) * cross / 6
    x, z = mx / area, mz / area
    return abs(area), (ridge[0] - x + ridge[1] - z) / math.sqrt(2)


#: Each rib's line, and the outline it fills. The thickness grows evenly with the
#: depth below the line's highest point, so the volume is the area times the
#: thickness at the outline's centroid.
PLANAR: dict[str, tuple[list[Line], list[Point], Point]] = {
    "slope": ([((5, 30), (30, 5))], [(5, 30), (5, 5), (30, 5)], (5, 30)),
    "short of the walls": (
        [((10, 25), (20, 15))],
        [(5, 30), (5, 5), (30, 5)],
        (5, 30),
    ),
    "bulging": (
        [((5, 30), (22, 22)), ((22, 22), (30, 5))],
        [(5, 30), (5, 5), (30, 5), (22, 22)],
        (22, 22),
    ),
    "hollow": (
        [((5, 30), (12, 12)), ((12, 12), (30, 5))],
        [(5, 30), (5, 5), (30, 5), (12, 12)],
        (5, 30),
    ),
}


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("draft", ANGLES)
@pytest.mark.parametrize("kind", list(PLANAR))
def test_a_drafted_rib_in_a_bracket(
    kind: str, draft: float, side: str, tmp_path: Path
) -> None:
    lines, outline, ridge = PLANAR[kind]
    area, deep = _under(outline, ridge)
    joined, added = _joined(
        _lines(*lines),
        side,
        draft,
        body=_bracket(),
        plane=Plane.XZ,
        direction="parallel",
    )
    rate = math.tan(math.radians(draft))
    assert added == pytest.approx(area * (2 + 2 * deep * rate), rel=1e-9)
    export_step(joined, tmp_path / "part.step")
    back = import_step(tmp_path / "part.step").solids()
    assert len(back) == 1
    assert back[0].volume == pytest.approx(joined.volume, rel=1e-9)


@pytest.mark.parametrize("draft", ANGLES)
def test_a_drafted_rib_under_an_arc(draft: float) -> None:
    """A quarter disc of radius 20 about the inside corner; the highest point is
    20 from it, the centroid 4 sqrt(2) r / 3 pi."""
    arc = SketchArc(
        kind="arc",
        id="e1",
        center=Point2D(x=5, y=5),
        start=Point2D(x=25, y=5),
        end=Point2D(x=5, y=25),
    )
    _, added = _joined(
        [arc],
        "symmetric",
        draft,
        body=_bracket(),
        plane=Plane.XZ,
        direction="parallel",
    )
    deep = 20 - 80 * math.sqrt(2) / (3 * math.pi)
    rate = math.tan(math.radians(draft))
    assert added == pytest.approx(math.pi * 100 * (2 + 2 * deep * rate), rel=1e-9)


@pytest.mark.parametrize("draft", ANGLES)
def test_a_drafted_strut_of_fixed_depth(draft: float) -> None:
    d = 3 * math.sqrt(2)
    outline: list[Point] = [(5, 30), (5, 30 - d), (30 - d, 5), (30, 5)]
    area, deep = _under(outline, (5, 30))
    _, added = _joined(
        _lines(((5, 30), (30, 5))),
        "symmetric",
        draft,
        body=_bracket(),
        plane=Plane.XZ,
        direction="parallel",
        depth=3.0,
    )
    rate = math.tan(math.radians(draft))
    assert added == pytest.approx(area * (2 + 2 * deep * rate), rel=1e-9)


# --- a web's other options --------------------------------------------------

ACROSS: Line = ((30, 10), (30, 50))


@pytest.mark.parametrize("draft", ANGLES)
def test_a_drafted_web_of_fixed_depth(draft: float) -> None:
    _, added = _joined(_lines(ACROSS), "symmetric", draft, depth=5.0)
    expected = _stacked(lambda e: 56 * (2 + 2 * e), draft, 5.0)
    assert added == pytest.approx(expected, rel=1e-9)


@pytest.mark.parametrize("draft", ANGLES)
def test_a_flipped_web_widens_toward_its_roof(draft: float) -> None:
    """The tray stood on its rim: the web grows up to what was its floor."""
    body = _tray().moved(Location((0, 60, 30), (180, 0, 0))).solids()[0]
    joined, added = _joined(
        _lines(ACROSS), "symmetric", draft, body=body, plane=Plane.XY, flip=True
    )
    expected = _stacked(lambda e: 56 * (2 + 2 * e), draft, 28.0)
    assert added == pytest.approx(expected, rel=1e-9)
    foot = 1 + 28 * math.tan(math.radians(draft))
    assert joined.is_inside(Vector(30 + foot - 0.01, 30, 27.99))
    assert not joined.is_inside(Vector(30 + foot - 0.01, 30, 26.0 - 0.2 / foot))


@pytest.mark.parametrize("angle", [0.0, 23.0, 137.0])
@pytest.mark.parametrize("direction", ["parallel", "normal"])
def test_a_drafted_rib_in_a_drafted_round_pocket(angle: float, direction: Any) -> None:
    """The pocket cut down to an endless bar with a trapezoid for a section: a
    solid that never asks where a wall, a round or the floor is."""
    pocket = _cavity(100, 60, 30, 1.5, 4)
    block = Solid.make_box(120, 80, 33, Plane((-60, -40, -3)))
    body = (block - pocket).solids()[0]
    turn = math.radians(angle)
    along = Vector(math.cos(turn), math.sin(turn), 0)
    across = along.cross(Vector(0, 0, 1))
    at = Vector(7, -5, 0)
    if direction == "normal":
        plane = Plane((0, 0, 18.5))
        a, b = at - along * 6, at + along * 9
        ends: Line = ((a.X, a.Y), (b.X, b.Y))
    else:
        plane = Plane(at, x_dir=along, z_dir=across)
        ends = ((-6.0, 18.5), (9.0, 18.5))
    foot = 0.6 + 19.5 * math.tan(math.radians(2))
    corners = [(-0.6, 18.5), (0.6, 18.5), (foot, -1.0), (-foot, -1.0)]
    section = [at + along * -200 + across * y + Vector(0, 0, z) for y, z in corners]
    bar = Solid.extrude(Face(Wire.make_polygon(section)), along * 400)
    common = pocket & bar
    assert common is not None
    expected = measure_shape(common.solids()[0]).volume
    spec = RibSpec(direction, 1.2, "symmetric", None, False, 2.0)
    tool = build_rib(plane, _lines(ends), spec, body)
    added = sum(measure_shape(s).volume for s in tool.solids)
    assert added == pytest.approx(expected, rel=1e-8)
    joined = measure_shape(join_rib(body, tool.solids, body.volume).shape).volume
    assert joined == pytest.approx(measure_shape(body).volume + expected, rel=1e-8)


# --- thickness at the base --------------------------------------------------


@pytest.mark.parametrize("side", SIDES)
def test_a_webs_thickness_at_its_base(side: str) -> None:
    """3 thick on the floor, 18 down: 3 - 36 tan(2) at the line, whose one-sided
    top still stands on its own side of it."""
    rate = math.tan(math.radians(2))
    joined, added = _joined(_lines(ACROSS), side, 2.0, 3.0, at_base=True)
    assert added == pytest.approx(56 * 18 * (3 - 18 * rate), rel=1e-9)
    top = 3 - 36 * rate
    left, right = _reach(side, top)
    for x, inside in (
        (30 - left - 0.01, False),
        (30 - left + 0.01, True),
        (30 + right - 0.01, True),
        (30 + right + 0.01, False),
    ):
        assert joined.is_inside(Vector(x, 30, 19.9999)) == inside


def test_a_ribs_thickness_at_its_base() -> None:
    """The base of a gusset is its inside corner, 25 / sqrt(2) below the line."""
    area, deep = _under([(5, 30), (5, 5), (30, 5)], (5, 30))
    rate = math.tan(math.radians(2))
    _, added = _joined(
        _lines(((5, 30), (30, 5))),
        "symmetric",
        2.0,
        3.0,
        _bracket(),
        Plane.XZ,
        direction="parallel",
        at_base=True,
    )
    top = 3 - 2 * 25 / math.sqrt(2) * rate
    assert added == pytest.approx(area * (top + 2 * deep * rate), rel=1e-9)


# --- refusals ---------------------------------------------------------------


@pytest.mark.parametrize("direction", ["normal", "parallel"])
def test_a_draft_that_leaves_no_top_is_refused(direction: str) -> None:
    web = direction == "normal"
    with pytest.raises(RibError, match="no thickness left") as refused:
        _joined(
            _lines(ACROSS if web else ((5, 30), (30, 5))),
            "symmetric",
            5.0,
            2.0,
            _tray() if web else _bracket(),
            None if web else Plane.XZ,
            direction=direction,
            at_base=True,
        )
    assert refused.value.code == "rib_draft_too_steep"
    # 2 thick at the base: 18 deep, atan(1 / 18); 25 / sqrt(2), atan(1 / 17.68).
    assert f"under {3.18 if web else 3.24} degrees" in str(refused.value)


def test_a_foot_wider_than_its_base_is_refused() -> None:
    """A 20 wide bracket: 8 thick at the line, 28.4 at the inside corner."""
    options: dict[str, Any] = {"body": _bracket(), "plane": Plane.XZ}
    slope = _lines(((5, 30), (30, 5)))
    _joined(slope, "symmetric", 10.0, 8.0, direction="parallel", **options)
    with pytest.raises(RibError, match="smaller draft"):
        _joined(slope, "symmetric", 30.0, 8.0, direction="parallel", **options)


def test_a_foot_wider_than_the_boss_it_ends_on_is_refused() -> None:
    body = landings._posted((50, 30), 3)
    for end in (47.0, 44.0):  # on the boss, and short of it
        entities = _lines(((20, 30), (end, 30)))
        _joined(entities, "symmetric", 2.0, body=body)
        with pytest.raises(RibError, match="foot is wider than") as refused:
            _joined(entities, "symmetric", 10.0, body=body)
        assert refused.value.code == "rib_ends_open"


def test_an_arc_too_tight_for_the_draft_is_refused() -> None:
    """Radius 4, 1 inside the line and 18 deep: it closes up at 9.5 degrees."""
    arc = SketchArc(
        kind="arc",
        id="e1",
        center=Point2D(x=50, y=30),
        start=Point2D(x=54, y=30),
        end=Point2D(x=46, y=30),
    )
    _joined([arc], "symmetric", 9.0)
    with pytest.raises(RibError, match="fold over") as refused:
        _joined([arc], "symmetric", 10.0)
    assert refused.value.code == "rib_draft_too_steep"


def test_a_rib_that_thins_out_on_its_way_to_the_wall_is_refused() -> None:
    """A hollow line drawn short: carried on, it rises above its highest point
    until nothing is left of 0.2 mm."""
    entities = _lines(((10, 17), (12, 12)), ((12, 12), (17, 10)))
    options: dict[str, Any] = {"body": _bracket(), "plane": Plane.XZ}
    _joined(entities, "symmetric", 0.5, 0.2, direction="parallel", **options)
    with pytest.raises(RibError, match="thins out") as refused:
        _joined(entities, "symmetric", 3.0, 0.2, direction="parallel", **options)
    assert refused.value.code == "rib_draft_too_steep"


# --- the feature ------------------------------------------------------------


def _faces(features: list[Any]) -> tuple[bytes | None, set[str]]:
    reset_rebuild_cache()
    evaluation = _evaluate(features)
    assert evaluation.result.features[-1].error is None
    own = f"{fid(22)}:"
    return evaluation.glb, {
        n for n in evaluation.face_names() if n and n.startswith(own)
    }


def test_a_draft_of_nothing_is_the_plain_web() -> None:
    """Zero, whatever the thickness is measured at, is a web saved without."""
    entities = [line("e1", (30, 10), (30, 50)), line("e2", (30, 30), (70, 20))]
    old = _faces(_web(entities))
    for at in ("top", "base"):
        assert _faces(_web(entities, draft_angle_deg=0.0, thickness_at=at)) == old


def test_a_draft_keeps_every_faces_name() -> None:
    entities = [line("e1", (30, 10), (30, 50)), line("e2", (30, 30), (70, 20))]
    plain, drafted = (_faces(_web(entities, draft_angle_deg=d)) for d in (0.0, 2.0))
    assert drafted[1] == plain[1]
    assert drafted[0] != plain[0]


def test_the_preview_shows_the_draft() -> None:
    """A 25 x 25 right triangle, 2 thick at the line, D = 25 / sqrt(2) deep."""
    preview = _preview(_bracket_tree(SLOPE, draft_angle_deg=2.0))
    assert preview.error is None
    foot = 25 / math.sqrt(2) * math.tan(math.radians(2))
    expected = 312.5 * (2 + 2 * foot / 3)
    assert preview.volume_mm3 == pytest.approx(expected, rel=1e-9)
    assert _soup_volume(preview.triangles) == pytest.approx(expected, rel=1e-6)
    across = preview.triangles[1::3]
    assert max(across) - min(across) == pytest.approx(2 + 2 * foot, rel=1e-6)


def test_a_vanishing_top_is_refused_in_the_preview_too() -> None:
    steep = {"draft_angle_deg": 10.0, "thickness_at": "base"}
    preview = _preview(_bracket_tree(SLOPE, **steep))
    assert preview.error is not None
    assert preview.error.code == "rib_draft_too_steep"
    assert preview.triangles == []
