"""Stage-1 subshape signatures: the planar-face and edge fingerprints.

Split out of :mod:`loft_wire.features` (which re-exports them) so that module
stays under the file-size ratchet; the topological-naming commentary that
introduces them is still there, beside the selectors that carry them. The edge
REFERENCE (:class:`EdgeSubshapeRef`) lives here too, because a sketch's
projected entity carries one and :mod:`loft_wire.features` imports
:mod:`loft_wire.sketch` (SKETCH-PROJECT-EDGES). Pure pydantic, no kernel types
(CLAUDE.md service boundaries).
"""

import math
import uuid
from collections.abc import Iterator
from typing import Any, Literal, Self

from pydantic import BaseModel, Field, ValidationInfo, model_validator

from loft_wire.geometry import Vec3
from loft_wire.twist import is_none

#: Upper bound on a stored ``topo_name``. Names are built by
#: ``geometry.kernel.naming``, which digests any face name over 256 characters,
#: so an edge name (two face names) stays well inside this.
TOPO_NAME_MAX_LENGTH = 1024

_TOPO_NAME_DESCRIPTION = (
    "History-based name of the picked subshape (DESIGN-INTENT-REFS): which "
    "feature made it and from what, never where it is, so it survives a "
    "dimension edit that moves it. The resolver tries it after the exact "
    "signature and before the geometric tiers, and only when exactly one "
    "current subshape holds it. Absent on selectors authored before 2026-10-01 "
    "and on subshapes the kernel could not name; resolution is then unchanged."
)


class PlanarFaceSignature(BaseModel):
    """§2b stage-1 geometric fingerprint of a PLANAR face — typed, kernel-free.

    Full-precision invariants (§7.2 forbids quantizing the stored identity): the
    outward unit ``normal``, the area ``centroid`` (world mm), and the
    ``area_mm2``. A planar face is uniquely fixed among a body's faces by
    (normal, centroid, area) in the common case; congruent twins of a symmetric
    part tie and resolve to an honest ``subshape_ambiguous`` (§5), never a guess.
    Matching is nearest-within-tolerance at the documented subshape tolerance
    (geometry.kernel.faces / docs/GEOMETRY-QA.md), never an ad-hoc epsilon.

    OUTER-BOUNDARY INVARIANTS (§12b, GEOM-3 — the three ``outer_*`` fields).
    ``centroid`` and ``area_mm2`` are functions of what has been CUT INTO the
    face, not of the face's identity, so on a face carrying more than one feature
    they go stale the moment any earlier feature on it changes (§12a). Tier 4 of
    the resolver worked around that by INFERRING a bound on the missing quantity
    from the three numbers above, and the bound degrades linearly with how
    perforated the face is — on an ordinary vented plate it admitted a deleted
    boss top covering a quarter of the plate, i.e. silent wrong geometry. These
    three fields carry the missing quantity outright: the area, the area centroid
    and the perimeter of the region the face's OUTER WIRE encloses, all of them
    pure functions of that wire and therefore untouched by any interior edit
    (drilling, enlarging, moving or adding a hole).

    They are OPTIONAL because every selector persisted before they existed must
    keep resolving: the resolver DUAL-READS (``geometry.kernel.faces``), taking
    the exact outer-wire comparison when they are present and the §12a inferred
    band when they are not. The pick side emits them for every planar face from
    2026-08-16 on, so the legacy population is closed. Emit all three or none —
    a signature carrying some but not all is refused rather than downgraded.
    """

    subshape_type: Literal["face"] = "face"
    surface: Literal["plane"] = "plane"
    normal: Vec3 = Field(
        description="Outward unit normal of the planar face (full precision)"
    )
    centroid: Vec3 = Field(
        description="Area centroid of the face, world mm (full precision)"
    )
    area_mm2: float = Field(gt=0, description="Face area (mm^2), full precision")
    outer_area_mm2: float | None = Field(
        default=None,
        gt=0,
        description=(
            "Area (mm^2) of the region the face's OUTER wire encloses — the face "
            "with its holes plugged. Invariant under any interior boundary edit "
            "(topological-naming §12b). Absent on selectors authored before "
            "2026-08-16, which fall back to the §12a inferred band."
        ),
    )
    outer_centroid: Vec3 | None = Field(
        default=None,
        description=(
            "Area centroid of the outer-wire region, world mm (full precision). "
            "Absent on selectors authored before 2026-08-16."
        ),
    )
    outer_perimeter_mm: float | None = Field(
        default=None,
        gt=0,
        description=(
            "Length (mm) of the face's OUTER wire. Separates two outer regions "
            "that share an area and a centroid but not a shape. Absent on "
            "selectors authored before 2026-08-16."
        ),
    )
    topo_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=TOPO_NAME_MAX_LENGTH,
        description=_TOPO_NAME_DESCRIPTION,
    )


