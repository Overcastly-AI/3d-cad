"""Durable dimension anchors — a drawing dimension survives the edit it measures.

Audit N1: a dimension on a bracket's 84 mm overall-length edge composed as
``84.000``; widening the plate 100 → 120 (the change request every engineer gets)
rebuilt the part cleanly and turned that dimension into ``subshape_unresolved``. The
rule was exactly inverted from the promise of an associative drawing: **the
dimensions destroyed were precisely the ones that measured what you changed**, and a
print revision became a re-dimensioning job.

Why FEATURE references survived the same edit and dimensions did not
(topological-naming.md §9/§10/§11): a picked FACE resolves through a TWO-TIER matcher
— the strict stage-1 signature (normal + centroid + area) and, only when that finds
nothing, a resilient re-match on the strongest INVARIANT alone (same-sense normal +
coincident supporting plane), which survives any in-plane boundary change
(``geometry.kernel.faces.match_face_records``, FINDINGS #3). Picked EDGES have only
the strict tier: :func:`geometry.kernel.edges.resolve_edge` requires both endpoints,
the midpoint AND the length to match within tolerance, so ANY change to the measured
edge itself is fatal — while a dimension is, by definition, attached to the geometry
the designer is about to change.

This module adds the missing edge tier, reusing the SAME naming (the shipped
:class:`~loft_wire.features.EdgeSignature`, the SAME resolver, the SAME typed
:class:`~geometry.kernel.faces.SubshapeUnresolvedError` /
:class:`~geometry.kernel.faces.SubshapeAmbiguousError` taxonomy) rather than
inventing a second scheme:

1. **Tier 1 — exact.** :func:`geometry.kernel.edges.resolve_edge`, untouched. A
   clean rebuild and any edit that does not touch the measured edge resolve here,
   byte-identically to before.
2. **Tier 2 — durable.** Only when tier 1 finds NOTHING, re-match on the
   rebuild-invariant of the edge's curve kind, both computed from the stored
   signature alone (no new persisted state, no kernel change):

   * a **straight** edge: the same SUPPORTING LINE (collinear within the documented
     linear tolerance and parallel within the documented direction tolerance) whose
     span OVERLAPS the stored span. Invariant under the edge growing or shrinking
     along itself — the widened plate, the moved wall, the re-radiused corner fillet
     that shortens the edge between two rounds;
   * a **circular** edge: the same CENTRE and the same ANGULAR STATION (the unit
     directions from the centre to the stored ``end_a``/``end_b``/``midpoint`` are
     preserved), with the same closedness (a full circle never re-anchors onto an
     arc). Invariant under a radius change — the resized hole, the boss turned down;
   * anything else (spline / ellipse — ``curve == "other"``) has no invariant we can
     state honestly, so it stays an honest unresolved.

Still honest, never a guess (topological-naming §5/§7.3): zero tier-2 candidates is
``subshape_unresolved``, two or more is ``subshape_ambiguous`` (two collinear
segments overlapping the stored span, two coincident-centre circles at the same
station — refuse to pick one), and the caller learns WHICH tier fired through
:class:`~loft_wire.drawings.DimensionAnchor`, so a re-anchored dimension is
visible on the wire rather than silently assumed. The §7.3 residual is unchanged and
NOT claimed away: an invariant-based match can still land on a different edge that
moved into the stored slot while the intended one vanished — it is the same
geometric (not index-based) retarget stage 1 already carries, which is why the tier
is reported and why the measured value is always re-measured off the current B-rep
rather than re-stamped from the authored number.

Determinism (RESEARCH §9): resolution is a pure function of (body, signature) —
candidates come from the SAME deterministic ``enumerate_edges`` order, every
predicate is a coordinate comparison at a documented tolerance, and ambiguity errors
instead of choosing.
"""

from __future__ import annotations

import contextlib
import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from functools import cached_property

from build123d import Edge
from loft_wire.drawing_section import is_section_cut_edge
from loft_wire.drawings import DimensionAnchorTier
from loft_wire.features import EdgeSignature
from loft_wire.geometry import Vec3

