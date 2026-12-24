"""Where a web line's end lands on another web (RIB-WEB), in the sketch plane.

A line's band is as wide as the web, and its end is square to the line. Where
the line ends ON another web at a slant, a square end is wrong on both sides:
one corner stops short of the other web and leaves an open wedge, the other can
poke out through its far face. So such an end is not taken as drawn. It is
pulled back until it is clear of the web it lands on, and grown again as far as
that web's near face (:mod:`geometry.kernel.rib` cuts it there).

This module only decides WHICH webs an end lands on and how far back is clear.
It samples, and may: the metal is trimmed by the kernel, so a pull-back that is
a little long changes nothing.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

Points = NDArray[np.float64]

#: Samples across a web's thickness.
_ACROSS = 8
#: Samples along one curve, at most: a thin web on a long line is coarser.
_MOST = 20_000
#: Slack (mm) on "inside this web": the sketch's joining tolerance.
_ON = 1e-4


@dataclass(frozen=True)
class FlatCurve:
    """A web line in sketch coordinates: a segment, or an arc about ``centre``
    swept by ``turn`` rad (positive anticlockwise). ``left`` / ``right``: how
    far the web reaches on each side of the direction of travel."""

    start: Points
    end: Points
    left: float
    right: float
    centre: Points | None = None
    turn: float = 0.0

    @property
    def length(self) -> float:
        if self.centre is None:
            return float(np.linalg.norm(self.end - self.start))
        return abs(self.turn) * self.radius

    @property
    def radius(self) -> float:
        assert self.centre is not None
        return float(np.linalg.norm(self.start - self.centre))

    def reversed(self) -> "FlatCurve":
        return FlatCurve(
            self.end, self.start, self.right, self.left, self.centre, -self.turn
        )

    def at(self, s: Points) -> tuple[Points, Points]:
        """The points at arc lengths *s*, and the directions of travel."""
        if self.centre is None:
            along = (self.end - self.start) / self.length
            return self.start + np.outer(s, along), np.broadcast_to(along, (len(s), 2))
        sense = math.copysign(1.0, self.turn)
        spoke = self.start - self.centre
        angle = math.atan2(spoke[1], spoke[0]) + sense * s / self.radius
        ray = np.stack([np.cos(angle), np.sin(angle)], axis=1)
        travel = np.stack([-ray[:, 1], ray[:, 0]], axis=1) * sense
        return self.centre + ray * self.radius, travel

    def coordinates(self, points: Points) -> tuple[Points, Points]:
        """Each point as (distance along, distance to the left). Past the end,
        and only there, an arc is carried on straight."""
        tip, travel = self.at(np.array([self.length]))
        ahead = travel[0]
        rel = points - tip[0]
        s = rel @ ahead
        v = rel @ np.array([-ahead[1], ahead[0]])
        if self.centre is None:
            return s + self.length, v
        sense = math.copysign(1.0, self.turn)
        spoke, end = points - self.centre, tip[0] - self.centre
        back = (
            sense * (math.atan2(end[1], end[0]) - np.arctan2(spoke[:, 1], spoke[:, 0]))
        ) % math.tau
        behind = s < 0
        rim = self.radius
        s = np.where(behind, self.length - back * rim, self.length + s)
        v = np.where(behind, sense * (rim - np.linalg.norm(spoke, axis=1)), v)
        return s, v

    def holds(self, points: Points) -> NDArray[np.bool_]:
        """Which points lie on the web (its edges included)."""
        s, v = self.coordinates(points)
        return (
            (s >= -_ON)
            & (s <= self.length + _ON)
            & (v <= self.left + _ON)
            & (v >= -self.right - _ON)
        )

    def filled(self, step: float) -> Points:
        """Points all over the web, no further apart than *step* where that is
        no more than :data:`_MOST` along."""
        count = min(_MOST, max(2, math.ceil(self.length / step) + 1))
        at, travel = self.at(np.linspace(0.0, self.length, count))
        normal = np.stack([-travel[:, 1], travel[:, 0]], axis=1)
        across = np.linspace(-self.right, self.left, _ACROSS + 1)
        return np.concatenate([at + normal * v for v in across])


@dataclass(frozen=True)
class Landing:
    """An end that lands on other webs: which, how far back it is clear of
    them, and how far on it may have to run to meet them everywhere."""

    webs: tuple[int, ...]
    back: float
    ahead: float


def landing(
    arm: FlatCurve,
    others: Sequence[tuple[int, Sequence[FlatCurve]]],
    thickness: float,
) -> Landing | None:
    """How *arm*'s end (its ``end``) lands on *others*; ``None`` when it stops
    clear of them all, or has already crossed the ones it touches. Each other
    web is its number and its curve, then the stretches it is carried on by:
    those only say how far the joint reaches.

    An end lands on a web that holds it, and on one its square end reaches
    while the line itself has not got there yet."""
    step = thickness / _ACROSS
    tip, travel = arm.at(np.array([arm.length]))
    normal = np.array([-travel[0][1], travel[0][0]])
    end = tip[0] + np.outer(np.linspace(-arm.right, arm.left, 4 * _ACROSS + 1), normal)
    webs: list[int] = []
    back, ahead = 0.0, 0.0
    for number, (web, *run_ons) in others:
        inside = bool(web.holds(tip)[0])
        if not inside and not web.holds(end).any():
            continue
        points = np.concatenate([part.filled(step) for part in (web, *run_ons)])
        s, v = arm.coordinates(points)
        s = s - arm.length
        strip = (v >= -arm.right - step) & (v <= arm.left + step)
        near = _around_zero(np.sort(s[strip]), 4 * step)
        if not inside:
            middle = strip & (np.abs(v) <= step) & (s < 0) & (s >= near[0])
            if middle.any():
                continue
        webs.append(number)
        back = max(back, -near[0])
        ahead = max(ahead, near[1])
    if not webs:
        return None
    return Landing(tuple(webs), back + 2 * step, ahead + 2 * step)


def side_by_side(
    ends: Sequence[tuple[int, FlatCurve, Landing | None]],
    webs: Sequence[FlatCurve],
) -> list[set[int]]:
    """For each end (its web's number, its arm, what it lands on): the webs it
    only seems to land on.

    Two lines that END on a third, one from each side of it or both from one,
    both stop there: neither stops the other, though their square ends as drawn
    may overlap. Taken for one, it leaves a notch where neither is. A line whose
    corner merely grazes the third web does not end on it."""
    onto = {(owner, n) for owner, _, on in ends if on for n in on.webs}
    ending = {
        (owner, n)
        for owner, arm, on in ends
        for n in (on.webs if on else ())
        if webs[n].holds(arm.at(np.array([arm.length]))[0])[0]
    }
    out: list[set[int]] = []
    for owner, _, on in ends:
        near = on.webs if on else ()
        stems = {
            n
            for n in near
            if (owner, n) in ending and not any((n, m) in onto for m in (owner, *near))
        }
        out.append({n for n in near if any((n, stem) in ending for stem in stems)})
    return out


def _around_zero(ordered: Points, gap: float) -> tuple[float, float]:
    """The run of *ordered* about 0 with no hole wider than *gap*."""
    low, high = 0.0, 0.0
    for value in ordered[ordered < 0][::-1]:
        if low - value > gap:
            break
        low = float(value)
    for value in ordered[ordered >= 0]:
        if value - high > gap:
            break
        high = float(value)
    return low, high
