"""The ONE shared "does this removal actually remove anything?" predicate.

Every subtractive verb in this kernel asks the same question before (or instead
of) trusting a boolean cut: *can this tool reach the body at all?* Asked in three
places, answered by ONE function here (CLAUDE.md DRY rule — this was the same
predicate written once and missing twice, which is exactly how the
composition-matrix gate found three defects on 2026-07-25):

* :func:`geometry.kernel.mirror.mirror_cut` — a reflected removal that cannot
  reach the body means the user is COMPLETING a symmetric part, not mirroring a
  cut, so the mirror falls back to reflect-and-union (a documented, geometrically
  meaningful reading — GEOMETRY-QA 2026-07-25 / `fa30220`);
* :func:`geometry.kernel.pattern.linear_pattern_cut` /
  :func:`~geometry.kernel.pattern.circular_pattern_cut` — the same reading for the
  translated/rotated twin of that workflow (CM-2);
* :func:`geometry.kernel.extrude.combine_body` — an in-chain ``cut`` whose tool
  misses the body is the USER'S MISTAKE (a pocket sketched beside the part, a
  duplicated cut feature), so it is a typed error, never a silent ``ok`` (CM-3),
  exactly as the Hole feature has always reported ``hole_off_body``.

TOPOLOGICAL, NOT metric — no epsilon (CLAUDE.md forbids ad-hoc epsilons): the
question is answered by a boolean COMMON that yields at least one SOLID. A tool
that merely touches the body on a face (the exact clearing-plane case: a
reflected/translated copy sitting against the body's own boundary face) commons
to a face/shell, never a solid, and correctly reads as "does not reach". A tool
that shares any volume — however small — reads as "reaches", so a legitimate
grazing cut is never turned into an error by a tolerance choice.

COST, and the interior-point certificate (RESEARCH §15). The common is a
whole-body boolean: on a 442-face part it costs as much as the cut it guards
(~90 ms each), and it was 14 % of a 200-feature rebuild. So each tool is first
offered a cheap certificate: the tool's own centre of mass, when OCCT's solid
classifier puts it strictly IN the tool AND strictly IN the body, is a point
interior to both, so the open interiors meet and the common holds a solid —
the same "reaches" the boolean would answer, by a sufficient condition, not a
metric guess. ~10 ms on that part. Nothing else changes: a centroid that is
OUT or ON either solid (a hollow or L-shaped tool, a drill started a body span
outside its face, a tool sitting exactly against the body) proves nothing and
the boolean decides exactly as before. Only a single :class:`~build123d.Solid`
body and tool are classified; a multi-lump body goes straight to the boolean.

Determinism (RESEARCH §9): a pure probe on the given shapes in the given order,
with no state and no unordered iteration. It short-circuits on the first tool
that reaches, so the ordinary case (the seed copy of a patterned cut, the one
tool of a plain cut) costs at most one classification and one boolean.
"""
# pyright: reportUnknownMemberType=false, reportMissingTypeStubs=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

from collections.abc import Sequence

from build123d import CenterOf, Face, Solid
from OCP.Bnd import Bnd_Box
from OCP.BOPTools import BOPTools_AlgoTools3D
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepClass3d import BRepClass3d_SolidClassifier
from OCP.gp import gp_Pnt, gp_Pnt2d
from OCP.IntTools import IntTools_Context
from OCP.TopAbs import TopAbs_FACE, TopAbs_IN
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_ListOfShape

from geometry.kernel.types import BodyShape

#: ``Precision::Confusion()`` (mm): a point closer than this to a solid's
#: boundary classifies ON, never IN, so a certificate point is never a
#: boundary point within OCCT's own idea of coincidence.
_CONFUSION_MM = 1e-7


def _strictly_inside(solid: Solid, point: gp_Pnt) -> bool:
    """Does OCCT's solid classifier put *point* strictly inside *solid*?"""
    classifier = BRepClass3d_SolidClassifier(solid.wrapped, point, _CONFUSION_MM)
    return classifier.State() == TopAbs_IN


def shares_interior_point(body: BodyShape, tool: BodyShape) -> bool:
    """A cheap SUFFICIENT condition for :func:`removal_reaches_body`'s ``True``.

    ``True`` only when *tool*'s centre of mass lies strictly inside both *tool*
    and *body* (single solids only). ``False`` means "not proven", never
    "misses": the caller then asks the boolean. Any OCCT raise is ``False``.
    """
    if not isinstance(body, Solid) or not isinstance(tool, Solid):
        return False
    try:
        centre = tool.center(CenterOf.MASS)
        point = gp_Pnt(centre.X, centre.Y, centre.Z)
        return _strictly_inside(tool, point) and _strictly_inside(body, point)
    except Exception:  # OCCT failure modes are not a stable taxonomy
        return False


