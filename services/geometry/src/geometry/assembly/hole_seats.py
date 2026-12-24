"""Which hole of a hole pattern its seeds start from (ASM-HOLE-PATTERN-SEED).

A pattern on holes places one copy at every other hole, so it needs the hole
the seeds already fill. Usually that is the stored one. When it is not (a bolt
head hides its own hole, so the user clicked a neighbour), the solved geometry
says which it is. The rule, in order:

1. any seed sits in the stored hole: that hole, always;
2. else, if the seeds sit only in holes on OTHER axes: one of those. This is the
   only case that departs from the stored hole. A seed in line with the stored
   hole, in another plate of a stack, leaves it alone: a spacer standing on a
   washer reaches the next plate and not its own;
3. seeds in no hole ride along with the others, keeping their offset (a dowel
   or a clip beside its bolt);
4. no seed sits in a hole: the stored hole, with a warning. A pattern offset
   from its holes on purpose is valid.

A seed SITS IN a hole when its axis runs through the hole's clearance and it
overlaps the hole's depth or touches one of its rims (a washer, a nut under the
plate). Depth is that of the whole hole, so either rim of a plate reads the
same, and a bolt that goes through two stacked plates sits in both. An axis is
one with a mostly complete cylinder, cone or circle about it, so a rounded
corner does not count; a part with none (a square key) is read by its centre.

The OCP wheel ships no type stubs; the directives scope that to this file.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import math
import uuid
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from build123d import CenterOf, GeomType
from numpy.typing import NDArray
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface

from geometry.assembly.transform import Pose
from geometry.kernel.types import BodyShape

Vector = NDArray[np.float64]

#: Two features this close (mm) share an axis, a radius or an end.
_SAME_MM = 1e-4

#: Directions this close (radians) are the same axis.
_SAME_RAD = 1e-5

#: A seed this close (mm) along the axis touches the rim.
_TOUCH_MM = 0.1

#: A hand-placed seed may lean this much (radians) and still be in its hole.
_LEAN_COS = math.cos(math.radians(5.0))

#: How far off the axis a seed may be beyond its clearance, per hole radius: a
#: bolt drawn at its nominal thread size, and a part read by its centre.
_ROUND_SLACK = 0.1
_CENTRE_SLACK = 0.25


@dataclass(frozen=True)
class RoundFeature:
    """What one axis of a body carries: its radius there and its extent,
    measured along ``direction`` from ``point``."""

    point: Vector
    direction: Vector
    radius: float
    low: float
    high: float
    #: How much of a turn (radians) it covers.
    sweep: float


@dataclass(frozen=True)
class SeedShape:
    """A part as the search reads it, in the part's frame: its round axes, or
    its centre and outline points when it has none."""

    rounds: tuple[RoundFeature, ...]
    centre: Vector
    outline: Vector


@dataclass(frozen=True)
class HoleAxis:
    """A hole of the pattern in the world: which driving instance (by its
    position in the pattern), which hole of it, where its rim is, and its depth
    as offsets from the rim along ``axis``."""

    driver: int
    hole: int
    centre: Vector
    axis: Vector
    radius: float
    low: float
    high: float

    @property
    def key(self) -> tuple[int, int]:
        return (self.driver, self.hole)


@dataclass(frozen=True)
class SeedBodies:
    """One seed instance as the search reads it: its solved parts."""

    instance_id: uuid.UUID
    name: str
    parts: tuple[tuple[SeedShape, Pose], ...]


@dataclass(frozen=True)
class SeatWarning:
    """Something about the seeds the user should check; the copies are placed."""

    code: str
    message: str


def _vec(p: object) -> Vector:
    return np.array([p.X(), p.Y(), p.Z()], dtype=np.float64)


def round_features(body: BodyShape) -> list[RoundFeature]:
    """Every cylindrical and conical face and circular edge of *body*."""
    found: list[RoundFeature] = []
    for face in body.faces():
        if face.geom_type not in (GeomType.CYLINDER, GeomType.CONE):
            continue
        surface = BRepAdaptor_Surface(face.wrapped)
        v = (surface.FirstVParameter(), surface.LastVParameter())
        if face.geom_type == GeomType.CYLINDER:
            shape = surface.Cylinder()
            radii = (float(shape.Radius()),)
            ends = v
        else:
            shape = surface.Cone()
            half = shape.SemiAngle()
            radii = tuple(abs(shape.RefRadius() + x * math.sin(half)) for x in v)
            ends = tuple(x * math.cos(half) for x in v)
        axis = shape.Axis()
        found.append(
            RoundFeature(
                point=_vec(axis.Location()),
                direction=_vec(axis.Direction()),
                radius=min(radii),
                low=min(ends),
                high=max(ends),
                sweep=abs(surface.LastUParameter() - surface.FirstUParameter()),
            )
        )
    for edge in body.edges():
        if edge.geom_type != GeomType.CIRCLE:
            continue
        curve = BRepAdaptor_Curve(edge.wrapped)
        circle = curve.Circle()
        found.append(
            RoundFeature(
                point=_vec(circle.Location()),
                direction=_vec(circle.Axis().Direction()),
                radius=float(circle.Radius()),
                low=0.0,
                high=0.0,
                sweep=abs(curve.LastParameter() - curve.FirstParameter()),
            )
        )
    return found


def _by_axis(features: Sequence[RoundFeature]) -> list[list[RoundFeature]]:
    """*features* grouped by axis, each group re-measured from its first
    member's point and direction."""
    groups: list[list[RoundFeature]] = []
    points = np.empty((len(features), 3))
    directions = np.empty((len(features), 3))
    for f in features:
        n = len(groups)
        offset = f.point - points[:n]
        along = np.einsum("ij,ij->i", offset, directions[:n])
        across = np.linalg.norm(offset - along[:, None] * directions[:n], axis=1)
        lean = np.linalg.norm(np.cross(directions[:n], f.direction), axis=1)
        same = np.flatnonzero((across <= _SAME_MM) & (lean <= _SAME_RAD))
        if same.size == 0:
            points[n], directions[n] = f.point, f.direction
            groups.append([f])
            continue
        at = int(same[0])
        first = groups[at][0]
        turn = 1.0 if float(np.dot(first.direction, f.direction)) > 0 else -1.0
        ends = [float(along[at]) + turn * x for x in (f.low, f.high)]
        groups[at].append(
            RoundFeature(
                point=first.point,
                direction=first.direction,
                radius=f.radius,
                low=min(ends),
                high=max(ends),
                sweep=f.sweep,
            )
        )
    return groups


