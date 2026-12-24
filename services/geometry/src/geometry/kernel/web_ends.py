"""A web's lines on the way to being webs, and what each free end meets.

Decided in the sketch plane, before anything is built: :mod:`geometry.kernel.rib`
then pulls the ends back, grows them again and trims them.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace

import numpy as np
from build123d import Vector, Vertex

from geometry.kernel.extrude import PROFILE_WIRE_TOLERANCE
from geometry.kernel.rib_chains import Piece
from geometry.kernel.web_joints import FlatCurve, Landing, landing, side_by_side
from geometry.kernel.web_tips import TipJoint, tip_joints


@dataclass(frozen=True)
class Slant:
    """A one-sided band's ends cut back on the inside of a sharp corner: by how
    much, at its start and its end (see :func:`_slants`)."""

    start: float = 0.0
    end: float = 0.0


#: A band whose ends are both square.
SQUARE = Slant()


@dataclass(frozen=True)
class WebEnd:
    """A free end of a web line: where, which way out, and the curve it ends.
    ``landing`` when it lies on other webs, ``tip`` when it is headed for the
    tip of one."""

    at: Vector
    outward: Vector
    piece: Piece
    owner: int
    tail: str
    landing: Landing | None = None
    tip: TipJoint | None = None

    @property
    def back(self) -> float:
        """How far it is pulled back before it is grown again."""
        at = self.landing or self.tip
        return at.back if at else 0.0

    def at_same_end(self, end: "WebEnd") -> bool:
        return self.owner == end.owner and self.tail == end.tail


@dataclass(frozen=True)
class Web:
    """One drawn curve on its way to being a web: its place in its chain."""

    piece: Piece
    slant: Slant
    flat: FlatCurve
    number: int
    free: tuple[bool, bool]
    #: The curves that share an end with it.
    beside: frozenset[int]

    def touches(self, point: Vector) -> bool:
        """Whether *point* is one of its ends."""
        ends = (self.piece.edge.position_at(i) for i in (0, 1))
        return any((end - point).length <= PROFILE_WIRE_TOLERANCE for end in ends)


def _run_ons(web: Web, thickness: float) -> list[FlatCurve]:
    """The straight stretches a web is carried on by from its free ends, as far
    as another web's joint near its tip can need."""
    out: list[FlatCurve] = []
    for slot in (0, 1):
        if web.free[slot]:
            flat = web.flat if slot else web.flat.reversed()
            tip, travel = flat.at(np.array([flat.length]))
            far = tip[0] + travel[0] * 10 * thickness
            out.append(FlatCurve(tip[0], far, flat.left, flat.right))
    return out


