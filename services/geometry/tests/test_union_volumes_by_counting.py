"""Copies joined to a body have the volume of the union, counted without a boolean.

Bodies of unit cells, so the union is a set union and its volume a count. The blocks
sit on a coarse grid, which makes flush faces, copies exactly on top of each other and
contacts along one edge common rather than rare. The integrity guard
(:mod:`geometry.kernel.boolean_guard`) refuses a union smaller than its largest body or
larger than the sum; these also hold it to the right number in between.
"""

import random
from collections.abc import Callable

import pytest
from build123d import Plane, Pos, Solid
from geometry.kernel.boolean import BooleanDisjointError, boolean_bodies
from geometry.kernel.mirror import mirror_union
from geometry.kernel.pattern import (
    PatternDisjointError,
    circular_pattern,
    linear_pattern,
)
from geometry.kernel.types import BodyShape

Cell = tuple[int, int, int]
Cells = frozenset[Cell]
Step = Callable[[Cell], Cell]


def _block(draw: random.Random) -> tuple[BodyShape, Cells]:
    grid = ((-4, -2, 0, 2, 4), (-3, 0, 3), (0, 2, 3))
    spans = [sorted(draw.sample(places, 2)) for places in grid]
    low, high = zip(*spans, strict=True)
    size = [b - a for a, b in zip(low, high, strict=True)]
    cells = frozenset(
        (x, y, z)
        for x in range(low[0], high[0])
        for y in range(low[1], high[1])
        for z in range(low[2], high[2])
    )
    return Pos(*low) * Solid.make_box(*size), cells


def _lumps(cells: Cells) -> int:
    """How many pieces *cells* are, joined through faces only."""
    left, count = set(cells), 0
    while left:
        count += 1
        reach = [left.pop()]
        while reach:
            x, y, z = reach.pop()
            around = {(x + d, y, z) for d in (-1, 1)} | {(x, y + d, z) for d in (-1, 1)}
            found = left & (around | {(x, y, z + d) for d in (-1, 1)})
            left -= found
            reach.extend(found)
    return count


def _body(draw: random.Random) -> tuple[BodyShape, Cells]:
    """One to three blocks in one piece."""
    body, cells = _block(draw)
    for _ in range(draw.randint(0, 2)):
        more, its = _block(draw)
        if _lumps(cells | its) == 1:
            body, cells = boolean_bodies(body, more, "union"), cells | its
    assert body.volume == pytest.approx(len(cells))
    return body, cells


def _turned(cell: Cell, quarters: int) -> Cell:
    x, y, z = cell
    for _ in range(quarters):
        x, y = -y - 1, x
    return x, y, z


@pytest.mark.parametrize("seed", range(40))
@pytest.mark.parametrize("how", ["row", "ring", "mirror", "combine"])
def test_a_union_has_the_counted_volume_or_is_refused(how: str, seed: int) -> None:
    draw = random.Random(f"{how} {seed}")
    body, cells = _body(draw)
    made: Callable[[], BodyShape]
    if how == "row":
        step, count = draw.choice((1, 2, 3, 4, 6, 8)), draw.choice((2, 3, 4))
        made = lambda: linear_pattern(body, (1, 0, 0), step, count)  # noqa: E731
        union = {(x + i * step, y, z) for x, y, z in cells for i in range(count)}
    elif how == "ring":
        count = draw.choice((2, 4))
        made = lambda: circular_pattern(body, (0, 0, 0), (0, 0, 1), 360.0, count)  # noqa: E731
        union = {_turned(c, i * 4 // count) for c in cells for i in range(count)}
    elif how == "mirror":
        made = lambda: mirror_union(body, Plane.YZ)  # noqa: E731
        union = cells | {(-x - 1, y, z) for x, y, z in cells}
    else:
        other, its = (body, cells) if seed % 10 == 0 else _body(draw)
        made = lambda: boolean_bodies(body, other, "union")  # noqa: E731
        union = cells | its
    pieces = _lumps(frozenset(union))
    try:
        volume = made().volume
    except (PatternDisjointError, BooleanDisjointError):
        assert pieces > 1, "one piece, and refused as several"
    else:
        assert volume == pytest.approx(len(union), rel=1e-9)
        assert pieces == 1 or how == "mirror"
