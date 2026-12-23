"""Is an overlap a thread engaged in its mating thread, or a collision?

Threads are cosmetic (RESEARCH §34): a screw is a plain rod at the nominal
diameter and a tapped hole or nut a plain bore at the minor diameter, so an
engaged pair always overlaps in the thin tube between them. This module tells
that tube from a collision (ASM-FASTENER-CLASH). An overlap is an engagement
only when BOTH hold:

* the other body has a cylinder on the thread's own axis that mates with it
  (the caller says which diameters do), and none beside it that does not; and
* the whole overlap lies in the tube between that cylinder and the thread's
  own, over the threaded length. Whatever sticks out of the tube (a head, a
  plain shank, a tip past the bottom of the hole, a screw off the hole's axis,
  material with no hole at all) is a collision, and one is enough.

A boolean that fails says nothing, so it is never an engagement: the pair
stays in the clash list.

OCP's surface adaptor is untyped to pyright; the directives scope that
relaxation to this file only.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from build123d import Plane, Solid, Vector
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.TopAbs import TopAbs_REVERSED

from geometry.kernel.cylinder_axis import cylinder_face_axis
from geometry.kernel.interference import CLASH_VOLUME_FLOOR_MM3
from geometry.kernel.types import BodyShape

#: How far (mm) a mating cylinder's axis may sit from the thread's, over the
#: threaded length, and how much a diameter may differ from a nominal one: a
#: micron, well above solver and STEP noise and far below any fit.
COAXIAL_TOL_MM = 1e-3
#: 1 - |cos| below which two axes are parallel before that distance is measured.
_PARALLEL_TOL = 1e-6


@dataclass(frozen=True)
class ThreadZone:
    """A thread in world space: its axis (a point on it and a unit direction),
    where along it the thread runs, and its own cylinder's diameter (a screw's
    shank, a nut's bore)."""

    origin: tuple[float, float, float]
    direction: tuple[float, float, float]
    z_min: float
    z_max: float
    diameter: float
    external: bool


def _mating_diameters(body: BodyShape, zone: ThreadZone) -> list[float]:
    """Diameters of *body*'s cylinders on the thread's axis, facing it (a bore
    for a screw, a rod for a nut), over its length, on the overlapping side."""
    origin, axis = Vector(*zone.origin), Vector(*zone.direction).normalized()
    found: list[float] = []
    for face in body.faces():
        cylinder = cylinder_face_axis(face)
        if cylinder is None:
            continue
        point, direction, radius = cylinder
        if 1.0 - abs(direction.dot(axis)) > _PARALLEL_TOL:
            continue
        surface = BRepAdaptor_Surface(face.wrapped)
        ends = [
            point + direction * v
            for v in (surface.FirstVParameter(), surface.LastVParameter())
        ]
        along = sorted((end - origin).dot(axis) for end in ends)
        if min(along[1], zone.z_max) - max(along[0], zone.z_min) <= COAXIAL_TOL_MM:
            continue
        off = max(
            (end - origin - axis * (end - origin).dot(axis)).length for end in ends
        )
        if off > COAXIAL_TOL_MM:
            continue
        outward = surface.Cylinder().Direct() != (
            face.wrapped.Orientation() == TopAbs_REVERSED
        )
        # A bore's outward normal points at its axis, a rod's away from it.
        if outward == zone.external:
            continue
        diameter = 2.0 * radius
        inside = diameter < zone.diameter - COAXIAL_TOL_MM
        outside = diameter > zone.diameter + COAXIAL_TOL_MM
        if inside if zone.external else outside:
            found.append(diameter)
    return found


def is_thread_engagement(
    threaded: BodyShape,
    other: BodyShape,
    zone: ThreadZone,
    mates: Callable[[float], bool],
) -> bool:
    """True when *threaded* and *other*, both at their world placements, overlap
    only as *zone*'s thread engaged in a cylinder whose diameter *mates*."""
    diameters = _mating_diameters(other, zone)
    if not diameters or not all(mates(d) for d in diameters):
        return False
    limits = (*diameters, zone.diameter)
    inner = min(limits) / 2.0 - 2 * COAXIAL_TOL_MM
    outer = max(limits) / 2.0 + 2 * COAXIAL_TOL_MM
    axis = Vector(*zone.direction).normalized()
    base = Vector(*zone.origin) + axis * (zone.z_min - COAXIAL_TOL_MM)
    plane = Plane(origin=base, z_dir=axis)
    height = zone.z_max - zone.z_min + 2 * COAXIAL_TOL_MM
    try:
        tube = Solid.make_cylinder(outer, height, plane).cut(
            Solid.make_cylinder(inner, height, plane)
        )
        common = threaded.intersect(other)
        for lump in common.solids() if common is not None else []:
            if sum(s.volume for s in lump.cut(tube).solids()) > CLASH_VOLUME_FLOOR_MM3:
                return False
    except Exception:  # an OCCT fault proves nothing: leave it a clash
        return False
    return True
