"""A copy of a cut, fitted to the body it is made in (RESEARCH §15h).

A pattern or mirror cuts with the solid its feature cut with, placed somewhere else
and in a body that may have grown since. Two of its ends must then be looked at again:

* THE FAR END OF A THROUGH-ALL CUT must leave the body as it is now. The tool was
  made long enough for the body of its own time; under a part that has grown deeper
  the copy would stop inside and be a blind hole. A direct cut at this point of the
  tree would go all the way, so the copy is lengthened until it does. A blind cut and
  one that ends on a face keep the depth they have.
* THE MOUTH OF A HOLE lies in its face's plane. A copy whose direction was typed with
  few digits lands a hair under the face, and the skin left over it would close the
  hole. A copy no more than :data:`_SEAT_MM` under a face is moved up onto it. One
  farther under is meant to be there, as in Fusion 360 and SolidWorks.

A tool neither applies to is handed back as it is.
"""

# OCP ships no type stubs; everything below this line is checked as Unknown.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import dataclasses
import math
from collections.abc import Sequence
from dataclasses import dataclass

from build123d import Face, GeomType, Solid, Vector
from OCP.BRep import BRep_Builder
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Shape, TopoDS_Shell, TopoDS_Solid
from OCP.TopTools import TopTools_IndexedMapOfShape

from geometry.kernel.local_boolean import box_of
from geometry.kernel.pattern import Placement
from geometry.kernel.types import BodyShape

#: How far (mm) under a face a copy's mouth may lie and still be taken for ON it.
_SEAT_MM = 0.01

#: Within this (mm) two planes are one to a boolean (ten times Precision::Confusion).
_SAME_MM = 1e-7

#: The most two planes may lean (radians) and still be the face and its mouth.
_LEAN = 1e-3


@dataclass(frozen=True)
class ToolEnds:
    """The ends of a cut's tool a copy looks at again, as places in its ``faces()``
    (a moved or mirrored copy keeps that order)."""

    #: The flat end that lies in the face the hole starts at.
    mouth: int | None = None
    #: The flat ends that must lie outside the body: one of a through-all cut, both
    #: of one that goes through all each way.
    outside: tuple[int, ...] = ()


def ends_along(
    tool: Solid, into: Vector, *, mouth: bool, ahead: bool, behind: bool = False
) -> ToolEnds:
    """The :class:`ToolEnds` of a straight *tool* that cuts along *into*: whether its
    first end is a *mouth*, and whether the last (*ahead*) and the first (*behind*)
    must leave the body."""
    flat = [
        (face.center().dot(into), index)
        for index, face in enumerate(tool.faces())
        if face.geom_type == GeomType.PLANE
        and face.normal_at().cross(into).length < _LEAN
    ]
    first, last = min(flat)[1], max(flat)[1]
    outside = [index for index, on in ((last, ahead), (first, behind)) if on]
    return ToolEnds(first if mouth else None, tuple(outside))


def fit_copies(
    placed: Sequence[BodyShape], ends: Sequence[ToolEnds | None], body: BodyShape
) -> list[BodyShape]:
    """*placed* copies fitted to *body* (module docstring). *ends* are the sources',
    in order; the copies may repeat them."""
    if not any(ends):
        return list(placed)
    fit = _Fit(body)
    return [
        copy if (own := ends[index % len(ends)]) is None else fit.of(copy, own)
        for index, copy in enumerate(placed)
    ]


def fitted(
    placement: Placement,
    tools: Sequence[BodyShape],
    ends: Sequence[ToolEnds | None],
    body: BodyShape,
) -> Placement:
    """*placement*, which also fits every copy of one of *tools* to *body*."""
    if not any(ends):
        return placement
    fit = _Fit(body)
    known = {id(tool): own for tool, own in zip(tools, ends, strict=True) if own}

    def place(source: BodyShape, n: int) -> BodyShape:
        copy = placement.place(source, n)
        own = known.get(id(source))
        return copy if own is None else fit.of(copy, own)

    return dataclasses.replace(placement, place=place)


