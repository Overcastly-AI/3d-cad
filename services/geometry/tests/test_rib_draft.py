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

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_rib_landings as landings
from build123d import Edge, Plane, Solid, Vector, Wire, export_step, import_step
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from geometry.kernel.rib_errors import MAX_RIB_LINES, RibError
from loft_wire.sketch import Point2D, SketchArc
from numpy.polynomial.legendre import leggauss
from test_rib_joints import (
    HEIGHT,
    SIDES,
    STEM,
    Line,
    Point,
    _check_manifold,
    _lattice,
    _lines,
    _meet,
    _midline,
    _reach,
    _taken,
    _to_wall,
    _tray,
)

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


# --- ends and corners on walls, dividers, bosses and earlier webs -----------


def _spread(case: landings.Case, draft: float, legs: Any) -> float:
    """The integral over depth of the sliced areas (Gauss, eight levels)."""
    nodes, weights = leggauss(8)
    rate = math.tan(math.radians(draft))
    total = 0.0
    for node, weight in zip(nodes, weights, strict=True):
        e = HEIGHT * (float(node) + 1) / 2 * rate
        total += float(weight) / 2 * legs(e)
    return total * HEIGHT