from geometry.drawings.face_identity import (
    FaceIdentities,
    Holes,
    Match,
    edge_faces,
    is_numbered,
    match_edge,
    reference_pair,
    with_holders,
)
from geometry.drawings.section_refs import CutEdge, Need, SectionEdges
from geometry.kernel.edges import (
    EdgeRecord,
    annotated_edge_signatures,
    circle_axis,
    edge_signature_dto,
    edge_signatures_match,
    enumerate_edges,
    resolve_edge,
    resolve_edge_durable,
)
from geometry.kernel.faces import (
    CENTROID_TOL_MM,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
)
from geometry.kernel.names_then import earlier_names, either_of
from geometry.kernel.types import BodyShape

#: Linear coincidence bound (mm) for the durable re-match: how far a stored point may
#: sit off a candidate's supporting line, and how far two circle centres may differ.
#: The SAME documented subshape linear tolerance the stage-1 signature matchers use
#: (:data:`geometry.kernel.faces.CENTROID_TOL_MM`, numerically the edge matcher's
#: endpoint/midpoint bound) — reused, never a new epsilon (CLAUDE.md).
ANCHOR_POINT_TOL_MM = CENTROID_TOL_MM

#: Direction-parallelism bound for the durable re-match, compared against the
#: cross-product magnitude of two unit vectors (``|sin theta|``) — a dimensionless
#: angular bound, not a linear one. Numerically the kernel's
#: ``edges._EDGE_DIRECTION_TOLERANCE`` / ``project._AXIS_PARALLEL_TOL`` sin-scale
#: bound: an exactly-parallel pair always matches and a meaningfully-tilted one never
#: does. Declared ONCE here and reused by the drawings foreshortening flag
#: (:mod:`geometry.drawings.measure`) so the package holds one such bound, not two.
ANCHOR_DIRECTION_SIN_TOL = 1e-7


@dataclass(frozen=True)
class BodyNaming:
    """The persistent names of the body a drawing's dimensions resolve against.

    ``face_names`` is the part's history-based face naming (aligned with
    ``body.faces()``), the same input an assembly joint resolves its edges with;
    ``signatures`` is every edge's PICK-side signature (aligned with
    ``body.edges()``) — stage-1 fields plus adjacency and ``topo_name`` — which the
    projector hands out as ``source_edge`` and the anchor reports back, so a
    reference picked or healed today carries what the durable tiers need.
    Built once per evaluation by :func:`body_naming`."""

    face_names: list[str | None]
    signatures: list[EdgeSignature]
    #: The two faces beside each edge (aligned with ``body.edges()``).
    face_pairs: list[tuple[int, int] | None]
    #: What tells the faces apart where their names do not.
    identities: FaceIdentities
    #: ``face_names``, plus what the copies of a mirrored or patterned cut are
    #: copies of. The hole callout reads it, and a drawing's reference to such a
    #: copy (``identities``); a fillet's or a mate's never may.
    described_names: list[str | None]
    #: The edges of the section view a dimension sits on (None on any other view):
    #: what a reference to an edge the cutting plane made resolves against.
    section: SectionEdges | None = None
    #: ``body.edges()``.
    edges: list[Edge] = field(default_factory=list[Edge])
    #: On an assembly, the placed part an edge belongs to.
    part_of: Callable[[Edge], BodyShape | None] | None = None

    @cached_property
    def earlier(self) -> BodyNaming | None:
        """This body by the names of :mod:`geometry.kernel.names_then`. The
        signatures stay today's: they are what an answer is told by."""
        was = self.identities.earlier
        if was is None:
            return None
        return replace(
            self,
            face_names=earlier_names(self.face_names) or self.face_names,
            identities=was,
            section=None if self.section is None else self.section.earlier,
        )

    def signature_at(self, index: int) -> EdgeSignature | None:
        if 0 <= index < len(self.signatures):
            return self.signatures[index]
        return None

    def edge_at(self, index: int) -> Edge | None:
        return self.edges[index] if 0 <= index < len(self.edges) else None


def body_naming(
    body: BodyShape,
    face_names: list[str | None],
    described_names: list[str | None] | None = None,
    holes: Holes | None = None,
) -> BodyNaming:
    """:class:`BodyNaming` for *body* (one face/adjacency/name pass). *holes* are the
    Hole features it was made with, whose points' ids the references carry."""
    identities = FaceIdentities(body.faces(), face_names, described_names or (), holes)
    pairs = edge_faces(body)
    return BodyNaming(
        face_names=face_names,
        signatures=with_holders(
            annotated_edge_signatures(body, face_names), pairs, identities
        ),
        face_pairs=pairs,
        identities=identities,
        described_names=face_names if described_names is None else described_names,
        edges=list(body.edges()),
    )


