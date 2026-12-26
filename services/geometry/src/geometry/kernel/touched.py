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
from OCP.TopAbs import TopAbs_FACE, TopAbs_WIRE
from OCP.TopExp import TopExp
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Face, TopoDS_Iterator, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.types import BodyShape

#: A face with fewer wires than this is small already.
_MANY_WIRES = 4

#: How far apart, on the plane, two wires' boxes must be for the wires to have
#: nothing to do with each other. Far above the confusion tolerance; a wire within
#: it is only kept, so a larger value costs time and never an answer.
_CLEAR_MM = 1e-2


def _children(shape: TopoDS_Shape) -> list[TopoDS_Shape]:
    walk = TopoDS_Iterator(shape)
    children: list[TopoDS_Shape] = []
    while walk.More():
        children.append(walk.Value())
        walk.Next()
    return children


def _loop(wire: TopoDS_Shape) -> frozenset[int]:
    """Which edges *wire* runs along, to tell whether two wires are one."""
    return frozenset(hash(edge) for edge in _children(wire))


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
    def _gone_loops(self) -> list[tuple[TopoDS_Face, set[frozenset[int]]]]:
        """The wires of each gone face that has many, as :func:`_loop` reads them."""
        found: list[tuple[TopoDS_Face, set[frozenset[int]]]] = []
        for face in self.gone:
            wires = _children(face)
            if len(wires) >= _MANY_WIRES - 1:
                found.append((TopoDS.Face_s(face), {_loop(wire) for wire in wires}))
        return found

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
            not was or not all(_box(face, wire).IsOut(box) for box in new)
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
        """Which of *wires* are whole wires of the ONE gone face, on the same
        surface, that gave *face* the most of them (the wires of two gone faces
        never met before)."""
        loops = [_loop(wire) for wire in wires]
        best = [False] * len(wires)
        for gone, held in self._gone_loops:
            if _on_one_surface(face, gone):
                shared = [loop in held for loop in loops]
                if sum(shared) > sum(best):
                    best = shared
        return best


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
