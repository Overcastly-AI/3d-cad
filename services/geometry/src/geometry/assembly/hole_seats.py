"""Which hole of a hole pattern its seed sits in (ASM-HOLE-PATTERN-SEED).

A pattern on holes places one copy at every hole, so it has to know the hole
the seed already fills. That is a fact of the solved geometry, not of the click
that named the pattern: a bolt head usually hides its own hole, so the user
picks a neighbour, and a part edit can move a hole out from under its seed.

For every seed the round axes of its bodies (cylindrical and conical faces,
circular edges) are compared with the axes of the holes:

- on a hole's axis: the seed sits in that hole. A seed with no such axis (a
  square key) counts by its centre of volume;
- else, an axis that is roughly parallel and passes inside the hole: a part
  dropped in by hand, not jointed. It keeps its small offset in every copy;
- a seed at no hole is allowed only when a mate ties it, directly or through
  other seeds, to one that is (a tag joined to its screw); otherwise the
  pattern is refused, because its copies would hang in the air.

The seeds must agree on one hole. Distance along the axis does not matter: a
nut on the far side, or under a second plate, belongs to its hole. It only
decides between two driving parts stacked on one axis, where the seed belongs
to the one it is seated on.

The OCP wheel ships no type stubs; the directives scope that to this file.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import math
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

import numpy as np
from build123d import CenterOf, GeomType
from numpy.typing import NDArray
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface

from geometry.assembly.transform import Pose
from geometry.kernel.types import BodyShape

Vector = NDArray[np.float64]

#: A seed axis this close (mm) to a hole's axis is on it. Far above the
#: solver's residual, far below the slack of any clearance hole.
ON_AXIS_TOL_MM = 1e-3

#: Directions this close (radians) are parallel, for the same test.
_PARALLEL_RAD = 1e-4

#: A hand-placed seed may lean this much (radians) and still be in its hole.
_LEAN_RAD = math.radians(5.0)


@dataclass(frozen=True)
class RoundAxis:
    """An axis of a body: a point on it, and its direction."""

    point: Vector
    direction: Vector


@dataclass(frozen=True)
class SeedAxes:
    """A part's round axes and its centre of volume, in the part's frame. A
    circular edge gives its axis at its own centre, so the points also say
    where along the axis the part can be seated."""

    axes: tuple[RoundAxis, ...]
    centre: Vector


@dataclass(frozen=True)
class HoleAxis:
    """A hole of the pattern in the world: which driving instance (by its
    position in the pattern), which hole of it, and where."""

    driver: int
    hole: int
    centre: Vector
    axis: Vector
    radius: float

    @property
    def key(self) -> tuple[int, int]:
        return (self.driver, self.hole)


@dataclass(frozen=True)
class SeedBodies:
    """One seed instance as the search reads it: its solved parts."""

    instance_id: uuid.UUID
    name: str
    parts: tuple[tuple[SeedAxes, Pose], ...]


class SeedSeatError(Exception):
    """The seeds do not sit in one hole of the pattern."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _axis(ax1: object) -> RoundAxis:
    p, d = ax1.Location(), ax1.Direction()
    return RoundAxis(
        point=np.array([p.X(), p.Y(), p.Z()], dtype=np.float64),
        direction=np.array([d.X(), d.Y(), d.Z()], dtype=np.float64),
    )


def seed_axes(body: BodyShape) -> SeedAxes:
    """The round axes of *body* (see :class:`SeedAxes`)."""
    axes: list[RoundAxis] = []
    for face in body.faces():
        if face.geom_type == GeomType.CYLINDER:
            axes.append(_axis(BRepAdaptor_Surface(face.wrapped).Cylinder().Axis()))
        elif face.geom_type == GeomType.CONE:
            axes.append(_axis(BRepAdaptor_Surface(face.wrapped).Cone().Axis()))
    for edge in body.edges():
        if edge.geom_type == GeomType.CIRCLE:
            axes.append(_axis(BRepAdaptor_Curve(edge.wrapped).Circle().Axis()))
    centre = body.center(CenterOf.MASS)
    return SeedAxes(
        axes=tuple(axes),
        centre=np.array([centre.X, centre.Y, centre.Z], dtype=np.float64),
    )


@dataclass(frozen=True)
class _Found:
    """The holes one seed sits in, each with how far along the axis it is."""

    exact: dict[tuple[int, int], float]
    near: dict[tuple[int, int], float]