@dataclass(frozen=True)
class ResolvedAnchor:
    """One dimension reference resolved against the CURRENT body.

    ``edge`` is the kernel edge to measure, ``signature`` its CURRENT stage-1
    signature (what the composer matches against the projected edges — the stored one
    may name geometry that no longer exists), and ``tier`` how it was found."""

    edge: Edge
    signature: EdgeSignature
    tier: DimensionAnchorTier
    #: The section edge it resolved to, when the cutting plane made it.
    cut: CutEdge | None = None
    #: Whether it is the stored edge beyond doubt: where it was, or by its name.
    proved: bool = True


#: A plain 3-tuple world point/vector in mm — the local arithmetic type (the boundary
#: :class:`~loft_wire.geometry.Vec3` stays the wire shape).
_V = tuple[float, float, float]


def _t(p: Vec3) -> _V:
    return (p.x, p.y, p.z)


def _sub(a: _V, b: _V) -> _V:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a: _V, s: float) -> _V:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: _V, b: _V) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: _V, b: _V) -> _V:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _length(a: _V) -> float:
    return math.sqrt(_dot(a, a))


def _unit(a: _V) -> _V | None:
    """The unit vector of *a*, or None when *a* is (within tolerance) degenerate."""
    length = _length(a)
    if length <= ANCHOR_POINT_TOL_MM:
        return None
    return (a[0] / length, a[1] / length, a[2] / length)


def _parallel_same_sense(a: _V, b: _V) -> bool:
    """True when two UNIT vectors point the same way within the direction bound."""
    return _length(_cross(a, b)) <= ANCHOR_DIRECTION_SIN_TOL and _dot(a, b) > 0.0


def _collinear_overlapping(candidate: EdgeSignature, target: EdgeSignature) -> bool:
    """Durable match for a STRAIGHT edge: same supporting line, overlapping span.

    Invariant under the edge growing/shrinking along itself (the audit's 100 → 120
    widening, which moves an endpoint, the midpoint AND the length — every field the
    strict matcher compares). Requires:

    1. both spans non-degenerate and PARALLEL (unit directions, either sense);
    2. the stored ``end_a`` lies ON the candidate's supporting line (perpendicular
       distance within :data:`ANCHOR_POINT_TOL_MM`) — together with (1) this is
       "the same infinite line";
    3. the two spans OVERLAP by a positive length along that line — so a collinear
       edge END-TO-END with the stored one (a corner round splitting an edge in two)
       is NOT silently accepted as the same edge, while any growth or shrink of the
       stored edge is.
    """
    c_a, c_b = _t(candidate.end_a), _t(candidate.end_b)
    t_a, t_b = _t(target.end_a), _t(target.end_b)
    u_c = _unit(_sub(c_b, c_a))
    u_t = _unit(_sub(t_b, t_a))
    if u_c is None or u_t is None:
        return False
    if _length(_cross(u_c, u_t)) > ANCHOR_DIRECTION_SIN_TOL:
        return False
    offset = _sub(t_a, c_a)
    along = _dot(offset, u_c)
    perpendicular = _sub(offset, _scale(u_c, along))
    if _length(perpendicular) > ANCHOR_POINT_TOL_MM:
        return False
    # Parameters of both spans along the candidate's direction, from its own end_a.
    c0, c1 = 0.0, _dot(_sub(c_b, c_a), u_c)
    t0, t1 = along, _dot(_sub(t_b, c_a), u_c)
    lo = max(min(c0, c1), min(t0, t1))
    hi = min(max(c0, c1), max(t0, t1))
    return hi - lo > ANCHOR_POINT_TOL_MM


