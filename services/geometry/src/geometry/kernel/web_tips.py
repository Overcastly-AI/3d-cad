"""Where a web line is headed for the very tip of another web (RIB-WEB).

An end runs on along its line to the first wall or web in its way. Near another
web's tip only part of its width may find that web, and the rest would run on
past it, a wall across the next compartment. What happens there instead goes by
the arm's LINE, as it does for a line drawn all the way:

* the line meets the other web's metal: the arm stops at that web, which runs on
  from its own tip as it would have (a tee);
* the line only grazes the tip or passes it, and part of the width still catches
  it, or each end catches the other: the two close on each other, each as far as
  the other's far side, and neither runs on (an L corner), unless they are nearly
  alongside or one is too short for it: then it is a tee as well;
* nothing catches: both run on, and cross.

That is for one end, or two. Where three or more ends come together none is the
tee or the corner of another, and they meet as drawn: each runs on to the first
wall or web in its way. So no end ever waits for one that waits in its turn.

This module decides which, in the sketch plane; :mod:`geometry.kernel.rib` builds
it.
"""

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

import numpy as np

from geometry.kernel.web_joints import FlatCurve, Points

#: Slack (mm) on "catches" and "meets": the sketch's joining tolerance.
_ON = 1e-4
#: Lines closer in direction than this (degrees) are not headed for each other.
_ALONGSIDE_DEG = 5.0
#: Two that run the same way to within this (degrees) make a point, not a corner:
#: one stops at the other, which carries on.
_POINTED_DEG = 30.0
#: How far from straight (degrees) two ends still face each other, and make one
#: wall with a bend (:mod:`geometry.kernel.web_bends`).
FACING_DEG = 30.0
#: Ends this close, in thicknesses, meet in one place.
NEAR = 2.0
#: How much more than clear an end is pulled back, in thicknesses.
_CLEAR = 0.25


@dataclass(frozen=True)
class TipMeeting:
    """What an arm finds of another web, near its tip. ``kind``: "all" of its
    width lands there, its line does and part of it passes ("stop"), or only
    part of its width does ("corner"). ``ahead``: how far along the arm's line,
    from its end, their lines meet; ``beyond``: where it is past the other web.
    ``back`` / ``stem_back``: how far the arm and the other web are pulled back
    to be clear of one another (0 when they are). ``pointed``: they run nearly
    the same way; ``facing``: nearly toward each other. ``catches``: some of the other
    web's drawn metal lies ahead of the arm's end, in its width."""

    kind: Literal["all", "stop", "corner"]
    ahead: float
    beyond: float
    back: float
    stem_back: float
    pointed: bool
    facing: bool
    catches: bool


@dataclass(frozen=True)
class TipJoint:
    """What an end does at another web's tip, instead of landing as drawn.
    ``stops``: the end whose web and run-on it stops at; ``corner``: the end it
    closes with. Either way it is pulled ``back`` by so much. Of two that close,
    the one that ``holds`` the corner is built with it."""

    stops: int | None = None
    corner: int | None = None
    back: float = 0.0
    beyond: float = 0.0
    holds: bool = False


def tip_joints(
    arms: Sequence[FlatCurve],
    related: Callable[[int, int], bool],
    owners: Sequence[int],
    lands: Sequence[frozenset[int]],
    clear: Callable[[int, int, float], bool],
) -> dict[int, TipJoint]:
    """The ends (*arms*: each web taken toward its end) that a tip decides.

    *related* ends are of one web, or of lines that already share a point;
    *owners* are the ends' webs and *lands* the webs each already ends on;
    *clear* tells whether an end's line is open as far as another's, so far."""
    # By where they are, not by which was drawn first: the shape is the same
    # whatever the order.
    order = sorted(range(len(arms)), key=lambda i: _place(arms[i]))
    rank = {i: n for n, i in enumerate(order)}
    meets: dict[tuple[int, int], TipMeeting] = {}
    first: dict[int, int] = {}
    for i in order:
        arm = arms[i]
        found: list[tuple[float, bool, int]] = []
        for j, stem in enumerate(arms):
            if i == j or related(i, j):
                continue
            meeting = at_tip(arm, stem)
            if meeting is not None:
                meets[i, j] = meeting
                found.append((round(meeting.ahead, 6), meeting.kind == "all", rank[j]))
        if found:
            _, whole, place = min(found)
            j = order[place]
            if not whole and clear(i, j, meets[i, j].ahead):
                first[i] = j

    def near(k: int, at: int) -> bool:
        apart = float(np.linalg.norm(arms[k].end - arms[at].end))
        return k != at and apart <= NEAR * (arms[k].left + arms[k].right)

    out: dict[int, TipJoint] = {}
    for i, j in first.items():
        if i in out or j in out:
            continue
        there, back = meets[i, j], meets.get((j, i))
        if there.facing or (back is not None and back.kind == "all"):
            continue  # (a bend in one wall: web_bends has joined it, or it is none)
        on, under = owners[j] in lands[i], owners[i] in lands[j]
        if not (lands[i] <= {owners[j]} and lands[j] <= {owners[i]}):
            continue
        others = any(k not in (i, j) and at in (i, j) for k, at in first.items())
        fits = (
            not there.pointed
            and _fits(arms[i], there.back)
            and _fits(arms[j], there.stem_back)
        )
        mutual = back is not None and back.kind == there.kind == "stop"
        # Each catches the other, so their lines meet ahead of both tips: neither
        # was drawn across the other, and neither may run on past it.
        each = back is not None and there.catches and back.catches
        stopped = back is not None and back.kind == "stop"
        grazes = there.kind == "corner" and not stopped
        if (each or mutual or grazes) and fits and not others:
            out[i] = TipJoint(corner=j, back=there.back)
            out[j] = TipJoint(corner=i, back=there.stem_back, holds=True)
            continue
        if there.kind == "stop" and on and not under:
            continue  # it lands there as drawn, run-on and all
        if stopped and (not mutual or under > on):
            continue  # the other one's to settle
        if (not on or under) and _fits(arms[i], there.back):
            out[i] = TipJoint(stops=j, back=there.back, beyond=there.beyond)

    def alone(i: int, joint: TipJoint) -> bool:
        """Whether every end close by is part of the joint: the two that close, or
        the arms that stop at the one web, which runs on."""
        to = joint.corner if joint.stops is None else joint.stops
        assert to is not None
        if joint.stops is not None and (to in out or lands[to] - {owners[i]}):
            return False
        arms_of = {k for k, at in out.items() if at.stops == to}
        part = {i, to} | (arms_of if joint.stops is not None else set[int]())
        # (The far end of a short web is not another web's.)
        part |= {
            k
            for k in range(len(arms))
            for own in (i, to)
            if owners[k] == owners[own] and near(k, own)
        }
        return all(k in part for k in range(len(arms)) if near(k, i) or near(k, to))

    # Otherwise three or more ends meet in one place, in a chain or a ring as may
    # be, and they meet each other as drawn.
    return {i: joint for i, joint in out.items() if alone(i, joint)}


