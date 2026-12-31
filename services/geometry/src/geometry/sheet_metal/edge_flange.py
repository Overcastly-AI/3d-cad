"""Sheet-metal edge flange (bend) — build a flange folded off a base-flange edge.

The kernel half of the edge-flange feature (docs/design/sheet-metal.md §4.2): a
new flange added off a STRAIGHT edge of the sheet body, at a chosen inner
``bend_radius`` and ``bend_angle``, connected to the base by a cylindrical BEND
region. Geometrically it is a sweep of the sheet's thickness cross-section along
an arc (the bend) + a straight segment (the flange length) — §4.2's "reuse, don't
reinvent" finding. This module builds the exact developed cross-section (a
quarter/partial annulus + the flange rectangle) in the plane perpendicular to the
picked edge and sweeps it along the edge (``Solid.extrude`` along the straight
bend axis — the same primitive :mod:`geometry.kernel.sweep` /
:mod:`geometry.kernel.extrude` use), giving EXACT analytic cylindrical bend faces
the :class:`~loft_wire.features.CylindricalFaceSignature` matches to ulp
scale. Sweeping the (thickness x width) profile along a curved OCCT spine was
considered and rejected: build123d's relative-path sweep orientation is fragile
and unnecessary when the exact cross-section is known in closed form, and a clean
analytic cylinder is precisely what bend provenance needs (§2.2's flagged
MakeFace-robustness risk is sidestepped — the cross-section is a fixed simple
polygon+arcs, not a reconstructed outline).

Provenance (§5): on success the feature emits the bend's inner cylindrical
:class:`CylindricalFaceSignature` and the base reference face's
:class:`PlanarFaceSignature`, so the unfold pass finds the bend + its base by
provenance, never blind detection.

Determinism (RESEARCH §9): every value is a closed-form function of the resolved
edge geometry + the named parameters — no unordered iteration, no RNG.

The OCP wheel ships no type stubs, so the raw build123d calls are opaque to
pyright; the directives scope that relaxation to this file only, and the typed
DTOs at the boundary keep it honest.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportMissingTypeStubs=false
# pyright: reportUnknownParameterType=false, reportAttributeAccessIssue=false

import math
from collections.abc import Sequence
from dataclasses import dataclass

from build123d import CenterOf, Edge, Face, GeomType, Solid, Vector, Wire
from loft_wire.features import CylindricalFaceSignature, PlanarFaceSignature
from OCP.BRepPrimAPI import BRepPrimAPI_MakePrism
from OCP.TopoDS import TopoDS

from geometry.kernel.clean_history import boolean_recording
from geometry.kernel.edges import edge_signature_dto
from geometry.kernel.faces import face_signature_dto
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.healing import clean_shape
from geometry.kernel.naming import OpHistory
from geometry.kernel.occt_lists import items_of
from geometry.kernel.types import BodyShape
from geometry.sheet_metal.resolve import (
    SheetMetalUnfoldError,
    cylindrical_face_signature,
    find_cylindrical_face,
    shares_edge_with,
)

#: Span-extent tolerance class (documented, not ad-hoc — §9): relative linear
#: tolerance against the resolved edge length, the same ``1e-6 * max(L, 1)`` rule
#: :func:`_adjacent_faces` already applies to edge-length matching. Used to (a)
#: accept ``offset + width == edge_length`` up to FP, and (b) classify a span end
#: as INTERIOR (needing an auto bend-end relief, design §4.5.2) vs. a blank-corner
#: end at the edge's own endpoint (no relief).
_SPAN_TOL_REL = 1e-6
#: Post-notch base-face relocation tolerances (design §4.5.2): the notched base
#: flat is found on the FINAL body by (same-orientation normal, in-plane seam,
#: tangent-seam adjacency). Normal dot within 1e-9 (the resolve module's
#: ``_PERP_TOL`` class) and plane distance within 1e-7 mm (its
#: ``_TANGENT_DIST_TOL_MM`` class) — authored sheets are axis-aligned, residuals
#: are ulp-scale.
_BASE_NORMAL_TOL = 1e-9
_BASE_PLANE_TOL_MM = 1e-7
#: SHEET-FACE (gauge-pair) classification tolerances (documented, NOT ad-hoc --
#: §9), used by :func:`_is_sheet_face` to tell one of the sheet's two SKINS from a
#: cut (thickness/rim) face. Two residuals are compared:
#:
#: * anti-parallelism of the two skins' outward normals. Same class and same
#:   number as ``_BASE_NORMAL_TOL`` above and ``resolve._PERP_TOL``: authored
#:   sheets are axis-aligned, so the residual is ulp-scale.
#: * the partner skin's offset against the gauge. This is literally the comparison
#:   ``resolve._THICKNESS_REL_TOL`` already makes for a bend
#:   (``|(outer_radius - inner_radius) - thickness|``), so it takes the SAME rule
#:   and the SAME number: relative 1e-6 against ``max(thickness, 1)``.
#:
#: Measured before it was set (geometry-gates skill), over every evaluable body in
#: ``goldens-sheet-metal/`` (15 models, gauges 1.5 and 2.0 mm, plain plates through
#: four-flange pans, hems and relieved corners): worst gauge-pair residual
#: **1.554e-15 mm**; smallest offset to a NON-pair candidate (the discrimination
#: gap the ceiling must stay under) **2.25 mm**. At the smaller gauge the ceiling
#: is 1.5e-6 mm -- ~9 orders above the worst observed residual and ~6 orders below
#: the smallest gap, so the classification can neither drift into a false refusal
#: nor tie an unrelated face. Tighter than the standing kernel linear tolerance
#: (1e-7 m = 1e-4 mm) at every gauge we ship.
_GAUGE_ANTIPARALLEL_TOL = 1e-9
_GAUGE_OFFSET_REL_TOL = 1e-6


class EdgeFlangeError(SheetMetalUnfoldError):
    """The edge flange could not be built off the picked edge (per-feature error)."""


class EdgeFlangeEdgeError(EdgeFlangeError):
    """The picked edge is unsuitable for an edge flange — not a straight edge, not
    incident to any planar face, or a THICKNESS (cut) edge with no sheet face to
    fold from (:func:`_is_sheet_face`)."""


@dataclass(frozen=True)
class EdgeFlangeResult:
    """A built edge flange: the fused sheet body + the bend's provenance (§5)."""

    body: Solid
    cyl_signature: CylindricalFaceSignature
    base_face_signature: PlanarFaceSignature


