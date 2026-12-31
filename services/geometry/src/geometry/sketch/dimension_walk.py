"""Edited dimensions walked from the drawn values to the ones asked for.

What dragging the dimension does: each solve starts from the last one, so the
answer stays on the branch the author drew (SOLVE-STEP-FLIP,
:mod:`geometry.sketch.orientation` says why that is needed).

The steps are ADAPTIVE. Solving every step short enough not to jump over the
shortest edge took 880 solves on a seven-line sketch. Between two solutions
nearly everything in a sketch moves in proportion to the dimension, so the first
step is that short and the next aims at the end, starting from where the first
two solutions point. A step that fails or turns an edge round is halved, and one
that holds is followed by a longer one. If an edge is still turned round at the
end, the even short steps are tried after all, as many as the cap allows. The
count of solves is capped, never the time, so a rebuild is deterministic.
"""

import math
from collections.abc import Callable
from dataclasses import dataclass

from geometry.sketch.angles import AngleFrame
from geometry.sketch.expression import measure_angle, measure_dimension
from geometry.sketch.orientation import directions, reversed_ids
from geometry.sketch.residual import violated_constraints
from geometry.sketch.schemas import (
    AngleConstraint,
    DimensionConstraint,
    Point2D,
    SketchConstraint,
    SketchDefinition,
    SketchEntity,
)
from geometry.sketch.solver import SketchDefinitionError

#: The most an angle dimension turns in one step of a walk. Well short of the
#: quarter turn past which "which way does it run" stops having an answer.
MAX_TURN_DEG = 15.0

#: The shortest step is no shorter than this part of the walk, however thin the
#: reversed edge is.
MAX_STEPS = 1000

#: Work one walk may spend, in the settle's units: about ``E**2`` for one solve
#: of an ``E``-entity sketch. ``MAX_SOLVES`` is the same bound for small ones.
WALK_WORK_UNITS = 65_000
MAX_SOLVES = 120


@dataclass(frozen=True)
class DimensionPath:
    """Every driving dimension as a function of how far the walk has come, 0..1."""

    start: dict[int, float]
    target: dict[int, float]
    #: The part of the way that cannot jump over the shortest reversed edge.
    shortest: float
    #: The part of the way that turns no angle by more than ``MAX_TURN_DEG``.
    longest: float

    def at(self, part: float) -> dict[int, float]:
        if part >= 1.0:
            return self.target
        return {
            index: self.start[index] + (target - self.start[index]) * part
            if index in self.start
            else target
            for index, target in self.target.items()
        }


def dimension_path(
    constraints: list[SketchConstraint],
    drawn: list[SketchEntity],
    reversed_: list[str],
    driving_values: dict[int, float],
    frames: dict[int, AngleFrame],
) -> DimensionPath | None:
    """The way from the ``drawn`` dimension values to ``driving_values``.

    None when there is nothing to walk: no edge is reversed, or the dimensions
    are the drawn ones to within the length of the shortest reversed edge.
    """
    if not reversed_:
        return None
    by_id = {entity.id: entity for entity in drawn}
    start: dict[int, float] = {}
    turn = travel = 0.0
    for index, constraint in enumerate(constraints):
        target = driving_values.get(index)
        if target is None or not isinstance(constraint, DimensionConstraint):
            continue
        try:
            if isinstance(constraint, AngleConstraint):
                value = measure_angle(constraint, by_id, frames.get(index))
                turn = max(turn, abs(target - value))
            else:
                value = measure_dimension(constraint, by_id)
                if value * target <= 0.0:
                    continue  # a signed side: never walked through zero
                travel = max(travel, abs(target - value))
        except SketchDefinitionError:
            continue  # not measurable as drawn: it takes its value at once
        start[index] = value
    senses = directions(drawn)
    shortest = min(math.hypot(*senses[entity_id]) for entity_id in reversed_)
    turns = turn / MAX_TURN_DEG
    steps = min(MAX_STEPS, math.ceil(max(travel / shortest, turns)))
    if steps < 2:
        return None
    return DimensionPath(start, driving_values, 1 / steps, 1 / max(1.0, turns))


