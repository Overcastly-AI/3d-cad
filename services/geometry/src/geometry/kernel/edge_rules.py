"""Rule edge sets for fillet and chamfer (benchmark 2026-12 top-15 item 6).

Fusion 360's rule fillet, SolidWorks' FilletXpert and both programs' tangent
propagation, resolved against the body at the feature's point in the tree:

* :func:`rule_edges` — ``feature_edges`` (every edge of a set of faces) and
  ``between`` (every edge with one face in set A and the other in set B), each
  optionally kept to CONCAVE (inside, a rib root) or CONVEX (outside, a rib top)
  corners. A set is the faces of whole features (per-face provenance, the
  attribution the viewport highlights a selected feature with) plus picked
  planar faces, each standing for every face on its plane.
CONVEXITY is OCCT's own classifier, ``ChFi3d::DefineConnectType`` (the one the
blend builder uses to orient a fillet), so "concave" here is exactly what the
kernel will round as an inside corner. An edge whose faces meet tangentially
(the boundary of an earlier round) has no corner and no rule takes it; nor does
a seam or a free edge.

TANGENT CHAINS are not walked here. The fillet and chamfer kernels already
expand their edges to OCCT's own blend contours
(:func:`geometry.kernel.fillet_guard.tangent_chain`), and a picked selector's
``tangent_chain`` reads the same function, so the chain previewed is the
chain rounded. Measured on this kernel (OCCT 7.9, 2026-12-17): one edge of a
planar prism's top rim carries the round on to the next rim edge across a kink
of up to 5.70 deg and stops at 5.75 deg, at r 0.3 and 2 mm alike, i.e. an
angular tolerance of 0.1 rad (docs/RESEARCH.md).

DETERMINISM (RESEARCH §9): edges come back in ``body.edges()`` order, faces are
indexed in ``body.faces()`` order, and every test is a pure function of the
exact B-rep, so the same body and rule give the same list.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from build123d import Edge
from loft_wire.features import (
    BetweenEdgesSelector,
    EdgeConvexity,
    EdgeRuleSelector,
    EdgeRuleSide,
    FeatureEdgesSelector,
    PlanarFaceSignature,
)
from OCP.ChFi3d import ChFi3d
from OCP.ChFiDS import ChFiDS_TypeOfConcavity
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.faces import (
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    coplanar_signatures_match,
    planar_faces,
    resolve_faces,
)
from geometry.kernel.name_match import same_face_base
from geometry.kernel.occt_lists import items_of
from geometry.kernel.resolution import ResolutionTally
from geometry.kernel.types import BodyShape

#: ``ChFi3d::DefineConnectType``'s sine tolerance below which two faces count
#: as tangent along the edge (the value OCCT's own fillet builder passes).
_CONNECT_SIN_TOL = 1e-10

#: How an edge's two faces meet. ``mixed``: concave along part of the edge and
#: convex along the rest (only "all" takes it). ``none``: a seam, free or
#: non-manifold edge, which no rule takes.
EdgeCorner = Literal["concave", "convex", "smooth", "mixed", "none"]

_CORNER_OF: dict[ChFiDS_TypeOfConcavity, EdgeCorner] = {
    ChFiDS_TypeOfConcavity.ChFiDS_Concave: "concave",
    ChFiDS_TypeOfConcavity.ChFiDS_Convex: "convex",
    ChFiDS_TypeOfConcavity.ChFiDS_Tangential: "smooth",
    ChFiDS_TypeOfConcavity.ChFiDS_Mixed: "mixed",
}


@dataclass(frozen=True)
class EdgeFaces:
    """One edge of a body: its ``body.edges()`` index, its two faces as
    ``body.faces()`` indices (``None`` for a seam/free/non-manifold edge) and
    the corner they make."""

    index: int
    edge: Edge
    faces: tuple[int, int] | None
    corner: EdgeCorner


def classify_edges(body: BodyShape) -> list[EdgeFaces]:
    """Every edge of *body* with its two faces and corner, in ``body.edges()`` order."""
    face_index = TopTools_IndexedMapOfShape()
    for face in body.faces():
        face_index.Add(face.wrapped)
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, ancestors)

    out: list[EdgeFaces] = []
    for index, edge in enumerate(body.edges()):
        incident: list[TopoDS_Shape] = (
            items_of(ancestors.FindFromKey(edge.wrapped))
            if ancestors.Contains(edge.wrapped)
            else []
        )
        if len(incident) != 2 or incident[0].IsSame(incident[1]):
            out.append(EdgeFaces(index, edge, None, "none"))
            continue
        first = face_index.FindIndex(incident[0]) - 1
        second = face_index.FindIndex(incident[1]) - 1
        if first < 0 or second < 0:
            out.append(EdgeFaces(index, edge, None, "none"))
            continue
        kind = ChFi3d.DefineConnectType_s(
            TopoDS.Edge_s(edge.wrapped),
            TopoDS.Face_s(incident[0]),
            TopoDS.Face_s(incident[1]),
            _CONNECT_SIN_TOL,
            True,
        )
        out.append(
            EdgeFaces(index, edge, (first, second), _CORNER_OF.get(kind, "none"))
        )
    return out


def _keeps(corner: EdgeCorner, convexity: EdgeConvexity) -> bool:
    """Whether a rule with *convexity* takes an edge with this *corner*."""
    if corner in ("smooth", "none"):
        return False
    if convexity == "all":
        return True
    return corner == convexity


class RuleFaceSetUnavailableError(ValueError):
    """The per-face feature attribution a features rule needs was not computed
    (the part is past ``MAX_PROVENANCE_FACES``): refused, never an empty set."""


def _plane_faces(
    records: Sequence[tuple[int, PlanarFaceSignature]], target: PlanarFaceSignature
) -> set[int]:
    """Every planar face on *target*'s plane, facing the same way."""
    return {
        index
        for index, signature in records
        if coplanar_signatures_match(signature, target)
    }