def _adjacent_faces(body: BodyShape, edge: Edge) -> list[Face]:
    """Every planar face of *body* incident to *edge* (matched by signature)."""
    target = edge_signature_dto(edge)
    out: list[Face] = []
    for face in body.faces():
        if face.geom_type != GeomType.PLANE:
            continue
        for candidate in face.edges():
            sig = edge_signature_dto(candidate)
            if (
                sig.curve == target.curve
                and _close(sig.end_a, target.end_a)
                and _close(sig.end_b, target.end_b)
                and abs(sig.length_mm - target.length_mm)
                <= 1e-6 * max(target.length_mm, 1.0)
            ):
                out.append(face)
                break
    return out


def _close(a: object, b: object) -> bool:
    """Two boundary ``Vec3`` within the linear subshape tolerance (mm).

    ``a``/``b`` are ``Vec3`` DTOs from an :class:`EdgeSignature` (lowercase
    ``.x/.y/.z``), not build123d ``Vector``s."""
    return math.dist((a.x, a.y, a.z), (b.x, b.y, b.z)) <= 1e-6  # type: ignore[attr-defined]


def _is_sheet_face(body: BodyShape, face: Face, thickness_mm: float) -> bool:
    """Is *face* one of the sheet's two SKINS (rather than a cut/thickness face)?

    A sheet FACE is a flat of the gauge pair: a planar face that has a partner
    planar face directly BEHIND it -- anti-parallel outward normal, exactly
    ``thickness_mm`` into the material. A cut face (the sheet's 2 mm rim, or the
    end face of a flange) has no such partner: its opposite number is the far rim,
    the full width of the blank away.

    The offset is measured as the ray-plane intersection along *face*'s own outward
    normal ``n`` -- ``s = ((q - p) . m) / (n . m)`` for the partner's plane point
    ``q`` and normal ``m`` -- so a partner whose normal is anti-parallel only to
    ``_GAUGE_ANTIPARALLEL_TOL`` contributes no lateral-tilt error to ``s``, however
    long the face is. Substituting a centroid-to-centroid projection here would
    couple the answer to face length and is measurably wrong at the tolerances
    involved.

    **THE SIGN IS THE PREDICATE, not the distance.** ``s`` must be ``-thickness``:
    the partner sits one gauge BEHIND the face, with material between them. The
    walls of a gauge-WIDE slot are also anti-parallel and one gauge apart, but at
    ``s = +thickness`` -- the gap between them is air, and folding a flange out of
    a slot wall is the same physical nonsense as folding one out of the sheet's cut
    edge. A distance-only test would accept both.

    Deliberately an EXISTENCE test over the whole body: a skin may be split into
    several coplanar faces by a cut or a bend-end relief, so the partner need only
    be SOME planar face satisfying the pair condition, never a unique one.
    """
    p = face.center(CenterOf.MASS)
    n = face.normal_at(p).normalized()
    tol = _GAUGE_OFFSET_REL_TOL * max(thickness_mm, 1.0)
    for other in body.faces():
        if other.geom_type != GeomType.PLANE:
            continue
        q = other.center(CenterOf.MASS)
        m = other.normal_at(q).normalized()
        dot = float(n.dot(m))
        if dot > -(1.0 - _GAUGE_ANTIPARALLEL_TOL):
            continue
        offset = float((q - p).dot(m)) / dot
        if abs(offset + thickness_mm) <= tol:
            return True
    return False