def _most_of_a_turn(group: Sequence[RoundFeature]) -> list[RoundFeature]:
    """The members of one axis that go more than half way round, counting the
    pieces of a split face or edge together."""

    def alike(a: RoundFeature, b: RoundFeature) -> bool:
        return (
            abs(a.radius - b.radius) <= _SAME_MM
            and abs(a.low - b.low) <= _SAME_MM
            and abs(a.high - b.high) <= _SAME_MM
        )

    return [
        f for f in group if sum(g.sweep for g in group if alike(f, g)) > math.pi + 1e-6
    ]


def seed_shape(body: BodyShape) -> SeedShape:
    """*body* as the search reads it (see :class:`SeedShape`)."""
    rounds: list[RoundFeature] = []
    for group in _by_axis(round_features(body)):
        kept = _most_of_a_turn(group)
        if kept:
            rounds.append(
                RoundFeature(
                    point=group[0].point,
                    direction=group[0].direction,
                    radius=min(f.radius for f in kept),
                    low=min(f.low for f in kept),
                    high=max(f.high for f in kept),
                    sweep=2.0 * math.pi,
                )
            )
    centre = body.center(CenterOf.MASS)
    outline = [(v.X, v.Y, v.Z) for v in body.vertices()]
    if any(face.geom_type != GeomType.PLANE for face in body.faces()):
        # Its corners do not bound it (a ball has none that do): use its box.
        box = body.bounding_box()
        outline += [
            (x, y, z)
            for x in (box.min.X, box.max.X)
            for y in (box.min.Y, box.max.Y)
            for z in (box.min.Z, box.max.Z)
        ]
    return SeedShape(
        rounds=tuple(rounds),
        centre=np.array([centre.X, centre.Y, centre.Z], dtype=np.float64),
        outline=np.array(outline, dtype=np.float64).reshape(-1, 3),
    )