def circle_centre(sig: EdgeSignature) -> _V | None:
    """The centre of a circular edge, derived from its stored signature alone.

    A FULL circle stores its seam twice (``end_a == end_b``) with ``midpoint`` at the
    diametrically opposite point, so the centre is their midpoint. An ARC stores three
    distinct points on the circle, so the centre is their CIRCUMCENTRE (the standard
    vector form, valid in 3D: with ``u = midpoint - end_a`` and ``v = end_b - end_a``,
    the centre is ``end_a + ((|u|^2 v - |v|^2 u) x (u x v)) / (2 |u x v|^2)``).
    Returns None when the three points are degenerate/collinear — a zero
    cross-product, i.e. no circle to centre — never a divide-by-zero."""
    a, b, m = _t(sig.end_a), _t(sig.end_b), _t(sig.midpoint)
    if _length(_sub(a, b)) <= ANCHOR_POINT_TOL_MM:
        return ((a[0] + m[0]) / 2, (a[1] + m[1]) / 2, (a[2] + m[2]) / 2)
    u = _sub(m, a)
    v = _sub(b, a)
    normal = _cross(u, v)
    denominator = 2.0 * _dot(normal, normal)
    if denominator <= 0.0:
        return None
    weighted = _sub(_scale(v, _dot(u, u)), _scale(u, _dot(v, v)))
    offset = _scale(_cross(weighted, normal), 1.0 / denominator)
    return (a[0] + offset[0], a[1] + offset[1], a[2] + offset[2])


def _concentric_same_station(candidate: EdgeSignature, target: EdgeSignature) -> bool:
    """Durable match for a CIRCULAR edge: same centre, same angular station.

    Invariant under a RADIUS change (the resized hole, whose rim edge changes
    endpoints, midpoint and length at once): scaling a circle about its centre moves
    every point radially, so the centre and the unit directions from the centre to the
    stored ``end_a``/``end_b``/``midpoint`` are all preserved — and those directions
    also pin the circle's PLANE and, for an arc, its sweep, so a coaxial circle in a
    different plane or a different arc of the same circle is not accepted. Closedness
    must match too (a full circle never re-anchors onto an arc)."""
    target_closed = _length(_sub(_t(target.end_a), _t(target.end_b)))
    candidate_closed = _length(_sub(_t(candidate.end_a), _t(candidate.end_b)))
    if (target_closed <= ANCHOR_POINT_TOL_MM) != (
        candidate_closed <= ANCHOR_POINT_TOL_MM
    ):
        return False
    t_centre = circle_centre(target)
    c_centre = circle_centre(candidate)
    if t_centre is None or c_centre is None:
        return False
    if math.dist(t_centre, c_centre) > ANCHOR_POINT_TOL_MM:
        return False
    for t_point, c_point in (
        (target.end_a, candidate.end_a),
        (target.end_b, candidate.end_b),
        (target.midpoint, candidate.midpoint),
    ):
        t_dir = _unit(_sub(_t(t_point), t_centre))
        c_dir = _unit(_sub(_t(c_point), c_centre))
        if t_dir is None or c_dir is None:
            return False
        if not _parallel_same_sense(t_dir, c_dir):
            return False
    return True


def translated_circle(
    candidate: EdgeSignature, candidate_edge: Edge, target: EdgeSignature
) -> bool:
    """Tier-3 match for a CIRCULAR edge: the same circle, MOVED along its own axis.

    Invariant under a translation of the face the circle sits on — which is what a
    thickness / depth edit does to a bore's rim (QA-3). The centre moves, so tier 2's
    coincident-centre test cannot see it; the radius, the plane's orientation and the
    angular station do not move, so they carry the identity:

    1. same closedness (a full circle never re-anchors onto an arc);
    2. the same RADIUS (within the documented linear bound) — a coaxial bore of a
       different size, e.g. the counterbore above this hole, is NOT this circle;
    3. the stored centre lies ON the candidate's AXIS LINE, i.e. the displacement
       between the two centres is parallel to the candidate's axis. This is the test
       that keeps "moved with its face" apart from "moved across its face": a hole
       relocated in x/y leaves the axis line and stays an honest refusal. The axis
       comes from the candidate's exact B-rep (:func:`geometry.kernel.edges.
       circle_axis`) because a stage-1 signature cannot supply it — a full circle
       stores a seam and its antipode, a diameter, which pins the centre and radius
       but NOT the plane;
    4. the same ANGULAR STATION (the unit directions from centre to
       ``end_a``/``end_b``/``midpoint`` preserved), which for an arc also pins its
       sweep.

    Not sufficient ON ITS OWN, and deliberately not used on its own: the two rims of
    a through hole satisfy every clause above (congruent circles on one axis), so the
    caller restricts tier-3 candidates to the edges the dimension's own VIEW DRAWS —
    see :func:`resolve_anchor_edge`."""
    target_closed = _length(_sub(_t(target.end_a), _t(target.end_b)))
    candidate_closed = _length(_sub(_t(candidate.end_a), _t(candidate.end_b)))
    if (target_closed <= ANCHOR_POINT_TOL_MM) != (
        candidate_closed <= ANCHOR_POINT_TOL_MM
    ):
        return False
    t_centre = circle_centre(target)
    c_centre = circle_centre(candidate)
    if t_centre is None or c_centre is None:
        return False
    t_radius = _length(_sub(_t(target.end_a), t_centre))
    c_radius = _length(_sub(_t(candidate.end_a), c_centre))
    if abs(t_radius - c_radius) > ANCHOR_POINT_TOL_MM:
        return False
    axis = _unit(circle_axis(candidate_edge))
    if axis is None:
        return False
    offset = _sub(t_centre, c_centre)
    along = _dot(offset, axis)
    perpendicular = _sub(offset, _scale(axis, along))
    if _length(perpendicular) > ANCHOR_POINT_TOL_MM:
        return False
    for t_point, c_point in (
        (target.end_a, candidate.end_a),
        (target.end_b, candidate.end_b),
        (target.midpoint, candidate.midpoint),
    ):
        t_dir = _unit(_sub(_t(t_point), t_centre))
        c_dir = _unit(_sub(_t(c_point), c_centre))
        if t_dir is None or c_dir is None:
            return False
        if not _parallel_same_sense(t_dir, c_dir):
            return False
    return True