def build_edge_flange(
    body: BodyShape,
    edge: Edge,
    flange_length_mm: float,
    bend_angle_deg: float,
    bend_radius_mm: float,
    thickness_mm: float,
    width_mm: float | None = None,
    offset_mm: float = 0.0,
    history: OpHistory | None = None,
    end_names: Sequence[tuple[tuple[float, float, float], str]] = (),
    offset_from: tuple[float, float, float] | None = None,
) -> EdgeFlangeResult:
    """Fold a flange off *edge* of the sheet *body* and fuse it across a bend.

    *edge* is a resolved STRAIGHT edge of *body* (the picked base-flange edge).
    The flange extends outward from the edge's larger adjacent flat (plate) face
    and folds by ``bend_angle_deg`` about a bend of inner radius ``bend_radius_mm``,
    developing a leg of ``flange_length_mm`` (to the bend tangent line). The gauge
    ``thickness_mm`` is the part's sheet thickness. Returns the fused single sheet
    body + the bend provenance signatures (§5).

    WIDTH EXTENTS (design §4.5): ``width_mm``/``offset_mm`` restrict the flange to
    the span ``[offset, offset + width]`` of the edge, measured from its CANONICAL
    start (the lexicographically smaller endpoint — the stored ``EdgeSignature``'s
    ``end_a``, so the offset's meaning never depends on kernel edge orientation),
    or from the end at *offset_from* when given (the end the feature layer
    anchored by name on a re-found edge).
    ``width_mm = None`` spans to the edge's end. Both absent (``None``/``0``) is
    the verbatim legacy full-width build — byte-identical geometry. Each span end
    INTERIOR to the edge gets an automatic rectangular bend-end relief notch cut
    into the base flat (size = 1 x gauge along the edge, 1 x gauge deep beyond the
    bend tangent line, through-thickness — §4.5.2); a blank-corner end gets none.

    SHEET-FACE GUARD (EDGEFLANGE-1 / audit S-4): *edge* must border one of the
    sheet's SKINS. A THICKNESS edge — the gauge-long cut edge at a corner of the
    plate — borders only rim faces, and folding a flange out of a cut edge is
    physically impossible (there is no material there to bend); it used to build a
    ``flange_length x gauge`` sliver tab and report success. It is now an
    ``EdgeFlangeEdgeError``, i.e. a typed ``edge_flange_bad_edge``. The guard sits
    HERE rather than in either caller so the hem (parity §2, same fold machinery)
    inherits it.

    NAMING (DESIGN-INTENT-REFS step 3). *history*, when given, receives every
    face the fold built, labelled by its ROLE (:func:`_fold_roles`): the face
    each cross-section edge swept (``bend_inner``, ``inner``, ``tip``,
    ``outer``, ``bend_outer``) and each cap by the face the picked edge ENDS
    on there (``cap:<that face's name>``, from *end_names*: the position of an
    end of *edge* and the name of the one face it ends on), plus each bend-end
    relief's walls likewise. A cap at an end with no such name is unnamed:
    never "the cap at the lexicographically smaller end", which swaps when an
    edit turns the edge past square to an axis (review 2026-10-01). The
    geometry is the same prism either way (``Solid.extrude`` is this
    ``BRepPrimAPI_MakePrism``); the history only reads it.

    Raises:
        EdgeFlangeEdgeError: *edge* is not a straight edge, is not incident to a
            planar face, or borders no sheet face (a thickness/cut edge).
        EdgeFlangeError: the width/offset span exceeds the resolved edge, the fold
            geometry is degenerate, or the fuse/relief produced other than one
            solid (e.g. a radius/length that self-intersects the sheet).
    """
    if edge.geom_type != GeomType.LINE:
        raise EdgeFlangeEdgeError(
            "An edge flange folds off a straight edge, and the picked edge is "
            "curved. Pick a straight edge."
        )

    p0 = edge @ 0.0
    p1 = edge @ 1.0
    edge_len = float(edge.length)
    v = (p1 - p0).normalized()  # bend axis direction (along the edge)

    # Resolve the span [span0, span1] in the edge's NATIVE parameterisation. The
    # legacy full-width call keeps the exact legacy values (span0 = 0.0, width =
    # edge.length) so absent width params produce bitwise-identical geometry.
    span_tol = _SPAN_TOL_REL * max(edge_len, 1.0)
    if width_mm is None and offset_mm == 0.0:
        span0, span1 = 0.0, edge_len
    else:
        span_width = width_mm if width_mm is not None else edge_len - offset_mm
        if span_width <= span_tol or offset_mm + span_width > edge_len + span_tol:
            raise EdgeFlangeError(
                f"The flange does not fit its edge: an offset of {offset_mm:g} mm "
                f"plus a width of {span_width:g} mm is more than the {edge_len:g} "
                "mm edge. Reduce the offset or the width."
            )
        # The span's start end: *offset_from* when the caller anchored it
        # (a re-found edge, DESIGN-INTENT-REFS), else the canonical start, the
        # lexicographically smaller endpoint (EdgeSignature's end_a). Convert to
        # native coordinates if the edge runs the other way.
        if offset_from is not None:
            from_p0 = math.dist(offset_from, (p0.X, p0.Y, p0.Z)) <= _END_TOL_MM
        else:
            from_p0 = (p0.X, p0.Y, p0.Z) <= (p1.X, p1.Y, p1.Z)
        if from_p0:
            span0, span1 = offset_mm, offset_mm + span_width
        else:
            span0, span1 = edge_len - (offset_mm + span_width), edge_len - offset_mm
        span0 = max(span0, 0.0)
        span1 = min(span1, edge_len)
    width = span1 - span0

    faces = _adjacent_faces(body, edge)
    if len(faces) < 1:
        raise EdgeFlangeEdgeError(
            "The picked edge is not on a flat face of the sheet. Pick an edge of "
            "the flat face you want to fold from."
        )
    # The flange must fold out of one of the sheet's SKINS, so only a gauge-pair
    # face can be the reference (EDGEFLANGE-1 / audit S-4). A thickness edge -- the
    # 2 mm cut edge at a corner of the plate -- is incident to two RIM faces and no
    # skin, and there is no material in a cut edge to bend a flange out of; every
    # incumbent refuses that pick. Refused with a typed error naming the rule rather
    # than filtered out of sight, so a user who tries it learns why.
    sheet_faces = [f for f in faces if _is_sheet_face(body, f, thickness_mm)]
    if not sheet_faces:
        raise EdgeFlangeEdgeError(
            f"The picked edge runs across the {thickness_mm:g} mm thickness of the "
            "sheet, where there is no material to fold. Pick an edge of the flat "
            "face you want to fold from."
        )
    # Reference face = the larger adjacent skin (the plate face the flange extends
    # from). Deterministic: max area, tie-broken by the face's signature centroid so
    # the pick never depends on face order. Filtering to skins FIRST leaves every
    # legitimate pick unchanged -- an ordinary boundary edge borders exactly one
    # skin and one rim, and the skin is the larger of the two -- so the shipped
    # goldens keep byte-identical geometry.
    reference = max(
        sheet_faces,
        key=lambda f: (float(f.area), _sig_key(f)),
    )
    n = reference.normal_at(reference.center(CenterOf.MASS)).normalized()
    ref_centroid = reference.center(CenterOf.MASS)

    # Extension direction d: in the reference plane, perpendicular to the edge,
    # pointing AWAY from the plate body. d = ±(v x n); pick the sign that leads
    # away from the reference face centroid.
    d = v.cross(n).normalized()
    edge_mid = (p0 + p1) * 0.5
    away = Vector(
        edge_mid.X - ref_centroid.X,
        edge_mid.Y - ref_centroid.Y,
        edge_mid.Z - ref_centroid.Z,
    )
    if away.dot(d) < 0.0:
        d = -d

    theta = math.radians(bend_angle_deg)
    r = bend_radius_mm
    t = thickness_mm
    leg = flange_length_mm
    outer = r + t

    # Developed cross-section in (a, b) = (along d, along n), origin at p0 (on the
    # reference plane at the edge). The bend axis sits at (0, r); the inner cylinder
    # is tangent to the reference plane (b=0) at the edge foot A=(0,0).
    sin_t, cos_t = math.sin(theta), math.cos(theta)
    dir_a, dir_b = math.cos(theta), math.sin(theta)  # flange axis after the fold
    off_a, off_b = t * math.sin(theta), -t * math.cos(theta)  # inner -> outer offset

    A = (0.0, 0.0)
    B = (0.0, -t)
    C = (r * sin_t, r - r * cos_t)  # inner arc end
    D = (C[0] + leg * dir_a, C[1] + leg * dir_b)
    Fp = (C[0] + off_a, C[1] + off_b)  # outer arc end (outer at the fold)
    E2 = (D[0] + off_a, D[1] + off_b)  # flange outer end
    half = theta / 2.0
    inner_mid = (r * math.sin(half), r - r * math.cos(half))
    outer_mid = (outer * math.sin(half), r - outer * math.cos(half))

    # Cross-section origin: the span's native start on the edge line. The legacy
    # full-width path keeps `p0` itself (no `+ v * 0.0` arithmetic — byte-identity
    # of the committed goldens, §4.5.1).
    origin = p0 if span0 == 0.0 else p0 + v * span0

    def to3d(ab: tuple[float, float]) -> Vector:
        return origin + d * ab[0] + n * ab[1]

    try:
        edges = [
            Edge.make_three_point_arc(to3d(A), to3d(inner_mid), to3d(C)),
            Edge.make_line(to3d(C), to3d(D)),
            Edge.make_line(to3d(D), to3d(E2)),
            Edge.make_line(to3d(E2), to3d(Fp)),
            Edge.make_three_point_arc(to3d(Fp), to3d(outer_mid), to3d(B)),
            Edge.make_line(to3d(B), to3d(A)),
        ]
        wires = Wire.combine(edges)
        if len(wires) != 1 or not wires[0].is_closed:
            raise EdgeFlangeError(
                "The flange's cross-section did not close at this bend radius and "
                "length. Change the bend radius, or make the flange longer."
            )
        section = Face(wires[0])
        if history is None:
            flange = Solid.extrude(section, v * width)
        else:
            roles: dict[str | None, Vector] = {
                "bend_inner": to3d(inner_mid),
                "inner": _mid(to3d(C), to3d(D)),
                "tip": _mid(to3d(D), to3d(E2)),
                "outer": _mid(to3d(E2), to3d(Fp)),
                "bend_outer": to3d(outer_mid),
            }
            first, last = _end_labels(p0, p1, end_names, "cap")
            flange = _labelled_prism(section, v * width, roles, (first, last), history)
        if history is None:
            fused = clean_shape(body.fuse(flange))
        else:
            raw = boolean_recording(body, flange, "fuse", history.merged)
            fused = clean_shape(raw, history.merged)
    except EdgeFlangeError:
        raise
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        log_kernel_failure("edge flange", exc)
        raise EdgeFlangeError(
            "The flange could not be built: it may run into the sheet at this bend "
            "radius and length. Change the bend radius, or shorten the flange."
        ) from exc

    solids = fused.solids()
    if len(solids) != 1:
        raise EdgeFlangeError(
            f"The flange is left in {len(solids)} pieces with the sheet. Pick an "
            "edge on the outside of the sheet."
        )
    result_body = solids[0]

    # AUTO BEND-END RELIEF (design §4.5.2): a span end INTERIOR to the edge tears
    # the adjacent base flat when the fold is formed, so each interior end gets a
    # rectangular notch cut into the BASE beside the bend end — `size` wide along
    # the edge on the blank side of the end, `size` deep into the base beyond the
    # bend tangent line, through the full gauge, with size = 1 x thickness (the
    # corner-relief §4.4.3 gauge-multiple family at its tear-safe default ratio
    # 1.0). The notch never crosses the bend, so the live bend width stays the
    # authored span (fold-back invariant trivially intact) and the flat notch IS
    # the 3D notch. A blank-corner end (at the edge's own endpoint) needs none.
    relief_spans: list[tuple[float, float, bool]] = []
    size = thickness_mm
    if span0 > span_tol:
        relief_spans.append((span0 - size, span0, True))
    if span1 < edge_len - span_tol:
        relief_spans.append((span1, span1 + size, False))
    if relief_spans:
        result_body = _cut_end_reliefs(
            result_body,
            relief_spans,
            p0,
            v,
            d,
            n,
            t,
            history,
            _end_labels(p0, p1, end_names, ""),
        )

    # Provenance (§5): the bend axis is the edge line lifted r along n; the inner
    # cylindrical face carries the bend signature. The base reference face is the
    # flat the flange folded from (its plane is intact — the arc starts at the
    # tangent edge and curves away, never covering it).
    axis_origin = (p0.X + n.X * r, p0.Y + n.Y * r, p0.Z + n.Z * r)
    axis_dir = (v.X, v.Y, v.Z)
    # Resolving the bend face is part of the kernel fold: a physically-degenerate
    # bend (e.g. a radius far below gauge, ~<1e-6 mm) can fuse into one solid yet
    # leave no findable cylindrical arc, so `find_cylindrical_face` raises
    # `NoBendFoundError` (a `SheetMetalUnfoldError`, NOT an `EdgeFlangeError`). Map
    # it — and any other resolution failure — to the typed `EdgeFlangeError` so the
    # feature degrades to `edge_flange_failed`, never the generic `evaluation_failed`
    # bucket (the honest-degradation contract; the try/except above only covers
    # construction+fuse, this covers provenance resolution).
    # The bend face's along-axis extent is the flange span projected onto the edge
    # line (v is unit, so a point p0 + v*s projects to p0·v + s). Passing it lets
    # `find_cylindrical_face` disambiguate a SECOND flange on a COLLINEAR segment of
    # the same edge — same axis line + radius as the first flange's bend — by its
    # own span, not just the axis line (§4.5.3 / WF-1 code-review 2026-07-22).
    p0_axis = p0.dot(v)
    axis_span = (p0_axis + span0, p0_axis + span1)
    try:
        inner_face = find_cylindrical_face(
            result_body, axis_origin, axis_dir, r, axis_span=axis_span
        )
        cyl_signature = cylindrical_face_signature(inner_face)
    except EdgeFlangeError:
        raise
    except Exception as exc:
        log_kernel_failure("edge flange bend", exc)
        raise EdgeFlangeError(
            "The bend could not be formed: its radius may be too small for this "
            "sheet. Use a larger bend radius."
        ) from exc
    if relief_spans:
        # The end-relief notches changed the base flat's area/centroid, so the
        # legacy pre-fuse signature would no longer match at unfold time (§4.5.2).
        # Emit the signature from the FINAL body's base face, located by the bend's
        # tangent-seam adjacency + the reference plane (same orientation normal,
        # in-plane with the fold line) — never a guess.
        base_sig = _post_relief_base_signature(result_body, inner_face, n, p0)
    else:
        base_sig = face_signature_dto(reference)
        assert base_sig is not None, "reference face is planar"
    return EdgeFlangeResult(
        body=result_body,
        cyl_signature=cyl_signature,
        base_face_signature=base_sig,
    )


