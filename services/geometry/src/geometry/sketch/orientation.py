"""Which way each edge of a sketch runs, and how a solve keeps it.

Nothing in a constraint system says which way a line runs: ``e4`` 1 mm long and
vertical is satisfied by going up or by going down. The solver starts at the
drawn geometry and normally lands on the nearest answer, but a long enough step
overshoots a short edge. Measured on ladder part 2c (SOLVE-STEP-FLIP): a port's
half-section with a 1 mm spot-face step, its 26 mm depth edited to 34, came back
with the step running DOWN. The port ended 2 mm below the top face, sealed
inside the block, and every constraint held exactly.

So when a solve reverses an edge, the edited dimensions are WALKED from the
values they have on the drawn geometry to the ones asked for
(:func:`dimension_path`), each solve starting from the last. That is what
dragging the dimension does, and it follows the branch the author drew.
"""

import itertools
import math

from geometry.sketch.angles import AngleFrame
from geometry.sketch.expression import measure_angle, measure_dimension
from geometry.sketch.projected import entity_point_names
from geometry.sketch.readouts import SATISFIED_TOL_MM
from geometry.sketch.schemas import (
    AngleConstraint,
    DimensionConstraint,
    SketchArc,
    SketchCircle,
    SketchConstraint,
    SketchEntity,
    SketchLine,
)
from geometry.sketch.solver import SketchDefinitionError

#: The most an angle dimension turns in one step of a walk. Well short of the
#: quarter turn past which "which way does it run" stops having an answer.
MAX_TURN_DEG = 15.0

#: The most steps in one walk, so a hair-thin edge cannot make an edit slow.
#: Past it the steps are longer than the edge; the answer is still checked.
MAX_STEPS = 1000


def directions(entities: list[SketchEntity]) -> dict[str, tuple[float, float]]:
    """Entity id → the vector whose SENSE says which way the entity runs.

    A line's start->end; an arc's start->end chord. Points, circles and splines
    have no such sense and are absent. Used only to compare two solutions of the
    SAME sketch, so the ids line up by construction.
    """
    senses: dict[str, tuple[float, float]] = {}
    for entity in entities:  # input order — deterministic (RESEARCH §9)
        match entity:
            case SketchLine() | SketchArc():
                senses[entity.id] = (
                    entity.end.x - entity.start.x,
                    entity.end.y - entity.start.y,
                )
            case _:
                pass
    return senses


def reversed_ids(
    entities: list[SketchEntity], baseline: list[SketchEntity]
) -> list[str]:
    """Entities running BACKWARDS relative to ``baseline``, in input order.

    A negative dot product: they disagree by more than a right angle. Scale-free
    and without a tolerance: a degenerate entity has a zero vector, whose dot
    product is ``0.0`` and never trips the strict ``< 0``.
    """
    before = directions(baseline)
    return [
        entity_id
        for entity_id, (x, y) in directions(entities).items()
        if x * before[entity_id][0] + y * before[entity_id][1] < 0.0
    ]


def stays_put(entity: SketchEntity, drawn: SketchEntity) -> bool:
    """Is every point (and radius) of ``entity`` where the author drew it?"""
    points = zip(entity_point_names(entity), entity_point_names(drawn), strict=True)
    return all(
        math.dist((now.x, now.y), (then.x, then.y)) <= SATISFIED_TOL_MM
        for (_, now), (_, then) in points
    ) and (
        not (isinstance(entity, SketchCircle) and isinstance(drawn, SketchCircle))
        or abs(entity.radius - drawn.radius) <= SATISFIED_TOL_MM
    )


def dimension_path(
    constraints: list[SketchConstraint],
    drawn: list[SketchEntity],
    reversed_: list[str],
    driving_values: dict[int, float],
    frames: dict[int, AngleFrame],
    max_steps: int,
) -> list[dict[int, float]]:
    """Dimension values from the ``drawn`` ones to ``driving_values``, in steps.

    No step moves a length by more than the shortest reversed edge is long, so a
    step cannot jump over it, until ``max_steps`` or :data:`MAX_STEPS` caps the
    cost. Empty when there is nothing to walk: no edge is reversed, no dimension
    differs from the geometry, or the budget leaves no room for a step between.
    """
    if not reversed_:
        return []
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
    steps = min(
        MAX_STEPS,
        max_steps,
        math.ceil(max(travel / shortest, turn / MAX_TURN_DEG, 0.0)),
    )
    if steps < 2:
        return []
    path = [
        {
            index: start[index] + (target - start[index]) * step / steps
            if index in start
            else target
            for index, target in driving_values.items()
        }
        for step in range(1, steps)
    ]
    return list(itertools.chain(path, [driving_values]))