def durable_match(candidate: EdgeSignature, target: EdgeSignature) -> bool:
    """The tier-2 predicate for *target*'s curve kind (see the module docstring)."""
    if candidate.curve != target.curve:
        return False
    if target.curve == "line":
        return _collinear_overlapping(candidate, target)
    if target.curve == "circle":
        return _concentric_same_station(candidate, target)
    return False


def _verdict(
    index: int, target: EdgeSignature, naming: BodyNaming, *, in_place: bool = False
) -> Match | None:
    """Whether the edge at *index* is the one *target* names, as
    :func:`~geometry.drawings.face_identity.match_edge` decides. An edge the body
    cannot name passes, unless the target's own name tells copies or holes apart:
    then only a name can confirm it."""
    pair = naming.face_pairs[index] if 0 <= index < len(naming.face_pairs) else None
    if pair is None or None in (naming.identities.names[i] for i in pair):
        return None if _told_apart(target) else "same"
    return match_edge(
        naming.identities, pair, target, in_place=in_place, edge=naming.edge_at(index)
    )


def _told_apart(target: EdgeSignature) -> bool:
    """Whether *target* names one of several alike: a hole of a list, or a copy."""
    names = reference_pair(target)
    return names is not None and (
        target.topo_name is None or any(is_numbered(n) for n in names)
    )


def _name_guard(
    records: list[EdgeRecord],
    target: EdgeSignature,
    naming: BodyNaming | None,
    *,
    in_place: bool = False,
) -> list[EdgeRecord]:
    """The NAME GUARD on geometric matches.

    A geometric re-anchor of a NAMED reference onto an edge the body names
    DIFFERENTLY is another edge standing where the referenced one was, not the
    referenced edge moved — Fusion fails such a reference rather than move it.
    The comparison (:func:`_verdict`) reads the two face names, and a hole's number
    in its list by the evidence stored beside it. A split piece's qualifier hashes its
    neighbours, so widening a slot changes it while the edge is the same: such a
    ``drift`` candidate is kept unless ANOTHER edge of the body holds the stored name
    exactly (that one is the picked edge). An unnamed reference, or an edge the body
    cannot name, passes. *in_place* says the records are exact geometric matches."""
    if reference_pair(target) is None or naming is None or not records:
        return records
    verdicts = [_verdict(r.index, target, naming, in_place=in_place) for r in records]
    same = [r for r, v in zip(records, verdicts, strict=True) if v == "same"]
    drift = [r for r, v in zip(records, verdicts, strict=True) if v == "drift"]
    if same or not drift:
        return same
    # A holder must actually HOLD the name: an edge the body cannot name is not
    # evidence that the picked edge is elsewhere.
    held = any(
        match_edge(naming.identities, pair, target, edge=naming.edge_at(i)) == "same"
        for i, pair in enumerate(naming.face_pairs)
    )
    return [] if held else drift


