"""A rounded shell gives one answer for one body (SHELL-REFUSAL-FLIP).

Where a wall is exactly twice the thickness, or two pairs of offset walls cross,
OCCT leaves a zero-width slit, raises, or builds the part, by the hash order of its
shapes in memory: one part was refused for one reason, for another, or not at all,
from one rebuild to the next. It is built at fixed addresses now, in a few orders,
and the reason for a refusal is read from the body.
"""

# pyright: reportPrivateUsage=false

import hashlib
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from build123d import Axis, Box, Cylinder, Face, Pos, Rot, Solid
from geometry.kernel import shell
from geometry.kernel.clock import clock_failures
from geometry.kernel.fillet_isolation import (
    write_shapes,  # pyright: ignore[reportUnknownVariableType]
)
from geometry.kernel.shell import ShellError, ShellThicknessError, shell_body
from geometry.kernel.shell_walls import FaultKind, ShellDefinition

T = 3.0
Point = tuple[float, float, float]


def _lug(hole_mm: float = 0) -> Solid:
    """A 60 x 40 x 10 plate with a 6 mm rib 30 mm high, and a hole through it."""
    body = Pos(30, 20, 5) * Box(60, 40, 10) + Pos(30, 20, 25) * Box(6, 40, 30)
    if hole_mm:
        body -= Pos(30, 20, 25) * Rot(0, 90, 0) * Cylinder(hole_mm / 2, 20)
    return body.solid()


def _pad(hole_mm: float = 0) -> Solid:
    """A block with an 8 x 8 x 6 pad on its side, and a hole through the pad."""
    body = Pos(30, 20, 18) * Box(60, 40, 36) + Pos(-4, 14, 3) * Box(8, 8, 6)
    if hole_mm:
        body -= Pos(-4, 14, 3) * Cylinder(hole_mm / 2, 6)
    return body.solid()


def _post(side_mm: float) -> Solid:
    body = Pos(30, 20, 5) * Box(60, 40, 10) + Pos(30, 20, 20) * Box(6, side_mm, 20)
    return body.solid()


def _closed(body: Solid, opened: list[Face] | None = None) -> Point | None:
    opened = opened or []
    return ShellDefinition(body, opened, T).half_wall


CLOSES: list[Callable[[], Solid]] = [
    _lug,
    # The middle of the rib is a hole; the rib round it is still solid.
    lambda: _lug(1.5),
    lambda: _lug(3),
    lambda: _lug(12),
    lambda: _lug(28),
    _pad,
    lambda: _pad(1.5),
    lambda: _post(7),
    # A strip 0.01 mm wide closes.
    lambda: _post(6.01),
]


@pytest.mark.parametrize("make", CLOSES)
@pytest.mark.parametrize("kernel", ["raises", "gives the body back"])
def test_it_is_refused_for_one_reason_however_the_kernel_fails(
    monkeypatch: pytest.MonkeyPatch, make: Callable[[], Solid], kernel: str
) -> None:
    def hollow(body: Solid, *_args: object) -> object:
        if kernel == "raises":
            raise RuntimeError("Null TopoDS_Shape object")
        return [body], False, body

    monkeypatch.setattr(shell, "_hollow", hollow)
    with pytest.raises(ShellThicknessError, match="exactly half"):
        shell_body(make(), [], T)


def _leaning(sink_mm: float = 0, turn_deg: float = 0, lean_deg: float = 10) -> Solid:
    """A 6 mm rib leaning on a 70 x 50 x 14 plate, its foot *sink_mm* into it."""
    rib = Rot(0, lean_deg, 0) * Pos(0, 0, 10 - sink_mm) * Box(6, 30, 20)
    body = Pos(0, 0, 7) * Box(70, 50, 14) + Pos(0, 0, 14) * rib
    return (Rot(0, 0, turn_deg) * body).solid()


def _bottom(body: Solid) -> list[Face]:
    return [min(body.faces(), key=lambda face: face.center().Z)]