class _Fit:
    """One body's box and flat faces, read once for all its copies."""

    def __init__(self, body: BodyShape) -> None:
        box = box_of(body.wrapped)
        x0, y0, z0, x1, y1, z1 = box.Get()
        self._corners = [
            Vector(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)
        ]
        self._margin = 1.0 + 0.01 * math.dist((x0, y0, z0), (x1, y1, z1))
        self._body = body
        self._flat: list[tuple[Face, Vector, Vector]] | None = None

    def of(self, tool: BodyShape, ends: ToolEnds) -> BodyShape:
        if ends.mouth is not None:
            tool = self._seated(tool, ends.mouth)
        for index in ends.outside:
            tool = self._through(tool, index)
        return tool

    def _through(self, tool: BodyShape, index: int) -> BodyShape:
        """*tool* with its flat end *index* moved out of the body, if it is in it."""
        end = tool.faces()[index]
        out, at = end.normal_at(), end.center()
        short = max((corner - at).dot(out) for corner in self._corners)
        if short <= _SAME_MM:
            return tool
        return _lengthened(tool, index, short + self._margin)

    def _seated(self, tool: BodyShape, index: int) -> BodyShape:
        """*tool* moved up onto the face its mouth (its end *index*) lies just under."""
        mouth = tool.faces()[index]
        out, at = mouth.normal_at(), mouth.center()
        reach = box_of(mouth.wrapped)
        half = 0.5 * math.sqrt(float(reach.SquareExtent()))
        reach.Enlarge(_SEAT_MM)
        up = 0.0
        for face, normal, origin in self._planes():
            lean = normal.cross(out).length
            if normal.dot(out) <= 0.0 or lean > _LEAN:
                continue
            above = (origin - at).dot(normal) + lean * half
            if above <= max(up, _SAME_MM) or above > _SEAT_MM:
                continue
            if box_of(face.wrapped).IsOut(reach):
                continue
            # A leaning mouth is lifted clear of the face, not left touching it.
            up = above + (10 * _SAME_MM if lean * half > _SAME_MM else 0.0)
        return tool.translate(out * up) if up else tool

    def _planes(self) -> list[tuple[Face, Vector, Vector]]:
        if self._flat is None:
            self._flat = [
                (face, face.normal_at(), face.center())
                for face in self._body.faces()
                if face.geom_type == GeomType.PLANE
            ]
        return self._flat


def _edges(face: TopoDS_Shape) -> list[TopoDS_Shape]:
    found = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(face, TopAbs_EDGE, found)
    return [found.FindKey(i) for i in range(1, found.Extent() + 1)]


def _lengthened(tool: BodyShape, index: int, by: float) -> BodyShape:
    """The straight *tool* with its flat end *index* moved out by *by*, its faces in
    the order they had: a copy's names and :class:`ToolEnds` go by it."""
    faces = tool.faces()
    end = faces[index]
    out = end.normal_at()
    start, base = min(
        (
            (i, face)
            for i, face in enumerate(faces)
            if face.geom_type == GeomType.PLANE
            and face.normal_at().dot(out) < 0.0
            and face.normal_at().cross(out).length < _LEAN
        ),
        key=lambda pair: pair[1].center().dot(out),
    )
    long = (end.center() - base.center()).dot(out) + by
    prism = BRepPrimAPI_MakePrism(base.wrapped, (out * long).wrapped)
    made: dict[int, TopoDS_Shape] = {
        start: prism.FirstShape(),
        index: prism.LastShape(),
    }
    rims = {i: _edges(face.wrapped) for i, face in enumerate(faces) if i != start}
    for edge in _edges(base.wrapped):
        (wall,) = (i for i, rim in rims.items() if any(e.IsSame(edge) for e in rim))
        made[wall] = prism.Generated(edge).First()
    built = Solid(TopoDS.Solid_s(prism.Shape())).faces()
    builder, shell, solid = BRep_Builder(), TopoDS_Shell(), TopoDS_Solid()
    builder.MakeShell(shell)
    for i in range(len(faces)):
        (face,) = (f for f in built if f.wrapped.IsSame(made[i]))
        builder.Add(shell, face.wrapped)
    shell.Closed(True)
    builder.MakeSolid(solid)
    builder.Add(solid, shell)
    return Solid(solid)