def _identity_resolve(
    body: BodyShape, target: EdgeSignature, naming: BodyNaming | None
) -> ResolvedAnchor | None:
    """The one edge between the faces *target* names, wherever it is now. ``None``
    when no one edge answers."""
    if naming is None or reference_pair(target) is None:
        return None
    found: dict[Match, list[int]] = {"same": [], "drift": []}
    for index, pair in enumerate(naming.face_pairs):
        verdict = match_edge(
            naming.identities, pair, target, edge=naming.edge_at(index)
        )
        if verdict is not None and naming.signatures[index].curve == target.curve:
            found[verdict].append(index)
    hits = found["same"] or (found["drift"] if _told_apart(target) else [])
    if len(hits) != 1:
        return None
    return ResolvedAnchor(
        edge=body.edges()[hits[0]],
        signature=naming.signatures[hits[0]],
        tier="durable",
    )


def _current_signature(record: EdgeRecord, naming: BodyNaming | None) -> EdgeSignature:
    """The CURRENT signature a resolved anchor reports: the pick-side one (with
    adjacency + name) when the body's naming is known, else the bare stage-1 one."""
    if naming is not None:
        annotated = naming.signature_at(record.index)
        if annotated is not None:
            return annotated
    return record.signature


def _durable_resolve(
    body: BodyShape, target: EdgeSignature, naming: BodyNaming | None = None
) -> ResolvedAnchor:
    """Tier 2: re-anchor *target* on its curve-kind invariant, or fail honestly."""
    if target.curve not in ("line", "circle"):
        raise SubshapeUnresolvedError(
            "The edge this dimension was placed on is no longer on the part, and a "
            "spline or ellipse cannot be followed through the edit. Pick the edge "
            "again."
        )
    matches = _name_guard(
        [
            record
            for record in enumerate_edges(body)
            if durable_match(record.signature, target)
        ],
        target,
        naming,
    )
    if not matches:
        raise SubshapeUnresolvedError(
            "The edge this dimension was placed on is no longer on the part: an "
            "earlier edit moved or removed it. Pick the edge again."
        )
    if len(matches) > 1:
        raise SubshapeAmbiguousError(
            f"The edge this dimension was placed on now matches {len(matches)} "
            "edges, so Loft cannot tell which one you mean. Pick the edge again."
        )
    record = matches[0]
    return ResolvedAnchor(
        edge=record.edge, signature=_current_signature(record, naming), tier="durable"
    )


def _translated_resolve(
    body: BodyShape,
    target: EdgeSignature,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None = None,
) -> ResolvedAnchor:
    """Tier 3: re-anchor a circle that MOVED ALONG ITS OWN AXIS, among the edges the
    dimension's view actually DRAWS.

    Why the extra evidence, when tiers 1 and 2 need none: freeing the offset along
    the axis makes the two rims of a through hole indistinguishable — congruent
    circles, same axis, same station, differing only in the freed quantity — so the
    invariant ALONE can only report an ambiguity, and the dimension stays lost. The
    candidate set is therefore narrowed to the model edges this view PROJECTS, which
    is exactly the set the user could have picked from: the projector emits one edge
    per drawn curve, so the rim the viewer sees is a candidate and the one hidden
    behind it is not. That is evidence about the authored intent, not a tie-break
    heuristic — and it is the drawing layer's to use, which is why tier 3 lives here
    and not in the kernel resolver.

    Still refuses rather than guesses: zero candidates is ``subshape_unresolved`` (the
    caller's message), two or more (two congruent rims genuinely both drawn in one
    view) is ``subshape_ambiguous``."""
    matches = _name_guard(
        [
            record
            for record in enumerate_edges(body)
            if record.signature.curve == "circle"
            and any(edge_signatures_match(record.signature, sig) for sig in drawn)
            and translated_circle(record.signature, record.edge, target)
        ],
        target,
        naming,
    )
    if len(matches) > 1:
        raise SubshapeAmbiguousError(
            f"The circle this dimension was placed on now matches {len(matches)} "
            "circles in this view, so Loft cannot tell which one you mean. Pick "
            "the edge again."
        )
    if not matches:
        raise SubshapeUnresolvedError(
            "The circle this dimension was placed on is no longer on the part. "
            "Pick the edge again."
        )
    record = matches[0]
    return ResolvedAnchor(
        edge=record.edge, signature=_current_signature(record, naming), tier="durable"
    )


def index_of(body: BodyShape, edge: Edge) -> int:
    """*edge*'s position in ``body.edges()`` (OCCT shape identity), or -1."""
    for index, candidate in enumerate(body.edges()):
        if candidate.is_same(edge):  # pyright: ignore[reportUnknownMemberType]
            return index
    return -1


