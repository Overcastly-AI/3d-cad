"""Which overlaps are library fasteners screwed in (ASM-FASTENER-CLASH).

Geometry decides the shape of the overlap (:mod:`geometry.kernel.
thread_engagement`); this module decides whether the two threads are the same
one. When unsure it says clash. A screw engages:

* a library nut of its own thread, and no other library fastener (a washer has
  no thread, whatever its bore);
* a hole its Hole feature tapped for that thread; or
* with no callout on a hole of that diameter, a bore in the thread's own 6H
  minor diameter range (ISO 965-2) that is not also another size's ISO 273
  clearance hole: a hole someone drew at the tap size. Ø8.4 is in M10's range
  but is how M8 clearance is drilled, so an M10 in it is a clash.

A nut engages nothing but a library screw: a modelled rod at its diameter may
as well be a dowel.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from functools import partial

import numpy as np
from loft_wire.assemblies import EvaluateAssemblyRequest, EvaluatedInstance
from loft_wire.fasteners import THREADS, FastenerThread
from loft_wire.features import HoleFeature

from geometry.assembly.mirrors import source_part_key
from geometry.assembly.transform import Pose
from geometry.kernel.thread_engagement import (
    COAXIAL_TOL_MM,
    ThreadZone,
    is_thread_engagement,
)
from geometry.kernel.types import BodyShape


@dataclass(frozen=True)
class TappedHole:
    diameter: float
    nominal: float
    pitch: float


@dataclass(frozen=True)
class PartThreads:
    """The threads one part brings to a pair: its own, when it is a library
    screw or nut, and the holes it is tapped with. In a *library* part those
    are all it has, so no other bore of it is ever read as a tapped hole."""

    library: bool = False
    fastener: FastenerThread | None = None
    tapped: frozenset[TappedHole] = field(default_factory=frozenset[TappedHole])


NO_THREADS = PartThreads()
#: ISO 273 clearance holes for every size in the library.
_CLEARANCES = tuple(d for dims in THREADS.values() for d in dims.clearance)


def _instances(request: EvaluateAssemblyRequest) -> Iterator[EvaluatedInstance]:
    for instance in request.instances:
        if instance.sub_assembly is None:
            yield instance
        else:
            yield from _instances(instance.sub_assembly)


def _threads_of(instance: EvaluatedInstance) -> PartThreads:
    if instance.fastener is not None:
        thread = instance.fastener.thread
        if thread is None or thread.external:
            return PartThreads(library=True, fastener=thread)
        nut = TappedHole(
            thread.minor_min_mm, thread.nominal_diameter_mm, thread.pitch_mm
        )
        return PartThreads(library=True, fastener=thread, tapped=frozenset({nut}))
    tapped = {
        TappedHole(
            hole.params.diameter_mm,
            hole.params.thread.nominal_diameter_mm,
            hole.params.thread.pitch_mm,
        )
        for entry in instance.features
        if isinstance(hole := entry.feature, HoleFeature)
        and hole.params.thread is not None
    }
    return PartThreads(tapped=frozenset(tapped))


class ThreadBook:
    """Every part's threads, by part key; an opposite hand has its source's
    (it is reflected about its own X, which leaves a fastener as it was)."""

    def __init__(self, request: EvaluateAssemblyRequest) -> None:
        self._by_key: dict[str, PartThreads] = {}
        for instance in _instances(request):
            if instance.part_key not in self._by_key:
                self._by_key[instance.part_key] = _threads_of(instance)
        self.any_fastener = any(t.fastener is not None for t in self._by_key.values())

    def of(self, part_key: str) -> PartThreads:
        return self._by_key.get(source_part_key(part_key), NO_THREADS)


@dataclass(frozen=True)
class ThreadedBody:
    """A body at its world placement, and the threads of its part."""

    body: BodyShape
    pose: Pose
    threads: PartThreads


def _zone(thread: FastenerThread, pose: Pose) -> ThreadZone:
    axis = pose.apply_direction(np.array([0.0, 0.0, 1.0]))
    return ThreadZone(
        origin=(float(pose.t[0]), float(pose.t[1]), float(pose.t[2])),
        direction=(float(axis[0]), float(axis[1]), float(axis[2])),
        z_min=thread.z_min_mm,
        z_max=thread.z_max_mm,
        diameter=thread.nominal_diameter_mm,
    )


def _takes_screw(screw: FastenerThread, holes: PartThreads, diameter: float) -> bool:
    callouts = [
        hole
        for hole in holes.tapped
        if abs(hole.diameter - diameter) <= 2 * COAXIAL_TOL_MM
    ]
    if callouts or holes.library:
        return any(
            abs(hole.nominal - screw.nominal_diameter_mm) <= COAXIAL_TOL_MM
            and abs(hole.pitch - screw.pitch_mm) <= COAXIAL_TOL_MM
            for hole in callouts
        )
    if any(abs(diameter - drill) <= 2 * COAXIAL_TOL_MM for drill in _CLEARANCES):
        return False
    return (
        screw.minor_min_mm - COAXIAL_TOL_MM
        <= diameter
        <= screw.minor_max_mm + COAXIAL_TOL_MM
    )


def is_engaged(a: ThreadedBody, b: ThreadedBody) -> bool:
    """True when the overlap of *a* and *b* is a library screw in the thread
    made for it."""
    for body, other in ((a, b), (b, a)):
        thread = body.threads.fastener
        if thread is not None and thread.external:
            return is_thread_engagement(
                body.body,
                other.body,
                _zone(thread, body.pose),
                partial(_takes_screw, thread, other.threads),
            )
    return False
