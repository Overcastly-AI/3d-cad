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
from OCP.Standard import Standard_Failure
from OCP.TopAbs import TopAbs_IN, TopAbs_ON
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


class Region:
    """A face to compare with others on its surface. What it takes (its box, sample
    points inside it, its classifier) is made once, when first asked for: a joined
    face is compared with the region of every one of its names after each operation
    on it, and 200 pads in a row have 200."""

    __slots__ = ("_box", "_placed", "_points", "face")

    def __init__(self, face: TopoDS_Shape) -> None:
        self.face = face
        self._box: Bnd_Box | None = None
        self._points: list[object] | None = None
        self._placed: tuple[ShapeAnalysis_Surface, BRepTopAdaptor_FClass2d] | None
        self._placed = None

    @classmethod
    def kept(cls, face: TopoDS_Shape) -> "Region":
        """*face* on its own: later operations may rewrite the original in place."""
        return cls(BRepBuilderAPI_Copy(face).Shape())

    @property
    def box(self) -> Bnd_Box:
        if self._box is None:
            self._box = box_of(self.face)
        return self._box

    @property
    def points(self) -> list[object]:
        if self._points is None:
            self._points = interior_points(TopoDS.Face_s(self.face), 9, spread=True)
        return self._points

    def has(self, point: object) -> bool | None:
        """Whether *point* is strictly inside this face; ``None`` when it is not on
        its surface at all."""
        state = self._state(point)
        return None if state is None else state == TopAbs_IN

    def touches(self, point: object) -> bool:
        """Whether *point* is inside this face or on its boundary. If the kernel
        cannot tell, it is not."""
        try:
            if self.box.IsOut(point):
                return False
            return self._state(point) in (TopAbs_IN, TopAbs_ON)
        except (Standard_Failure, RuntimeError):
            return False

    def _state(self, point: object) -> object | None:
        # Not BRepClass_FaceClassifier with a 3D point: on a curved face it takes
        # the nearest point of the PATCH, and calls a point on the far side of a
        # cylinder inside. The point is placed on the whole surface first.
        if self._placed is None:
            face = TopoDS.Face_s(self.face)
            self._placed = (
                ShapeAnalysis_Surface(BRep_Tool.Surface_s(face)),
                BRepTopAdaptor_FClass2d(face, CLASSIFY_TOL),
            )
        surface, inside = self._placed
        at = surface.ValueOfUV(point, CLASSIFY_TOL)
        if surface.Gap() > CLASSIFY_TOL:
            return None
        return inside.Perform(at, True)


def overlap(a: Region, b: Region) -> bool:
    """Whether faces *a* and *b*, on ONE surface, share area. Neither is changed.
    If the kernel cannot tell, or fails, they do not: a name is kept only on proof,
    and no rebuild stops for it."""
    try:
        if a.box.IsOut(b.box):
            return False
        if any(b.has(p) for p in a.points) or any(a.has(p) for p in b.points):
            return True
        return _shared_area(a.face, b.face) > _AREA_TOL_MM2
    except (Standard_Failure, RuntimeError):
        return False


def lies_in(a: Region, b: Region) -> bool:
    """Whether *a*, not known to share a surface with *b*, does so and overlaps it:
    every sample of *a* is on *b*'s surface and one is inside *b*. Measured, not read
    from the surfaces' numbers: the legs of a path give one plane that differs in the
    last digits."""
    found = [b.has(point) for point in a.points]
    return None not in found and any(found)


def _shared_area(a: TopoDS_Shape, b: TopoDS_Shape) -> float:
    common = BRepAlgoAPI_Common()
    arguments, tools = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(a)
    tools.Append(b)
    common.SetArguments(arguments)
    common.SetTools(tools)
    common.SetNonDestructive(True)
    common.Build()
    if not common.IsDone() or common.Shape().IsNull():
        return 0.0
    properties = GProp_GProps()
    BRepGProp.SurfaceProperties_s(common.Shape(), properties)
    return abs(properties.Mass())