def _annotated(body: BodyShape, edge: Edge, naming: BodyNaming | None) -> EdgeSignature:
    """The CURRENT signature of a kernel-resolved *edge* (see _current_signature)."""
    if naming is not None:
        annotated = naming.signature_at(index_of(body, edge))
        if annotated is not None:
            return annotated
    return edge_signature_dto(edge)


def _persistent_resolve(
    body: BodyShape, target: EdgeSignature, naming: BodyNaming
) -> ResolvedAnchor:
    """Tier 4: the part's PERSISTENT naming — the kernel's durable edge resolver.

    QA-DRAWING-DIMS-DURABLE: a bracket's 40 mm height edge sits at x = W; changing W
    100 -> 80 TRANSLATES it off its own supporting line, so tiers 1-3 (all pinned to
    an absolute position) find nothing and the dimension went "lost" although its
    edge had only moved. The assembly joints hit the same wall and were fixed by
    :func:`geometry.kernel.edges.resolve_edge_durable` with the part's face names;
    a drawing dimension now resolves through the very same resolver — its adjacency
    tier (the two planar faces the edge bounds, re-resolved through the face
    matcher) and its named tier (the edge's history-based name) — so a reference
    follows its edge exactly as a fillet or a joint does, and is lost only when
    that edge is truly gone. Exactly-one-or-honest-error, as everywhere."""
    resolved = resolve_edge_durable(body, target, face_names=naming.face_names)
    index = index_of(body, resolved.edge)
    if (
        reference_pair(target) is not None
        and (index < 0 or _verdict(index, target, naming)) is None
    ):
        raise SubshapeUnresolvedError(
            "The hole or copy this dimension was placed on is no longer on the part, "
            "or its feature changed so much that Loft cannot tell which one it is "
            "now. Pick the edge again."
        )
    return ResolvedAnchor(
        edge=resolved.edge,
        signature=_annotated(body, resolved.edge, naming),
        tier="durable",
    )


def _section_resolve(
    target: EdgeSignature, section: SectionEdges, need: Need
) -> ResolvedAnchor:
    """Resolve an edge the plane made (:mod:`geometry.drawings.section_refs`)."""
    cut = section.resolve(target, need)
    same = edge_signatures_match(cut.signature, target)
    return ResolvedAnchor(
        edge=cut.edge,
        signature=cut.signature,
        tier="exact" if same else "durable",
        cut=cut,
    )


def resolve_anchor_edge(
    body: BodyShape,
    target: EdgeSignature,
    drawn: Sequence[EdgeSignature] = (),
    naming: BodyNaming | None = None,
    need: Need = "edge",
) -> ResolvedAnchor:
    """Resolve a dimension's stored edge signature to the edge it measures.

    An edge of a SECTION view that the cutting plane made is not an edge of the part:
    it resolves among the section's own edges, by name (``naming.section``,
    :mod:`geometry.drawings.section_refs`). *need* is what the dimension takes from
    it. Every other reference resolves on *body* (:func:`_body_resolve`); one stored
    from a section before those edges had names is then looked for, by exact
    geometry only, among the section's edges. A reference this does not find exactly
    as stored is read by the part's earlier
    names too (:mod:`geometry.kernel.names_then`)."""
    was = None if naming is None else naming.earlier
    if (
        naming is None
        or was is None
        or not naming.identities.could_have_written(target)
    ):
        return _resolve_by(body, target, drawn, naming, need)

    def read(by: BodyNaming) -> tuple[list[ResolvedAnchor], DimensionAnchorTier]:
        try:
            found = _resolve_by(body, target, drawn, by, need)
        except (SubshapeUnresolvedError, SubshapeAmbiguousError) as exc:
            raised.append(exc)
            return [], "durable"
        return [found], found.tier if found.proved else "durable"

    raised: list[SubshapeUnresolvedError | SubshapeAmbiguousError] = []
    found = either_of(read(naming), lambda: read(was))
    if not found[0]:
        raise raised[0]
    answer = found[0][0]
    if answer.cut is None or naming.section is None:
        return answer
    cut = next(c for c in naming.section.cuts if c.index == answer.cut.index)
    return replace(answer, cut=cut, signature=cut.signature)


