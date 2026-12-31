"""SOLVE-STEP-FLIP: editing a long dimension never turns a short edge round.

Found in the running app on ladder part 2c (hydraulic manifold,
``docs/reference-parts/bench-3.md``). Port P is a revolved half-section: a drill
point, a depth of ``H - 26``, and a spot face stepping 1 mm up to the block's top
face. The block's height went from 50 to 60, and the 1 mm step came back running
DOWN. The port stopped 2 mm below the top, sealed inside the block, and no
constraint was violated, so nothing said so.
"""

import math
from typing import Any

import pytest
from geometry.sketch import dimension_walk, overdefined
from geometry.sketch.planegcs_solver import (
    PlanegcsSketchSolver,
    _GcsBuild,  # pyright: ignore[reportPrivateUsage]
)
from geometry.sketch.schemas import SketchDefinition, SketchLine

SOLVER = PlanegcsSketchSolver()

type Point = tuple[float, float]


def _port(depth: float, *, drawn: float = 26.0, step: float = 1.0) -> SketchDefinition:
    """The half-section as the Line tool stores it, drawn with depth ``drawn``."""
    tip = 5.7 / math.tan(math.radians(59))
    top = 25 + drawn
    corners: list[Point] = [
        (20, 25 - tip),
        (25.7, 25),
        (25.7, top),
        (32.5, top),
        (32.5, top + step),
        (20, top + step),
    ]
    lines = [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(zip(corners, corners[1:] + corners[:1], strict=True))
    ]
    joints = [
        {
            "kind": "coincident",
            "a": {"entity": f"e{i % 6 + 1}", "point": "start"},
            "b": {"entity": f"e{i}", "point": "end"},
        }
        for i in range(1, 7)
    ]
    lengths = {"e1": 5.7 / math.sin(math.radians(59)), "e2": depth, "e3": 6.8}
    lengths |= {"e4": step, "e5": 12.5}
    return SketchDefinition.model_validate(
        {
            "entities": lines,
            "constraints": [
                *joints,
                *(
                    {"kind": "distance", "entity": name, "value_mm": value}
                    for name, value in lengths.items()
                ),
                *({"kind": "vertical", "entity": e} for e in ("e2", "e4", "e6")),
                *({"kind": "horizontal", "entity": e} for e in ("e3", "e5")),
            ],
        }
    )


def _vectors(sketch: SketchDefinition) -> dict[str, Point]:
    solved = SOLVER.solve(sketch)
    assert solved.status == "underconstrained", solved
    return {
        e.id: (e.end.x - e.start.x, e.end.y - e.start.y)
        for e in solved.entities
        if isinstance(e, SketchLine)
    }


@pytest.mark.parametrize("depth", [3, 12, 24, 30, 32, 34, 60, 250])
@pytest.mark.parametrize("step", [0.2, 1.0, 4.0])
def test_the_spot_face_steps_up_at_every_depth(depth: float, step: float) -> None:
    runs = _vectors(_port(depth, step=step))
    assert runs["e2"] == pytest.approx((0, depth), abs=1e-6)
    assert runs["e3"] == pytest.approx((6.8, 0), abs=1e-6)
    assert runs["e4"] == pytest.approx((0, step), abs=1e-6)
    assert runs["e5"] == pytest.approx((-12.5, 0), abs=1e-6)


@pytest.mark.parametrize("depth", [24, 30, 34, 60])
def test_the_drawn_end_of_the_port_stays_put(depth: float) -> None:
    """The profile is free to float, and an edit moves only what it names: the
    drill point stays on the passage and the mouth follows the block's top."""
    sketch = _port(depth)
    solved = SOLVER.solve(sketch)
    drawn_tip, tip = sketch.entities[0], solved.entities[0]
    assert isinstance(drawn_tip, SketchLine)
    assert isinstance(tip, SketchLine)
    assert (tip.start.x, tip.start.y, tip.end.x, tip.end.y) == pytest.approx(
        (drawn_tip.start.x, drawn_tip.start.y, drawn_tip.end.x, drawn_tip.end.y),
        abs=1e-6,
    )


def test_the_walk_is_deterministic() -> None:
    first, second = (SOLVER.solve(_port(34)) for _ in range(2))
    assert first == second


def test_an_edge_the_constraints_turn_round_still_turns() -> None:
    """A direction the author asked for is not a flip: 10° edited to 170°."""
    sketch = SketchDefinition.model_validate(
        {
            "entities": [
                {
                    "id": name,
                    "kind": "line",
                    "start": {"x": 0, "y": 0},
                    "end": {"x": 20 * math.cos(angle), "y": 20 * math.sin(angle)},
                }
                for name, angle in (("a", 0.0), ("b", math.radians(10)))
            ],
            "constraints": [
                {"kind": "fixed", "point": {"entity": "a", "point": "start"}},
                {"kind": "fixed", "point": {"entity": "a", "point": "end"}},
                {"kind": "fixed", "point": {"entity": "b", "point": "start"}},
                {"kind": "distance", "entity": "b", "value_mm": 20},
                {"kind": "angle", "a": "a", "b": "b", "value_deg": 170},
            ],
        }
    )
    solved = SOLVER.solve(sketch)
    assert solved.status == "converged"
    b = solved.entities[1]
    assert isinstance(b, SketchLine)
    assert (b.end.x, b.end.y) == pytest.approx(
        (20 * math.cos(math.radians(170)), 20 * math.sin(math.radians(170))), abs=1e-6
    )


def _solves(monkeypatch: pytest.MonkeyPatch, sketch: SketchDefinition) -> int:
    """How many solves the walk of ``sketch`` takes."""
    builds = 0
    build = _GcsBuild.solved_from

    def counted(*args: Any) -> Any:
        nonlocal builds
        builds += 1
        return build(*args)

    monkeypatch.setattr(_GcsBuild, "solved_from", counted)
    SOLVER.solve(sketch)
    return builds


@pytest.mark.parametrize("depth", [34, 60, 250])
@pytest.mark.parametrize("step", [0.2, 1.0])
def test_the_walk_takes_long_steps_where_they_hold(
    monkeypatch: pytest.MonkeyPatch, depth: float, step: float
) -> None:
    """Even steps of ``step`` would be 8 to 1 120 solves: seconds on each rebuild."""
    assert _solves(monkeypatch, _port(depth, step=step)) <= 6


def test_a_hair_thin_edge_does_not_make_the_walk_long(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A 0.001 mm step would ask for 8 000 solves without the cap."""
    solves = _solves(monkeypatch, _port(34.0, step=0.001))
    assert solves <= dimension_walk.MAX_SOLVES + 2


def test_the_over_defined_check_does_not_walk(monkeypatch: pytest.MonkeyPatch) -> None:
    """It solves dozens of subsets to ask IF they solve; walking each took 95 s."""

    def refuse(_: Any) -> None:
        raise AssertionError("the probe walked")

    monkeypatch.setattr(_GcsBuild, "walked_without_reversals", refuse)
    sketch = _port(34.0)
    again = sketch.constraints[-1].model_copy()
    doubled = sketch.model_copy(update={"constraints": [*sketch.constraints, again]})
    assert overdefined.diagnose_overdefinition(doubled) is not None
