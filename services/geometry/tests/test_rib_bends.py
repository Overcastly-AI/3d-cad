"""Web lines whose ends nearly meet: two that face each other, and three or four
that crowd one place (RIB-WEB, docs/RESEARCH.md §34).

The areas are worked by hand in a tray whose inside is x 2..98, y 2..58.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportPrivateUsage=false

import itertools
import math
import random
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_rib_landings as landings
from build123d import Solid, export_step, import_step
from geometry.features.tree import reset_rebuild_cache
from geometry.kernel.rib_errors import RibError
from test_rib import _evaluate, _web, line
from test_rib_joints import HEIGHT, SIDES, Line, _check_manifold, _tray

#: Ends in a ring, each headed for the next: this one crashed.
THREE_ENDS: list[Line] = [
    ((49.3, 30), (45.4, 48.5)),
    ((49.2, 29.5), (29.9, 29.7)),
    ((50.8, 29.4), (69.1, 25.7)),
]
#: The area of its three bands, each from wall to wall, where they cross counted
#: once: worked out apart from the kernel (shapely, as polygons).
RING_AREA = 476.1720215
#: One wall with a bend of 6 degrees, drawn with a gap: refused as too short.
SLIGHT_BEND: list[Line] = [((50, 30), (69.89, 32.09)), ((49.7, 30), (31.7, 30))]


def _bent(degrees: float) -> float:
    """The centre line from the left wall to (50, 30) and on, turned, to the
    right wall (or the back one). A symmetric web's area is that times its
    thickness: what a slanted wall takes off one side it adds on the other."""
    a = math.radians(degrees)
    return 48 + min(48 / math.cos(a), 28 / math.sin(a) if a else math.inf)


def test_three_ends_in_a_ring_are_built() -> None:
    """Three ends in one place are nobody's tee or corner: each runs on to the
    far wall, and they cross."""
    joined, added = landings._web(_tray(), THREE_ENDS, "other_side", 2.0)
    _check_manifold(joined)
    assert added == pytest.approx(HEIGHT * RING_AREA, rel=1e-7)


def test_a_slight_bend_with_a_gap_is_one_wall(tmp_path: Path) -> None:
    joined, added = landings._web(_tray(), SLIGHT_BEND, "symmetric", 3.0)
    turn = math.degrees(math.atan2(2.09, 19.89))
    assert added == pytest.approx(HEIGHT * 3 * _bent(turn), rel=1e-7)
    export_step(joined, tmp_path / "part.step")
    (back,) = import_step(tmp_path / "part.step").solids()
    assert back.volume == pytest.approx(joined.volume, rel=1e-7)


@pytest.mark.parametrize("draft", [0.0, 5.0])
@pytest.mark.parametrize("t", [1.0, 3.0])
@pytest.mark.parametrize("gap", [0.0, 0.1, 0.6, 1.2])
@pytest.mark.parametrize("degrees", [0, 0.5, 2, 5, 8, 14, 20])
def test_a_bend_with_a_gap(degrees: float, gap: float, t: float, draft: float) -> None:
    """Gaps in thicknesses, half on each side of the bend."""
    if gap == 0:
        lines: list[Line] = [((32, 30), (50, 30)), ((50, 30), (50, 30))]
        lines[1] = ((50, 30), landings._go((50, 30), degrees, 20))
    else:
        near = landings._go((50, 30), degrees, gap * t / 2)
        lines = [
            ((32, 30), (50 - gap * t / 2, 30)),
            (near, landings._go((50, 30), degrees, 20)),
        ]
    joined, added = landings._web(_tray(), lines, "symmetric", t, draft)
    _check_manifold(joined)
    area = landings._mean(lambda e: _bent(degrees) * (t + 2 * e), draft)
    assert added == pytest.approx(HEIGHT * area, rel=1e-6)


@pytest.mark.parametrize("side", SIDES)
@pytest.mark.parametrize("offset", [0.5, 1.0, 1.5])
def test_two_lines_set_off_sideways_close_with_a_jog(offset: float, side: str) -> None:
    """Level, 2 mm thick and 3 mm apart: one is drawn on to the other's end, and
    neither carries on beside it."""
    lines: list[Line] = [((20, 30), (48, 30)), ((51, 30 + offset), (80, 30 + offset))]
    joined, added = landings._web(_tray(), lines, side, 2.0)
    _check_manifold(joined)
    assert added == pytest.approx(HEIGHT * 96 * 2, rel=1e-9)


def test_lines_that_face_across_a_web_both_stop_at_it() -> None:
    """The web between them is what each is headed for."""
    lines: list[Line] = [
        ((20, 30), (48, 30)),
        ((50, 10), (50, 50)),
        ((52, 30.5), (80, 32.5)),
    ]
    joined, _ = landings._web(_tray(), lines, "symmetric", 2.0)
    _check_manifold(joined)
    a = math.atan2(2, 28)
    right = (47 / math.cos(a)) * 2
    assert joined.volume - _tray().volume == pytest.approx(
        HEIGHT * (56 * 2 + 47 * 2 + right), rel=1e-7
    )


def _ways_to_draw(lines: list[Line]) -> list[list[Line]]:
    """The same lines in every order, each drawn from either end."""
    return [
        [
            lines[k] if keep else (lines[k][1], lines[k][0])
            for k, keep in zip(p, f, strict=True)
        ]
        for p in itertools.permutations(range(len(lines)))
        for f in itertools.product((True, False), repeat=len(lines))
    ]


#: 1.6 mm apart sideways at 15 degrees, 2 mm thick: only one of the two lines
#: sees the other's square end within its own width.
SET_OFF: list[Line] = [((32, 30), (50, 30)), ((53, 31.6), (70, 27))]


@pytest.mark.parametrize(
    ("lines", "side", "t", "draft"),
    [
        (SET_OFF, "symmetric", 2.0, 0.0),
        (SET_OFF, "one_side", 3.0, 0.0),
        (SLIGHT_BEND, "symmetric", 3.0, 0.0),
        ([((20, 30), (48, 30)), ((51, 31.5), (80, 31.5))], "symmetric", 2.0, 0.0),
        ([((35.9, 42.7), (50, 30)), ((52.2, 29), (67.7, 22.2))], "symmetric", 2.0, 0.0),
        (
            [((61.2, 43.1), (50.1, 30.2)), ((35.9, 16.9), (50, 29.6))],
            "one_side",
            1.0,
            3.0,
        ),
        (
            [((50.2, 9.8), (49.3, 28.8)), ((50.3, 31.1), (55, 47.5))],
            "other_side",
            2.0,
            0.0,
        ),
    ],
)
def test_the_order_of_drawing_does_not_change_a_pair(
    lines: list[Line], side: str, t: float, draft: float
) -> None:
    """A part must not change shape because its sketch was drawn the other way."""
    whole = [
        landings._web(_tray(), drawn, side, t, draft)[1]
        for drawn in _ways_to_draw(lines)
    ]
    assert whole == pytest.approx([whole[0]] * 8, rel=1e-7)


def test_lines_set_off_sideways_are_one_wall_either_way() -> None:
    """Each line's length to its wall, and the 3 mm or so between them: nothing
    runs on beside the other (a fork is 305 mm^2)."""
    for drawn in (SET_OFF, SET_OFF[::-1]):
        _, added = landings._web(_tray(), drawn, "symmetric", 2.0)
        assert added / HEIGHT == pytest.approx(195.55, abs=0.05)


@pytest.mark.parametrize("seed", range(8))
def test_the_order_of_drawing_does_not_change_random_pairs(seed: int) -> None:
    rng = random.Random(f"order{seed}")
    t, side = rng.choice([1.0, 2.0, 3.0]), rng.choice(SIDES)
    turn, bend = rng.uniform(0, 360), rng.uniform(-20, 20)
    aside, gap = rng.uniform(-0.9, 0.9) * t, rng.uniform(0, 1.2) * t
    start = landings._go(landings._go((50, 30), turn, gap), turn + 90, aside)
    lines: list[Line] = [
        ((50, 30), landings._go((50, 30), turn + 180, 18)),
        (start, landings._go(start, turn + bend, 18)),
    ]
    whole = [
        landings._web(_tray(), drawn, side, t)[1] for drawn in _ways_to_draw(lines)
    ]
    assert whole == pytest.approx([whole[0]] * 8, rel=1e-7)


@pytest.mark.parametrize("order", list(itertools.permutations(range(3))))
def test_the_order_of_drawing_does_not_change_three_ends(
    order: tuple[int, ...],
) -> None:
    """The middle arm stopped at one of the others or ran on, by which came first."""
    lines: list[Line] = [
        ((46.8, 31.7), (32.1, 39.1)),
        ((52.4, 33.5), (60.2, 48.1)),
        ((69.1, 33.1), (50.4, 30.4)),
    ]
    first = landings._web(_tray(), lines, "other_side", 3.0)[1]
    again = landings._web(_tray(), [lines[k] for k in order], "other_side", 3.0)[1]
    assert again == pytest.approx(first, rel=1e-7)


def _cluster(seed: int, count: int) -> tuple[list[Line], str, float, float]:
    """*count* lines whose ends fall within a thickness or so of one place."""
    rng = random.Random(f"cluster{seed}:{count}")
    t, side = rng.choice([1.0, 2.0, 3.0]), rng.choice(SIDES)
    turn = rng.uniform(0, 360)
    lines: list[Line] = []
    for n in range(count):
        way = turn + (n + rng.uniform(-0.25, 0.25)) * 360 / count
        x, y = (at + rng.uniform(-0.6, 0.6) * t for at in (50, 30))
        ends = [landings._go((x, y), way, d) for d in (rng.uniform(0.1, 1.2) * t, 20.0)]
        lines.append(tuple((round(u, 1), round(v, 1)) for u, v in ends))  # pyright: ignore[reportArgumentType]
    return lines, side, t, rng.choice([0.0, 0.0, 3.0])


@pytest.mark.parametrize("count", [3, 4])
@pytest.mark.parametrize("seed", range(12))
def test_ends_that_crowd_one_place(seed: int, count: int) -> None:
    """Built as one clean solid, or refused in words: never a crash."""
    lines, side, t, draft = _cluster(seed, count)
    try:
        joined, added = landings._web(_tray(), lines, side, t, draft)
    except RibError as refused:
        assert refused.code in ("rib_ends_open", "rib_line_contact")
        return
    _check_manifold(joined)
    assert isinstance(joined, Solid) and joined.is_valid
    assert added > HEIGHT * t * 20 * count


@pytest.mark.parametrize("lines", [THREE_ENDS, SLIGHT_BEND], ids=["ring", "bend"])
def test_the_feature_names_its_faces_the_same_twice(lines: list[Line]) -> None:
    seen: list[tuple[bytes | None, list[str]]] = []
    drawn = [line(f"e{n}", a, b) for n, (a, b) in enumerate(lines)]
    for _ in range(2):
        reset_rebuild_cache()
        evaluation = _evaluate(_web(drawn, thickness_mm=2.0))
        assert evaluation.result.features[-1].status == "ok"
        seen.append((evaluation.glb, sorted(map(str, evaluation.face_names()))))
    assert seen[0] == seen[1]
    for n in range(len(lines)):
        for side in ("left", "right"):
            assert any(f"{side}:e{n}" in name for name in seen[0][1])
