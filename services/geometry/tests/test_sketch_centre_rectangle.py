# pyright: reportPrivateUsage=false
"""CENTRE-RECTANGLE: a rectangle drawn from its centre stays centred.

The web draws four sides, both construction diagonals (joined to the corners)
and a construction point at the middle of one of them (``centreRect.ts``).
Rounding a corner re-joins its diagonal to the corner's VIRTUAL SHARP
(``CoincidentConstraint.b_sharp``), so a rounded plate stays centred too.
"""

from typing import Any

import pytest
from geometry.sketch import PlanegcsSketchSolver, SketchDefinition, SolvedSketch
from geometry.sketch.schemas import CoincidentConstraint, SketchLine
from geometry.sketch.solver import SketchDefinitionError
from pydantic import ValidationError

from .test_sketch_virtual_sharp import TOL, H, W, _line, _rounded, _solve


def _join(a: tuple[str, str], b: tuple[str, str], **sharp: str) -> dict[str, Any]:
    ends = ({"entity": e, "point": p} for e, p in (a, b))
    return {"kind": "coincident", **dict(zip("ab", ends, strict=True)), **sharp}


#: The middle of the drawn 80 x 50, held where it is.
_CENTRE: list[dict[str, Any]] = [
    {
        "id": "c",
        "kind": "point",
        "construction": True,
        "position": {"x": W / 2, "y": H / 2},
    }
]
_HELD: list[dict[str, Any]] = [
    {"kind": "midpoint", "point": {"entity": "c", "point": "position"}, "line": "d1"},
    {"kind": "fixed", "point": {"entity": "c", "point": "position"}},
]


def _diagonals() -> list[dict[str, Any]]:
    d1, d2 = _line("d1", (0, 0), (W, H)), _line("d2", (0, H), (W, 0))
    return [{**d, "construction": True} for d in (d1, d2)]


def _sharp_plate(width: float) -> SketchDefinition:
    corners = [(0.0, 0.0), (W, 0.0), (W, H), (0.0, H)]
    names = ["b", "rt", "tp", "lf"]
    sides = [_line(n, corners[i], corners[(i + 1) % 4]) for i, n in enumerate(names)]
    ring = [
        _join((n, "end"), (names[(i + 1) % 4], "start")) for i, n in enumerate(names)
    ]
    return SketchDefinition.model_validate(
        {
            "entities": [*sides, *_diagonals(), *_CENTRE],
            "constraints": [
                *ring,
                {"kind": "horizontal", "entity": "b"},
                {"kind": "horizontal", "entity": "tp"},
                {"kind": "vertical", "entity": "rt"},
                {"kind": "vertical", "entity": "lf"},
                _join(("d1", "start"), ("b", "start")),
                _join(("d1", "end"), ("tp", "start")),
                _join(("d2", "start"), ("lf", "start")),
                _join(("d2", "end"), ("rt", "start")),
                *_HELD,
                {"kind": "distance", "entity": "b", "value_mm": width},
                {"kind": "distance", "entity": "rt", "value_mm": H},
            ],
        }
    )


def _rounded_plate(r: float, width: float) -> SketchDefinition:
    base = _rounded(r, width=width).model_dump(mode="json")
    base["entities"] += [*_diagonals(), *_CENTRE]
    base["constraints"] += [
        _join(("d1", "start"), ("b", "start"), b_sharp="lf"),
        _join(("d1", "end"), ("rt", "end"), b_sharp="tp"),
        _join(("d2", "start"), ("tp", "end"), b_sharp="lf"),
        _join(("d2", "end"), ("b", "end"), b_sharp="rt"),
        *_HELD,
    ]
    return SketchDefinition.model_validate(base)


def _lines(solved: SolvedSketch) -> dict[str, SketchLine]:
    return {e.id: e for e in solved.entities if isinstance(e, SketchLine)}


def _assert_centred(solved: SolvedSketch, width: float) -> None:
    assert (solved.status, solved.dof) == ("converged", 0)
    legs = _lines(solved)
    assert legs["lf"].start.x == pytest.approx(W / 2 - width / 2, abs=TOL)
    assert legs["rt"].start.x == pytest.approx(W / 2 + width / 2, abs=TOL)
    assert legs["b"].start.y == pytest.approx(0, abs=TOL)
    assert legs["tp"].start.y == pytest.approx(H, abs=TOL)
    # The diagonals reach the corners, rounded or not.
    assert legs["d1"].end.x == pytest.approx(W / 2 + width / 2, abs=TOL)
    assert legs["d1"].end.y == pytest.approx(H, abs=TOL)
    assert legs["d2"].end.y == pytest.approx(0, abs=TOL)


@pytest.mark.parametrize("width", [W, 60.0, 131.0])
def test_a_size_edit_grows_both_ways(width: float) -> None:
    _assert_centred(_solve(_sharp_plate(width)), width)


@pytest.mark.parametrize(("r", "width"), [(5.0, W), (5.0, 131.0), (15.0, 60.0)])
def test_a_rounded_plate_stays_centred(r: float, width: float) -> None:
    _assert_centred(_solve(_rounded_plate(r, width)), width)


def test_the_rounded_solve_is_deterministic() -> None:
    first = _solve(_rounded_plate(15, 60)).model_dump_json()
    again = [_solve(_rounded_plate(15, 60)).model_dump_json() for _ in range(3)]
    assert again == [first] * 3


def test_a_stored_coincident_dumps_as_it_was() -> None:
    stored = _join(("a", "end"), ("b", "start"))
    assert CoincidentConstraint.model_validate(stored).model_dump() == stored


@pytest.mark.parametrize(
    ("b", "sharp", "why"),
    [
        (("b", "end"), "b", "TWO different lines"),
        (("b", "end"), "a", "always on the line"),
        (("b", "center"), "e", "start or end"),
    ],
)
def test_a_sharp_join_must_name_a_corner(
    b: tuple[str, str], sharp: str, why: str
) -> None:
    with pytest.raises(ValidationError, match=why):
        CoincidentConstraint.model_validate(_join(("a", "end"), b, b_sharp=sharp))


def test_a_sharp_join_needs_two_lines() -> None:
    plate = _rounded_plate(5, W).model_dump(mode="json")
    plate["constraints"].append(_join(("d1", "start"), ("b", "start"), b_sharp="a1"))
    with pytest.raises(SketchDefinitionError, match="line"):
        PlanegcsSketchSolver().solve(SketchDefinition.model_validate(plate))