def free_ends(
    webs: Sequence[Web],
    thickness: float,
    up: Vector,
    open_between: Callable[[Vector, Vector], bool],
) -> list[WebEnd]:
    """The free ends, in drawing order, each with the webs it lands on or the tip
    it is headed for. *up*: the sketch's normal; *open_between*: whether no wall
    stands between two points (or at one)."""

    def on(end: Vector, web: Web) -> bool:
        return web.piece.edge.distance_to(Vertex(*end)) <= PROFILE_WIRE_TOLERANCE

    def tips(web: Web) -> list[Vector]:
        return [web.piece.edge.position_at(i) for i in (0, 1) if web.free[i]]

    def behind_wall(tip: Vector, arm: FlatCurve, outward: Vector, web: Web) -> bool:
        """Whether a wall stands between a line's end and what its square end
        touches of *web*: then the wall is what it lands on."""
        if not open_between(tip, tip):
            return True
        # A line that stops beyond the wall can have a corner of its square end
        # stick out on this side of it: that is not what this one is drawn to.
        _, at, _ = web.piece.edge.distance_to_with_closest_points(Vertex(*tip))
        near_end = any((end - at).length <= thickness for end in tips(web))
        if near_end and not open_between(tip, at):
            return True
        left = up.cross(outward)
        flat = arm.at(np.array([arm.length]))
        across = np.array([-flat[1][0][1], flat[1][0][0]])
        steps = np.linspace(-arm.right, arm.left, 33)
        held = web.flat.holds(flat[0] + steps[:, None] * across)
        return not any(open_between(tip, tip + left * float(v)) for v in steps[held])

    out: list[WebEnd] = []
    reached: list[tuple[FlatCurve, list[tuple[int, tuple[FlatCurve, ...]]]]] = []
    for web in webs:
        for slot, tail in enumerate(("start", "end")):
            if not web.free[slot]:
                continue
            edge = web.piece.edge
            tip = edge.position_at(slot)
            others = [
                (w.number, (w.flat, *_run_ons(w, thickness)))
                for w in webs
                if w is not web
                and w.number not in web.beside
                # Drawn to end on THIS line, close to its tip: then it lands
                # here, and this line runs on past it.
                and (on(tip, w) or not any(on(at, web) for at in tips(w)))
            ]
            outward = edge.tangent_at(1) if slot else -edge.tangent_at(0)
            arm = web.flat if slot else web.flat.reversed()
            meets = landing(arm, others, thickness)
            hidden = {
                n
                for n in (meets.webs if meets else ())
                if not on(tip, webs[n]) and behind_wall(tip, arm, outward, webs[n])
            }
            if hidden:
                others = [(n, curves) for n, curves in others if n not in hidden]
                meets = landing(arm, others, thickness)
            out.append(
                WebEnd(
                    tip,
                    outward.normalized(),
                    web.piece,
                    web.number,
                    tail,
                    meets,
                )
            )
            reached.append((arm, others))
    settled = side_by_side(
        [(e.owner, arm, e.landing) for e, (arm, _) in zip(out, reached, strict=True)],
        [web.flat for web in webs],
    )
    for i, (arm, others) in enumerate(reached):
        beside = {n for n in settled[i] if not on(out[i].at, webs[n])}
        if beside:
            others = [(n, curves) for n, curves in others if n not in beside]
            out[i] = replace(out[i], landing=landing(arm, others, thickness))
    return _with_tips(webs, out, [arm for arm, _ in reached], thickness, open_between)


def _with_tips(
    webs: Sequence[Web],
    ends: list[WebEnd],
    arms: Sequence[FlatCurve],
    thickness: float,
    open_between: Callable[[Vector, Vector], bool],
) -> list[WebEnd]:
    """*ends* with what those headed for another web's tip do there."""

    def related(i: int, j: int) -> bool:
        a, b = webs[ends[i].owner], webs[ends[j].owner]
        return a is b or b.number in a.beside

    def clear(i: int, j: int, ahead: float) -> bool:
        end, stem = ends[i], ends[j]
        meeting = end.at + end.outward * ahead
        tip, travel = arms[i].at(np.array([arms[i].length]))
        count = max(2, math.ceil(8 * ahead / thickness))
        path = tip[0] + np.linspace(0.0, ahead, count)[:, None] * travel[0]
        return (
            open_between(end.at, meeting)
            and open_between(stem.at, meeting)
            and not any(
                web.flat.holds(path).any()
                for web in webs
                if web.number not in (end.owner, stem.owner)
            )
        )

    joints = tip_joints(
        arms,
        related,
        [end.owner for end in ends],
        [frozenset(e.landing.webs if e.landing else ()) for e in ends],
        clear,
    )
    out = list(ends)
    for i, joint in joints.items():
        out[i] = replace(ends[i], landing=None, tip=joint)
        if joint.stops is None:
            continue
        stem = ends[joint.stops]
        if stem.landing is not None:  # as drawn, on this one's end
            out[joint.stops] = replace(stem, landing=None)
        if joint.back > 0:  # partly within the other already: it lands there
            onto = Landing((stem.owner,), joint.back, joint.beyond)
            out[i] = replace(ends[i], landing=onto)
    return out
