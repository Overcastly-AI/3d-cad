"""Whether a wall of exactly twice the thickness closes the cavity is read from
the body (SHELL-REFUSAL-FLIP).

There OCCT leaves a zero-width slit, raises, or now and then builds the part, by
the hash order of its shapes in memory: one part was refused for one reason, for
another, or not at all, from one rebuild to the next.
"""

from collections.abc import Callable

import pytest
from build123d import Box, Cylinder, Face, Pos, Rot, Solid
from geometry.kernel import shell
from geometry.kernel.shell import ShellThicknessError, shell_body
from geometry.kernel.shell_walls import ShellDefinition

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
@pytest.mark.parametrize("kernel", ["as it is", "raises", "builds"])
def test_it_is_refused_for_one_reason_whatever_the_kernel_does(
    monkeypatch: pytest.MonkeyPatch, make: Callable[[], Solid], kernel: str
) -> None:
    def raises(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("Null TopoDS_Shape object")

    def builds(body: Solid, *_args: object) -> object:
        return [body], False, body

    if kernel != "as it is":
        monkeypatch.setattr(shell, "_hollow", raises if kernel == "raises" else builds)
    said: set[str] = set()
    for _ in range(3):
        with pytest.raises(ShellThicknessError, match="exactly half") as refused:
            shell_body(make(), [], T)
        said.add(str(refused.value))
    assert len(said) == 1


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
