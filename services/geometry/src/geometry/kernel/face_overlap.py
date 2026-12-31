"""Whether two faces on one surface share any area: the geometry under the face
names' "is that part still there" (:mod:`geometry.kernel.naming`).

Sample points answer most questions at once: a point strictly inside one face and
inside the other is shared area. When no sample falls in both, that proves
nothing (a sliver is easily missed), so the shared area is then computed.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

from collections.abc import Sequence

from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from OCP.BRepGProp import BRepGProp
from OCP.BRepTools import BRepTools
from OCP.BRepTopAdaptor import BRepTopAdaptor_FClass2d
from OCP.gp import gp_Pnt2d
from OCP.GProp import GProp_GProps
from OCP.ShapeAnalysis import ShapeAnalysis_Surface
from OCP.TopAbs import TopAbs_IN
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_ListOfShape

from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM

#: Point-classification tolerance (mm), the kernel's linear tolerance.
CLASSIFY_TOL = KERNEL_LINEAR_TOL_MM

#: Shared area (mm^2) below this is a common edge, not a part of the face: a
#: strip one linear tolerance wide and a meter long.
_AREA_TOL_MM2 = 1e-4


def near_any(face: TopoDS_Shape, others: Sequence[TopoDS_Shape]) -> bool:
    """Whether *face*'s bounding box meets any of *others*' (kernel tolerance
    gap). Boxes are conservative, so ``False`` proves the faces are apart."""
    box = box_of(face)
    return any(not box.IsOut(box_of(other)) for other in others)


def box_of(face: TopoDS_Shape) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(face, box, False)
    box.Enlarge(CLASSIFY_TOL)
    return box


def interior_points(
    face: TopoDS_Shape, wanted: int = 3, *, spread: bool = False
) -> list[object]:
    """Up to *wanted* points strictly inside *face*, from a parameter grid
    (deterministic: the grid order). Empty when no grid point lands inside.

    By default the first grid cells inside; with *spread*, cells evenly spaced
    over ALL the cells inside, so the points cover the face."""
    umin, umax, vmin, vmax = BRepTools.UVBounds_s(face)
    inside = BRepTopAdaptor_FClass2d(face, CLASSIFY_TOL)
    surface = BRepAdaptor_Surface(face)
    for steps in (4, 16):
        cells: list[tuple[float, float]] = []
        for i in range(steps):
            for j in range(steps):
                u = umin + (umax - umin) * (i + 0.5) / steps
                v = vmin + (vmax - vmin) * (j + 0.5) / steps
                if inside.Perform(gp_Pnt2d(u, v)) == TopAbs_IN:
                    cells.append((u, v))
                    if not spread and len(cells) == wanted:
                        break
            if not spread and len(cells) == wanted:
                break
        if cells:
            if spread and len(cells) > wanted > 1:
                # Evenly over the list, first and last cell included, so the
                # samples reach both ends of the face's parameter range.
                stride = (len(cells) - 1) / (wanted - 1)
                cells = [cells[round(k * stride)] for k in range(wanted)]
            return [surface.Value(u, v) for u, v in cells[:wanted]]
    return []


def overlap(a: TopoDS_Shape, b: TopoDS_Shape) -> bool:
    """Whether faces *a* and *b*, on ONE surface, share area. Neither is
    changed. If the kernel cannot tell, they do not: a name is kept only on
    proof."""
    if not near_any(a, [b]):
        return False
    if samples_inside(a, b) or samples_inside(b, a):
        return True
    common = BRepAlgoAPI_Common()
    arguments, tools = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(a)
    tools.Append(b)
    common.SetArguments(arguments)
    common.SetTools(tools)
    common.SetNonDestructive(True)
    common.Build()
    if not common.IsDone() or common.Shape().IsNull():
        return False
    properties = GProp_GProps()
    BRepGProp.SurfaceProperties_s(common.Shape(), properties)
    return abs(properties.Mass()) > _AREA_TOL_MM2


def samples_inside(
    face: TopoDS_Shape, other: TopoDS_Shape, *, all_on: bool = False
) -> bool:
    """Whether a point strictly inside *face* is inside *other*. With *all_on*, for
    faces not known to share a surface, every sample must lie on *other*'s too."""
    # Not BRepClass_FaceClassifier with a 3D point: on a curved face it takes the
    # nearest point of the PATCH, and calls a point on the far side of a cylinder
    # inside. The point is placed on the whole surface instead, then classified.
    target = TopoDS.Face_s(other)
    surface = ShapeAnalysis_Surface(BRep_Tool.Surface_s(target))
    inside = BRepTopAdaptor_FClass2d(target, CLASSIFY_TOL)
    hit = False
    for point in interior_points(TopoDS.Face_s(face), 9, spread=True):
        at = surface.ValueOfUV(point, CLASSIFY_TOL)
        if surface.Gap() > CLASSIFY_TOL:
            if all_on:
                return False
        elif inside.Perform(at, True) == TopAbs_IN:
            if not all_on:
                return True
            hit = True
    return hit


def kept_copy(face: TopoDS_Shape) -> TopoDS_Shape:
    """*face* on its own: later operations may rewrite the original in place."""
    return BRepBuilderAPI_Copy(face).Shape()