def _cut_end_reliefs(
    body: Solid,
    relief_spans: list[tuple[float, float, bool]],
    p0: Vector,
    v: Vector,
    d: Vector,
    n: Vector,
    t: float,
    history: OpHistory | None = None,
    sides: tuple[str | None, str | None] = (None, None),
) -> Solid:
    """Cut the auto bend-end relief notches into the base flat (design §4.5.2).

    Each *relief_spans* entry ``(s0, s1, at_start)`` is a native along-edge
    range (already ``size`` wide, on the blank side of an interior span end),
    beside the span's native start when ``at_start``. *sides* label the
    native start and end of the picked edge (:func:`_end_labels`; ``None``
    leaves that end's notch unnamed).
    *history*, when given, receives each notch's walls: the wall in the plane
    of the flange's cap is labelled as that cap (``cap:<side>``; the two are one
    face once ``clean`` merges them), the far wall ``relief:<side>:wall`` and
    the wall parallel to the edge ``relief:<side>:floor``. The tool is the
    exact box spanning ``[s0, s1]`` along the edge axis *v*, ``[-size, 0]`` along
    the outward direction *d* (i.e. ``size`` INTO the base beyond the bend tangent
    line at the edge), and the full gauge ``[-t, 0]`` along the reference normal
    *n* — built as a rectangle in the (d, n) cross-section plane extruded along
    *v*, the same primitive the flange itself uses (no new kernel geometry). Exact
    (not oversized) so it can only ever remove base material: the flange/bend live
    at ``d > 0`` over the flange span, disjoint from the notch's along-edge range.

    Raises:
        EdgeFlangeError: the boolean failed, or a notch severed the sheet (other
            than exactly one solid — honest degradation, §5).
    """
    size = relief_spans[0][1] - relief_spans[0][0]
    try:
        cut = body
        for s0, _s1, at_start in relief_spans:
            base_pt = p0 + v * s0
            corners = [
                base_pt,
                base_pt + d * -size,
                base_pt + d * -size + n * -t,
                base_pt + n * -t,
            ]
            tool_edges = [
                Edge.make_line(corners[0], corners[1]),
                Edge.make_line(corners[1], corners[2]),
                Edge.make_line(corners[2], corners[3]),
                Edge.make_line(corners[3], corners[0]),
            ]
            tool_wires = Wire.combine(tool_edges)
            if len(tool_wires) != 1 or not tool_wires[0].is_closed:
                raise EdgeFlangeError(
                    "The notch beside the bend could not be drawn. Change the "
                    "flange's width or offset slightly."
                )
            section = Face(tool_wires[0])
            if history is None:
                tool = Solid.extrude(section, v * size)
            else:
                side = sides[0] if at_start else sides[1]
                near = None if side is None else f"cap:{side}"
                far = None if side is None else f"relief:{side}:wall"
                floor = {
                    None if side is None else f"relief:{side}:floor": _mid(
                        corners[1], corners[2]
                    )
                }
                tool = _labelled_prism(
                    section,
                    v * size,
                    floor,
                    (far, near) if at_start else (near, far),
                    history,
                )
            if history is None:
                cut = cut - tool
            else:
                cut = boolean_recording(cut, tool, "cut", history.merged)
        cleaned = clean_shape(cut, None if history is None else history.merged)
    except EdgeFlangeError:
        raise
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        log_kernel_failure("bend-end relief", exc)
        raise EdgeFlangeError(
            "The notch beside the bend could not be cut. Change the flange's width "
            "or offset slightly."
        ) from exc
    solids = cleaned.solids()
    if len(solids) != 1:
        raise EdgeFlangeError(
            f"The notch beside the bend cuts the sheet into {len(solids)} pieces. "
            "Move the flange along its edge, or make it full width."
        )
    return solids[0]