@pytest.mark.parametrize("lean_deg", [3, 10, 25])
@pytest.mark.parametrize("opened", [True, False])
def test_a_leaning_rib_of_twice_the_wall_builds(lean_deg: float, opened: bool) -> None:
    """Its wall closes too, but OCCT always built it: parts saved with one open."""
    body = _leaning(lean_deg=lean_deg)
    faces = _bottom(body) if opened else []
    assert _closed(body, faces) is not None
    # The cavity is the plate's, less where the rib's foot lets it rise a little.
    plain = 64 * 44 * (11 if opened else 8)
    removed = body.volume - shell_body(body, faces, T).volume
    assert plain < removed < plain + 40


def test_the_leaning_rib_is_the_right_part() -> None:
    """Distance sampling (1.5 million points round the rib's foot, no offset
    anywhere) puts the cavity's rise over the 64 x 44 x 11 box at 11.643 mm^3."""
    body = _leaning()
    built = shell_body(body, _bottom(body), T)
    assert built.volume == pytest.approx(body.volume - 64 * 44 * 11 - 11.643, abs=0.05)
    assert built.volume == pytest.approx(21588.546, abs=1e-3)


#: Run in a fresh process: what each shell gives, a line each.
_PROBE = """
import random, sys
sys.path.insert(0, sys.argv[1])
from build123d import Box
import test_shell_refusal as cases

held = [Box(1, 1, 1 + n) for n in range(random.randrange(40))]
for name, body in cases.on_the_edge():
    print("CASE", name, cases.outcome(body))
"""


def on_the_edge() -> list[tuple[str, Solid]]:
    """Bodies OCCT shelled on some rebuilds and not on others."""
    return [
        ("lug", _lug()),
        ("lug, 3 mm hole", _lug(3)),
        ("pad", _pad()),
        ("post, its walls crossing", _post(5)),
        ("leaning, sunk 0.1", _leaning(0.1)),
        ("leaning, sunk 0.3", _leaning(0.3)),
        ("leaning", _leaning()),
    ]


def outcome(body: Solid) -> str:
    try:
        return f"built {shell_body(body, [], T).volume:.6f}"
    except (ShellThicknessError, ShellError) as exc:
        return f"{type(exc).__name__} {exc}"


def test_a_shell_on_the_edge_is_the_same_in_every_process() -> None:
    """The kernel meets its shapes at fixed addresses (kernel/steady_memory.py).

    Which of them build may differ from one C library to the next; that a right
    one is never followed by a refusal may not."""
    here = str(Path(__file__).parent)
    said = [
        [
            line
            for line in subprocess.run(
                [sys.executable, "-c", _PROBE, here],
                check=True,
                capture_output=True,
                text=True,
            ).stdout.splitlines()
            if line.startswith("CASE")
        ]
        for _ in range(3)
    ]
    assert len(said[0]) == len(on_the_edge())
    assert said[1] == said[0]
    assert said[2] == said[0]
    # Half a wall wide, a rib adds only the rise at its foot; what is built is right.
    lug = said[0][0]
    assert "built 23724.66" in lug or "exactly half" in lug