def side_faces(
    body: BodyShape,
    side: EdgeRuleSide,
    owners: Sequence[uuid.UUID | None],
    *,
    face_names: Sequence[str | None] | None = None,
    tally: ResolutionTally | None = None,
) -> set[int]:
    """The ``body.faces()`` indices a rule side stands for.

    *owners* is the per-face feature attribution of *body* (aligned with
    ``body.faces()``). A picked face is resolved as every picked face is
    (history name, then the signature tiers) and then widened to every face on
    its plane. When an edit split it, the planes of its pieces are used. A face
    known by name that is gone raises: the plane it was picked in may hold another
    face now (FACE-REF-JUMP). One without a name, or on a body without names, falls
    back to its STORED plane, all that is known of it.
    """
    wanted = {ref.feature_id for ref in side.features}
    faces: set[int] = set()
    if wanted:
        if owners and all(owner is None for owner in owners):
            raise RuleFaceSetUnavailableError(
                "This body has too many faces for Loft to track which feature made "
                "each one, so a rule that names features cannot be used here. Pick "
                "the edges instead."
            )
        faces |= {index for index, owner in enumerate(owners) if owner in wanted}
    if side.faces:
        named = planar_faces(body, face_names)
        records = [(record.index, record.signature) for record in named]
        index_of = {record_index for record_index, _ in records}
        for ref in side.faces:
            target = ref.selector.signature
            try:
                (face,) = resolve_faces(
                    body, [target], tally=tally, face_names=face_names
                )
            except (SubshapeUnresolvedError, SubshapeAmbiguousError):
                if tally is not None and tally.strict:
                    raise  # an incomplete body: the stored plane is a guess
                name = target.topo_name
                pieces = [
                    record.signature
                    for record in named
                    if name is not None
                    and record.name is not None
                    and same_face_base(record.name, name)
                ]
                known = name is not None and any(r.name is not None for r in named)
                if known and not pieces:
                    raise
                for plane in pieces or [target]:
                    faces |= _plane_faces(records, plane)
                continue
            position = next(
                (
                    i
                    for i, f in enumerate(body.faces())
                    if f.wrapped.IsSame(face.wrapped)
                ),
                None,
            )
            if position is None or position not in index_of:
                faces |= _plane_faces(records, target)
                continue
            signature = next(sig for i, sig in records if i == position)
            faces |= _plane_faces(records, signature)
    return faces


def rule_edges(
    body: BodyShape,
    selector: EdgeRuleSelector,
    owners: Sequence[uuid.UUID | None],
    *,
    face_names: Sequence[str | None] | None = None,
    tally: ResolutionTally | None = None,
    classified: Sequence[EdgeFaces] | None = None,
) -> list[Edge]:
    """The edges a rule selector takes on *body*, in ``body.edges()`` order.

    May be EMPTY: the caller reports that as a warning, never as a silent
    no-op. Tangent continuations are NOT added here: the blend adds them from
    OCCT's own contours (:func:`geometry.kernel.fillet_guard.tangent_chain`),
    and the preview shows them from the same function.
    """
    edges = list(classified) if classified is not None else classify_edges(body)
    match selector:
        case FeatureEdgesSelector():
            source = side_faces(
                body, selector.source, owners, face_names=face_names, tally=tally
            )
            chosen = [
                record
                for record in edges
                if record.faces is not None
                and (record.faces[0] in source or record.faces[1] in source)
                and _keeps(record.corner, selector.convexity)
            ]
        case BetweenEdgesSelector():
            a = side_faces(body, selector.a, owners, face_names=face_names, tally=tally)
            b = side_faces(body, selector.b, owners, face_names=face_names, tally=tally)
            chosen = [
                record
                for record in edges
                if record.faces is not None
                and (
                    (record.faces[0] in a and record.faces[1] in b)
                    or (record.faces[0] in b and record.faces[1] in a)
                )
                and _keeps(record.corner, selector.convexity)
            ]
    return [record.edge for record in chosen]


def edge_positions(body: BodyShape, edges: Sequence[Edge]) -> list[int]:
    """The ``body.edges()`` index of each of *edges* (``-1`` when not an edge
    of *body*), in the order given."""
    index = TopTools_IndexedMapOfShape()
    for edge in body.edges():
        index.Add(edge.wrapped)
    return [index.FindIndex(edge.wrapped) - 1 for edge in edges]