def _post_relief_base_signature(
    body: Solid, inner_face: Face, n: Vector, p0: Vector
) -> PlanarFaceSignature:
    """The NOTCHED base flat's signature, located on the final body (§4.5.2).

    The base face is the unique planar face that (a) has the reference orientation
    (normal within ``_BASE_NORMAL_TOL`` of *n*, same sign), (b) lies in the
    reference plane (the plane through *p0* with normal *n* — the bend tangent
    plane, within ``_BASE_PLANE_TOL_MM``), and (c) shares a topological edge with
    the bend's inner cylindrical face (the tangent seam,
    :func:`geometry.sheet_metal.resolve.shares_edge_with`). Exactly one match or a
    typed error — the refuse-to-guess rule (§5)."""
    bend_edges = inner_face.edges()
    matches: list[Face] = []
    for face in body.faces():
        if face.geom_type != GeomType.PLANE:
            continue
        centroid = face.center(CenterOf.MASS)
        normal = face.normal_at(centroid)
        if normal.dot(n) < 1.0 - _BASE_NORMAL_TOL:
            continue
        point = Vector(centroid.X, centroid.Y, centroid.Z)
        if abs((point - p0).dot(n)) > _BASE_PLANE_TOL_MM:
            continue
        if not shares_edge_with(face, bend_edges):
            continue
        matches.append(face)
    if len(matches) != 1:
        raise EdgeFlangeError(
            "The notch beside the bend left no single flat face to fold from. "
            "Change the flange's width or offset, or make it full width."
        )
    sig = face_signature_dto(matches[0])
    assert sig is not None, "the notched base flat is planar"
    return sig