def test_it_is_tried_in_a_fixed_number_of_orders(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tried: list[int] = []

    def hollow(*args: object) -> object:
        attempt = args[-1]
        assert isinstance(attempt, int)
        tried.append(attempt)
        raise RuntimeError("no")

    monkeypatch.setattr(shell, "_hollow", hollow)
    with pytest.raises(ShellThicknessError):
        shell_body(_lug(), [], T)
    assert tried == list(range(shell.SHELL_ATTEMPTS))
    # No cavity fits: nothing another order could change.
    tried.clear()
    with pytest.raises(ShellThicknessError, match="too thick"):
        shell_body(_lug(), [], 20)
    assert tried == [0]


def _open_ended_ell(arm_mm: float) -> tuple[Solid, list[Face]]:
    """An L profile, its arms 10 mm and *arm_mm* thick, open at both ends: one
    concave edge, and every other face touches an opening."""
    body = Pos(20, 5, 12.5) * Box(40, 10, 25)
    body += Pos(arm_mm / 2, 15, 12.5) * Box(arm_mm, 30, 25)
    ends = body.solid().faces().sort_by(Axis.Z)
    return body.solid(), [ends[0], ends[-1]]


@pytest.mark.parametrize(
    ("arm_mm", "attempts"),
    [(10, [0]), (2 * T, list(range(shell.SHELL_ATTEMPTS)))],
    ids=["builds", "closes"],
)
def test_one_concave_edge_and_no_free_face_still_gets_its_attempts(
    monkeypatch: pytest.MonkeyPatch, arm_mm: float, attempts: list[int]
) -> None:
    body, ends = _open_ended_ell(arm_mm)
    assert shell._concave_edge_count(body, T) == 1
    assert shell._free_face_count(body, ends) == 0
    tried: list[int | None] = []
    real = shell._arc

    def arc(*args: Any) -> Any:
        tried.append(args[-1])
        return real(*args)

    monkeypatch.setattr(shell, "_arc", arc)
    said: set[str] = set()
    for _ in range(3):
        tried.clear()
        body, ends = _open_ended_ell(arm_mm)
        try:
            built = shell_body(body, ends, T)
            said.add(hashlib.sha256(write_shapes([built.wrapped])).hexdigest())
        except ShellThicknessError as refused:
            assert "exactly half" in str(refused)
            said.add(str(refused))
        # At fixed addresses (None is the ordinary way), all of them if need be.
        assert tried == attempts
    assert len(said) == 1


@pytest.mark.parametrize(
    ("said", "tries"),
    [
        # The same wrong part again: no order has ever turned that into a right one.
        ([FaultKind.WALL] * 16, 2),
        ([None, FaultKind.WALL, None, FaultKind.FACE_LOST, FaultKind.WALL], 5),
        # A kernel error or a slit repeats before the order that builds comes.
        ([None] * 16, 16),
    ],
)
def test_a_second_result_wrong_in_the_same_way_ends_it(
    monkeypatch: pytest.MonkeyPatch, said: list[FaultKind | None], tries: int
) -> None:
    tried: list[int] = []

    def build(*_args: object, attempt: int, **_kwargs: object) -> object:
        tried.append(attempt)
        raise shell._Unbuilt("wrong", fault=said[attempt])

    monkeypatch.setattr(shell, "_build", build)
    failures = clock_failures()
    with pytest.raises(ShellThicknessError):
        shell_body(_lug(), [], T)
    assert tried == list(range(tries))
    # A property of the body: the rebuild cache may keep the refusal.
    assert clock_failures() == failures


@pytest.mark.parametrize("hole_mm", [2.5, 3, 5, 5.9])
def test_a_pad_with_a_large_hole_builds(hole_mm: float) -> None:
    """No point of it is a wall's thickness from the hole and from its sides."""
    body = _pad(hole_mm)
    assert _closed(body) is None
    assert shell_body(body, [], T).volume < body.volume


@pytest.mark.parametrize("side_mm", [4, 5.9, 6])
def test_walls_that_meet_in_a_line_or_not_at_all_do_not_close(side_mm: float) -> None:
    assert _closed(_post(side_mm)) is None


def test_an_opened_side_does_not_close() -> None:
    body = _lug()
    assert _closed(body) == pytest.approx((30, 20, 25))
    side = min(
        body.faces(), key=lambda f: abs(f.center().X - 27) + abs(f.center().Z - 25)
    )
    assert _closed(body, [side]) is None
    # Two thinner walls with a gap between them are not one wall.
    split = (body - Pos(30, 20, 25) * Box(1, 40, 30)).solid()
    assert _closed(split) is None


def test_the_search_is_the_same_on_every_run() -> None:
    assert len({_closed(_lug(3)) for _ in range(20)}) == 1


def test_a_sharp_shell_ends_its_cavity_under_a_rib_that_closes() -> None:
    """The box under the plate, 54 x 34 x 4, and nothing in the rib."""
    body = _lug()
    for _ in range(3):
        built = shell_body(_lug(), [], T, sharp=True)
        assert built.volume == pytest.approx(body.volume - 54 * 34 * 4, abs=1e-6)
    # One it does not build says the same as a rounded one.
    with pytest.raises(ShellThicknessError, match="exactly half"):
        shell_body(_pad(1.5), [], T, sharp=True)
