"""Local boolean: cut or fuse one tool into one solid at the cost of the faces it
touches (PERF-REBUILD-LOCAL, docs/RESEARCH.md §15b).

WHY NOT THE WHOLE-BODY BOOLEAN. ``BRepAlgoAPI_Cut`` on the 442-face tray of
``housing_tree(200)`` spends ~11 ms intersecting the tool with the body and
~75 ms rebuilding the solid: ``FillImagesSolids`` / ``BuildSplitSolids`` hand
EVERY face of the split solid to ``BOPAlgo_BuilderSolid`` and classify it, so a
Ø4 hole costs what the body costs. ``BRepFeat_MakeCylindricalHole`` and
``BRepFeat_MakePrism`` do not help: ``BRepFeat_Form`` runs the same builder over
the whole solid (measured 96 ms against 88 ms for the plain cut on that body).

WHAT THIS DOES INSTEAD. The faces whose bounding box (geometric, tolerance
enlarged, never the triangulation's) misses the tool's cannot meet the tool or
lie inside it, so they are kept as they are, the same TShapes in the same shell
order. Only the faces whose box meets the tool's go into OCCT's General Fuse
(``BOPAlgo_Builder``) with the tool: the same pave filler the whole-body
boolean runs, on fewer faces. Each split piece is then kept or dropped by the
boolean's own rule:

* a body piece strictly OUT of the tool is kept, IN is dropped; a tool piece
  strictly IN the body is kept (cut: reversed, fuse: dropped), OUT is dropped
  for a cut and kept for a fuse;
* a piece both operands share (same-domain faces, ``ShapesSD``) is kept once
  where the two faces bound the result from the same side (fuse: same normal;
  cut: opposite normals), else dropped, which is ``BOPAlgo_BOP``'s rule.

The kept faces become one shell in the original order, then the new faces.
The shell must pass OCCT's own ``BRepCheck_Shell`` closure and orientation
checks and be one connected set; the caller then merges it exactly as
build123d's boolean does (``ShapeUpgrade_UnifySameDomain``) and guards it as
every boolean is guarded.

REFUSE, NEVER GUESS. Anything outside the plain case returns ``None`` and the
caller runs the whole-body boolean exactly as before: a body or tool that is
not one solid with one shell, a body whose box the tool's covers (nothing to
save), a General Fuse with an error or a warning, a piece the classifier puts
ON the other solid without sharing its face, a deleted face, an open, badly
oriented or disconnected shell, or any OCCT exception. A fallback costs one
extra General Fuse over the touched faces.

The pocket. For a cut, the dropped body pieces and the kept tool pieces bound
``body ∩ tool``: the same faces OCCT's common would build, so a Hole measures
its pocket from them instead of running a second whole-body boolean (§15).

DETERMINISM. Face order is the body's explorer order, then the tool's; the
General Fuse is run serially; every decision is a pure function of the shapes.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import os
from dataclasses import dataclass
from typing import Literal

from build123d import Solid
from OCP.Bnd import Bnd_Box
from OCP.BOPAlgo import BOPAlgo_Builder
from OCP.BOPTools import BOPTools_AlgoTools3D
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepCheck import BRepCheck_NoError, BRepCheck_Shell
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.gp import gp_Pnt, gp_Pnt2d
from OCP.IntTools import IntTools_Context
from OCP.ShapeUpgrade import ShapeUpgrade_UnifySameDomain
from OCP.TopAbs import (
    TopAbs_COMPOUND,
    TopAbs_EDGE,
    TopAbs_FACE,
    TopAbs_FORWARD,
    TopAbs_IN,
    TopAbs_OUT,
    TopAbs_REVERSED,
    TopAbs_SHELL,
    TopAbs_SOLID,
)
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopoDS import (
    TopoDS,
    TopoDS_Compound,
    TopoDS_Face,
    TopoDS_Iterator,
    TopoDS_Shape,
    TopoDS_Shell,
    TopoDS_Solid,
)
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
)

from geometry.kernel.occt_lists import items_of

LocalOperation = Literal["cut", "fuse"]

#: The tool's box is grown by this much (mm) before faces are picked. A wider
#: box only picks more faces (slower, same answer); OCCT's boxes already carry
#: every face's tolerance.
_BOX_MARGIN_MM = 1e-3

#: ``Precision::Confusion()``: the classifier's tolerance for "strictly IN/OUT".
_CONFUSION_MM = 1e-7


@dataclass(frozen=True)
class LocalBoolean:
    """A local boolean's result before the face merge.

    ``shape`` is the new solid (one shell); ``pocket`` the faces bounding
    ``body ∩ tool`` as a solid, for a cut (``None`` for a fuse); ``touched`` the
    number of body faces the General Fuse saw.
    """

    shape: TopoDS_Solid
    pocket: TopoDS_Solid | None
    touched: int


def single_shell(solid: TopoDS_Shape) -> TopoDS_Shape | None:
    shells: list[TopoDS_Shape] = []
    walk = TopExp_Explorer(solid, TopAbs_SHELL)
    while walk.More():
        shells.append(walk.Current())
        walk.Next()
    return shells[0] if len(shells) == 1 else None


def only_solid(shape: TopoDS_Shape) -> TopoDS_Shape | None:
    """*shape* as its one solid (a build123d ``Solid`` may wrap a compound of
    exactly one), or ``None`` for anything else."""
    if shape.IsNull():
        return None
    if shape.ShapeType() == TopAbs_SOLID:
        return shape
    if shape.ShapeType() != TopAbs_COMPOUND:
        return None
    children = TopoDS_Iterator(shape)
    found: TopoDS_Shape | None = None
    while children.More():
        child = children.Value()
        if found is not None or child.ShapeType() != TopAbs_SOLID:
            return None
        found = child
        children.Next()
    return found


def box_of(shape: TopoDS_Shape) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(shape, box, False)
    return box


def faces_of(shape: TopoDS_Shape) -> list[TopoDS_Face]:
    faces: list[TopoDS_Face] = []
    walk = TopExp_Explorer(shape, TopAbs_FACE)
    while walk.More():
        faces.append(TopoDS.Face_s(walk.Current()))
        walk.Next()
    return faces


def images_of(builder: BOPAlgo_Builder, face: TopoDS_Face) -> list[TopoDS_Face] | None:
    """The pieces of *face* after the General Fuse, each oriented as *face*
    (OCCT's history orients split images like their origin); ``None`` when the
    face was deleted, which a plain cut or fuse never does."""
    if builder.IsDeleted(face):
        return None
    modified = items_of(builder.Modified(face))
    if not modified:
        return [face]
    return [TopoDS.Face_s(piece) for piece in modified]


class Refused(Exception):
    """Internal: this case is not the plain one; run the whole-body boolean."""


def _state(
    classifier: BRepClass3d_SolidClassifier,
    face: TopoDS_Face,
    context: IntTools_Context,
) -> int:
    point = gp_Pnt()
    uv = gp_Pnt2d()
    if BOPTools_AlgoTools3D.PointInFace_s(face, point, uv, context) != 0:
        raise Refused("no interior point")
    classifier.Perform(point, _CONFUSION_MM)
    state = classifier.State()
    if state not in (TopAbs_IN, TopAbs_OUT):
        raise Refused("piece on the other solid's boundary")
    return int(state)


def _components(faces: list[TopoDS_Face]) -> list[list[TopoDS_Face]] | None:
    """*faces* split into edge-connected sets, in their own order, or ``None``
    when some edge does not bound exactly two face uses (a seam: one face,
    twice; degenerate edges excepted): an open or non-manifold face set."""
    together = TopoDS_Compound()
    builder = BRep_Builder()
    builder.MakeCompound(together)
    position: dict[int, list[tuple[TopoDS_Face, int]]] = {}
    for index, face in enumerate(faces):
        builder.Add(together, face)
        position.setdefault(hash(face), []).append((face, index))

    def index_of(face: TopoDS_Shape) -> int:
        for candidate, index in position[hash(face)]:
            if candidate.IsSame(face):
                return index
        raise Refused("an edge's face is not in the set")

    owners = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(together, TopAbs_EDGE, TopAbs_FACE, owners)
    neighbours: list[list[int]] = [[] for _ in faces]
    for index in range(1, owners.Extent() + 1):
        edge = TopoDS.Edge_s(owners.FindKey(index))
        if BRep_Tool.Degenerated_s(edge):
            continue
        users = owners.FindFromIndex(index)
        if users.Extent() != 2:
            return None
        a, b = index_of(users.First()), index_of(users.Last())
        neighbours[a].append(b)
        neighbours[b].append(a)
    seen = [False] * len(faces)
    components: list[list[TopoDS_Face]] = []
    for start in range(len(faces)):
        if seen[start]:
            continue
        seen[start] = True
        frontier, members = [start], [start]
        while frontier:
            for other in neighbours[frontier.pop()]:
                if not seen[other]:
                    seen[other] = True
                    frontier.append(other)
                    members.append(other)
        components.append([faces[i] for i in sorted(members)])
    return components


def sound_solid(
    builder: BRep_Builder, faces: list[TopoDS_Face], *, one_piece: bool
) -> TopoDS_Solid:
    """The solid bounded by *faces*: one closed shell per connected set, each
    passing OCCT's own ``BRepCheck_Shell`` closure and orientation checks.
    *one_piece* requires a single set (a result: a cut that severs the body,
    or a tool that only touches it, belongs to the whole-body boolean, which
    reports lumps); a pocket may be several (a bore through two ribs)."""
    components = _components(faces)
    if components is None or not components:
        raise Refused("open face set")
    if one_piece and len(components) != 1:
        raise Refused("not one connected piece")
    solid = TopoDS_Solid()
    builder.MakeSolid(solid)
    for component in components:
        shell = TopoDS_Shell()
        builder.MakeShell(shell)
        for face in component:
            if face.Orientation() not in (TopAbs_FORWARD, TopAbs_REVERSED):
                raise Refused("internal or external face")
            builder.Add(shell, face)
        shell.Closed(True)
        check = BRepCheck_Shell(shell)
        if check.Closed() != BRepCheck_NoError:
            raise Refused("shell not closed")
        if check.Orientation() != BRepCheck_NoError:
            raise Refused("shell badly oriented")
        builder.Add(solid, shell)
    return solid


def local_boolean(
    body: Solid, tool: Solid, operation: LocalOperation
) -> LocalBoolean | None:
    """Cut *tool* from, or fuse it into, *body* touching only the faces near it.

    Returns ``None`` whenever the case is not the plain one (module docstring);
    the caller then runs the whole-body boolean. Never raises.
    """
    if body.wrapped is None or tool.wrapped is None:
        return None
    try:
        return _local_boolean(body.wrapped, tool.wrapped, operation)
    except Refused:
        return None
    except Exception:  # OCCT failure modes are not a stable taxonomy
        return None


def _local_boolean(
    body: TopoDS_Shape, tool: TopoDS_Shape, operation: LocalOperation
) -> LocalBoolean | None:
    body, tool = only_solid(body), only_solid(tool)
    if body is None or tool is None:
        return None
    body_shell = single_shell(body)
    tool_shell = single_shell(tool)
    if body_shell is None or tool_shell is None:
        return None

    tool_box = box_of(tool)
    tool_box.Enlarge(_BOX_MARGIN_MM)
    body_faces = faces_of(body_shell)
    local = [not box_of(face).IsOut(tool_box) for face in body_faces]
    touched = sum(local)
    if touched == 0 or touched * 2 > len(body_faces):
        # Nothing near the tool (a miss: let the caller's own checks speak),
        # or most of the body is near it: the whole-body boolean costs the same.
        return None

    near = TopoDS_Compound()
    builder = BRep_Builder()
    builder.MakeCompound(near)
    for face, is_local in zip(body_faces, local, strict=True):
        if is_local:
            builder.Add(near, face)

    general = BOPAlgo_Builder()
    general.AddArgument(near)
    general.AddArgument(tool)
    general.SetRunParallel(False)
    general.Perform()
    if general.HasErrors() or general.HasWarnings():
        return None

    context = general.Context()
    tool_images: list[list[TopoDS_Face]] = []
    tool_pieces: dict[int, list[TopoDS_Face]] = {}
    for face in faces_of(tool_shell):
        pieces = images_of(general, face)
        if pieces is None:
            return None
        tool_images.append(pieces)
        for piece in pieces:
            tool_pieces.setdefault(hash(piece), []).append(piece)

    def tool_twin(piece: TopoDS_Face) -> TopoDS_Face | None:
        """The tool's copy of a piece both operands share (same-domain)."""
        for candidate in tool_pieces.get(hash(piece), []):
            if candidate.IsSame(piece):
                return candidate
        return None

    in_tool = BRepClass3d_SolidClassifier(tool)
    kept: list[TopoDS_Face] = []
    removed: list[TopoDS_Face] = []
    shared: dict[int, list[TopoDS_Face]] = {}
    for face, is_local in zip(body_faces, local, strict=True):
        if not is_local:
            kept.append(face)
            continue
        pieces = images_of(general, face)
        if pieces is None:
            return None
        for piece in pieces:
            twin = tool_twin(piece)
            if twin is not None:
                # Same-domain: one face bounds both operands. Same orientation
                # means both solids lie on the same side of it.
                shared.setdefault(hash(piece), []).append(piece)
                same_side = piece.Orientation() == twin.Orientation()
                if same_side == (operation == "fuse"):
                    kept.append(piece)
                elif operation == "cut":
                    removed.append(piece)
                continue
            if _state(in_tool, piece, context) == TopAbs_OUT:
                kept.append(piece)
            else:
                removed.append(piece)

    in_body = BRepClass3d_SolidClassifier(body)
    pocket_walls: list[TopoDS_Face] = []
    for pieces in tool_images:
        for piece in pieces:
            if any(piece.IsSame(seen) for seen in shared.get(hash(piece), [])):
                continue  # decided above, from the body's side
            inside = _state(in_body, piece, context) == TopAbs_IN
            if operation == "cut":
                if inside:
                    kept.append(TopoDS.Face_s(piece.Reversed()))
                    pocket_walls.append(piece)
            elif not inside:
                kept.append(piece)

    if operation == "cut" and not pocket_walls and not removed:
        return None  # the tool misses: the caller reports it in its own words

    result = sound_solid(builder, kept, one_piece=True)
    pocket = None
    if operation == "cut":
        pocket = sound_solid(builder, [*removed, *pocket_walls], one_piece=False)
    return LocalBoolean(shape=result, pocket=pocket, touched=touched)


def merged_solids(local: LocalBoolean) -> list[Solid]:
    """*local*'s solid after the face merge build123d's ``cut`` / ``fuse`` runs
    (``ShapeUpgrade_UnifySameDomain``, edges and faces, no internal edges), so
    a local result is merged exactly as the whole-body one is."""
    merged: TopoDS_Shape = local.shape
    upgrader = ShapeUpgrade_UnifySameDomain(local.shape, True, True, True)
    upgrader.AllowInternalEdges(False)
    try:
        upgrader.Build()
        merged = upgrader.Shape()
    except Exception:  # build123d keeps the unmerged shape too
        merged = local.shape
    solids: list[Solid] = []
    walk = TopExp_Explorer(merged, TopAbs_SOLID)
    while walk.More():
        solids.append(Solid(TopoDS.Solid_s(walk.Current())))
        walk.Next()
    return solids


def local_enabled() -> bool:
    """``LOFT_LOCAL_BOOLEAN=0`` turns the local path off (A/B and rollback)."""
    return os.environ.get("LOFT_LOCAL_BOOLEAN", "1") != "0"
