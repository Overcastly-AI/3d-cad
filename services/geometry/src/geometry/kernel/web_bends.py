"""Two web lines drawn toward each other: a wall with a gap or a slight bend in it.

They are meant as one wall. Run on as they are, two lines a few degrees apart
pass each other and carry on side by side, a fork; and what an end is pulled
back by to clear another web grows without limit as the two come into line. So
ends that face each other to within :data:`FACING_DEG` are joined in the sketch:

* their lines meet between them: both are drawn on to that point, and the wall is
  built as if it had been sketched with that corner;
* they are set off sideways, or would have to change sides (a one-sided web is
  on the +y side of its line), and part of their widths still face: one is drawn
  on to the other's square end, and neither runs on.

Lines exactly in line already close on each other, and are left alone.
"""

import math
from collections.abc import Callable, Sequence
from itertools import pairwise

import numpy as np
from build123d import Edge, Plane, Vector, Vertex

from geometry.kernel.extrude import PROFILE_WIRE_TOLERANCE
from geometry.kernel.rib_chains import Chain, Piece, chains_of
from geometry.kernel.web_joints import FlatCurve
from geometry.kernel.web_tips import FACING_DEG, NEAR, catches

#: The least width (mm) that must face, for one to be drawn on to the other.
_FACING_WIDTH = 0.05

FlatOf = Callable[[Piece], FlatCurve]


def joined_bends(
    pieces: Sequence[Piece],
    chains: Sequence[Chain],
    plane: Plane,
    thickness: float,
    flat_of: FlatOf,
    clear: Callable[[Vector, Vector], bool],
) -> tuple[list[Piece], list[Vector]]:
    """*pieces* with the ends that face each other drawn together, and the ends
    that run on no further. *flat_of*: a piece's web, as its chain travels;
    *clear*: whether no wall stands between two points."""
    out = list(pieces)
    done: list[Vector] = []
    while True:
        found = _next(out, chains, plane, thickness, flat_of, clear, done)
        if found is None:
            return out, done
        out, closed = found
        done += closed
        chains = chains_of(out, plane)[0]


def _next(
    pieces: Sequence[Piece],
    chains: Sequence[Chain],
    plane: Plane,
    thickness: float,
    flat_of: FlatOf,
    clear: Callable[[Vector, Vector], bool],
    done: Sequence[Vector],
) -> tuple[list[Piece], list[Vector]] | None:
    """The first pair that faces, joined."""
    ends = [
        (number, chain, piece, slot)
        for number, chain in enumerate(chains)
        for piece, slot, free in (
            (chain.pieces[0], 0, chain.free_start),
            (chain.pieces[-1], 1, chain.free_end),
        )
        if free
        and piece.edge.geom_type.name == "LINE"
        and not any(_same(piece.edge.position_at(slot), at) for at in done)
    ]
    # By where they are, not by which was drawn first: the shape is the same
    # whatever the order.
    ends.sort(key=lambda end: _place(end[2], end[3], plane))
    for n, (number, chain, a, i) in enumerate(ends):
        for other, chain_b, b, j in ends[n + 1 :]:
            if number == other:
                continue
            arm, stem = (
                flat_of(p) if slot else flat_of(p).reversed()
                for p, slot in ((a, i), (b, j))
            )
            at = _meeting(arm, stem)
            if at is None:
                continue
            tips = [p.edge.position_at(slot) for p, slot in ((a, i), (b, j))]
            corner, reach = at
            if corner is not None:
                point = plane.origin + plane.x_dir * corner[0] + plane.y_dir * corner[1]
                path = [tips[0], point, tips[1]]
            else:
                path = [tips[0], tips[1]]
            legs = [(p, q) for p, q in pairwise(path) if not _same(p, q)]
            if not all(clear(p, q) for p, q in legs) or _crossed(
                legs or [(tips[0], tips[1])], tips, pieces, (a, b), thickness
            ):
                continue
            if corner is not None:
                trial = _redrawn(pieces, [(a, tips[0], path[1]), (b, tips[1], path[1])])
                even = math.isclose(arm.left, arm.right)
                if even or _keeps_side(trial, chain, chain_b, plane, a, b):
                    return trial, []
            # The one drawn on is the one that meets more of the other's end.
            on, tip, far, other_tip = a, tips[0], a.edge.position_at(1 - i), tips[1]
            if _facing(stem, arm) > _facing(arm, stem) + 1e-6:
                on, tip, far, other_tip = b, tips[1], b.edge.position_at(1 - j), tips[0]
                reach = _reach(stem, arm)
            end = tip + (tip - far).normalized() * reach
            return _redrawn(pieces, [(on, tip, end)]), [end, other_tip]
    return None


def _place(piece: Piece, slot: int, plane: Plane) -> tuple[float, ...]:
    """An end's place in the sketch, then that of its line's other end."""
    points = [piece.edge.position_at(k) - plane.origin for k in (slot, 1 - slot)]
    return tuple(round(p.dot(d), 6) for p in points for d in (plane.x_dir, plane.y_dir))


