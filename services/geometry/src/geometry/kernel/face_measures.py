"""What naming one operation's faces measures on them, each measured once.

A part with a sweep carries two sets of names (:mod:`geometry.kernel.names_then`), and
each is settled by the same rules on the same faces. The names may differ; where the
faces lie does not. So both sets ask here, and the second finds most of it answered.
It lasts for one operation: only the :class:`Region` of a name that is kept stays.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

from collections.abc import Callable, Sequence

from build123d import Face
from OCP.BRep import BRep_Tool
from OCP.BRepClass import BRepClass_FaceClassifier
from OCP.TopAbs import TopAbs_IN, TopAbs_OUT
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape

from geometry.kernel.face_overlap import (
    CLASSIFY_TOL,
    Region,
    interior_points,
    overlap,
)
from geometry.kernel.provenance import SurfaceKey, surface_key

#: A free-form face's identity across an op: its supporting ``Geom_Surface``
#: OBJECT (compared by handle, never by value) and the 3x4 matrix of its
#: location. A boolean or ``clean`` that re-bounds a B-spline face keeps the very
#: same surface object, and pattern copies (which share one ``TShape`` at
#: different locations) differ in the matrix, so this tells copies apart.
GeomKey = tuple[object, tuple[float, ...]]

#: The surface a face lies on: its key, or for a free-form face its :data:`GeomKey`.
OnSurface = tuple[SurfaceKey | None, GeomKey | None]
SurfaceOf = Callable[[TopoDS_Shape], OnSurface]


def geom_of(face: TopoDS_Shape) -> GeomKey:
    location = TopLoc_Location()
    surface = BRep_Tool.Surface_s(TopoDS.Face_s(face), location)
    matrix = location.Transformation()
    return (
        surface,
        tuple(matrix.Value(row, col) for row in (1, 2, 3) for col in (1, 2, 3, 4)),
    )


def surface_of(face: TopoDS_Shape) -> OnSurface:
    key = surface_key(Face(TopoDS.Face_s(face)))
    return key, geom_of(face) if key is None else None


class FaceMeasures:
    """The measurements of one operation. A face is known by what it IS (the same
    OCCT face, place and side), not by the Python object that holds it."""

    def __init__(self) -> None:
        self._faces: dict[int, list[tuple[TopoDS_Shape, int]]] = {}
        self._count = 0
        self._surfaces: dict[int, OnSurface] = {}
        self._now: dict[int, Region] = {}
        self._kept: dict[int, Region] = {}
        self._points: dict[int, list[object]] = {}
        self._inside: dict[tuple[int, int], bool | None] = {}
        #: With the regions themselves, so that no id is used again.
        self._shared: dict[tuple[int, int], tuple[Region, Region, bool]] = {}

    def _id(self, face: TopoDS_Shape) -> int:
        alike = self._faces.setdefault(hash(face), [])
        for other, number in alike:
            if face.IsEqual(other):
                return number
        self._count += 1
        alike.append((face, self._count))
        return self._count

    def surface(self, face: TopoDS_Shape) -> OnSurface:
        """:func:`surface_of` *face*."""
        number = self._id(face)
        if number not in self._surfaces:
            self._surfaces[number] = surface_of(face)
        return self._surfaces[number]

    def now(self, face: TopoDS_Shape) -> Region:
        """*face*, to compare with others."""
        number = self._id(face)
        if number not in self._now:
            self._now[number] = Region(face)
        return self._now[number]

    def kept(self, face: TopoDS_Shape) -> Region:
        """:meth:`Region.kept` of *face*."""
        number = self._id(face)
        if number not in self._kept:
            self._kept[number] = Region.kept(face)
        return self._kept[number]

    def share(self, a: Region, b: Region) -> bool:
        """:func:`~geometry.kernel.face_overlap.overlap` of *a* and *b*."""
        pair = (id(a), id(b))
        if pair not in self._shared:
            self._shared[pair] = (a, b, overlap(a, b))
        return self._shared[pair][2]

    def near(self, face: TopoDS_Shape, others: Sequence[TopoDS_Shape]) -> bool:
        """Whether *face*'s bounding box meets any of *others*' (kernel tolerance
        gap). Boxes are conservative, so ``False`` proves the faces are apart."""
        box = self.now(face).box
        return any(not box.IsOut(self.now(other).box) for other in others)

    def points(self, face: TopoDS_Shape) -> list[object]:
        """A few points strictly inside *face*."""
        number = self._id(face)
        if number not in self._points:
            self._points[number] = interior_points(TopoDS.Face_s(face))
        return self._points[number]

    def holds(self, outer: TopoDS_Shape, face: TopoDS_Shape) -> bool | None:
        """Whether every one of the :meth:`points` of *face* is strictly inside
        *outer* (``True``) or none is (``False``); ``None`` for anything between."""
        pair = (self._id(outer), self._id(face))
        if pair not in self._inside:
            claimant = TopoDS.Face_s(outer)
            states = {
                BRepClass_FaceClassifier(claimant, point, CLASSIFY_TOL).State()
                for point in self.points(face)
            }
            one = states.pop() if len(states) == 1 else None
            self._inside[pair] = {TopAbs_IN: True, TopAbs_OUT: False}.get(one)
        return self._inside[pair]
