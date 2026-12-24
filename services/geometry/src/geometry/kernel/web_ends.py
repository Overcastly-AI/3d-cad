"""A web's lines on the way to being webs, and what each free end meets.

Decided in the sketch plane, before anything is built: :mod:`geometry.kernel.rib`
then pulls the ends back, grows them again and trims them.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

from collections.abc import Sequence
from dataclasses import dataclass, replace

import numpy as np
from build123d import Vector, Vertex

from geometry.kernel.extrude import PROFILE_WIRE_TOLERANCE
from geometry.kernel.rib_chains import Piece
from geometry.kernel.web_joints import FlatCurve, Landing, landing, side_by_side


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
    ``landing`` when it lies on other webs."""

    at: Vector
    outward: Vector
    piece: Piece
    owner: int
    tail: str
    landing: Landing | None = None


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


def free_ends(webs: Sequence[Web], thickness: float) -> list[WebEnd]:
    """The free ends, in drawing order, each with the webs it lands on."""

    def on(end: Vector, web: Web) -> bool:
        return web.piece.edge.distance_to(Vertex(*end)) <= PROFILE_WIRE_TOLERANCE

    def tips(web: Web) -> list[Vector]:
        return [web.piece.edge.position_at(i) for i in (0, 1) if web.free[i]]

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
            out.append(
                WebEnd(
                    tip,
                    outward.normalized(),
                    web.piece,
                    web.number,
                    tail,
                    landing(arm, others, thickness),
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
    return out