def _same(a: Vector, b: Vector) -> bool:
    return (a - b).length <= PROFILE_WIRE_TOLERANCE


def _meeting(arm: FlatCurve, stem: FlatCurve) -> tuple[np.ndarray | None, float] | None:
    """How two webs, each toward its end, close: at the point where their lines
    meet, if that is between them, and with *arm* carried on by how much if not.
    ``None``: they do not face."""
    way, back = ((w.end - w.start) / w.length for w in (arm, stem))
    if float(way @ back) > -math.cos(math.radians(FACING_DEG)):
        return None
    gap = stem.end - arm.end
    left = np.array([-way[1], way[0]])
    # They may overlap a little: set off sideways, square ends do at a slant.
    over = (arm.left + arm.right) / 2
    if float(gap @ way) < -over or float(gap @ back) > over:
        return None
    if max(abs(float((p - arm.end) @ left)) for p in (stem.start, stem.end)) < 1e-4:
        return None  # in line: each closes on the other as it is
    if max(_facing(arm, stem), _facing(stem, arm)) < _FACING_WIDTH:
        return None
    if not (catches(arm, stem) or catches(stem, arm)):
        return None
    reach = _reach(arm, stem)
    sine = float(way[0] * back[1] - way[1] * back[0])
    if abs(sine) > 1e-6:
        ahead = float(gap[0] * back[1] - gap[1] * back[0]) / sine
        beyond = float(gap[0] * way[1] - gap[1] * way[0]) / sine
        if min(ahead, beyond) >= -PROFILE_WIRE_TOLERANCE:
            return arm.end + way * ahead, reach
    return None, reach


def _reach(arm: FlatCurve, stem: FlatCurve) -> float:
    """How far on *arm* covers all of *stem*'s square end."""
    way, back = ((w.end - w.start) / w.length for w in (arm, stem))
    corners = [stem.end + _left(back) * v for v in (stem.left, -stem.right)]
    return max(0.0, *(float((c - arm.end) @ way) for c in corners))


def _facing(arm: FlatCurve, stem: FlatCurve) -> float:
    """How much of *arm*'s width *stem*'s square end takes up. At a slant it is
    not the same seen from the other one."""
    way, back = ((w.end - w.start) / w.length for w in (arm, stem))
    sides = [
        float((stem.end + _left(back) * v - arm.end) @ _left(way))
        for v in (stem.left, -stem.right)
    ]
    return min(max(sides), arm.left) - max(min(sides), -arm.right)


def _left(way: np.ndarray) -> np.ndarray:
    return np.array([-way[1], way[0]])


def _crossed(
    legs: Sequence[tuple[Vector, Vector]],
    tips: Sequence[Vector],
    pieces: Sequence[Piece],
    pair: tuple[Piece, Piece],
    thickness: float,
) -> bool:
    """Whether another line is drawn between the two, or close beside: what
    happens there is not a matter for these two alone."""
    others = [p.edge for p in pieces if not any(_is(p, own) for own in pair)]
    near: list[Edge | Vertex] = [Vertex(*tip) for tip in tips]
    near += [Edge.make_line(a, b) for a, b in legs if not _same(a, b)]
    return any(
        e.distance_to(shape) <= NEAR * thickness  # pyright: ignore[reportUnknownMemberType]
        for e in others
        for shape in near
    )


def _is(piece: Piece, other: Piece) -> bool:
    """Whether they are one drawn line, whichever way it is travelled."""
    if piece.entity != other.entity:
        return False
    a, b = (piece.edge.position_at(k) for k in (0, 1))
    c, d = (other.edge.position_at(k) for k in (0, 1))
    return (_same(a, c) and _same(b, d)) or (_same(a, d) and _same(b, c))


def _redrawn(
    pieces: Sequence[Piece], moves: Sequence[tuple[Piece, Vector, Vector]]
) -> list[Piece]:
    """*pieces* with an end of some drawn on: (which, from, to)."""
    out = list(pieces)
    for which, tip, to in moves:
        if _same(tip, to):
            to = Vector(tip)
        for n, piece in enumerate(pieces):
            if _is(piece, which):
                a, b = (piece.edge.position_at(k) for k in (0, 1))
                a, b = (to, b) if _same(a, tip) else (a, to)
                out[n] = Piece(Edge.make_line(a, b), piece.entity)
    return out


def _keeps_side(
    trial: Sequence[Piece], one: Chain, two: Chain, plane: Plane, a: Piece, b: Piece
) -> bool:
    """Whether both webs stay on the side of their lines they were on: lines are
    taken toward the sketch's +x, and joined ones all go the same way."""
    ways = {p.entity: p.edge.tangent_at(0) for c in (one, two) for p in c.pieces}
    after = [
        p
        for chain in chains_of(trial, plane)[0]
        for p in chain.pieces
        if p.entity in (a.entity, b.entity)
    ]
    return all(p.edge.tangent_at(0).dot(ways[p.entity]) > 0 for p in after)
