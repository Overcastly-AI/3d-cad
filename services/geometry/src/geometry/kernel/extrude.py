"""Sketch profile → face → linear extrusion → boolean against the body.

The kernel half of the extrude feature (feature-tree design §4.3): the
feature layer hands in *solved* sketch entities (pydantic DTOs from
:mod:`loft_wire.sketch` — positions already through the solver) plus the
datum plane and scalar parameters; this module owns every OCCT/build123d
call. Failures raise the typed exceptions below with **sanitized messages**
(no kernel internals) — the feature layer maps them 1:1 onto ``FeatureError``
codes, so geometry outcomes stay values at the boundary.

Determinism (RESEARCH §9): profile edges are built in the entity list order,
wire assembly and booleans are pure OCCT algorithms on identical inputs, and
no iteration over unordered containers participates.

v1 profile rules (documented limits, not accidents):

- Entities flagged ``construction`` are reference-only (centerlines, symmetry
  axes, diagonals): they solve and can be constrained/referenced upstream, but
  are **excluded here** — the single profile-exclusion point for every
  body-affecting feature. ``point`` entities never bound a profile either, and
  a projected curve counts only where it helps close a region
  (:mod:`geometry.kernel.profile_edges`, Fusion's rule).
- All remaining curve entities must form **one or more closed wires**. A
  single closed wire is a plain face (the original path, byte-identical). Two
  or more closed wires are a **face with holes**: the loop of largest area is
  the OUTER boundary and every other loop is an inner boundary (a hole)
  subtracted from the face — so one sketch of an outer boundary + N inner
  circles extrudes/cuts to a plate with N through-holes (a bolt circle). See
  :func:`build_profile_face` for the v1 classification rule and its documented
  limits (single outer boundary; disjoint, strictly-interior holes only).
  Marking a real profile edge construction opens its loop, so an open or
  broken chain raises :class:`ProfileNotClosedError`; a configuration outside
  the single-outer / disjoint-interior-holes rule raises
  :class:`ProfileUnsupportedError`.
- The extrusion is a single body chain (design §7.6): a boolean whose result
  is not exactly one solid raises :class:`BooleanError`.
"""

import math
from collections.abc import Sequence
from typing import Literal