def _mid(a: Vector, b: Vector) -> Vector:
    return (a + b) * 0.5


def _end_labels(
    p0: Vector,
    p1: Vector,
    end_names: Sequence[tuple[tuple[float, float, float], str]],
    prefix: str,
) -> tuple[str | None, str | None]:
    """The labels of the picked edge's NATIVE start *p0* and end *p1*: the
    name of the face the edge ends on there (*end_names*, matched by position,
    exactly one), as ``<prefix>:<name>`` when *prefix* is given. A topological
    anchor, so it follows the end through any edit; ``None`` where the end has
    no single named face."""

    def label(point: Vector) -> str | None:
        hits = [
            name
            for at, name in end_names
            if math.dist(at, (point.X, point.Y, point.Z)) <= _END_TOL_MM
        ]
        if len(hits) != 1:
            return None
        return f"{prefix}:{hits[0]}" if prefix else hits[0]

    return label(p0), label(p1)


#: An end of the resolved edge and the vertex position the feature layer read
#: its name at are the same point (the same edge): the subshape linear class.
_END_TOL_MM = 1e-6


#: How close (mm) a swept face's generating edge midpoint must be to a role's
#: construction midpoint to take that role: the kernel's linear tolerance,
#: since both are the same closed-form point (the edge is built through it).
_ROLE_TOL_MM = 1e-7


