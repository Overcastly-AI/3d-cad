"""Which overlaps are library fasteners screwed in (ASM-FASTENER-CLASH).

Geometry decides the shape of the overlap (:mod:`geometry.kernel.
thread_engagement`); this module decides whether the two threads are the same
one. A bore takes a screw when the Hole feature that drilled it was tapped for
that designation, or, with no callout on a hole of that diameter, when it lies
in the thread's own 6H minor diameter range (ISO 965-2): a hole someone drew at
the tap size. A hole tapped for another thread, or drilled somewhere between
tap size and clearance, does not, and stays a clash.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass, field
from functools import partial

import numpy as np
from loft_wire.assemblies import EvaluateAssemblyRequest, EvaluatedInstance
from loft_wire.fasteners import FastenerThread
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
    fastener, and the holes it is tapped with."""

    fastener: FastenerThread | None = None
    tapped: frozenset[TappedHole] = field(default_factory=frozenset[TappedHole])


NO_THREADS = PartThreads()


def _instances(request: EvaluateAssemblyRequest) -> Iterator[EvaluatedInstance]:
    for instance in request.instances:
        if instance.sub_assembly is None:
            yield instance
        else:
            yield from _instances(instance.sub_assembly)


def _threads_of(instance: EvaluatedInstance) -> PartThreads:
    thread = instance.fastener.thread if instance.fastener is not None else None
    if thread is not None and not thread.external:
        nut = TappedHole(
            thread.minor_min_mm, thread.nominal_diameter_mm, thread.pitch_mm
        )
        return PartThreads(thread, frozenset({nut}))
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
    return PartThreads(thread, frozenset(tapped))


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
        diameter=(
            thread.nominal_diameter_mm if thread.external else thread.minor_min_mm
        ),
        external=thread.external,
    )


def _takes_screw(screw: FastenerThread, holes: PartThreads, diameter: float) -> bool:
    callouts = [
        hole
        for hole in holes.tapped
        if abs(hole.diameter - diameter) <= 2 * COAXIAL_TOL_MM
    ]
    if callouts:
        return any(
            abs(hole.nominal - screw.nominal_diameter_mm) <= COAXIAL_TOL_MM
            and abs(hole.pitch - screw.pitch_mm) <= COAXIAL_TOL_MM
            for hole in callouts
        )
    return (
        screw.minor_min_mm - COAXIAL_TOL_MM
        <= diameter
        <= screw.minor_max_mm + COAXIAL_TOL_MM
    )


def _fits_nut(nut: FastenerThread, diameter: float) -> bool:
    return (
        nut.major_min_mm - COAXIAL_TOL_MM
        <= diameter
        <= nut.nominal_diameter_mm + COAXIAL_TOL_MM
    )


def is_engaged(a: ThreadedBody, b: ThreadedBody) -> bool:
    """True when the overlap of *a* and *b* is a library fastener screwed into
    the thread made for it. A screw is asked first, then a nut (on a rod that
    is not a library screw); a washer or a pair with no fastener never is."""
    for external in (True, False):
        for body, other in ((a, b), (b, a)):
            thread = body.threads.fastener
            if thread is None or thread.external != external:
                continue
            mates = (
                partial(_takes_screw, thread, other.threads)
                if external
                else partial(_fits_nut, thread)
            )
            return is_thread_engagement(
                body.body, other.body, _zone(thread, body.pose), mates
            )
    return False