class EdgeHolder(BaseModel):
    """Which face beside a drawing's edge is meant, where its name does not say.

    A history name says how a face was made. A hole's place in its feature's list of
    points is a NUMBER in it, and removing or reordering a point renumbers the others,
    so this carries the points' ids beside the name; and what an unnamed copy of a cut
    is a copy of (docs/RESEARCH.md section 33). Only drawings read it: fillets and
    mates resolve by the name."""

    face: Literal[0, 1] = Field(
        description="Which of the edge's two faces this describes: its place in "
        "`topo_name`, or in this list when the edge has none"
    )
    topo_name: str | None = Field(
        default=None,
        exclude_if=is_none,
        max_length=TOPO_NAME_MAX_LENGTH,
        description="What the face is a copy of, when the edge has no `topo_name`",
    )
    radius_mm: float | None = Field(
        default=None,
        exclude_if=is_none,
        description="A cylinder's radius; null for any other face",
    )
    points: list[str] | None = Field(
        default=None,
        exclude_if=is_none,
        description="The ids of the Hole points the face's name numbers, in order "
        "(`p<n>` for the n-th point of a feature saved without ids)",
    )
    numbering: str | None = Field(
        default=None,
        exclude_if=is_none,
        max_length=64,
        description="For points saved without ids: digest of how their list was laid "
        "out, the same while it only moves as a whole. Null when ids say it all",
    )
    hidden: str | None = Field(
        default=None,
        exclude_if=is_none,
        max_length=64,
        description="For a name that holds a digest of other names: digest of every "
        "Hole feature's list of points",
    )


