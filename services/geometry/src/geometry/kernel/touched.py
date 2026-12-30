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
from OCP.ShapeAnalysis import ShapeAnalysis_ShapeTolerance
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


def children_of(shape: TopoDS_Shape) -> list[TopoDS_Shape]:
    walk = TopoDS_Iterator(shape)
    children: list[TopoDS_Shape] = []
    while walk.More():
        children.append(walk.Value())
        walk.Next()
    return children


#: The edges a wire runs along, each with its direction.
_Loop = tuple[tuple[int, int], ...]


def loop_of(wire: TopoDS_Shape) -> _Loop:
    """What tells whether two wires are one: a reversed wire is another wire, and so
    is one that runs along an edge twice."""
    return tuple(sorted((hash(e), int(e.Orientation())) for e in children_of(wire)))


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
    def _gone_loops(self) -> list[tuple[TopoDS_Face, set[_Loop]]]:
        """The wires of each gone face that has many, as :func:`loop_of` reads them."""
        found: list[tuple[TopoDS_Face, set[_Loop]]] = []
        for face in self.gone:
            wires = children_of(face)
            if len(wires) >= _MANY_WIRES - 1:
                found.append((TopoDS.Face_s(face), {loop_of(wire) for wire in wires}))
        return found

    def without_far_wires(self, made: TopoDS_Shape) -> TopoDS_Face:
        """*made* less the wires the feature neither made nor came near.

        A far wire is one of the face *made* was cut from, edge for edge and the same
        way round, whose box on the plane is clear of the box of every wire that is
        new. It cannot cross or nest with a new one, and how it stands to the other
        old ones was settled when they were made. That says nothing about:

        - a second copy of an old wire, which is a new wire;
        - the outline: it is always kept, and so is a wire outside its box. An old
          wire that was a hole before and is the outline now has never been checked
          as one, so then every wire is kept.

        A face that is not a plane, or has few wires, is returned as it is.
        """
        face = TopoDS.Face_s(made)
        wires = children_of(face)
        if (
            len(wires) < _MANY_WIRES
            or any(wire.ShapeType() != TopAbs_WIRE for wire in wires)
            or BRepAdaptor_Surface(face, False).GetType() != GeomAbs_Plane
        ):
            return face
        gone, old = self._from_one_face(face, wires)
        if gone is None or all(old):
            return face
        # A tolerance reaches out of the curves the boxes are drawn round.
        clear = _CLEAR_MM + ShapeAnalysis_ShapeTolerance().Tolerance(face, 1)
        boxes = [_box(face, wire, clear) for wire in wires]
        outline = max(range(len(wires)), key=lambda i: _extent(boxes[i]))
        if old[outline] and not _same_box(boxes[outline], _box(gone, gone, clear)):
            return face
        new = [box for box, was in zip(boxes, old, strict=True) if not was]
        near = [
            not was
            or i == outline
            or boxes[i].IsOut(boxes[outline])
            or not all(boxes[i].IsOut(box) for box in new)
            for i, was in enumerate(old)
        ]
        if all(near):
            return face
        small = TopoDS.Face_s(face.EmptyCopied())
        builder = BRep_Builder()
        for wire, keep in zip(wires, near, strict=True):
            if keep:
                builder.Add(small, wire)
        return small

    def _from_one_face(
        self, face: TopoDS_Face, wires: Sequence[TopoDS_Shape]
    ) -> tuple[TopoDS_Face | None, list[bool]]:
        """The ONE gone face, on the same surface, that gave *face* the most of
        *wires*, and which of them it gave (the wires of two gone faces never met
        before). Of two copies of a wire, it gave the first."""
        loops = [loop_of(wire) for wire in wires]
        first = [loop not in loops[:i] for i, loop in enumerate(loops)]
        best: tuple[TopoDS_Face | None, list[bool]] = (None, [False] * len(wires))
        for gone, held in self._gone_loops:
            if on_one_surface(face, gone):
                gave = [
                    one and loop in held for one, loop in zip(first, loops, strict=True)
                ]
                if sum(gave) > sum(best[1]):
                    best = (gone, gave)
        return best


def on_one_surface(a: TopoDS_Face, b: TopoDS_Face) -> bool:
    """Whether the two faces hold the same surface OBJECT at the same place, so
    an edge they share has one curve on it, the one that was checked."""
    here, there = TopLoc_Location(), TopLoc_Location()
    # Both are held while they are compared: one C++ object is one Python object.
    first, second = BRep_Tool.Surface_s(a, here), BRep_Tool.Surface_s(b, there)
    return first is second and here.IsEqual(there)


def _box(face: TopoDS_Face, bounds: TopoDS_Shape, clear: float) -> Bnd_Box2d:
    """The box on *face*'s plane round *bounds*, a wire of it or the face itself."""
    box = Bnd_Box2d()
    if bounds.ShapeType() == TopAbs_WIRE:
        BRepTools.AddUVBounds_s(face, TopoDS.Wire_s(bounds), box)
    else:
        BRepTools.AddUVBounds_s(face, box)
    box.Enlarge(clear)
    return box


def _extent(box: Bnd_Box2d) -> float:
    u0, v0, u1, v1 = box.Get()
    return (u1 - u0) * (v1 - v0)


def _same_box(a: Bnd_Box2d, b: Bnd_Box2d) -> bool:
    return all(abs(p - q) < _CLEAR_MM for p, q in zip(a.Get(), b.Get(), strict=True))
