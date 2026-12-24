"""Pickable selection geometry of an evaluated body (BACKLOG #6b).

The kernel half of the stateless overlay endpoint: given a recomputed body it
enumerates the EXACT vertices and edges the measurement UI picks against. The
edge enumeration is ``body.edges()`` — the SAME deterministic OCCT exploration
order :mod:`geometry.kernel.measure` resolves an edge ``index`` against — so
``edges[i]`` here is exactly the edge ``EdgeTarget(index=i)`` measures. Vertices
come from ``body.vertices()`` in its own deterministic order and carry EXACT
world-mm coordinates (a picked vertex is measured as a ``PointTarget``, so it
must be exact, never a mesh snap).

Curved edges are sampled to a polyline with OCCT's ``GCPnts_QuasiUniformDeflection``
at the caller's ``linear_deflection`` — the SAME tolerance the mesh tessellation
uses (:mod:`geometry.kernel.tessellate`), so the overlay never introduces a new
epsilon. A straight edge is exactly ``[start, end]``.

Determinism (RESEARCH §9): ``.vertices()`` / ``.edges()`` explore a fixed shape
in a deterministic order and the deflection sampler is a pure function of the
curve + deflection, so the same body yields an identical overlay.

The OCP wheel ships no type stubs, so the raw OCCT calls below are opaque to
pyright; the directives scope that relaxation to this file only, and the
fully-typed :class:`OverlayResult` DTO keeps the boundary honest.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import uuid

from build123d import Edge, GeomType, Vector, Vertex
from loft_wire.geometry import Vec3
from loft_wire.overlay import (
    OverlayEdge,
    OverlayEdgeKind,
    OverlayFace,
    OverlayResult,
)
from loft_wire.signatures import EdgeSignature
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.GCPnts import GCPnts_QuasiUniformDeflection

from geometry.kernel.cylinder_axis import cylinder_face_signature
from geometry.kernel.edges import annotated_edge_signatures
from geometry.kernel.faces import face_signature_dto
from geometry.kernel.naming import EdgeEnds
from geometry.kernel.seams import seam_map
from geometry.kernel.types import BodyShape

#: OCCT ``GeomType`` → overlay edge kind (a rendering hint only). Anything not a
#: straight line or a circle is ``other`` (ellipse, spline, …) — still sampled
#: to a polyline, still exactly measurable via the B-rep.
_EDGE_KIND: dict[GeomType, OverlayEdgeKind] = {
    GeomType.LINE: "line",
    GeomType.CIRCLE: "circle",
}


def _vertex_point(vertex: Vertex) -> Vec3:
    """Exact world-mm coordinates of a B-rep vertex (no mesh snap)."""
    x, y, z = tuple(vertex)
    return Vec3(x=float(x), y=float(y), z=float(z))


def _vec(vector: Vector) -> Vec3:
    """A build123d ``Vector`` (world mm) as a boundary ``Vec3``."""
    return Vec3(x=float(vector.X), y=float(vector.Y), z=float(vector.Z))


def _edge_polyline(edge: Edge, linear_deflection: float) -> list[Vec3]:
    """Sample *edge* to a polyline at *linear_deflection* (world mm).

    Uses the same deflection the mesh tessellation uses (no new epsilon). A
    straight line comes back as its two endpoints; a curve is sampled so its
    chord deviation never exceeds ``linear_deflection``.
    """
    adaptor = BRepAdaptor_Curve(edge.wrapped)
    sampler = GCPnts_QuasiUniformDeflection(adaptor, linear_deflection)
    if not sampler.IsDone() or sampler.NbPoints() < 2:
        # Degenerate/failed discretisation: fall back to the endpoints so the
        # client always has a drawable 2-point polyline (belt-and-braces —
        # the service maps any raw raise to a 422 regardless).
        return [_vec(edge @ 0.0), _vec(edge @ 1.0)]
    points: list[Vec3] = []
    for index in range(1, sampler.NbPoints() + 1):
        point = sampler.Value(index)
        points.append(Vec3(x=float(point.X()), y=float(point.Y()), z=float(point.Z())))
    return points


#: Public name of :func:`_edge_polyline`, shared with the edge-selection preview
#: (:mod:`geometry.edge_preview`), so a previewed edge draws exactly as an
#: overlay edge does.
edge_polyline = _edge_polyline


def selection_overlay(
    body: BodyShape,
    linear_deflection: float,
    face_features: list[uuid.UUID | None] | None = None,
    face_names: list[str | None] | None = None,
) -> OverlayResult:
    """Pickable vertices + edges of *body* (transient indices, world mm).

    ``edges`` is in ``body.edges()`` order — byte-for-byte the enumeration
    :func:`geometry.kernel.measure.measure_targets` resolves ``EdgeTarget.index``
    against — so ``edges[i]`` is the edge ``EdgeTarget(index=i)`` measures. Each
    edge also carries the SAME stage-1 signature
    :func:`geometry.kernel.edges.resolve_edge` matches a fillet/chamfer
    picked-edge ``EdgeSubshapeRef`` against — one enumeration, pick side ==
    resolve side.
    ``vertices`` is in ``body.vertices()`` order with EXACT coordinates.
    ``faces`` is in ``body.faces()`` order; each planar face carries the SAME
    stage-1 signature :func:`geometry.kernel.faces.resolve_face_plane` matches a
    datum-on-face ``SubshapeRef`` against — one enumeration, pick side ==
    resolve side. Deterministic (RESEARCH §9).

    *face_features*, when supplied, is the per-face feature provenance
    (:func:`geometry.kernel.provenance.attribute_faces`) index-aligned with
    ``body.faces()``; each ``OverlayFace.feature_id`` is set from it (FINDINGS #9,
    feature-localized selection). ``None`` leaves every ``feature_id`` unset (the
    plain overlay), so this is a purely additive contract.

    *face_names*, when supplied, is the history-based name of each face
    (:mod:`geometry.kernel.naming`), index-aligned with ``body.faces()``. Every
    face signature, every edge signature (named from its two faces) and every
    adjacency face then carries its ``topo_name``, so a pick made today names
    the subshape by how it was made as well as by where it is.
    """
    vertices = [_vertex_point(vertex) for vertex in body.vertices()]

    # Faces first: their signatures are the input to the EDGE adjacency
    # annotation (§14), and a planar face signature builds an outer-wire region —
    # computing one per incident edge instead of reusing these would be quadratic
    # on a real part.
    faces_list = body.faces()
    if face_names is not None and len(face_names) != len(faces_list):
        face_names = None
    face_signatures = [
        face_signature_dto(face, None if face_names is None else face_names[index])
        for index, face in enumerate(faces_list)
    ]
    signatures = annotated_edge_signatures(body, face_names, face_signatures)
    ends = EdgeEnds(body, face_names) if face_names is not None else None

    seams = seam_map(body)
    edges: list[OverlayEdge] = []
    for index, edge in enumerate(body.edges()):
        polyline = _edge_polyline(edge, linear_deflection)
        # start/end are the polyline ends so the three are always
        # self-consistent (start == polyline[0], end == polyline[-1]); the
        # geometric curve parametrisation and the topological edge orientation
        # can disagree, so deriving them here avoids a mismatched pair.
        edges.append(
            OverlayEdge(
                kind=_EDGE_KIND.get(edge.geom_type, "other"),
                start=polyline[0],
                end=polyline[-1],
                polyline=polyline,
                # SAME stage-1 signature the fillet/chamfer picked-edge resolver
                # matches against, built by the SAME geometry.kernel.edges helper
                # over the SAME body.edges() enumeration — pick side == resolve
                # side (order-equality gate). The §14 adjacency annotation rides
                # along so a reference picked TODAY survives a later dimension
                # edit that resizes the part (resolver tier 3); it is absent for
                # an edge without two distinct planar neighbours, and the tiers
                # above it do not read it.
                signature=_with_end_anchor(signatures[index], edge, ends),
                seam=bool(seams.Contains(edge.wrapped)),
            )
        )

    faces: list[OverlayFace] = []
    for index, signature in enumerate(face_signatures):
        feature_id = (
            face_features[index]
            if face_features is not None and index < len(face_features)
            else None
        )
        faces.append(
            OverlayFace(
                index=index,
                planar=signature is not None,
                signature=signature,
                cylinder=(
                    None
                    if signature is not None
                    else cylinder_face_signature(
                        faces_list[index],
                        None if face_names is None else face_names[index],
                    )
                ),
                feature_id=feature_id,
            )
        )

    return OverlayResult(vertices=vertices, edges=edges, faces=faces)


def _with_end_anchor(
    signature: EdgeSignature, edge: Edge, ends: EdgeEnds | None
) -> EdgeSignature:
    """*signature* with ``end_a_topo_name``: the name of the face the edge ends
    on at its canonical ``end_a``, where a partial edge flange measures its
    offset from (DESIGN-INTENT-REFS step 3). Unchanged when there is none."""
    if ends is None:
        return signature
    a = signature.end_a
    name = ends.at(edge, (a.x, a.y, a.z))
    if name is None:
        return signature
    return signature.model_copy(update={"end_a_topo_name": name})