def hole_depth(
    features: Sequence[RoundFeature], centre: Vector, axis: Vector
) -> tuple[float, float]:
    """How far the hole with a rim at *centre* reaches along *axis*, both ways:
    every wall about its axis that continues it (a counterbore and its bore)."""
    walls: list[tuple[float, float]] = []
    for f in features:
        offset = f.point - centre
        along = float(np.dot(offset, axis))
        if (
            f.high - f.low <= _SAME_MM
            or float(np.linalg.norm(np.cross(f.direction, axis))) > _SAME_RAD
            or float(np.linalg.norm(offset - along * axis)) > _SAME_MM
        ):
            continue
        turn = 1.0 if float(np.dot(f.direction, axis)) > 0 else -1.0
        ends = sorted((along + turn * f.low, along + turn * f.high))
        walls.append((ends[0], ends[1]))
    low = high = 0.0
    grew = True
    while grew:
        grew = False
        for a, b in walls:
            if a <= high + _SAME_MM and b >= low - _SAME_MM and (a < low or b > high):
                low, high = min(low, a), max(high, b)
                grew = True
    return low, high


def _meets(low: float, high: float, hole: HoleAxis) -> tuple[float, float] | None:
    """The middle and the length of the stretch a seed from *low* to *high*
    shares with the hole's depth (both along the hole's axis from its rim), or
    None."""
    start, end = max(low, hole.low), min(high, hole.high)
    return None if start > end + _TOUCH_MM else (0.5 * (start + end), end - start)


def _seat(shape: SeedShape, pose: Pose, hole: HoleAxis) -> float | None:
    """How much of the hole's depth the part fills (mm, about 0 when it only
    touches a rim), or None when it does not sit in the hole."""
    for f in shape.rounds:
        direction = pose.apply_direction(f.direction)
        turn = float(np.dot(direction, hole.axis))
        if abs(turn) < _LEAN_COS:
            continue
        offset = pose.apply_point(f.point) - hole.centre
        base = float(np.dot(offset, hole.axis))
        ends = sorted((base + turn * f.low, base + turn * f.high))
        met = _meets(ends[0], ends[1], hole)
        if met is None:
            continue
        at, length = met
        there = offset + direction * ((at - base) / turn)
        across = float(np.linalg.norm(there - at * hole.axis))
        slack = max(hole.radius - f.radius, 0.0) + _ROUND_SLACK * hole.radius
        if across <= min(slack, hole.radius):
            return length
    if shape.rounds:
        return None
    offset = pose.apply_point(shape.centre) - hole.centre
    across = float(np.linalg.norm(offset - np.dot(offset, hole.axis) * hole.axis))
    if across > _CENTRE_SLACK * hole.radius:
        return None
    heights = [
        float(np.dot(pose.apply_point(p) - hole.centre, hole.axis))
        for p in shape.outline
    ]
    met = _meets(min(heights), max(heights), hole) if heights else None
    return None if met is None else met[1]


def _in_line(a: HoleAxis, b: HoleAxis) -> bool:
    """Whether two holes are one column: the axis of one runs through the other."""
    offset = b.centre - a.centre
    across = offset - np.dot(offset, a.axis) * a.axis
    return (
        abs(float(np.dot(a.axis, b.axis))) >= _LEAN_COS
        and float(np.linalg.norm(across)) < a.radius
    )