def extrapolated(
    before: list[SketchEntity], last: list[SketchEntity], ratio: float
) -> list[SketchEntity]:
    """``last`` moved on by ``ratio`` times what it moved since ``before``."""

    def on(was: float, now: float) -> float:
        return now + (now - was) * ratio

    def point(was: Point2D, now: Point2D) -> Point2D:
        return Point2D(x=on(was.x, now.x), y=on(was.y, now.y))

    moved: list[SketchEntity] = []
    for was, now in zip(before, last, strict=True):
        update: dict[str, object] = {}
        for name in type(now).model_fields:
            old, new = getattr(was, name), getattr(now, name)
            if isinstance(new, Point2D):
                update[name] = point(old, new)
            elif name == "points":
                update[name] = [point(a, b) for a, b in zip(old, new, strict=True)]
            elif name == "radius":
                update[name] = max(on(old, new), new / 2)
        moved.append(now.model_copy(update=update))
    return moved


type Solve = Callable[
    [list[SketchEntity], dict[int, float], list[SketchEntity]],
    list[SketchEntity] | None,
]


def walked(
    sketch: SketchDefinition,
    solved: list[SketchEntity],
    driving_values: dict[int, float],
    frames: dict[int, AngleFrame],
    solve: Solve,
) -> list[SketchEntity] | None:
    """The sketch walked to ``driving_values``, if that reverses fewer edges than
    ``solved`` does; None if there is nothing to walk or it does not.

    ``solve(start, values, last)`` solves from ``start``, holding what ``last``
    held, or returns None.

    A walk that still turns an edge round is tried once more in even steps, as
    short as the budget allows: a free dimension may give way there.
    """
    drawn = sketch.entities
    reversed_ = reversed_ids(solved, drawn)
    path = dimension_path(sketch.constraints, drawn, reversed_, driving_values, frames)
    if path is None:
        return None
    turned = len(reversed_)
    first = solve(drawn, path.at(path.shortest), drawn)
    if first is None or len(reversed_ids(first, drawn)) >= turned:
        return None
    budget = max(2, min(MAX_SOLVES, WALK_WORK_UNITS // len(drawn) ** 2) // 2)
    best: list[SketchEntity] | None = None
    # Only from two solutions can the next be extrapolated.
    exact = not violated_constraints(sketch, drawn, path.at(0.0), frames)
    before = (0.0, drawn) if exact else None
    for walk in (
        lambda: _adaptive(path, first, before, solve, budget),
        lambda: _even(path, first, solve, budget),
    ):
        found = walk()
        if found is None:
            continue
        still = len(reversed_ids(found, drawn))
        if still < turned:
            best, turned = found, still
        if not still:
            break
    return best


def _even(
    path: DimensionPath, last: list[SketchEntity], solve: Solve, budget: int
) -> list[SketchEntity] | None:
    """On from ``last``, one shortest step along, in steps of one length."""
    done = path.shortest
    steps = min(budget, math.ceil((1.0 - done) / path.shortest - 0.5))
    for step in range(1, steps + 1):
        part = 1.0 if step == steps else done + (1.0 - done) * step / steps
        found = solve(last, path.at(part), last)
        if found is None:
            return None
        last = found
    return last


def _adaptive(
    path: DimensionPath,
    last: list[SketchEntity],
    before: tuple[float, list[SketchEntity]] | None,
    solve: Solve,
    budget: int,
) -> list[SketchEntity] | None:
    """On from ``last``, one shortest step along, in steps as long as they hold."""
    done = path.shortest
    step = min(path.longest, 1.0 - done)
    plain = False
    for left in range(budget, 0, -1):
        part = done + step
        if part > 1.0 - path.shortest / 2:
            part = 1.0
        guess = last
        if before is not None and not plain:
            on = extrapolated(before[1], last, (part - done) / (done - before[0]))
            # An edge that shrinks need not go on to turn round: ask the solver.
            if not reversed_ids(on, last):
                guess = on
        if left == 1:  # the last solve goes all the way: better than none
            guess, part, step = last, 1.0, path.shortest
        found = solve(guess, path.at(part), last)
        if found is None or reversed_ids(found, last):
            if step > path.shortest:
                step = max(path.shortest, step / 2)
                continue
            if guess is not last:
                plain = True
                continue
            if found is None:
                return None
            # No step is short enough for this edge: the edit turns it round.
        if part == 1.0:
            return found
        before = (done, last)
        done, last, plain = part, found, False
        step = min(path.longest, step * 2)
    return None