def _labelled_prism(
    section: Face,
    direction: Vector,
    roles: dict[str | None, Vector],
    caps: tuple[str | None, str | None],
    history: OpHistory,
) -> Solid:
    """``Solid.extrude(section, direction)`` (the same ``BRepPrimAPI_MakePrism``
    call), recording in *history* each side face whose generating edge has its
    midpoint at a point of *roles* (exactly one role, or the face is left
    unlabelled), and the first and last caps as *caps*."""
    builder = BRepPrimAPI_MakePrism(section.wrapped, direction.wrapped)
    solid = Solid(TopoDS.Solid_s(builder.Shape()))
    for edge in section.edges():
        mid = edge @ 0.5
        hits = [role for role, at in roles.items() if (mid - at).length <= _ROLE_TOL_MM]
        if len(hits) != 1:
            continue
        for produced in items_of(builder.Generated(edge.wrapped)):
            history.labelled.append((hits[0], Face(TopoDS.Face_s(produced))))
    history.labelled.append((caps[0], Face(TopoDS.Face_s(builder.FirstShape()))))
    history.labelled.append((caps[1], Face(TopoDS.Face_s(builder.LastShape()))))
    return solid


def _sig_key(face: Face) -> tuple[float, float, float]:
    """A deterministic tie-break key for a planar face (its centroid)."""
    c = face.center(CenterOf.MASS)
    return (float(c.X), float(c.Y), float(c.Z))