def _fits(arm: FlatCurve, back: float) -> bool:
    """Whether an end can be pulled back so far, and carried straight on. (Its
    other end may need the other half.)"""
    return back == 0 or (arm.centre is None and back < arm.length / 2)


def _place(web: FlatCurve) -> tuple[float, ...]:
    """Where a web's end is, then where it comes from."""
    return tuple(round(float(v), 6) for v in (*web.end, *web.start))


def _tip(web: FlatCurve) -> tuple[Points, Points, Points]:
    """A web's end point, the way out of it, and the left of that."""
    at, travel = web.at(np.array([web.length]))
    out = travel[0]
    return at[0], out, np.array([-out[1], out[0]])


def _along(at: Points, way: Points, to: Points, other: Points) -> float:
    """How far along *way* from *at* the line through *to* along *other* is."""
    across = np.array([-other[1], other[0]])
    return float((to - at) @ across) / float(way @ across)


def catches(arm: FlatCurve, stem: FlatCurve) -> bool:
    """Whether *arm*, carried on, takes in any of *stem* as drawn (by its last
    straight stretch: near its tip is all that is asked)."""
    tip, way, left = _tip(arm)
    end, out, across = _tip(stem)
    start = end - out * stem.length
    ring = [
        end + across * stem.left,
        end - across * stem.right,
        start - across * stem.right,
        start + across * stem.left,
    ]
    for normal, limit in ((way, _ON), (left, _ON - arm.right), (-left, _ON - arm.left)):
        held = [float((p - tip) @ normal) - limit for p in ring]
        kept: list[Points] = []
        for n, (p, h) in enumerate(zip(ring, held, strict=True)):
            q, g = ring[n - 1], held[n - 1]
            if (h > 0) != (g > 0):
                kept.append(q + (p - q) * (g / (g - h)))
            if h > 0:
                kept.append(p)
        ring = kept
    return bool(ring)


def at_tip(arm: FlatCurve, stem: FlatCurve) -> TipMeeting | None:
    """What *arm*, carried on from its ``end``, finds at the ``end`` of *stem*;
    ``None`` when that is nothing, or it was drawn on past it."""
    tip, way, left = _tip(arm)
    end, out, across = _tip(stem)
    sine = float(way[0] * out[1] - way[1] * out[0])
    if abs(sine) < math.sin(math.radians(_ALONGSIDE_DEG)):
        return None
    ahead = _along(tip, way, end, out)
    if ahead < -_ON:
        return None
    # Across the arm, counted the way the stem points: where the corners of the
    # stem's end and of its start lie, and what the arm covers.
    sense = math.copysign(1.0, float(out @ left))
    begin, setting = stem.at(np.array([0.0]))
    aside = np.array([-setting[0][1], setting[0][0]])
    top, foot = (
        [sense * float((at + n * v - tip) @ left) for v in (stem.left, -stem.right)]
        for at, n in ((end, across), (begin[0], aside))
    )
    low, high = sorted((sense * arm.left, -sense * arm.right))
    if high <= min(foot) + _ON:
        return None
    if low >= max(top) - _ON and abs(max(top)) > _ON:
        return None
    sides = [end + across * v for v in (stem.left, -stem.right)]
    # The line meets the web's metal at or ahead of its end, not behind it: a
    # line drawn out through the web's very end has left it.
    enters, leaves = sorted(_along(tip, way, side, out) for side in sides)
    depths = [(tip + way * max(r, 0.0) - end) @ out for r in (enters, leaves)]
    meets = leaves >= -_ON and min(depths) < -_ON
    whole = high <= min(top) + _ON
    kind = "all" if whole else "stop" if meets else "corner"
    edges = [tip + left * v for v in (arm.left, -arm.right)]
    clear = _CLEAR * (arm.left + arm.right)
    met = [(e - tip) @ way + _along(e, way, s, out) for e in edges for s in sides]
    under = [(s - end) @ out + _along(s, out, e, way) for e in edges for s in sides]
    near, below = float(min(met)), float(min(under))
    return TipMeeting(
        kind=kind,
        ahead=ahead,
        beyond=float(max(met)) + clear,
        back=clear - near if near < 0 else 0.0,
        stem_back=clear - below if below < 0 else 0.0,
        pointed=float(way @ out) > math.cos(math.radians(_POINTED_DEG)),
        facing=float(way @ out) <= -math.cos(math.radians(FACING_DEG)),
        catches=catches(arm, stem),
    )
