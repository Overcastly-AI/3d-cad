"""A web line drawn short of another web, near that web's tip (RIB-SHORT-ARM-TIP).

Only part of its width used to find the other web, and the rest ran on as a wall
across the next compartment. The rule goes by the arm's line: it meets the other
web's metal, a tee; it grazes or passes the tip while its width still catches, an
L corner; nothing catches, and both run on. (docs/RESEARCH.md §34.)

The areas are worked by hand in a tray whose inside is x 2..98, y 2..58, with a
stem on x = 50 from y = 10 up to its tip at y = 40.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportPrivateUsage=false

import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_rib_landings as landings
from build123d import Vector, export_step, import_step
from geometry.features.tree import reset_rebuild_cache
from test_rib import _evaluate, _web, line
from test_rib_joints import HEIGHT, SIDES, Line, _reach, _tray

STEM: Line = ((50, 10), (50, 40))
T = 2.0


def _level(side: str, y: float, right: bool, e: float) -> tuple[str, float]:
    """What a level arm at *y* makes of the stem, and the area where a draft has
    moved each flank out by *e*. Both lines run up or right, so their left is
    the smaller x and the greater y."""
    left, away = _reach(side, T)
    wide = T + 2 * e
    arm = 48 - away - e if right else 48 - left - e
    if y < 40 or (y == 40 and left == 0):  # its line, or all of it, on the stem
        return "tee", (56 + arm) * wide
    if y == 40 or y - away < 40:
        return "corner", (y + left + e - 2 + arm) * wide
    return "cross", (56 + 96) * wide - wide**2


@pytest.mark.parametrize("draft", [0.0, 5.0])
@pytest.mark.parametrize("right", [True, False])
@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("above", [-2.0, -0.9, -0.4, 0.0, 0.4, 0.9, 1.0, 2.0])
def test_a_short_arm_near_a_tip(
    above: float, side: str, right: bool, draft: float
) -> None:
    y = 40 + above
    arm: Line = ((55, y), (80, y)) if right else ((20, y), (45, y))
    _, added = landings._web(_tray(), [STEM, arm], side, T, draft)
    area = landings._mean(lambda e: _level(side, y, right, e)[1], draft)
    assert added == pytest.approx(HEIGHT * area, rel=1e-7)


def test_every_outcome_is_in_that_table() -> None:
    kinds = {
        _level(side, 40 + a, True, 0.0)[0] for side in SIDES for a in (-1, 0, 0.5, 2)
    }
    assert kinds == {"tee", "corner", "cross"}


@pytest.mark.parametrize("draft", [0.0, 5.0])
@pytest.mark.parametrize("degrees", [-45, -20, 35, 50])
@pytest.mark.parametrize("gap", [0.5, 1.0, 6.0])
def test_a_slanted_corner_is_mitred(
    gap: float, degrees: float, draft: float, tmp_path: Path
) -> None:
    """Both lines pass each other's tip, less than half a thickness off, and meet
    ahead of it at (50, top). The two mitred bands are as long as their centre
    lines on the average, whatever the corner's angle."""
    a = math.radians(degrees)
    top = 40 + (0.95 / math.cos(a) if degrees > 0 else 0.05 + math.tan(-a))
    meet = (50.0, top)
    arm = (landings._go(meet, degrees, gap), landings._go(meet, degrees, 18))
    joined, added = landings._web(_tray(), [STEM, arm], "symmetric", T, draft)
    reach = min(
        48 / math.cos(a),
        ((58 if degrees > 0 else 2) - top) / math.sin(a),
    )
    length = top - 2 + reach
    area = landings._mean(lambda e: length * (T + 2 * e), draft)
    assert added == pytest.approx(HEIGHT * area, rel=1e-6)
    export_step(joined, tmp_path / "part.step")
    back = import_step(tmp_path / "part.step").solids()
    assert len(back) == 1
    assert back[0].volume == pytest.approx(joined.volume, rel=1e-7)


def test_an_arm_already_clear_of_a_tip_runs_on() -> None:
    """Its square end is drawn above the stem, so it catches nothing: the stem
    stops at it. The centre lines, less the stem's bit up to its lower side."""
    a = math.radians(50)
    top = 40.05 + math.tan(a)
    arm = ((50.0, top), landings._go((50.0, top), -50, 18))
    _, added = landings._web(_tray(), [STEM, arm], "symmetric", T)
    through = 56 / math.sin(a)
    area = T * (through + top - 2 - 1 / math.cos(a))
    assert added == pytest.approx(HEIGHT * area, rel=1e-7)


@pytest.mark.parametrize("y", [38.0, 39.6, 40.0])
def test_arms_on_both_sides_of_a_tip_make_a_crossing(y: float) -> None:
    """No corner has room for two: both stop at the stem, and it runs on."""
    arms: list[Line] = [((55, y), (80, y)), ((20, y), (45, y))]
    _, added = landings._web(_tray(), [STEM, *arms], "symmetric", T)
    assert added == pytest.approx(HEIGHT * ((56 + 96) * T - T**2), rel=1e-9)


def test_nearly_alongside_one_stops_at_the_other() -> None:
    """Two lines 11 degrees apart, headed for the same wall, do not close in a
    point short of it."""
    lines: list[Line] = [((80, 30), (32, 30)), ((80, 39.5), (32.34, 30.6))]
    joined, _ = landings._web(_tray(), lines, "symmetric", 3.0)
    assert joined.is_inside(Vector(2.5, 30, 10))


def test_an_arm_drawn_out_past_a_tip_runs_on() -> None:
    """Drawn past the stem, it is the stem that stops."""
    arm: Line = ((40, 40.5), (80, 40.5))
    _, added = landings._web(_tray(), [STEM, arm], "symmetric", T)
    assert added == pytest.approx(HEIGHT * (96 * T + 37.5 * T), rel=1e-9)


@pytest.mark.parametrize("above", [-0.4, 0.4])
def test_the_faces_keep_their_names(above: float) -> None:
    """The feature in a part: every face named, and the same twice."""
    lines = [
        line("e1", (50, 10), (50, 40)),
        line("e2", (55, 40 + above), (80, 40 + above)),
    ]
    seen: list[tuple[bytes | None, list[str]]] = []
    for _ in range(2):
        reset_rebuild_cache()
        evaluation = _evaluate(_web(lines, thickness_mm=T))
        assert evaluation.result.features[-1].status == "ok"
        seen.append((evaluation.glb, sorted(map(str, evaluation.face_names()))))
    assert seen[0] == seen[1]
    for side in ("left:e1", "right:e1", "left:e2", "right:e2"):
        assert any(side in name for name in seen[0][1]), side