def bounds_apart(body: BodyShape, tool: BodyShape) -> bool:
    """A cheap SUFFICIENT condition for :func:`removal_reaches_body`'s ``False``.

    ``True`` when the axis-aligned boxes of *body* and *tool* do not meet. OCCT
    grows each box by its shapes' own tolerances (``BRepBndLib``, no
    triangulation), so boxes apart prove the solids share no volume; boxes that
    meet or touch prove nothing and the caller asks the boolean. The Objects To
    Cut prefilter (CUT-OBJECTS-TO-CUT): a cut across a 64-member wall skips the
    members it cannot reach without a boolean each.
    """
    return _bounds(body).IsOut(_bounds(tool))


def walls_enter(body: BodyShape, tool: BodyShape) -> bool:
    """Does a face of *tool* pass through the inside of *body*?

    For a tool the solid booleans cannot read (its profile crosses itself, so it
    bounds no volume), whose :func:`removal_reaches_body` is ``False`` wherever it
    lies. Each sound face is asked by itself; one that only lies against the
    body's boundary does not enter it. For a failed cut's message only: a few
    booleans, stopping at the first group of faces that enters."""
    box = _bounds(body)
    if box.IsOut(_bounds(tool)):
        return False
    walls = [
        face.wrapped
        for face in tool.faces()
        if not box.IsOut(_bounds(face)) and BRepCheck_Analyzer(face.wrapped).IsValid()
    ]
    return any(
        _any_enters(body, walls[start : start + _WALLS_AT_ONCE])
        for start in range(0, len(walls), _WALLS_AT_ONCE)
    )


_WALLS_AT_ONCE = 32


def _any_enters(body: BodyShape, walls: Sequence[TopoDS_Shape]) -> bool:
    common = BRepAlgoAPI_Common()
    arguments, tools = TopTools_ListOfShape(), TopTools_ListOfShape()
    arguments.Append(body.wrapped)
    for wall in walls:
        tools.Append(wall)
    common.SetArguments(arguments)
    common.SetTools(tools)
    common.Build()
    if not common.IsDone():
        return False
    pieces = TopExp_Explorer(common.Shape(), TopAbs_FACE)
    inside = BRepClass3d_SolidClassifier(body.wrapped)
    while pieces.More():
        point, flat = gp_Pnt(), gp_Pnt2d()
        found = BOPTools_AlgoTools3D.PointInFace_s(
            TopoDS.Face_s(pieces.Current()), point, flat, IntTools_Context()
        )
        if found == 0:
            inside.Perform(point, _CONFUSION_MM)
            if inside.State() == TopAbs_IN:
                return True
        pieces.Next()
    return False


#: An axis-aligned box: ``(xmin, ymin, zmin, xmax, ymax, zmax)`` (mm).
Bounds = tuple[float, float, float, float, float, float]


def shape_bounds(shape: BodyShape) -> Bounds:
    """*shape*'s box as :func:`bounds_apart` builds it (shape tolerances
    included, no triangulation), as plain floats a cache can hold."""
    return _bounds(shape).Get()


def _bounds(shape: BodyShape | Face) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(shape.wrapped, box, False)
    return box


def removal_reaches_body(body: BodyShape, tools: Sequence[BodyShape]) -> bool:
    """Does ANY *tools* member share VOLUME with *body* (i.e. remove material)?

    ``True`` as soon as one tool commons to a solid; ``False`` only when EVERY
    tool misses (or merely touches) the body, i.e. cutting them all would be a
    no-op. An empty *tools* sequence is ``False`` — nothing to remove.

    A probe that RAISES is answered ``True``: the callers all treat ``True`` as
    "keep the established path, which guards its own outcome", so an OCCT anomaly
    can never turn a previously-working feature into an error (the posture
    :func:`geometry.kernel.mirror.mirror_cut` shipped with in `fa30220`).
    """
    for tool in tools:
        if shares_interior_point(body, tool):
            return True
        try:
            # build123d types the boolean common as ShapeList[Unknown] | None (the
            # OCP wheel ships no stubs); the ignore is scoped to this one call.
            common = body.intersect(tool)  # pyright: ignore[reportUnknownVariableType]
        except Exception:  # OCCT failure modes are not a stable taxonomy
            return True
        if common is not None and common.solids():
            return True
    return False
