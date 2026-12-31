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
(:mod:`geometry.sketch.dimension_walk`).
"""

import math

from geometry.sketch.projected import entity_point_names
from geometry.sketch.readouts import SATISFIED_TOL_MM
from geometry.sketch.schemas import (
    SketchArc,
    SketchCircle,
    SketchEntity,
    SketchLine,
)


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