from build123d import Edge, Face, Plane, Solid, Vector, Wire
from loft_wire.sketch import (
    Point2D,
    SketchArc,
    SketchCircle,
    SketchEntity,
    SketchLine,
    SketchPoint,
    SketchSpline,
)
from OCP.BRepClass import (  # pyright: ignore[reportMissingTypeStubs]
    BRepClass_FaceClassifier,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from OCP.BRepExtrema import (  # pyright: ignore[reportMissingTypeStubs]
    BRepExtrema_DistShapeShape,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from OCP.BRepPrimAPI import (  # pyright: ignore[reportMissingTypeStubs]
    BRepPrimAPI_MakePrism,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from OCP.gp import (  # pyright: ignore[reportMissingTypeStubs]
    gp_Pnt,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from OCP.TopAbs import (  # pyright: ignore[reportMissingTypeStubs]
    TopAbs_IN,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
    TopAbs_ON,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from OCP.TopoDS import TopoDS  # pyright: ignore[reportMissingTypeStubs]

from geometry.kernel.boolean_guard import (
    BooleanError as BooleanError,  # re-exported: its historical home
)
from geometry.kernel.boolean_guard import (
    MeasuredBody,
    fuzzy_boolean_solids,
    guarded_boolean,
)
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.healing import (
    BodyReading,
    clean_and_read,
    measured_solid,
    shape_volume,
)
from geometry.kernel.local_boolean import (
    LocalBoolean,
    local_boolean,
    local_enabled,
    merged_solids,
)
from geometry.kernel.lumps import assemble_lumps
from geometry.kernel.naming import OpHistory
from geometry.kernel.occt_lists import items_of
from geometry.kernel.profile_edges import profile_entities
from geometry.kernel.removal import removal_reaches_body
from geometry.kernel.stitch import stitch, stitched_holds
from geometry.kernel.types import BodyShape
from geometry.sketch.fitted_spline import chord_parameters, unit

#: Wire-assembly tolerance (mm) for chaining profile edges. Solved coincident
#: endpoints are bitwise identical (solver gate, RESEARCH §2), so this is a
#: numerical formality, aligned with the kernel linear tolerance (1e-7 m,
#: CLAUDE.md — model units are mm).
PROFILE_WIRE_TOLERANCE = 1e-4


class ProfileNotClosedError(ValueError):
    """The sketch's curve entities do not form a closed wire."""


class ProfileUnsupportedError(ValueError):
    """The profile's loops are all closed but their arrangement is outside v1
    support: disjoint outer boundaries (a multi-region / multi-body sketch), a
    hole that crosses the outer boundary, or holes that overlap or nest."""


class DisjointAddError(BooleanError):
    """An in-chain ``add`` whose tool lands clear of the body: fusing it would
    leave it floating as an extra lump (MULTI-PROFILE-EXTRUDE).

    A :class:`BooleanError` subclass, so every caller that already maps
    ``BooleanError`` to ``boolean_failed`` keeps doing so; the extrude names the
    region (``join_off_body``)."""


class CutRemovedNothingError(BooleanError):
    """An in-chain ``cut`` whose tool cannot reach the body — it would remove
    NOTHING and return the input body (composition matrix CM-3, 2026-07-25).

    The user's mistake, not a kernel failure: a pocket sketched beside the part,
    a cut extruded into free space, or the everyday DUPLICATED cut feature. The
    Hole feature has always reported it (``hole_off_body``); this is the same
    honesty for every other subtractive verb, so ``ok`` never means "nothing
    happened". A :class:`BooleanError` subclass so existing ``except
    BooleanError`` callers keep degrading (never a 500) while the feature layer
    can name the cause exactly (``cut_removed_nothing``)."""


def _to_world(plane: Plane, point: Point2D) -> Vector:
    """Map sketch-local (x, y) mm onto *plane* in world coordinates."""
    return plane.origin + plane.x_dir * point.x + plane.y_dir * point.y


def plane_point_to_world(plane: Plane, point: Point2D) -> Vector:
    """Map a solved sketch (x, y) mm onto its sketch *plane* in world coordinates.

    The single public entry to the plane→world mapping the profile builder uses
    internally, so a feature that needs a sketch point in world space (e.g.
    revolve's axis endpoints) shares the EXACT mapping the profile is built with
    (CLAUDE.md DRY rule) — the axis and the profile can never disagree on where
    the sketch plane sits in the world. *plane* is the resolved
    :class:`~build123d.Plane` (origin datum or offset ``datum`` feature —
    docs/design/datum-planes.md §3a), so an offset plane's origin is honoured.
    """
    return _to_world(plane, point)


def plane_point_to_local(plane: Plane, point: Vector) -> tuple[float, float, float]:
    """Map a WORLD point into *plane*'s frame: ``(u, v, w)`` mm.

    The exact algebraic inverse of :func:`plane_point_to_world` and its single
    public entry (CLAUDE.md DRY rule): ``(x_dir, y_dir, z_dir)`` is an
    orthonormal frame, so projecting ``point - origin`` onto each axis undoes
    ``origin + x_dir * u + y_dir * v`` exactly. ``u``/``v`` are the sketch-plane
    coordinates a :class:`~loft_wire.sketch.Point2D` carries and ``w`` is
    the signed distance OUT of the plane along its normal — so ``w == 0`` is
    precisely "this world point lies in the sketch plane", the test a revolve
    axis that is not a sketch entity has to pass
    (:func:`geometry.kernel.revolve.resolve_revolve_axis`).
    """
    offset = point - plane.origin
    return plane_vector_to_local(plane, offset)


def plane_vector_to_local(plane: Plane, vector: Vector) -> tuple[float, float, float]:
    """Resolve a world DIRECTION into *plane*'s frame: ``(du, dv, dw)``.

    The vector sibling of :func:`plane_point_to_local` — same orthonormal
    projection, but WITHOUT subtracting the plane origin, because a direction
    has no position. Keeping the two apart matters: routing a direction through
    the point mapping silently adds the plane's own offset to ``dw``, so "does
    this direction lie in the plane?" would answer differently for the same
    direction depending on where the plane sits. ``dw`` alone is the sine of the
    angle between *vector* and the plane, which is what a coplanarity test on a
    direction actually needs.
    """
    return (
        vector.dot(plane.x_dir),
        vector.dot(plane.y_dir),
        vector.dot(plane.z_dir),
    )


def entity_edges(plane: Plane, entity: SketchEntity) -> list[Edge]:
    """The kernel edge(s) contributed by one solved sketch entity.

    THE single per-entity edge-construction point (CLAUDE.md DRY rule): the
    profile builder (:func:`build_profile_face`, closed wire) and the sweep path
    builder (:func:`geometry.kernel.sweep.build_path_wire`, open wire) both go
    through here, so a profile and a path can never disagree on how a sketch
    entity becomes a kernel edge. Construction geometry is excluded by each
    caller BEFORE this point (the single profile/path-exclusion points), so
    points map to no edges here only as a defensive default.
    """
    match entity:
        case SketchPoint():
            return []  # construction geometry — never part of the profile
        case SketchLine():
            return [
                Edge.make_line(
                    _to_world(plane, entity.start), _to_world(plane, entity.end)
                )
            ]
        case SketchCircle():
            return [
                Edge.make_circle(
                    entity.radius,
                    Plane(
                        origin=_to_world(plane, entity.center),
                        x_dir=plane.x_dir,
                        z_dir=plane.z_dir,
                    ),
                )
            ]
        case SketchArc():
            radius = math.hypot(
                entity.start.x - entity.center.x, entity.start.y - entity.center.y
            )
            if radius <= 0.0:
                raise ProfileNotClosedError(
                    "An arc in this sketch has no radius, so it cannot be part of "
                    "a profile. Delete the arc and draw it again."
                )
            start_angle = math.degrees(
                math.atan2(
                    entity.start.y - entity.center.y, entity.start.x - entity.center.x
                )
            )
            end_angle = math.degrees(
                math.atan2(
                    entity.end.y - entity.center.y, entity.end.x - entity.center.x
                )
            )
            return [
                Edge.make_circle(
                    radius,
                    Plane(
                        origin=_to_world(plane, entity.center),
                        x_dir=plane.x_dir,
                        z_dir=plane.z_dir,
                    ),
                    start_angle=start_angle,
                    end_angle=end_angle,
                )
            ]
        case SketchSpline():
            # Fit-point spline: an interpolating C2 B-spline through the ordered
            # fit points (OCCT GeomAPI_Interpolate via Edge.make_spline), so a
            # closed profile wire containing a spline edge extrudes/revolves like
            # any curve. Deterministic across processes (OCCT interpolation is
            # seed-free; verified in-process AND across interpreter restart by the
            # spline golden's determinism gates). Coincident consecutive fit
            # points make interpolation degenerate: reject with a legible profile
            # error (the degenerate-arc precedent above) rather than let OCCT
            # raise an opaque kernel failure.
            for prev, nxt in zip(entity.points, entity.points[1:], strict=False):
                if math.isclose(prev.x, nxt.x, abs_tol=1e-9) and math.isclose(
                    prev.y, nxt.y, abs_tol=1e-9
                ):
                    raise ProfileNotClosedError(
                        "Two neighboring points of a spline are in the same "
                        f"place, at ({prev.x:g}, {prev.y:g}). Move or delete one of "
                        "them."
                    )
            if entity.tangents is not None:
                # A FITTED spline (a projected ellipse or B-spline edge, or an
                # offset of one): the curve geometry.sketch.fitted_spline
                # defines, clamped to its end directions over its chord length.
                points = [(p.x, p.y) for p in entity.points]
                ends = [unit((t.x, t.y)) or (t.x, t.y) for t in entity.tangents]
                return [
                    Edge.make_spline(
                        [_to_world(plane, point) for point in entity.points],
                        tangents=[plane.x_dir * x + plane.y_dir * y for x, y in ends],
                        parameters=chord_parameters(points),
                        scale=False,
                    )
                ]
            return [
                Edge.make_spline([_to_world(plane, point) for point in entity.points])
            ]


#: Points sampled along each inner loop's perimeter to test that it lies
#: strictly inside the outer boundary (v1 containment classification). A whole
#: loop poking outside the outer boundary is caught when any sample lands
#: outside; OCCT's own face validity check (:attr:`Face.is_valid`) is the
#: geometry-exact backstop for anything sampling between points might miss, so
#: no malformed arrangement can slip through as a bad body. 64 is dense enough
#: to separate the analytic loops v1 authors while staying cheap.
_INNER_CONTAINMENT_SAMPLES = 64


def _wire_area(wire: Wire) -> float:
    """Planar area enclosed by a closed *wire* (via its bare face)."""
    return Face(wire).area


def _wire_sort_key(wire: Wire) -> tuple[float, float, float, float]:
    """A deterministic ordering key for inner (hole) wires (RESEARCH §9).

    Independent of :meth:`Wire.combine`'s output order: sort holes by enclosed
    area then centre-of-area coordinates, so the same sketch always feeds the
    same inner-wire order into ``Face(outer, inners)`` — and therefore the same
    tessellation bytes across processes (verified by the plate-with-holes
    golden's determinism gates).
    """
    face = Face(wire)
    centre = face.center()
    return (face.area, centre.X, centre.Y, centre.Z)


def _wire_strictly_inside(inner: Wire, outer_face: Face) -> bool:
    """Whether *inner* lies strictly inside *outer_face* (v1 containment test).

    THE single containment predicate (CLAUDE.md DRY rule) shared by the
    single-region classifier (:func:`_build_face_with_holes`) and the
    multi-region partition (:func:`_group_regions`): a whole loop poking outside
    the boundary is caught when any of the ``_INNER_CONTAINMENT_SAMPLES``
    perimeter samples lands outside, with OCCT's own face-validity check the
    geometry-exact backstop for anything between samples.
    """
    return all(
        _on_face(outer_face, inner.position_at(index / _INNER_CONTAINMENT_SAMPLES))
        for index in range(_INNER_CONTAINMENT_SAMPLES)
    )


def _on_face(face: Face, point: Vector) -> bool:
    """Whether *point* (on *face*'s plane) is inside *face* or on its
    boundary, to :data:`PROFILE_WIRE_TOLERANCE`.

    OCCT's 2D face classifier, not build123d's ``Face.is_inside``: that runs
    ``BRepClass3d_SolidClassifier`` on the bare face, which reports every
    point OUTSIDE once the face's plane lies more than about 300 in (7.6 m)
    from the origin along its normal (a 28 ft house's end wall at X 336 in:
    every window unit drawn there was refused as "not enclosed",
    SIDING-TRIM); the face classifier works in the face's own UV and holds
    at any distance."""
    classifier = BRepClass_FaceClassifier(  # pyright: ignore[reportUnknownVariableType]
        face.wrapped, gp_Pnt(point.X, point.Y, point.Z), PROFILE_WIRE_TOLERANCE
    )
    found = classifier.State()  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    return bool(found in (TopAbs_IN, TopAbs_ON))


def _region_face(outer_wire: Wire, inner_wires: Sequence[Wire]) -> Face:
    """Build ONE region's face from its outer boundary + interior holes.

    Shared final step of the single-region classifier
    (:func:`_build_face_with_holes`) and the multi-region CUT partition
    (:func:`_group_regions`): holes are subtracted in the deterministic
    inner-wire order (RESEARCH §9), and OCCT's own validity check is the
    geometry-exact backstop for a hole that crosses the boundary, overlaps
    another hole, or nests. A region with no holes is a plain face (a bare loop
    in a ring of disjoint cut regions).
    """
    if not inner_wires:
        return Face(outer_wire)
    try:
        face = Face(outer_wire, sorted(inner_wires, key=_wire_sort_key))
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        raise ProfileUnsupportedError(
            "The holes in this profile could not be cut out of its outline. Check "
            "that each inner loop is closed, lies inside the outline, and does not "
            "cross itself."
        ) from exc

    if not face.is_valid:
        raise ProfileUnsupportedError(
            "The inner loops of this profile cross the outline, overlap, or lie "
            "inside one another. Move them so that each is a separate hole inside "
            "the outline."
        )
    return face


def _build_face_with_holes(wires: Sequence[Wire]) -> Face:
    """Classify 2+ closed loops into ONE outer boundary + inner holes → face.

    v1 classification rule (documented limit, not an accident): the loop of
    **largest enclosed area** is the OUTER boundary; every other loop is a hole
    subtracted from it. Each hole must lie **strictly inside** the outer
    boundary and the holes must be **mutually disjoint** — a single outer
    boundary with N non-overlapping, non-nested interior holes (the bolt-circle
    / plate-with-holes case). Anything else is rejected as
    :class:`ProfileUnsupportedError` with a legible message, never a 500:

    * a loop not contained by the outer boundary ⇒ the sketch has disjoint
      outer boundaries (a multi-region / multi-body sketch) — supported for a
      CUT via :func:`build_profile_faces`, still an error for ADD/revolve/loft/
      sweep (a single body is one outer boundary with interior holes);
    * a hole crossing the outer boundary, or holes that overlap or nest, leave
      OCCT with an invalid face — caught by :func:`_region_face`'s backstop.
    """
    outer_wire = max(wires, key=_wire_area)
    outer_face = Face(outer_wire)
    inner_wires = [wire for wire in wires if wire is not outer_wire]

    for inner in inner_wires:
        if not _wire_strictly_inside(inner, outer_face):
            raise ProfileUnsupportedError(
                f"This profile has {len(wires)} closed loops, and they do not all "
                "lie inside one outline: a loop is outside it or crosses it. Move "
                "that loop inside, or build it as a separate feature."
            )
    return _region_face(outer_wire, inner_wires)


def _group_regions(wires: Sequence[Wire]) -> list[tuple[Wire, list[Wire]]]:
    """Partition 2+ closed loops into DISJOINT regions (outer + interior holes).

    The multi-region generalization of :func:`_build_face_with_holes`, consumed
    ONLY by the CUT extrude path (:func:`build_profile_faces`). Each region is
    one outer boundary and the holes strictly inside it; the regions are
    mutually disjoint — so N separate loops (a ring of lightening holes) become
    N independent removal tools, while one outer boundary + interior holes stays
    a single region (byte-identical to the plate-with-holes face). Containment
    uses the SAME :func:`_wire_strictly_inside` test the single-region
    classifier uses; ordering is deterministic (RESEARCH §9) — regions and holes
    both sort by :func:`_wire_sort_key`, so the same sketch always feeds the same
    cut-tool order.

    Raises:
        ProfileUnsupportedError: a loop nested more than one level deep (a hole
            inside a hole) — outside v1's one-level outer/hole model.
    """
    faces = [Face(wire) for wire in wires]
    containers: list[list[int]] = [
        [
            j
            for j, outer_face in enumerate(faces)
            if j != i and _wire_strictly_inside(wire, outer_face)
        ]
        for i, wire in enumerate(wires)
    ]

    roots = [i for i, conts in enumerate(containers) if not conts]
    holes_by_root: dict[int, list[int]] = {root: [] for root in roots}
    for i, conts in enumerate(containers):
        if not conts:
            continue
        # A hole has exactly one container, and that container must itself be a
        # region root (depth 0): >1 container, or a container that is itself a
        # hole, is a loop nested two deep — outside v1.
        if len(conts) > 1 or conts[0] not in holes_by_root:
            raise ProfileUnsupportedError(
                f"This profile has a loop inside a hole ({len(wires)} loops in "
                "all), which one cut cannot make. Cut the inner loop as a separate "
                "feature."
            )
        holes_by_root[conts[0]].append(i)

    regions = [
        (wires[root], [wires[hole] for hole in holes_by_root[root]]) for root in roots
    ]
    regions.sort(key=lambda region: _wire_sort_key(region[0]))
    return regions


def _profile_wires(plane: Plane, entities: Sequence[SketchEntity]) -> list[Wire]:
    """Assemble solved sketch entities into their CLOSED profile wires.

    The shared front half of :func:`build_profile_face` and
    :func:`build_profile_faces` (CLAUDE.md DRY rule): construction geometry is
    excluded exactly once, edges are built in entity-list order (determinism,
    RESEARCH §9 — filtering does not reorder), and every combined wire must
    close.

    Raises:
        ProfileNotClosedError: no curve entities, or some loop does not close.
    """
    edges: list[Edge] = []
    # THE single profile-exclusion point (design §2.4 semantics): every
    # body-affecting feature that consumes a sketch profile builds it through
    # here, so construction geometry, points and projected curves that close
    # nothing are dropped exactly once — by the same selection the rebuild
    # reports to the web's live preview (QA-PROJECTED-PROFILE).
    for entity in profile_entities(entities):
        edges.extend(entity_edges(plane, entity))

    if not edges:
        raise ProfileNotClosedError(
            "This sketch has no profile to build from: it has only points, "
            "construction lines, or edges that enclose no area. Draw a closed "
            "outline."
        )

    wires = Wire.combine(edges, tol=PROFILE_WIRE_TOLERANCE)
    for wire in wires:
        if not wire.is_closed:
            raise ProfileNotClosedError(
                "This profile is not closed. Join the ends of its lines so that "
                "they form one unbroken loop."
            )
    return list(wires)


def build_profile_face(plane: Plane, entities: Sequence[SketchEntity]) -> Face:
    """Assemble solved sketch entities into a closed profile face.

    A single closed loop is a plain face (byte-identical to the original
    single-loop path). Two or more closed loops are a **face with holes**: the
    largest-area loop is the outer boundary and every other loop is a hole
    subtracted from it — one sketch of an outer boundary + N inner circles
    extrudes/cuts to a plate with N through-holes (see
    :func:`_build_face_with_holes` for the classification rule and its v1
    limits). Every body-affecting feature (extrude/revolve/sweep/loft) consumes
    this face, so they all gain holes for free.

    *plane* is the resolved sketch :class:`~build123d.Plane` (origin datum or
    offset ``datum`` feature — docs/design/datum-planes.md §3a); the name→Plane
    lookup lives up in the feature layer's ``resolve_sketch_plane`` funnel now,
    so every body-affecting builder takes a concrete plane.

    Raises:
        ProfileNotClosedError: no curve entities, or some loop does not close.
        ProfileUnsupportedError: the loops do not form one outer boundary with
            disjoint, strictly-interior holes (disjoint outer boundaries /
            crossing / overlapping / nested holes — all legible, never a 500).
    """
    wires = _profile_wires(plane, entities)
    if len(wires) == 1:
        return Face(wires[0])
    return _build_face_with_holes(wires)


def build_profile_faces(plane: Plane, entities: Sequence[SketchEntity]) -> list[Face]:
    """Assemble solved sketch entities into ONE OR MORE disjoint region faces.

    The multi-region sibling of :func:`build_profile_face`, consumed by extrude
    and revolve: N disjoint closed loops become N independent removal
    regions (a ring of lightening holes cut in a single feature — showcase F2),
    with **no shared outer boundary required**. A single-region sketch (one
    loop, or one outer boundary + interior holes) returns a one-element list
    whose face is byte-identical to :func:`build_profile_face`, so the
    plate-with-holes cut path is unchanged. Loft and sweep still resolve
    through :func:`build_profile_face`, which rejects disjoint loops; an add
    also asks :func:`check_regions_apart`.

    Region ordering is deterministic (RESEARCH §9): :func:`_group_regions` sorts
    the regions (and their holes) by :func:`_wire_sort_key`, so the same sketch
    always yields the same cut-tool sequence.

    Raises:
        ProfileNotClosedError: no curve entities, or some loop does not close.
        ProfileUnsupportedError: a loop nested more than one level deep, or a
            region's holes cross/overlap/nest (all legible, never a 500).
    """
    wires = _profile_wires(plane, entities)
    if len(wires) == 1:
        return [Face(wires[0])]
    return [_region_face(outer, holes) for outer, holes in _group_regions(wires)]


def check_regions_apart(faces: Sequence[Face]) -> None:
    """Refuse profile regions that cross or touch (MULTI-PROFILE-EXTRUDE).

    :func:`_group_regions` makes every loop that no other loop strictly
    contains a region root, so two loops that CROSS (or meet at a point or
    along an edge) come out as two regions. A cut of both removes their union
    and is harmless, but an ADD would build two overlapping or touching
    solids: two bodies that share material (New Body) or a fuse that depends
    on the order (Join). Fusion 360 splits such a sketch into its smaller
    closed areas; that is a sketch-region feature of its own, so until then the
    add refuses it with a message, never a wrong solid.

    Pairs are tested in the given (deterministic) order by the exact OCCT
    distance between the outer wires: a distance within
    :data:`PROFILE_WIRE_TOLERANCE` is a touch or a crossing.

    Raises:
        ProfileUnsupportedError: two regions cross or touch.
    """
    outers = [face.outer_wire() for face in faces]
    for i, a in enumerate(outers):
        for j in range(i + 1, len(outers)):
            b = outers[j]
            measure = BRepExtrema_DistShapeShape(a.wrapped, b.wrapped)  # pyright: ignore[reportUnknownVariableType]
            if not measure.IsDone():  # pyright: ignore[reportUnknownMemberType]
                raise ProfileUnsupportedError(
                    "Two profile regions could not be measured apart; redraw "
                    "them so they are clearly separate."
                )
            if measure.Value() <= PROFILE_WIRE_TOLERANCE:  # pyright: ignore[reportUnknownMemberType]
                raise ProfileUnsupportedError(
                    f"Regions {i + 1} and {j + 1} of the {len(faces)} in this "
                    "profile cross or touch. Move them apart, or merge them into "
                    "one outline (a cut accepts overlapping regions)."
                )


def extrude_face(
    face: Face,
    plane: Plane,
    distance_mm: float,
    reverse: bool,
    *,
    history: OpHistory | None = None,
) -> Solid:
    """Linear-extrude *face* along the sketch *plane* normal (mm).

    ``reverse`` extrudes along the negative normal (``direction: "reverse"``).
    *plane* is the resolved sketch plane, so an offset datum's normal (and, with
    ``flip``, its reversed sense) drives the extrusion direction.

    *history*, when given, receives the prism's OCCT history for face naming
    (:mod:`geometry.kernel.naming`): each profile edge paired with the side face
    it swept, and the two caps. The prism is the one ``Solid.extrude`` builds
    (``BRepPrimAPI_MakePrism`` on the face, the same call), kept here only so
    its history can be read.
    """
    if distance_mm <= 0:
        raise ValueError(f"distance_mm must be > 0, got {distance_mm}")
    normal = plane.z_dir
    direction = normal * (-distance_mm if reverse else distance_mm)
    if history is None:
        return Solid.extrude(face, direction)
    builder = BRepPrimAPI_MakePrism(face.wrapped, direction.wrapped)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    solid = Solid(TopoDS.Solid_s(builder.Shape()))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    for edge in face.edges():
        for produced in items_of(builder.Generated(edge.wrapped)):  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
            history.generated.append((edge, Face(TopoDS.Face_s(produced))))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    history.start = Face(TopoDS.Face_s(builder.FirstShape()))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    history.end = Face(TopoDS.Face_s(builder.LastShape()))  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    return solid


def symmetric_start(
    face: Face, plane: Plane, distance_mm: float, reverse: bool = False
) -> tuple[Face, Plane]:
    """Where a SYMMETRIC extrude starts: *face* and *plane* slid half the depth
    BEHIND the sweep (EXTRUDE-SYMMETRIC, ``extent: "symmetric"``): against the
    plane normal, or along it for a *reverse* row.

    The caller then extrudes the WHOLE depth with the same *reverse*. Both
    senses build the same solid; the sense decides which cap is ``start`` and
    which is ``end``, and it must be the row's own: a one-sided reverse
    extrude's ``end`` is its -normal cap, so a feature picked on that cap stays
    on that side when the row is switched to symmetric (review of 3738c00).

    A symmetric extrude is one prism of the whole *distance_mm*, from
    ``-distance_mm / 2`` to ``+distance_mm / 2`` about the sketch plane
    (SolidWorks Mid Plane, Onshape and Fusion Symmetric with the whole length
    typed). Built as ONE prism from the slid face rather than two halves fused,
    so it has the topology of a one-sided extrude (no seam across the sketch
    plane) and the solid :func:`extrude_face` builds from the slid face along
    the sweep. The slid *plane* is returned with it so the face-naming hook
    rebuilds the sketch edges on the plane the face now lies on.

    The face is regenerated (``transform=True``), not merely re-located, so the
    prism carries no ``TopLoc_Location`` that a one-sided prism would not.
    """
    if distance_mm <= 0:
        raise ValueError(f"distance_mm must be > 0, got {distance_mm}")
    back = distance_mm / 2.0 if reverse else -distance_mm / 2.0
    return face.translate(plane.z_dir * back, transform=True), plane.offset(back)


#: What a message calls the way a feature joins the body.
_VERB: dict[str, str] = {"add": "join", "cut": "cut"}


def combine_body(
    body: BodyShape | None,
    tool: Solid,
    operation: Literal["add", "cut"],
    *,
    reaches: bool | None = None,
) -> BodyShape:
    """:func:`combine_body_measured`, for a caller that does not keep volumes."""
    return combine_body_measured(body, tool, operation, reaches=reaches).shape


def combine_body_measured(
    body: BodyShape | None,
    tool: Solid,
    operation: Literal["add", "cut"],
    *,
    reaches: bool | None = None,
    body_volume: float | None = None,
    local: LocalBoolean | None = None,
    try_local: bool = True,
) -> MeasuredBody:
    """Boolean *tool* against *body*; returns the new body, LUMP-COUNT-PRESERVING.

    ``add`` with no prior body starts the body chain with *tool*. ``cut``
    with no prior body is a **feature-layer** error (``no_prior_body``) and
    never reaches here — asserting that keeps the contract explicit.

    Multi-body (§MB-4): *body* may be a single :class:`~build123d.Solid` (the
    common case — byte-identical to before, the guard reduces to ``== 1``) OR a
    multi-lump :class:`~build123d.Compound` (an active body that a disjoint
    boolean already made multi-lump). The in-chain boolean is
    LUMP-COUNT-PRESERVING: it must leave exactly ``k = len(body.solids())`` lumps
    — a fresh prism fuses into / cuts one lump and the others pass through. It is
    NOT how a NEW body starts (that is ``merge=False`` → ``start_body``), so a
    result with more lumps than the input (an add that lands disjoint) is still a
    :class:`BooleanError`, never a silent extra body.

    A ``cut`` whose tool cannot REACH the body is a
    :class:`CutRemovedNothingError` (CM-3), asked through the SAME shared
    predicate the mirrored / patterned removals ask
    (:func:`geometry.kernel.removal.removal_reaches_body` — topological, no
    epsilon). It is checked BEFORE the boolean because "removed nothing" is
    invisible afterwards: OCCT returns the input body and every downstream check
    (empty result, lump count) passes, which is exactly how a pocket sketched
    beside the part — or the same cut applied twice — used to report ``ok``.

    *reaches* is that predicate's answer when the caller has ALREADY asked it
    for this exact ``(body, tool)`` pair; ``None`` (every caller but one) asks
    here. The one caller is the Hole (``geometry.kernel.hole._cut_drill``, for
    the bore and each recess), which must compute the full ``body ∩ tool``
    common anyway to measure its pocket, so asking again would run the same
    whole-body boolean twice (RESEARCH §15).

    The result passes the boolean integrity guard
    (:func:`~geometry.kernel.boolean_guard.guarded_boolean`, BOOLEAN-COINCIDENT-
    TUBE): its volume lies within the bounds of *body* and *tool*, and each lump
    has one outer shell and closed void shells. *body_volume* is *body*'s volume
    when the caller already knows it (the evaluation's per-body memo); the
    returned :class:`~geometry.kernel.boolean_guard.MeasuredBody` carries the
    result's, for the next boolean.

    A tool that opens one flat face clear of everything else is stitched into it
    (:func:`~geometry.kernel.stitch.stitch`, RESEARCH §15d), and the result's volume
    is carried. Otherwise a single-solid body is first tried LOCALLY
    (:func:`~geometry.kernel.local_boolean.local_boolean`, PERF-REBUILD-LOCAL):
    only the faces near the tool go through OCCT's General Fuse, and the result
    is merged as build123d's boolean merges. Any case that is not the plain one
    falls back to the whole-body boolean below, unchanged. *local* is that
    result when the caller already computed it (the Hole, which measures its
    pocket from it); *try_local* ``False`` skips the attempt (the caller's own
    attempt already fell back).

    Raises:
        BooleanError: the kernel boolean failed, produced no solid (e.g. a cut
            that consumed the whole body), or changed the lump count (an add that
            lands disjoint, a cut that severs a lump — design §7.6 / §MB-4).
        BooleanIntegrityError: the result broke the guard and the fuzzy retry
            did not repair it (a coincident or tangent contact).
        CutRemovedNothingError: a ``cut`` whose tool misses the body entirely.
    """
    if body is None:
        assert operation == "add", "cut without a body is handled by the caller"
        return MeasuredBody(tool, shape_volume(tool))

    if local is None and try_local:
        stitched = stitch(
            body, tool, "fuse" if operation == "add" else "cut", body_volume
        )
        if stitched is not None:
            return MeasuredBody(stitched.body, stitched.volume)
        stitched_holds(body)
    lump_count = len(body.solids())
    if (
        local is None
        and try_local
        and lump_count == 1
        and isinstance(body, Solid)
        and local_enabled()
    ):
        local = local_boolean(body, tool, "fuse" if operation == "add" else "cut")
    if reaches is None and operation == "cut":
        # A local cut exists only where the tool's pieces bound material it
        # removes (the common holds a solid); otherwise ask as before.
        reaches = local is not None or removal_reaches_body(body, [tool])
    if operation == "cut" and not reaches:
        raise CutRemovedNothingError(
            "This cut misses the body, so it removes no material: the profile may "
            "lie beside the part, the cut may point away from it, or the same cut "
            "may already be there. Move the profile over the body, or flip the "
            "direction."
        )

    guarded = "union" if operation == "add" else "subtract"

    def attempt(fuzzy: float | None) -> tuple[BodyShape, BodyReading]:
        try:
            if fuzzy is not None:
                solids = fuzzy_boolean_solids(body, tool, guarded, fuzzy)
            elif local is not None:
                solids = merged_solids(local)
            else:
                # fuse/cut signatures carry Shape[Unknown] type params upstream
                # (same gap tessellate.py documents for export_gltf) — scoped
                # ignores only.
                result = (
                    body.fuse(tool)  # pyright: ignore[reportUnknownMemberType]
                    if operation == "add"
                    else body.cut(tool)  # pyright: ignore[reportUnknownMemberType]
                )
                solids = list(result.solids())
        except Exception as exc:  # OCCT failure modes are not a stable taxonomy
            log_kernel_failure("extrude", exc)
            raise BooleanError(
                f"The {_VERB[operation]} failed: the profile may only graze a face "
                "or an edge of the body. Change its size or position slightly."
            ) from exc

        if len(solids) == 0:
            raise BooleanError(
                "This cut removes the whole body. Make the profile smaller, or "
                "shorten the cut."
                if operation == "cut"
                else "Adding this shape left no body. Change its size or position "
                "slightly."
            )
        if operation == "add" and len(solids) > lump_count:
            raise DisjointAddError(
                "The added shape does not touch the body, so the part would be "
                f"left in {len(solids)} pieces. Move it onto the body, or make it a "
                "New Body."
            )
        if len(solids) != lump_count:
            raise BooleanError(
                f"This {_VERB[operation]} leaves the body in {len(solids)} pieces "
                f"instead of {lump_count}. Move or resize the profile so that "
                "material still connects them."
            )
        # One face merge per boolean (RESEARCH §15a step 1): build123d's fuse /
        # cut already merged the plain result's redundant seam faces, so its
        # lumps are only measured; the raw fuzzy repair gets the guarded merge.
        # k==1 stays a bare Solid; a multi-lump body reassembles in the explicit
        # lump order (RESEARCH §9).
        finish = measured_solid if fuzzy is None else clean_and_read
        lumps = [finish(solid) for solid in solids]
        reading = sum((lump[1] for lump in lumps), BodyReading(()))
        if lump_count == 1:
            return lumps[0][0], reading
        return assemble_lumps([lump[0] for lump in lumps]), reading

    known = shape_volume(body) if body_volume is None else body_volume
    return guarded_boolean(attempt, guarded, (body, tool), known, shape_volume(tool))
