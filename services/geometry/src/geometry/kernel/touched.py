"""What a feature touched: the faces it made and removed (RESEARCH §15c).

A feature changes a handful of faces of a body that may have hundreds. OCCT keeps
the face object of every face an operation leaves alone, so the set is read off
identity (``IsSame``: the same TShape at the same location), whatever built the
result, and needs no cooperation from the operation.

THE BIG FACE. On a real part most pockets and holes open on one face, so every
feature makes that face anew with one more hole wire, and anything done to "the
made faces" still walks every wire on it. :meth:`Touched.without_far_wires` is that
face without the wires the feature did not come near, small enough to hand to
OCCT's own algorithms.
"""

# OCP ships no type stubs; everything below this line is checked as Unknown.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from collections.abc import Sequence
from dataclasses import dataclass
from functools import cached_property

from OCP.Bnd import Bnd_Box2d
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepTools import BRepTools
from OCP.GeomAbs import GeomAbs_Plane
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_WIRE
from OCP.TopExp import TopExp
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Face, TopoDS_Iterator, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.types import BodyShape

#: A face with fewer wires than this is small already.
_MANY_WIRES = 4

#: How far apart, on the plane, two wires' boxes must be for the wires to have
#: nothing to do with each other. Far above the confusion tolerance; a wire within
#: it is only kept, so a larger value costs time and never an answer.
_CLEAR_MM = 1e-2


def _all(shape: TopoDS_Shape, kind: object) -> list[TopoDS_Shape]:
    found = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, kind, found)  # pyright: ignore[reportArgumentType]
    return [found.FindKey(i) for i in range(1, found.Extent() + 1)]


def _children(face: TopoDS_Face) -> list[TopoDS_Shape]:
    """The face's own wires, as it stores them (no orientation or location of the
    face applied), so they can be added to an emptied copy of it."""
    walk = TopoDS_Iterator(face, False, False)
    children: list[TopoDS_Shape] = []
    while walk.More():
        children.append(walk.Value())
        walk.Next()
    return children


@dataclass(frozen=True)
class Touched:
    """The faces *body* has that none of the bodies it was made from had, and
    the ones they had that it has not."""

    made: list[TopoDS_Shape]
    gone: list[TopoDS_Shape]
    faces: int

    @staticmethod
    def between(body: BodyShape, previous: Sequence[BodyShape]) -> "Touched":
        assert body.wrapped is not None
        now = TopTools_IndexedMapOfShape()
        TopExp.MapShapes_s(body.wrapped, TopAbs_FACE, now)
        before = TopTools_IndexedMapOfShape()
        for old in previous:
            if old.wrapped is not None:
                TopExp.MapShapes_s(old.wrapped, TopAbs_FACE, before)
        return Touched(
            made=[
                now.FindKey(i)
                for i in range(1, now.Extent() + 1)
                if not before.Contains(now.FindKey(i))
            ],
            gone=[
                before.FindKey(i)
                for i in range(1, before.Extent() + 1)
                if not now.Contains(before.FindKey(i))
            ],
            faces=now.Extent(),
        )

    @cached_property
    def _gone_at(self) -> TopTools_IndexedDataMapOfShapeListOfShape:
        """The gone faces round each edge they had."""
        at = TopTools_IndexedDataMapOfShapeListOfShape()
        for face in self.gone:
            TopExp.MapShapesAndAncestors_s(face, TopAbs_EDGE, TopAbs_FACE, at)
        return at

    def without_far_wires(self, made: TopoDS_Shape) -> TopoDS_Face:
        """*made* less the wires the feature neither made nor came near.

        A far wire is one of the face *made* was cut from, edge for edge, whose box
        on the plane is clear of the box of every wire that is new. It cannot cross
        or nest with a new one, and how it stands to the other old ones was settled
        when they were made. The outer wire surrounds the new ones, so it is never
        far. A face that is not a plane, or has few wires, is returned as it is.
        """
        face = TopoDS.Face_s(made)
        wires = _children(face)
        if (
            len(wires) < _MANY_WIRES
            or any(wire.ShapeType() != TopAbs_WIRE for wire in wires)
            or BRepAdaptor_Surface(face, False).GetType() != GeomAbs_Plane
        ):
            return face
        old = self._from_one_face(face, wires)
        new = [_box(face, w) for w, was in zip(wires, old, strict=True) if not was]
        near = [
            not was or any(not _box(face, wire).IsOut(box) for box in new)
            for wire, was in zip(wires, old, strict=True)
        ]
        if not new or all(near):
            return face
        small = TopoDS.Face_s(face.EmptyCopied())
        builder = BRep_Builder()
        for wire, keep in zip(wires, near, strict=True):
            if keep:
                builder.Add(small, wire)
        return small

    def _from_one_face(
        self, face: TopoDS_Face, wires: Sequence[TopoDS_Shape]
    ) -> list[bool]:
        """Which of *wires* are whole wires of the ONE gone face that gave *face*
        the most of them (two gone faces' wires never met before)."""
        at = self._gone_at
        homes: list[set[int]] = []
        for wire in wires:
            shared: set[int] | None = None
            for edge in _all(wire, TopAbs_EDGE):
                here = (
                    {
                        i
                        for i, gone in enumerate(self.gone)
                        if any(gone.IsSame(f) for f in at.FindFromKey(edge))
                    }
                    if at.Contains(edge)
                    else set[int]()
                )
                shared = here if shared is None else shared & here
                if not shared:
                    break
            homes.append(shared or set())
        votes = [sum(i in home for home in homes) for i in range(len(self.gone))]
        if not votes or max(votes) == 0:
            return [False] * len(wires)
        home = votes.index(max(votes))
        if not _on_one_surface(face, TopoDS.Face_s(self.gone[home])):
            return [False] * len(wires)
        edges = {
            frozenset(hash(e) for e in _all(wire, TopAbs_EDGE))
            for wire in _children(TopoDS.Face_s(self.gone[home]))
        }
        return [
            home in shared
            and frozenset(hash(e) for e in _all(wire, TopAbs_EDGE)) in edges
            for wire, shared in zip(wires, homes, strict=True)
        ]


def _on_one_surface(a: TopoDS_Face, b: TopoDS_Face) -> bool:
    """Whether the two faces hold the same surface OBJECT at the same place, so
    an edge they share has one curve on it, the one that was checked."""
    here, there = TopLoc_Location(), TopLoc_Location()
    # Both are held while they are compared: one C++ object is one Python object.
    first, second = BRep_Tool.Surface_s(a, here), BRep_Tool.Surface_s(b, there)
    return first is second and here.IsEqual(there)


def _box(face: TopoDS_Face, wire: TopoDS_Shape) -> Bnd_Box2d:
    box = Bnd_Box2d()
    BRepTools.AddUVBounds_s(face, TopoDS.Wire_s(wire), box)
    box.Enlarge(_CLEAR_MM)
    return box
