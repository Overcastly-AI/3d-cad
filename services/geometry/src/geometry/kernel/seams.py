"""Which edges are SEAMS: lines an engineer never sees, counts or picks.

OCCT closes a cylinder, cone, sphere, torus or closed swept face on itself
along a seam edge, where the surface's parameter wraps. It is bookkeeping, not
geometry: SolidWorks, Fusion 360 and Onshape have no such edge. This module is
THE one test (SEAM-EDGES, docs/RESEARCH.md); every list, count and drawing that
shows edges to a user asks it.

A seam is an edge that

* bounds ONE face and no other (a cylinder really split in two has two faces
  beside each split line, and those lines stay);
* is closed on that face, ``BRep_Tool::IsClosed(edge, face)``: the face runs up
  to it from both sides of the wrap;
* has the face running SMOOTHLY across it, ``BRepLib::ContinuityOfFaces`` at
  :data:`SEAM_SMOOTH_RAD`. A loft or extrusion of a closed curve that starts at
  a corner is one face with a real crease along its seam; that edge stays.

An edge the kernel cannot answer for is not a seam: a line too many is a
blemish, a real edge missing is a defect. The degenerate edges at a cone's apex
and a sphere's poles are points; ``body.edges()`` already leaves them out.

THE NUMBERING IS UNTOUCHED. ``body.edges()`` still holds the seams, every
stored signature still resolves against all of it, and a transient edge index
still means the same edge. Seams are filtered from what is OFFERED, never from
what is resolved or built.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from collections.abc import Callable

from build123d import Edge
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from OCP.BRepLib import BRepLib
from OCP.GeomAbs import GeomAbs_C0, GeomAbs_CN
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Edge, TopoDS_Face, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.types import BodyShape

#: How far (radians) a face may turn across its own seam and still be smooth
#: there: the angle below which the fillet guard calls two faces tangent
#: (0.057 deg). Exact surfaces turn by 0; a swept or imported spline wall by
#: its approximation error; a drawn corner by degrees.
SEAM_SMOOTH_RAD = 1e-3


def _seams(shape: TopoDS_Shape) -> list[tuple[TopoDS_Edge, TopoDS_Face]]:
    """Every seam of *shape* with the face it closes, in explorer order."""
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape, TopAbs_EDGE, TopAbs_FACE, ancestors)
    out: list[tuple[TopoDS_Edge, TopoDS_Face]] = []
    for index in range(1, ancestors.Extent() + 1):
        users = ancestors.FindFromIndex(index)
        # A seam names its one face twice (once per side of the wrap).
        if users.Size() != 2 or not users.First().IsSame(users.Last()):
            continue
        edge = TopoDS.Edge_s(ancestors.FindKey(index))
        face = TopoDS.Face_s(users.First())
        if _is_smooth_seam(edge, face):
            out.append((edge, face))
    return out


def _is_smooth_seam(edge: TopoDS_Edge, face: TopoDS_Face) -> bool:
    if BRep_Tool.Degenerated_s(edge) or not BRep_Tool.IsClosed_s(edge, face):
        return False
    try:
        across = BRepLib.ContinuityOfFaces_s(edge, face, face, SEAM_SMOOTH_RAD)
    except Exception:  # OCCT failure modes are not a stable taxonomy
        return False
    return across != GeomAbs_C0


def seam_map(body: BodyShape) -> TopTools_IndexedMapOfShape:
    """The seams of *body*, as a set keyed on OCCT shape identity."""
    seams = TopTools_IndexedMapOfShape()
    for edge, _ in _seams(body.wrapped):
        seams.Add(edge)
    return seams


def seam_flags(body: BodyShape) -> list[bool]:
    """Whether each edge of *body* is a seam, aligned with ``body.edges()``."""
    seams = seam_map(body)
    return [bool(seams.Contains(edge.wrapped)) for edge in body.edges()]


def visible_edge_count(body: BodyShape) -> int:
    """How many edges a user sees on *body*: every edge but the seams."""
    return len(body.edges()) - seam_map(body).Extent()


def with_seams_unlined(
    shape: BodyShape, keep: Callable[[Edge], bool] | None = None
) -> TopoDS_Shape:
    """*shape*, ready for a hidden-line view that draws no line down a seam.

    Exact HLR leaves out an edge its faces are RECORDED as smooth across, and
    still draws it where it is the silhouette. Most seams are recorded so when
    the face is made; some lose it on the way (every bend of the welded moto
    frame golden) and drew a line along the tube. Those are recorded on a
    topology copy (the geometry is shared and *shape* is never touched). A seam
    *keep* says yes to is left as it is. With nothing to record *shape*'s own
    ``wrapped`` is returned, so its view is computed as before.
    """
    unlined = [
        (edge, face)
        for edge, face in _seams(shape.wrapped)
        if (
            not BRep_Tool.HasContinuity_s(edge, face, face)
            or BRep_Tool.Continuity_s(edge, face, face) == GeomAbs_C0
        )
        and not (keep is not None and keep(Edge(edge)))
    ]
    if not unlined:
        return shape.wrapped
    order = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape.wrapped, order)
    copy = BRepBuilderAPI_Copy(shape.wrapped, False, False).Shape()
    copied = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(copy, copied)
    if copied.Extent() != order.Extent():  # pragma: no cover - a copy is 1:1
        return shape.wrapped
    builder = BRep_Builder()
    for edge, face in unlined:
        own_edge = TopoDS.Edge_s(copied.FindKey(order.FindIndex(edge)))
        own_face = TopoDS.Face_s(copied.FindKey(order.FindIndex(face)))
        builder.Continuity(own_edge, own_face, own_face, GeomAbs_CN)
    return copy
