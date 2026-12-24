"""Ids for a Hole feature's drill points, filled in when it is saved.

A drawing's dimension follows a hole by its point's id
(:class:`loft_wire.hole_params.HolePoint`). An editor that keeps the ids it was given
through a move, a reorder, an insert or a delete sends them back; a new point comes
without one and gets its own here. A stored feature nobody saves is never touched, so
its bytes and its evaluation stay what they were.

A client that sends no ids at all (a script written before them) says nothing about
which point is which. Its points keep the stored ids only when the list is as long as
it was and moved as a whole; any other list gets new ids, and a dimension on one of
the old points says it is lost instead of moving to a neighbour.
"""

import math
import uuid
from collections.abc import Sequence

from loft_wire.features import AuthoredEnvelope, HoleFeature
from loft_wire.geometry import Vec3
from loft_wire.hole_params import HolePoint, implied_point_id

#: How far two points may differ (mm) and still have moved by one vector.
_SAME_STEP_MM = 1e-6


def with_point_ids[E: AuthoredEnvelope](
    envelope: E, stored: AuthoredEnvelope | None = None, *, new: bool = False
) -> E:
    """*envelope* with an id on every drill point, if it is a Hole.

    *stored* is the feature as it was; *new* says there is none, and the ids are then
    the ones its points answer to anyway (:func:`implied_point_id`)."""
    if not isinstance(envelope, HoleFeature):
        return envelope
    points = envelope.params.positions()
    ids = [p.id for p in points]
    if new:
        known: list[str | None] = [implied_point_id(n) for n in range(len(points))]
    elif all(i is None for i in ids) and isinstance(stored, HoleFeature):
        known = _carried(stored.params.positions(), points)
    else:
        known = [None] * len(points)
    taken: set[str] = set()
    out: list[HolePoint] = []
    reserved = {i for i in ids if i is not None}
    for point, given in zip(points, known, strict=True):
        own = point.id
        if own is None and given not in reserved:
            own = given
        if own is None or own in taken:
            own = uuid.uuid4().hex[:12]
        taken.add(own)
        out.append(point.model_copy(update={"id": own}))
    params = envelope.params.model_copy(
        update={"position": out[0], "extra_positions": out[1:] or None}
    )
    return envelope.model_copy(update={"params": params})


def _carried(
    before: Sequence[HolePoint], after: Sequence[HolePoint]
) -> list[str | None]:
    """The ids *before* gives *after*, when the whole list moved by one vector."""
    if len(before) != len(after):
        return [None] * len(after)
    first = _step(before[0], after[0])
    if any(
        math.dist(_step(b, a), first) > _SAME_STEP_MM
        for b, a in zip(before, after, strict=True)
    ):
        return [None] * len(after)
    return [p.id or implied_point_id(n) for n, p in enumerate(before)]


def _step(a: Vec3, b: Vec3) -> tuple[float, float, float]:
    return b.x - a.x, b.y - a.y, b.z - a.z
