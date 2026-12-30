"""A shell that cannot be built says why the same way every time
(SHELL-REFUSAL-FLIP).

At a wall exactly half a rib's width OCCT leaves a zero-width slit or raises, by
the hash order of its shapes in memory. One and the same part was refused as
``shell_thickness_too_large`` on one rebuild and ``shell_failed`` on the next.
"""

import pytest
from build123d import Box, Pos, Solid
from geometry.kernel import shell
from geometry.kernel.degenerate import find_walls_of
from geometry.kernel.shell import ShellThicknessError, shell_body


def _ribbed(rib_mm: float) -> Solid:
    """A 60 x 40 x 6 plate with a rib 6 mm high across it."""
    plate = Pos(30, 20, 3) * Box(60, 40, 6)
    return (plate + Pos(5 + rib_mm / 2, 20, 9) * Box(rib_mm, 40, 6)).solid()


@pytest.mark.parametrize(("rib_mm", "thickness_mm"), [(5, 2.5), (2, 1.0)])
@pytest.mark.parametrize("raises", [False, True])
def test_half_a_rib_is_too_thick_whatever_the_kernel_did(
    monkeypatch: pytest.MonkeyPatch, rib_mm: float, thickness_mm: float, raises: bool
) -> None:
    said: set[str] = set()
    for _ in range(4):
        with pytest.raises(ShellThicknessError, match="exactly half") as refused:
            shell_body(_ribbed(rib_mm), [], thickness_mm)
        said.add(str(refused.value))
    if raises:

        def fail(*_args: object, **_kwargs: object) -> None:
            raise RuntimeError("Null TopoDS_Shape object")

        monkeypatch.setattr(shell, "_hollow", fail)
        with pytest.raises(ShellThicknessError, match="exactly half") as refused:
            shell_body(_ribbed(rib_mm), [], thickness_mm)
        said.add(str(refused.value))
    assert len(said) == 1


def test_only_a_solid_wall_of_the_width_counts() -> None:
    body = _ribbed(5)
    (wall,) = find_walls_of(body, 5, [])
    assert wall.at == pytest.approx((7.5, 20, 9))
    assert find_walls_of(body, 4.9, []) == []
    # Open one side of the rib and the cavity has nothing to close against.
    side = min(
        body.faces(), key=lambda f: abs(f.center().X - 5) + abs(f.center().Z - 9)
    )
    assert find_walls_of(body, 5, [side]) == []
    # The same width with a slot in it is two thinner walls.
    slotted = (body - Pos(7.5, 20, 9) * Box(1, 40, 6)).solid()
    assert find_walls_of(slotted, 5, []) == []