def _resolve_by(
    body: BodyShape,
    target: EdgeSignature,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
    need: Need,
) -> ResolvedAnchor:
    """:func:`resolve_anchor_edge`, by one set of names."""
    section = None if naming is None else naming.section
    if is_section_cut_edge(target):
        if section is None:
            raise SubshapeUnresolvedError(
                "This dimension measures an edge of a section view, and that section "
                "could not be drawn. Fix the section, or delete the dimension."
            )
        return _section_resolve(target, section, need)
    try:
        found = _body_resolve(body, target, drawn, naming)
        if found.tier == "exact":
            return found
        pair = None if naming is None else naming.face_pairs[index_of(body, found.edge)]
        # Without a name, a circle is known by its axis and size: that is all the
        # tiers above let it be found by.
        proved = (
            naming is not None
            and match_edge(naming.identities, pair, target, edge=found.edge) is not None
        ) or (reference_pair(target) is None and target.curve == "circle")
        return replace(found, proved=proved)
    except SubshapeUnresolvedError:
        if section is None or target.topo_name is not None:
            raise
        return _section_resolve(target, section, need)


def _body_resolve(
    body: BodyShape,
    target: EdgeSignature,
    drawn: Sequence[EdgeSignature],
    naming: BodyNaming | None,
) -> ResolvedAnchor:
    """Resolve a stored signature of one of the part's edges on *body* — four tiers.

    Tier 1 is :func:`geometry.kernel.edges.resolve_edge` verbatim (exact signature
    match). Only a tier-1 *unresolved* falls through to the durable re-match; a tier-1
    AMBIGUITY is already honest and propagates unchanged (the invariant tier cannot
    disambiguate congruent twins). Tier 3 (:func:`_translated_resolve`) runs only when
    tier 2 also finds nothing AND the caller supplied *drawn* — the model-edge
    signatures this dimension's VIEW projects, which is the candidate set that makes
    freeing the offset along a circle's axis safe. Callers that supply no *drawn* set
    (a unit test, an older caller) behave exactly as before. Tier 4
    (:func:`_persistent_resolve`) runs only when every tier above found NOTHING and
    the caller supplied the body's *naming*: the kernel's durable resolver with the
    part's face names, which follows an edge CARRIED elsewhere by a resize. With a
    *naming*, a NAMED reference also refuses a tier-2/3 re-anchor onto an edge the
    body names differently (:func:`_name_guard`), and once tier 1 finds nothing the one
    edge that answers to the stored identity is taken before any tier that looks at
    where things are (:func:`_identity_resolve`,
    :mod:`geometry.drawings.face_identity`).

    Returns the edge, its CURRENT signature, and which tier matched. Both re-anchoring
    tiers report ``durable``: the wire distinction that matters to a client is exact
    vs re-anchored, and inventing a third value would break every consumer of
    :class:`~loft_wire.drawings.DimensionAnchorTier` for no gain in what it can
    DO about it.

    Raises:
        SubshapeUnresolvedError: no tier found the edge.
        SubshapeAmbiguousError: some tier found more than one candidate.
    """
    edge: Edge | None = None
    with contextlib.suppress(SubshapeUnresolvedError):
        edge = resolve_edge(body, target)
    if edge is not None and (
        naming is None or _may_be_named(body, edge, target, naming)
    ):
        return ResolvedAnchor(
            edge=edge, signature=_annotated(body, edge, naming), tier="exact"
        )
    held = _identity_resolve(body, target, naming)
    if held is not None:
        return held
    if edge is not None:
        # The part names the edge standing there differently: another feature's edge
        # took the place of the one that was picked (a pattern that lost a copy, a
        # hole swapped for another). Follow the name, or say the reference is lost.
        assert naming is not None
        return _persistent_resolve(body, target, naming)
    try:
        return _durable_resolve(body, target, naming)
    except SubshapeUnresolvedError:
        try:
            if not drawn or target.curve != "circle":
                raise
            return _translated_resolve(body, target, drawn, naming)
        except SubshapeUnresolvedError:
            if naming is None:
                raise
            return _persistent_resolve(body, target, naming)


def _may_be_named(
    body: BodyShape, edge: Edge, target: EdgeSignature, naming: BodyNaming
) -> bool:
    """Whether the NAME GUARD lets *edge*, an exact geometric match, be *target*."""
    index = index_of(body, edge)
    if reference_pair(target) is None or index < 0:
        return True
    record = EdgeRecord(index=index, signature=target, edge=edge, name=None)
    return bool(_name_guard([record], target, naming, in_place=True))
