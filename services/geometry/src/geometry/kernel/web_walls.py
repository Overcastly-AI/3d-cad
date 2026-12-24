"""Where a web line's end or corner lands on a wall already in the body.

A web's end is square to its line. Where the wall is at a slant, one corner of
that end stops short (the run-on fills it) and the other can come out on the
wall's far side, where nobody drew anything. These helpers say which pieces of
a web, once the body is cut away, are its own and which are such strays. (An end
on another web of the same feature is :mod:`geometry.kernel.web_joints`.)
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import dataclass

from build123d import Edge, Face, Solid, Vector

from geometry.kernel.body_probe import BodyProbe
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM

#: How far inside the web its line is probed (mm), so that a wall the line only
#: lies along is not taken for metal in its way.
PROBE_IN = 1e-3
#: How far before a line's end a wall still counts as the one it ends on.
PROBE_BACK = 0.02
#: The top of a stray at a corner is within this many thicknesses of it. A longer
#: one is a strip cut off lengthwise, by a wall inside the web's thickness: it
#: stays. The top, because a draft widens everything below it: measured there, a
#: drafted corner drops exactly what the plain one does.
_STRAY_SPAN = 12.0


def under_line(line: Edge, pieces: Mapping[int, Solid], probe: BodyProbe) -> set[int]:
    """The *pieces* of a web its *line* runs through. All of them when the line
    is wholly inside the body: that web thickens a wall."""
    middles = [
        line.position_at((a + b) / 2 / line.length)
        for a, b, metal in probe.spans(line)
        if not metal and b - a > PROBE_BACK
    ]
    held = {
        i
        for i, s in pieces.items()
        if any(s.is_inside(at, KERNEL_LINEAR_TOL_MM) for at in middles)
    }
    return held or set(pieces)


@dataclass(frozen=True)
class FarSide:
    """The first wall ahead of a line's end: a point just beyond it, and
    whether the line was drawn to end on or in it."""

    point: Vector
    lands: bool


def far_side(ray: Edge, probe: BodyProbe) -> FarSide | None:
    """What *ray*, from :data:`PROBE_BACK` before a line's end straight on,
    meets first; ``None`` when nothing, or no far side within reach."""
    metal = next(((a, b) for a, b, inside in probe.spans(ray) if inside), None)
    if metal is None:
        return None
    out = max(metal[1], PROBE_BACK) + PROBE_IN
    if out >= ray.length:
        return None
    return FarSide(ray.position_at(out / ray.length), metal[0] <= 2 * PROBE_BACK)


def strays_at_corner[Key: Hashable](
    at: Vector,
    up: Vector,
    fixed: Sequence[Solid],
    loose: Mapping[Key, tuple[Solid, Sequence[Face]]],
    thickness: float,
) -> list[Key]:
    """At a corner drawn in or on a wall: the *loose* pieces (under no line),
    each with its top faces, that touch none of the *fixed* ones, even through
    each other. A piece with no top (a drafted corner's, lower down) only ever
    carries on another, so it goes too."""
    tied = list(fixed)
    left = {key: piece for key, (piece, _) in loose.items()}
    while True:
        joined = [
            key
            for key, piece in left.items()
            if any(piece.distance_to(s) <= KERNEL_LINEAR_TOL_MM for s in tied)
        ]
        if not joined:
            break
        tied += [left.pop(key) for key in joined]

    def span(tops: Sequence[Face]) -> float:
        away = [Vector(*v) - at for top in tops for v in top.vertices()]
        return max(((v - up * v.dot(up)).length for v in away), default=0.0)

    return [key for key in left if span(loose[key][1]) <= _STRAY_SPAN * thickness]
