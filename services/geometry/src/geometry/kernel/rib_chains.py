"""The lines of a rib joined end to end into chains, each taken one way.

Shared by the rib and the web builders of :mod:`geometry.kernel.rib`, whose
module docstring says why the way a line was drawn must not matter.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

from collections.abc import Sequence
from dataclasses import dataclass

from build123d import Edge, Plane, Vector
from loft_wire.sketch import SketchEntity, SketchPoint

from geometry.kernel import rib_errors as say
from geometry.kernel.extrude import (
    PROFILE_WIRE_TOLERANCE,
    ProfileNotClosedError,
    entity_edges,
)
from geometry.kernel.path_chain import reversed_edge
from geometry.kernel.rib_errors import RibError


@dataclass(frozen=True)
class Piece:
    edge: Edge
    entity: str


@dataclass(frozen=True)
class Chain:
    """Curves joined end to end, travelled in order. ``free_*``: that end joins
    no other curve."""

    pieces: list[Piece]
    free_start: bool
    free_end: bool

    @property
    def start(self) -> Vector:
        return self.pieces[0].edge.position_at(0)

    @property
    def end(self) -> Vector:
        return self.pieces[-1].edge.position_at(1)


def rib_curves(entities: Sequence[SketchEntity]) -> Sequence[SketchEntity]:
    """The curves a rib grows from: the drawn ones (construction and points
    excluded), or the projected ones in a sketch that holds nothing else."""
    curves = [
        e for e in entities if not e.construction and not isinstance(e, SketchPoint)
    ]
    drawn = [e for e in curves if e.projection is None]
    return drawn or curves


def line_pieces(plane: Plane, entities: Sequence[SketchEntity]) -> list[Piece]:
    pieces: list[Piece] = []
    try:
        for entity in rib_curves(entities):
            pieces.extend(Piece(e, entity.id) for e in entity_edges(plane, entity))
    except ProfileNotClosedError as exc:
        raise RibError("rib_line_unsupported", str(exc)) from exc
    if not pieces:
        raise RibError(
            "rib_line_unsupported",
            "The sketch has no line to grow a rib from. Draw an open line or arc.",
        )
    for piece in pieces:
        if (
            piece.edge.position_at(0) - piece.edge.position_at(1)
        ).length <= PROFILE_WIRE_TOLERANCE:
            raise RibError("rib_line_closed", say.CLOSED)
    return pieces


def node_of(nodes: list[Vector], point: Vector) -> int:
    for index, at in enumerate(nodes):
        if (at - point).length <= PROFILE_WIRE_TOLERANCE:
            return index
    nodes.append(point)
    return len(nodes) - 1


def chains_of(pieces: Sequence[Piece], plane: Plane) -> tuple[list[Chain], list[int]]:
    """The pieces joined into chains that end at free ends and branch points,
    with each chain oriented by :func:`_oriented`; and every node's degree."""
    nodes: list[Vector] = []
    ends = [
        (node_of(nodes, p.edge.position_at(0)), node_of(nodes, p.edge.position_at(1)))
        for p in pieces
    ]
    at: list[list[int]] = [[] for _ in nodes]
    for index, (a, b) in enumerate(ends):
        at[a].append(index)
        at[b].append(index)
    used: set[int] = set()
    chains: list[Chain] = []
    for first, (a, b) in enumerate(ends):
        for start in (a, b):
            if first in used or len(at[start]) == 2:
                continue
            run: list[Piece] = []
            piece, node = first, start
            while True:
                used.add(piece)
                forward = ends[piece][0] == node
                edge = pieces[piece].edge
                run.append(
                    Piece(
                        edge if forward else reversed_edge(edge), pieces[piece].entity
                    )
                )
                node = ends[piece][1] if forward else ends[piece][0]
                if len(at[node]) != 2:
                    break
                piece = next(p for p in at[node] if p != piece)
            if node == start:
                raise RibError("rib_line_closed", say.CLOSED)
            chain = Chain(run, len(at[start]) == 1, len(at[node]) == 1)
            chains.append(_oriented(chain, plane))
    if len(used) != len(pieces):  # what is left has no free end: a loop
        raise RibError("rib_line_closed", say.CLOSED)
    return chains, [len(held) for held in at]


def _oriented(chain: Chain, plane: Plane) -> Chain:
    """*chain* travelled toward the sketch's +x (+y when its chord is upright)."""
    chord = chain.end - chain.start
    x, y = chord.dot(plane.x_dir), chord.dot(plane.y_dir)
    slack = 1e-6 * chord.length
    if x > slack or (abs(x) <= slack and y >= 0):
        return chain
    pieces = [Piece(reversed_edge(p.edge), p.entity) for p in reversed(chain.pieces)]
    return Chain(pieces, chain.free_end, chain.free_start)