def _listed(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def starting_hole(
    seeds: Sequence[SeedBodies],
    holes: Sequence[HoleAxis],
    stored: tuple[int, int],
) -> tuple[tuple[int, int], SeatWarning | None]:
    """The hole of *holes* (:attr:`HoleAxis.key`) the copies are measured from,
    by the module's rule, and what the user should check, if anything.

    A seed without a body is not in *seeds*; with no seed at all the stored
    hole stands, since nothing is drawn.
    """
    if not seeds:
        return stored, None

    by_key = {hole.key: hole for hole in holes}
    own = by_key[stored]
    found: list[tuple[SeedBodies, dict[tuple[int, int], float]]] = []
    for seed in seeds:
        fills: dict[tuple[int, int], float] = {}
        for hole in holes:
            seats = [_seat(shape, pose, hole) for shape, pose in seed.parts]
            lengths = [length for length in seats if length is not None]
            if lengths:
                fills[hole.key] = max(lengths)
        found.append((seed, fills))
    start, warning = _start(found, by_key, own)
    return start, warning or _doubled(found, by_key)


def _start(
    found: Sequence[tuple[SeedBodies, dict[tuple[int, int], float]]],
    by_key: dict[tuple[int, int], HoleAxis],
    own: HoleAxis,
) -> tuple[tuple[int, int], SeatWarning | None]:
    votes = Counter(key for _, fills in found for key in fills)
    if own.key in votes:
        return own.key, None
    if not votes:
        names = _listed([seed.name for seed, _ in found])
        return own.key, SeatWarning(
            "pattern_seed_not_in_hole",
            f"{names} {'is' if len(found) == 1 else 'are'} not in any of these "
            "holes. The copies keep the same offset from the other holes.",
        )
    in_line = [
        seed.name
        for seed, fills in found
        if any(_in_line(own, by_key[key]) for key in fills)
    ]
    if in_line:
        return own.key, SeatWarning(
            "pattern_seed_not_in_hole",
            f"{_listed(in_line)} {'is' if len(in_line) == 1 else 'are'} in line "
            "with the picked hole, but in another plate. The copies keep the same "
            "offset from the other holes.",
        )
    # The hole most seeds share, on the stored hole's own part when it can be.
    best = min(votes, key=lambda k: (-votes[k], k[0] != own.driver, k))
    if all(_in_line(by_key[best], by_key[key]) for key in votes):
        return best, None
    names = _listed([seed.name for seed, fills in found if fills])
    return best, SeatWarning(
        "pattern_seed_in_several_holes",
        f"{names} {'fills' if sum(bool(f) for _, f in found) == 1 else 'fill'} "
        "several of these holes, and not the one picked, so the copies start from "
        "one of them. Pick the hole to start from.",
    )


def _doubled(
    found: Sequence[tuple[SeedBodies, dict[tuple[int, int], float]]],
    by_key: dict[tuple[int, int], HoleAxis],
) -> SeatWarning | None:
    """A seed through several plates that all drive the pattern: every plate
    asks for its own copy in the same column."""
    for seed, fills in found:
        through = [
            by_key[key]
            for key, length in fills.items()
            if length > max(0.5 * (by_key[key].high - by_key[key].low), _TOUCH_MM)
        ]
        plates = max(
            (len({b.driver for b in through if _in_line(a, b)}) for a in through),
            default=0,
        )
        if plates < 2:
            continue
        what = "bolts" if "bolt" in seed.name.lower() else "parts"
        many, which = (
            ("two", "both plates") if plates == 2 else (str(plates), f"{plates} plates")
        )
        return SeatWarning(
            "pattern_several_per_hole",
            f"Each hole gets {many} {what}, because {which} are ticked. Tick one "
            "plate to get one.",
        )
    return None