class EdgeSignature(BaseModel):
    """§2b stage-1 geometric fingerprint of an EDGE — typed, kernel-free.

    Full-precision invariants (§7.2 forbids quantizing the stored identity),
    chosen to distinguish the edges of a manifold solid: the ``curve`` family
    (line/circle/other — a straight edge and an arc of equal length never
    collide), the two canonically-ordered endpoints ``end_a``/``end_b`` (sorted
    lexicographically so the signature is INDEPENDENT of the topological edge
    orientation OCCT happens to assign), the ``midpoint`` (curve param 0.5 — it
    separates two collinear edges that share an endpoint, and pins a full-circle
    seam edge whose endpoints coincide), and the ``length_mm``. Two DISTINCT
    edges of an authored part differ in at least one field (endpoints/midpoint
    by whole mm, or length, or curve kind) — including the mirror-congruent
    edges of a symmetric part, which have DISTINCT absolute positions and so do
    NOT tie. Only edges that truly coincide in space (a boolean seam, a
    non-manifold duplicate) resolve to an honest ``subshape_ambiguous`` (§5),
    never a guess. Matching is nearest-within-tolerance at the documented
    subshape tolerance (geometry.kernel.edges / docs/GEOMETRY-QA.md), never an
    ad-hoc epsilon.

    ADJACENCY (§14 — the ``adjacent_faces`` field). Every field above is an
    ABSOLUTE WORLD COORDINATE, so a dimension edit that RESIZES the part — the
    single most ordinary thing anyone does to a model — translates the edge off
    every one of them, and §13's durable tier cannot help because it re-matches a
    straight edge on its own SUPPORTING LINE, which a translation leaves behind.
    §13 recorded the reason that looked unfixable: *"a face's area and in-plane
    centroid carry an identity that an edge's direction and length do not."* True
    of an edge's OWN geometry, and the escape is that an edge of a manifold solid
    is the intersection of exactly TWO FACES — and a face's identity survives,
    through four tiers, precisely because it has an area and an in-plane centroid.
    So the identity an edge lacks in itself, it borrows from its neighbours: this
    field stores the two adjacent planar faces' full
    :class:`PlanarFaceSignature`\\ s, canonically ordered, and the resolver's tier
    3 re-resolves THEM through the face matcher and takes the edge they share.

    OPTIONAL, for the same dual-read reason as the ``outer_*`` face fields: every
    edge selector persisted before this field existed must keep resolving, and it
    does — tiers 1 and 2 are untouched, and tier 3 simply does not fire for a
    signature that carries no adjacency. Emitted by the pick side (the selection
    overlay) from 2026-09-18 on, and ONLY when the edge has exactly two DISTINCT
    PLANAR neighbours: a cylinder's seam (one face twice), a non-manifold edge, or
    any edge bounded by a curved face carries no adjacency and is honestly left
    without it rather than given a partial one.
    """

    subshape_type: Literal["edge"] = "edge"
    curve: Literal["line", "circle", "other"] = Field(
        description="Curve family — line | circle | other (spline/ellipse/…)"
    )
    end_a: Vec3 = Field(
        description="One endpoint, world mm; the lexicographically SMALLER of the "
        "two so the pair is orientation-independent (full precision)"
    )
    end_b: Vec3 = Field(
        description="The other endpoint, world mm; the lexicographically LARGER. "
        "Equals end_a for a closed edge (a full circle's coincident seam)."
    )
    midpoint: Vec3 = Field(
        description="Curve midpoint (param 0.5), world mm (full precision)"
    )
    length_mm: float = Field(gt=0, description="Edge arc length (mm), full precision")
    adjacent_faces: list[PlanarFaceSignature] | None = Field(
        default=None,
        min_length=2,
        max_length=2,
        description=(
            "The two PLANAR faces this edge bounds, canonically ordered by "
            "(normal, centroid) — the identity the edge's own absolute "
            "coordinates lose when a dimension edit RESIZES the part "
            "(topological-naming §14). The resolver's tier 3 re-resolves both "
            "through the four-tier face matcher and takes the edge they share, "
            "requiring exactly one. Absent on selectors authored before "
            "2026-09-18, and on any edge without exactly two distinct planar "
            "neighbours; tier 3 then does not fire and the older tiers are "
            "unchanged."
        ),
    )
    topo_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=TOPO_NAME_MAX_LENGTH,
        description=_TOPO_NAME_DESCRIPTION,
    )
    end_a_topo_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=TOPO_NAME_MAX_LENGTH,
        description=(
            "The history-based name of the ONE face this edge ends on at "
            "end_a (the face at that vertex other than the edge's own two), "
            "or null. A partial edge flange measures its offset from end_a; "
            "an edit that turns the edge can move end_a to the other end, so "
            "on a re-found edge the offset is measured from whichever end "
            "still touches this face (DESIGN-INTENT-REFS). Absent on older "
            "selectors and on ends without one named face."
        ),
    )
    holders: list[EdgeHolder] | None = Field(
        default=None,
        max_length=2,
        exclude_if=is_none,
        description="Set on an edge picked in a drawing: what tells its faces apart "
        "from their siblings (empty when their names do). Null on edges picked "
        "elsewhere, and on dimensions made before distances were measured in the "
        "view plane.",
    )


