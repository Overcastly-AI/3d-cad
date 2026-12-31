"""The slab a rib is made of, and what is left of it once the body is cut away.

Shared by the rib and the web builders of :mod:`geometry.kernel.rib`.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

from collections.abc import Sequence
from dataclasses import dataclass, field

from build123d import Edge, Face, Solid, Vector, Wire
from OCP.Bnd import Bnd_Box
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_ListOfShape

from geometry.kernel.boolean_guard import BooleanError
from geometry.kernel.occt_lists import items_of
from geometry.kernel.types import BodyShape


@dataclass
class Slab:
    """A prism with its faces by role.

    ``drawn`` are the faces under the user's line (keeping a piece means it
    owns one), ``extended`` the tops of its extensions, ``far_ends`` /
    ``far_floor`` the limits a closed-off piece never owns, ``seam`` the end
    face an extension grows from. With draft, ``vanishing`` is where the rib
    would have no thickness left and ``folded`` where a tight curve or corner
    would fold over itself: no kept piece owns those either."""

    solid: TopoDS_Shape
    drawn: list[Face] = field(default_factory=list[Face])
    extended: list[tuple[Face, Edge]] = field(default_factory=list[tuple[Face, Edge]])
    far_ends: list[Face] = field(default_factory=list[Face])
    far_floor: list[Face] = field(default_factory=list[Face])
    seam: list[Face] = field(default_factory=list[Face])
    vanishing: list[Face] = field(default_factory=list[Face])
    folded: list[Face] = field(default_factory=list[Face])
    #: A drafted band's side faces, by the outline edge they come from.
    by_side: dict[int, list[Face]] = field(default_factory=dict[int, list[Face]])
    names: list[tuple[Face, str | None]] = field(
        default_factory=list[tuple[Face, str | None]]
    )


class Prism:
    """``BRepPrimAPI_MakePrism`` of a planar face, with its history."""

    def __init__(self, edges: Sequence[Edge], sweep: Vector) -> None:
        face = Face(Wire(list(edges)))
        # The face builder may re-create or flip edges, so the swept faces are
        # asked for by the face's own edges, matched to the given ones.
        self._own = face.edges()
        self._maker = BRepPrimAPI_MakePrism(face.wrapped, sweep.wrapped)
        self.solid = Solid(TopoDS.Solid_s(self._maker.Shape())).wrapped
        self.first = Face(TopoDS.Face_s(self._maker.FirstShape()))
        self.last = Face(TopoDS.Face_s(self._maker.LastShape()))

    def side(self, edge: Edge) -> Face:
        middle = edge.position_at(0.5)
        own = min(self._own, key=lambda e: (e.position_at(0.5) - middle).length)
        return Face(TopoDS.Face_s(self._maker.Generated(own.wrapped).First()))


def box_of(body: BodyShape, edges: Sequence[Edge]) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(body.wrapped, box, False)
    for edge in edges:
        BRepBndLib.Add_s(edge.wrapped, box, False)
    return box


def corners_of(box: Bnd_Box) -> list[Vector]:
    x0, y0, z0, x1, y1, z1 = box.Get()
    return [Vector(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]


def diagonal_of(box: Bnd_Box) -> float:
    corners = corners_of(box)
    return (corners[-1] - corners[0]).length


@dataclass(frozen=True)
class SlabCut:
    """The pieces of a slab left outside the shapes cut from it."""

    maker: BRepAlgoAPI_Cut
    solids: list[Solid]

    def owners(self, face: Face) -> list[tuple[int, Face]]:
        """The pieces that own (part of) the slab's *face*, with that part."""
        if self.maker.IsDeleted(face.wrapped):
            return []
        parts = [
            Face(TopoDS.Face_s(s)) for s in items_of(self.maker.Modified(face.wrapped))
        ]
        out: list[tuple[int, Face]] = []
        for part in parts or [face]:
            for index, solid in enumerate(self.solids):
                if any(f.wrapped.IsSame(part.wrapped) for f in solid.faces()):
                    out.append((index, part))
        return out

    def owned(self, faces: Sequence[Face]) -> set[int]:
        return {index for face in faces for index, _ in self.owners(face)}


def cut_slab(slab: TopoDS_Shape, tools: Sequence[TopoDS_Shape]) -> SlabCut:
    arguments, cutters = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(slab)
    for tool in tools:
        cutters.Append(tool)
    maker = BRepAlgoAPI_Cut()
    maker.SetArguments(arguments)
    maker.SetTools(cutters)
    maker.SetNonDestructive(True)
    maker.Build()
    if not maker.IsDone():
        raise BooleanError(
            "The rib could not be trimmed to the body: it may graze a face or run "
            "exactly along one. Move the line or change the thickness slightly."
        )
    solids: list[Solid] = []
    walk = TopExp_Explorer(maker.Shape(), TopAbs_SOLID)
    while walk.More():
        solids.append(Solid(TopoDS.Solid_s(walk.Current())))
        walk.Next()
    return SlabCut(maker, solids)
