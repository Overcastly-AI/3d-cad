"""What a face used to be (APPEARANCE-PER-FACE).

A face reference resolves by the face's one present name, and refuses when there
is any doubt (:mod:`geometry.kernel.naming`). A colour can say more: when a face
is split, every piece of it keeps the colour, as in Fusion 360 and SolidWorks.
So each face also carries its PAST, every name it or the face it was cut from
has held. The past never names a face and no modelling reference reads it.

A face no rule can name (a sweep's side, a face of an imported solid) still has
a past to start from: its SPOT, a digest of where it is and what it looks like
when it is first made. Later cuts pass it on like a name. An edit that moves the
face at its source gives it another spot, and the colour is then dropped rather
than put on a face that merely took its place.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import hashlib
import json

from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepTools import BRepTools
from OCP.gp import gp_Pnt
from OCP.TopAbs import TopAbs_VERTEX
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_IndexedMapOfShape

#: Decimal places (mm) a spot reads a coordinate to: far coarser than kernel
#: noise, far finer than any edit.
_SPOT_DIGITS = 4


def _rounded(point: gp_Pnt) -> list[float]:
    # ``+ 0.0`` turns -0.0 into 0.0, so one place has one spelling.
    return [round(c, _SPOT_DIGITS) + 0.0 for c in (point.X(), point.Y(), point.Z())]


def face_spot(shape: TopoDS_Shape) -> str:
    """32 hex digits for the shape and place of face *shape*: its surface type,
    its corners, and a point in the middle of its parameter range (which tells
    apart two halves of one cylinder between the same corners)."""
    face = TopoDS.Face_s(shape)
    surface = BRepAdaptor_Surface(face, False)
    umin, umax, vmin, vmax = BRepTools.UVBounds_s(face)
    middle = surface.Value((umin + umax) / 2, (vmin + vmax) / 2)
    corners = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(face, TopAbs_VERTEX, corners)
    points = sorted(
        _rounded(BRep_Tool.Pnt_s(TopoDS.Vertex_s(corners.FindKey(i))))
        for i in range(1, corners.Extent() + 1)
    )
    # The enum's integer, not its name, which a binding may spell differently.
    record = [int(surface.GetType()), _rounded(middle), points]
    return hashlib.sha256(json.dumps(record).encode("ascii")).hexdigest()[:32]