# --- Stage-1 topological naming: EDGE signatures (topological-naming.md §2b/§10) ---
#
# The SECOND SubshapeRef consumer the topo-naming design anticipated (§10, "edge
# selection is BACKLOG #2"), mirroring the planar-face signature above. An
# EdgeSubshapeRef names ONE edge of a body-affecting feature's result by a
# geometric SIGNATURE (§2b), NOT an enumeration index (§1.3 rejects indices).
# Same stage-1 posture as the face signature, stated with the same honesty: a
# signature is BEST-EFFORT — it resolves the same edge across the common edits
# (parametric changes that do not move the edge; upstream inserts that do not
# touch it) and FAILS HONESTLY (``subshape_unresolved`` / ``subshape_ambiguous``)
# for most others, but a drastic model change CAN retarget to a
# coincidentally-congruent edge without erroring. It is NOT structurally
# non-retargeting; only stage-2 provenance (coordinate-blind) makes that
# structural. The exactly-one-or-error rule is load-bearing, but note WHAT it
# guards: the signature is ABSOLUTE-position-based, so mirror-congruent edges of
# a symmetric part have DISTINCT signatures and never tie — a picked edge
# resolves only to the edge at that position. The real ``subshape_ambiguous``
# source is two edges that truly COINCIDE in space (a boolean seam, a
# non-manifold duplicate, a near-collision within tolerance), where the resolver
# refuses to guess.


class EdgeSelectorV1(BaseModel):
    """Stage-1 edge selector payload: the geometric signature alone (§3, §4).

    The edge sibling of :class:`SelectorV1`. ``selector_version`` is the
    discriminator of the (currently single-member) edge selector union,
    decoupled from feature ``param_version`` (§4); stage 2 adds a signature +
    provenance member additively, with no change to persisted v1 rows.
    """

    selector_version: Literal[1] = 1
    signature: EdgeSignature


#: Version-discriminated edge selector union (§4). One member (stage 1) today,
#: so a plain alias; stage 2 promotes it to a discriminated union — the same
#: idiom as the face :data:`Selector`.
EdgeSubshapeSelector = EdgeSelectorV1


class EdgeSubshapeRef(BaseModel):
    """Stage-1 reference to ONE edge of a body-affecting feature's result.

    The edge sibling of :class:`SubshapeRef` (topological-naming.md §4/§10).
    ``feature_id`` is the stage-1 anchor — "the prior body-affecting feature
    whose body I signature-match against" (§4) — and materializes into
    ``feature_dependencies`` like a :class:`SubshapeRef`/:class:`FeatureRef` (via
    the widened :func:`iter_feature_refs` / :func:`feature_references`), so
    deleting that feature is a write-time 409-with-dependents and a reorder
    re-checks strict-backward. ``subshape_type`` is ``"edge"``. A pick UI echoes
    a picked edge's ``/overlay`` :class:`EdgeSignature` straight into ``selector``.
    """

    kind: Literal["subshape"]
    feature_id: uuid.UUID
    subshape_type: Literal["edge"]
    selector: EdgeSubshapeSelector


#: Two ends closer than this are one point (the kernel's linear tolerance, mm),
#: and a coordinate past the maximum (1000 km; NaN and infinity too) is garbage.
_MIN_EXTENT_MM = 1e-4
_MAX_COORDINATE_MM = 1e9
_MAX_COORDINATE_TEXT = "1,000 km"