def _lateral(point: Vector, axis: Vector, centre: Vector) -> tuple[float, float]:
    """How far *centre* is from the line (*point*, *axis*), across and along."""
    offset = centre - point
    along = float(np.dot(offset, axis))
    return float(np.linalg.norm(offset - along * axis)), abs(along)


def _holes_of(seed: SeedBodies, holes: Sequence[HoleAxis]) -> _Found:
    exact: dict[tuple[int, int], float] = {}
    near: dict[tuple[int, int], float] = {}
    centres: dict[tuple[int, int], float] = {}
    for axes, pose in seed.parts:
        world = [
            (pose.apply_point(a.point), pose.apply_direction(a.direction))
            for a in axes.axes
        ]
        middle = pose.apply_point(axes.centre)
        for hole in holes:
            for point, direction in world:
                lean = float(np.linalg.norm(np.cross(direction, hole.axis)))
                if lean > math.sin(_LEAN_RAD):
                    continue
                across, along = _lateral(point, direction, hole.centre)
                if across <= ON_AXIS_TOL_MM and lean <= _PARALLEL_RAD:
                    exact[hole.key] = min(along, exact.get(hole.key, math.inf))
                elif across < hole.radius:
                    near[hole.key] = min(along, near.get(hole.key, math.inf))
            across, along = _lateral(hole.centre, hole.axis, middle)
            if across <= ON_AXIS_TOL_MM:
                centres[hole.key] = min(along, centres.get(hole.key, math.inf))
    return _Found(exact=exact or centres, near=near)


def _carried(
    placed: Iterable[uuid.UUID],
    links: Iterable[tuple[uuid.UUID, uuid.UUID]],
    seeds: set[uuid.UUID],
) -> set[uuid.UUID]:
    """The seeds tied by mates, through seeds only, to a *placed* one."""
    reached = set(placed)
    pairs = [(a, b) for a, b in links if a in seeds and b in seeds]
    grew = True
    while grew:
        grew = False
        for a, b in pairs:
            if (a in reached) != (b in reached):
                reached |= {a, b}
                grew = True
    return reached


def _listed(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def occupied_hole(
    seeds: Sequence[SeedBodies],
    holes: Sequence[HoleAxis],
    picked: tuple[int, int],
    links: Iterable[tuple[uuid.UUID, uuid.UUID]] = (),
) -> tuple[int, int]:
    """The hole of *holes* the *seeds* sit in (:attr:`HoleAxis.key`).

    *picked* is the hole the user clicked: it settles a seed that sits in
    several holes at once (a strap over two of four). Raises
    :class:`SeedSeatError` when the seeds sit in none, or in different ones.
    A seed without a body is not in *seeds*; with no seed at all the picked
    hole stands, since nothing is drawn.
    """
    if not seeds:
        return picked
    found = {seed.instance_id: _holes_of(seed, holes) for seed in seeds}
    at = {key: f.exact or f.near for key, f in found.items() if f.exact or f.near}
    carried = _carried(at, links, set(found))
    stray = [seed.name for seed in seeds if seed.instance_id not in carried]
    if stray:
        raise SeedSeatError(
            "pattern_seed_not_in_hole",
            f"{_listed(stray)} {'is' if len(stray) == 1 else 'are'} not in any of "
            "these holes, so the copies would not be either. Place the component "
            "in one of the holes first, or pick a hole of the set it is in.",
        )
    common = set.intersection(*(set(holes_at) for holes_at in at.values()))
    if not common:
        raise SeedSeatError(
            "pattern_seeds_in_different_holes",
            f"{_listed([s.name for s in seeds if s.instance_id in at])} sit in "
            "different holes. Repeat the components of one hole.",
        )
    # Two driving parts stacked on one axis: the one the seeds are seated on.
    along = {key: min(holes_at[key] for holes_at in at.values()) for key in common}
    nearest = min(along.values())
    seated = {key[0] for key in common if along[key] <= nearest + ON_AXIS_TOL_MM}
    driver = picked[0] if picked[0] in seated else min(seated)
    left = sorted(key for key in common if key[0] == driver)
    if picked in left:
        return picked
    if len(left) > 1:
        raise SeedSeatError(
            "pattern_seed_in_several_holes",
            f"{_listed([s.name for s in seeds if s.instance_id in at])} "
            f"{'sits' if len(at) == 1 else 'sit'} in several of these holes at "
            "once. Pick one of the holes it is in.",
        )
    return left[0]