class CylindricalFaceSignature(BaseModel):
    """§5 stage-1 geometric fingerprint of a CYLINDRICAL face — typed, kernel-free.

    The bend-provenance sibling of :class:`PlanarFaceSignature`
    (docs/design/sheet-metal.md §5): a sheet-metal **bend region** is a cylindrical
    face, and the planar signature cannot name one — an outward *normal* and an
    in-plane *centroid* are meaningless for a curved surface, so reusing it would
    be a type error, not a DRY win. This additive schema pins the bend's exact
    B-rep geometry to full precision (§7.2 forbids quantizing the stored identity):
    a point on the bend ``axis_origin`` + the unit ``axis_dir`` + the ``radius_mm``
    + the area ``centroid`` (all world mm). The geometry service EMITS it off a
    cylindrical face at edge-flange construction time
    (:func:`geometry.sheet_metal.resolve.cylindrical_face_signature`) and MATCHES
    it back to the bend face on a rebuilt body
    (:func:`geometry.sheet_metal.resolve.resolve_cylindrical_face`,
    nearest-within-tolerance, exactly one or an honest ``subshape_unresolved`` —
    the same best-effort stage-1 posture as the planar/edge signatures) so the
    unfold pass finds the bend by PROVENANCE, never blind geometric detection
    (§2.2 recognition-vs-provenance).

    ``surface`` is the ``"cylinder"`` discriminator mirroring
    :class:`PlanarFaceSignature`'s structurally-inert ``surface: "plane"`` — the
    seam §5 anticipates for a future ``SelectorV1.signature`` widening to a
    ``Field(discriminator="surface")`` union. v1 keeps the shared planar
    ``SubshapeRef``/``Selector`` machinery unchanged (no feature persists a
    cylindrical SubshapeRef yet — the signature is geometry-internal unfold
    provenance), so this schema is a pure additive sibling: it destabilises no
    persisted planar face reference (DRY — extract the union member on the second
    real consumer, not the first imagined one).
    """

    subshape_type: Literal["face"] = "face"
    surface: Literal["cylinder"] = "cylinder"
    axis_origin: Vec3 = Field(
        description="A point on the bend axis line, world mm (full precision)"
    )
    axis_dir: Vec3 = Field(
        description="Unit vector along the bend axis (full precision)"
    )
    radius_mm: float = Field(
        gt=0,
        description="Cylinder radius (mm) — the bend's inner radius, full precision",
    )
    centroid: Vec3 = Field(
        description="Area centroid of the cylindrical face, world mm (full precision)"
    )
    axis_start: Vec3 | None = Field(
        default=None,
        description="Where the face starts along its axis: the axis point level "
        "with its boundary's far end on one side, world mm. The end with the "
        "smaller (x, y, z), so it does not depend on the kernel's axis sense. "
        "Absent on signatures stored before assembly axes used them "
        "(ASM-CYL-FACE-ORIGIN).",
    )
    axis_end: Vec3 | None = Field(
        default=None,
        description="Where the face ends along its axis, as `axis_start`",
    )
    concave: bool | None = Field(
        default=None,
        description="True for a bore (the face points at its axis), false for a "
        "shaft. Absent on older signatures.",
    )
    topo_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=TOPO_NAME_MAX_LENGTH,
        description=_TOPO_NAME_DESCRIPTION,
    )

    def extent_problem(self) -> str | None:
        """Why this signature cannot give a joint or a mate its axis, or ``None``.

        An assembly axis needs to know where the face is along its axis and which
        side of it is material, to tell two coaxial faces apart. Everything the
        selection overlay reports passes; a pattern axis (the line alone) does
        not need it. Checked when a mate is CREATED and again by the resolver,
        never when one is read, so a bad stored row still loads and can be
        deleted."""
        start, end = self.axis_start, self.axis_end
        if start is None or end is None or self.concave is None:
            return (
                "a cylindrical face named by a joint or a mate needs axis_start, "
                "axis_end and concave"
            )
        numbers = [self.radius_mm]
        for v in (self.axis_origin, self.axis_dir, self.centroid, start, end):
            numbers += [v.x, v.y, v.z]
        if not all(math.isfinite(n) for n in numbers):
            return "a cylindrical face's axis, ends and radius must be finite"
        if not all(abs(n) <= _MAX_COORDINATE_MM for n in numbers):
            return (
                "a cylindrical face's axis, ends and radius must be within "
                f"{_MAX_COORDINATE_TEXT}"
            )
        length = math.dist((start.x, start.y, start.z), (end.x, end.y, end.z))
        if length <= _MIN_EXTENT_MM:
            return (
                "a cylindrical face named by a joint or a mate needs axis_start "
                "and axis_end apart: its extent is zero"
            )
        return None


def _numbers(value: Any, is_length: bool = True) -> Iterator[tuple[float, bool]]:
    """Every number of a signature (its own fields, vectors, adjacent faces), and
    whether it is a coordinate or a length; an area or a unit normal is not."""
    if isinstance(value, float):
        yield value, is_length
    elif isinstance(value, BaseModel):
        for name in type(value).model_fields:
            length = is_length and name != "normal" and not name.endswith("_mm2")
            yield from _numbers(getattr(value, name), length)
    elif isinstance(value, list | tuple):
        for item in value:  # pyright: ignore[reportUnknownVariableType]
            yield from _numbers(item, is_length)


def _flat_signatures(value: Any) -> Iterator[EdgeSignature | PlanarFaceSignature]:
    """Every edge and planar-face signature reachable in a model tree."""
    if isinstance(value, EdgeSignature | PlanarFaceSignature):
        yield value
    elif isinstance(value, BaseModel):
        for name in type(value).model_fields:
            yield from _flat_signatures(getattr(value, name))
    elif isinstance(value, list | tuple):
        for item in value:  # pyright: ignore[reportUnknownVariableType]
            yield from _flat_signatures(item)
    elif isinstance(value, dict):
        for item in value.values():  # pyright: ignore[reportUnknownVariableType]
            yield from _flat_signatures(item)


def edge_signatures_in(value: Any) -> list[EdgeSignature]:
    """Every edge a model tree *value* refers to, in field order."""
    return [s for s in _flat_signatures(value) if isinstance(s, EdgeSignature)]


def _identity(signature: EdgeSignature | PlanarFaceSignature) -> str:
    """The signature's numbers as text (NaN equals NaN; names are left out: a
    stored one may have gained a history name the client has not read)."""
    return repr((signature.subshape_type, list(_numbers(signature))))


def reference_problem(value: Any, stored: Any = None) -> str | None:
    """Why a picked edge or planar face in the model tree *value* cannot be
    written, or ``None``.

    A reference that *stored* (the value being replaced) already holds is not
    asked again: an edit of another field never fails over it."""
    bad: list[tuple[EdgeSignature | PlanarFaceSignature, str]] = []
    for signature in _flat_signatures(value):
        what = "edge" if isinstance(signature, EdgeSignature) else "face"
        numbers = list(_numbers(signature))
        if not all(math.isfinite(n) for n, _ in numbers):
            bad.append(
                (signature, f"a picked {what}'s position and size must be finite")
            )
        elif any(abs(n) > _MAX_COORDINATE_MM for n, is_length in numbers if is_length):
            bad.append(
                (
                    signature,
                    f"a picked {what}'s position and length must be within "
                    f"{_MAX_COORDINATE_TEXT}",
                )
            )
    if not bad:
        return None
    kept = {_identity(signature) for signature in _flat_signatures(stored)}
    return next((why for sig, why in bad if _identity(sig) not in kept), None)


#: Validation context for a value that was stored before (a ``.loft`` import):
#: :class:`WritesReferences` accepts its references as they are.
STORED_REFERENCES = {"stored_references": True}


class WritesReferences(BaseModel):
    """Base of the requests that CREATE something holding picked edges and faces.

    A reference with a NaN or infinite number can never match anything. It is
    refused here, when it is new, and not in the signature itself, so that a
    row stored any other way still loads and can be deleted (as
    :meth:`CylindricalFaceSignature.extent_problem`). An update is checked by
    documents against the row it replaces (:func:`reference_problem`)."""

    @model_validator(mode="after")
    def _references_are_finite(self, info: ValidationInfo) -> Self:
        if info.context == STORED_REFERENCES:
            return self
        if problem := reference_problem(self):
            raise ValueError(problem)
        return self
