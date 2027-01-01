"""Assembly drawing projection — project a solved assembly to HLR 2D edges (§7).

The assembly analogue of :mod:`geometry.drawings.evaluate` (which projects a single
PART body). Where a part view runs exact HLR on one body, an assembly view projects
the UNION of every instance's body at its SOLVED world placement:

1. **Solve the assembly ONCE** via :func:`geometry.assembly.evaluate.solve_assembly`
   (reused VERBATIM — the SAME solve the ``/assembly/evaluate`` / interference /
   export paths call): each unique part evaluated once, the mate graph solved to a
   per-instance world :class:`~loft_wire.assemblies.Placement`, each bodied
   instance paired with its resolved kernel body (``solved.placed``).
2. **Place every bodied instance** at its solved world pose through the shared
   :func:`geometry.kernel.export.place_body` transform (NOT reinvented — the SAME
   quaternion→``gp_Trsf`` the export/interference paths use) and **compose them into
   ONE compound** (:func:`compose_assembly_body`). A single-instance assembly stays
   the bare placed body, so it projects byte-identically to that part alone.
3. **Run the SAME exact HLR** (:func:`geometry.drawings.project.project_view`) per
   requested view on the compound → the assembly's canonically-ordered visible/hidden
   2D edges, where a hidden edge is correctly dashed exactly where one instance
   occludes another (HLR hides behind the nearest solid across the whole compound).

Error posture (design §4/§7, mirroring the part path + ``evaluate_assembly``): the
whole function is TOTAL — never raises for an evaluation outcome. A bodyless instance
is a typed :class:`~loft_wire.assemblies.InstanceEvaluationError` (dropped from
the projection, the rest still project); an unresolvable mate a typed
``MateEvaluationError`` (from the reused solve); an HLR failure on one view that view's
typed ``view_projection_failed`` (the others still project); a flat_pattern / section
view kind (part-body only) a typed ``assembly_view_unsupported_projection``; and an
assembly where NO instance produced a body a whole-request ``assembly_error`` (empty
``views``). No kernel/OCCT type crosses the boundary — the response is pure pydantic.

Determinism (RESEARCH §9): the BLAS-pinned solve + fixed request-instance order + the
canonical HLR edge order (:func:`geometry.drawings.project.canonical_edges_repr`) yield
byte-identical projected edges for the same request, in-process and across a restart.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import replace
from functools import partial
from typing import cast

from build123d import Compound, Edge
from loft_wire.assemblies import InstanceEvaluationError
from loft_wire.drawings import (
    ComposeDrawingRequest,
    DrawingDimensionInput,
    DrawingViewResult,
    EvaluateAssemblyDrawingViewsRequest,
    EvaluateAssemblyDrawingViewsResult,
    EvaluateDrawingViewsResult,
    MeasuredDimensionResult,
)
from loft_wire.features import FeatureError
from loft_wire.hole_params import HoleParamsV1
from loft_wire.incomplete import PART_INCOMPLETE, joined
from loft_wire.omitted_occurrences import OmittedOccurrences
from loft_wire.topo_names import rename_in_occurrences

from geometry.assembly.evaluate import (
    PlacedInstance,
    SolvedAssembly,
    ids_shown,
    part_family,
    solve_assembly,
)
from geometry.assembly.transform import Pose
from geometry.drawings.anchor import body_naming, index_of
from geometry.drawings.evaluate import (
    drawn_edges_by_view,
    evaluate_drawing_views,
    projected_edge_dto,
)
from geometry.drawings.face_identity import scoped, surface_token
from geometry.drawings.measure import measure_dimension_dto
from geometry.drawings.measure_holes import hole_features
from geometry.drawings.project import ViewDirection, ViewProjectionError, project_view
from geometry.drawings.seam_lines import measured_by
from geometry.drawings.section_refs import hole_rims
from geometry.kernel import place_body
from geometry.kernel.edge_sides import placed_name
from geometry.kernel.names_then import both_names, earlier_names, nameless_then
from geometry.kernel.provenance import surface_key
from geometry.kernel.types import BodyShape

#: The standard orthographic + isometric view directions an assembly view supports
#: (the same quartet the part HLR path projects). ``flat_pattern`` / ``section`` are
#: single-part view kinds (an unfold / a planar cut of ONE body), so they are a typed
#: per-view error for an assembly view (§7) rather than a crash.
_STANDARD_VIEWS: frozenset[str] = frozenset({"front", "top", "right", "iso"})


def _world_body(placed: PlacedInstance) -> BodyShape:
    """A solved instance's part body copied to its SOLVED world placement.

    Decomposes the placement into a translation + unit quaternion via the same
    :class:`Pose` the solver / export / interference paths use, then positions the
    body through the shared kernel transform (:func:`geometry.kernel.place_body`), so
    no representation drift happens between solve, export, clash, and this drawing
    projection — the drawing is of exactly what the user would export / see.
    """
    pose = Pose.from_placement(placed.placement)
    return place_body(
        placed.body,
        (float(pose.t[0]), float(pose.t[1]), float(pose.t[2])),
        (float(pose.q[0]), float(pose.q[1]), float(pose.q[2]), float(pose.q[3])),
    )


def compose_assembly_body(placed: list[PlacedInstance]) -> BodyShape | None:
    """Compose every placed instance body into ONE body for HLR (design §7).

    Each bodied instance is copied to its solved world pose (:func:`_world_body`) and
    the results are gathered into a single :class:`~build123d.Compound` — the input
    exact HLR projects as a whole (occlusion resolved ACROSS instances). A single
    bodied instance is returned as the bare placed body (no wrapping compound), so a
    one-instance assembly projects byte-identically to that part alone (the consistency
    contract). ``None`` when no instance produced a body (nothing to project).
    """
    return _compose([_world_body(p) for p in placed])


def _compose(bodies: list[BodyShape]) -> BodyShape | None:
    if not bodies:
        return None
    if len(bodies) == 1:
        return bodies[0]
    return Compound(children=bodies)


def _occurrence_names(
    placed: PlacedInstance, solved: SolvedAssembly, count: int
) -> tuple[list[str | None], list[str | None]]:
    """The names of one placed part's faces, told apart from another occurrence's of
    the same part (:func:`geometry.drawings.face_identity.scoped`); and what a
    reference calls the ones without: what they copy, or their surface in the part's
    OWN frame, which stays the same wherever the part is put."""
    part = solved.parts[placed.part_key]
    who = placed.instance_id
    pose = Pose.from_placement(placed.placement)
    place = [float(v) for v in (*pose.t, *pose.q)]

    def scope(name: str | None) -> str | None:
        if name is None:
            return None
        return placed_name(name, lambda own: scoped(who, own), place)

    blank: list[str | None] = [None] * count
    names = part.face_names() or []
    described = part.described_face_names()
    names = names if len(names) == count else blank
    described = described if len(described) == count else blank
    nameless = nameless_then(names) | nameless_then(described)
    was = earlier_names(names) or names
    was_described = earlier_names(described) or described
    local = placed.body.faces()
    if len(local) == count:
        on = [surface_token(surface_key(face)) or None for face in local]
        described = [a or b for a, b in zip(described, on, strict=True)]
        was_described = [a or b for a, b in zip(was_described, on, strict=True)]
    now = both_names([scope(n) for n in names], [scope(n) for n in was], nameless)
    return now, both_names(
        [scope(n) for n in described], [scope(n) for n in was_described], nameless
    )


def evaluate_assembly_drawing_views(
    request: EvaluateAssemblyDrawingViewsRequest,
) -> EvaluateAssemblyDrawingViewsResult:
    """Project a solved assembly into its requested standard drawing views (§7).

    Solves the assembly ONCE (``solve_assembly``), composes every bodied instance at
    its solved world placement into one compound, then runs exact HLR per requested
    view. Total — never raises for an evaluation outcome: a bodyless instance is a
    typed per-instance error (dropped, the rest still project); an unresolvable mate a
    typed per-mate error; a per-view HLR failure that view's typed
    ``view_projection_failed`` (the rest still project); a flat_pattern / section view
    a typed ``assembly_view_unsupported_projection``; and an assembly with NO bodied
    instance a whole-request ``assembly_error`` (empty ``views``). Deterministic
    (RESEARCH §9): byte-identical projected edges for the same request.
    """
    return _project(request, ())[0]


def _onto_shown(
    dimensions: Sequence[DrawingDimensionInput], ids: dict[str, Mapping[str, str]]
) -> Sequence[DrawingDimensionInput]:
    """*dimensions* naming the faces of the parts the occurrences show now, a copy's
    where one was picked on its original (:mod:`loft_wire.part_copies`)."""
    if not ids:
        return dimensions
    return [
        DrawingDimensionInput.model_validate(
            rename_in_occurrences(dimension.model_dump(mode="json"), ids)
        )
        for dimension in dimensions
    ]


def _project(
    request: EvaluateAssemblyDrawingViewsRequest,
    dimensions: Sequence[DrawingDimensionInput],
) -> tuple[
    EvaluateAssemblyDrawingViewsResult,
    list[MeasuredDimensionResult],
    OmittedOccurrences | None,
]:
    """The assembly's views, *dimensions* measured on the same solved body, and the
    parts left out because they have no body."""
    solved = solve_assembly(request.assembly)
    omitted = solved.omitted()
    dimensions = _onto_shown(
        dimensions,
        ids_shown(part_family(request.assembly), solved.occurrences),
    )

    # Per-part errors in deterministic order: solve_assembly's occurrence list is
    # request order, sub-assemblies opened depth first (a part inside one is keyed
    # by its occurrence id).
    instance_errors = [
        InstanceEvaluationError(instance_id=occ.occurrence_id, error=occ.error)
        for occ in solved.occurrences
        if occ.error is not None
    ]

    parts = [_world_body(p) for p in solved.placed]
    body = _compose(parts)
    if body is None:
        # No instance produced a body — nothing to project (the assembly analogue of
        # the part `part_error`). Per-instance reasons ride `instance_errors`.
        empty = EvaluateAssemblyDrawingViewsResult(
            assembly_id=request.assembly.assembly_id,
            version=request.assembly.version,
            views=[],
            status=solved.status,
            diagnosis=solved.diagnosis,
            instance_errors=instance_errors,
            mate_errors=solved.mate_errors,
            assembly_error=FeatureError(
                code="no_body",
                message=(
                    "No component of this assembly has a body, so there is nothing "
                    "to draw. Open the parts and fix the first failed feature in "
                    "each."
                ),
            ),
        )
        return empty, [], omitted

    names: list[str | None] = []
    described: list[str | None] = []
    was: list[str | None] = []
    was_described: list[str | None] = []
    nameless: frozenset[str] = frozenset()
    holes: dict[tuple[str, str], HoleParamsV1] = {}
    for placed, part in zip(solved.placed, parts, strict=True):
        own, known = _occurrence_names(placed, solved, len(part.faces()))
        names += own
        described += known
        was += earlier_names(own) or own
        nameless |= nameless_then(own) | nameless_then(known)
        was_described += earlier_names(known) or known
        made = hole_features(solved.parts[placed.part_key].tree())
        holes.update({(str(placed.instance_id), str(k)): v for k, v in made.items()})
    names = both_names(names, was, nameless)
    described = both_names(described, was_described, nameless)
    # The hole callout goes on reading names alone: it counts holes by them.
    naming = replace(body_naming(body, names, described, holes), described_names=names)
    rims = hole_rims(body)
    keep_seam = measured_by(dimensions)
    views: list[DrawingViewResult] = []
    for index, view in enumerate(request.views):
        scale = request.view_scales.get(index, request.scale)
        if view not in _STANDARD_VIEWS:
            # flat_pattern / section are single-part view kinds (§7): an assembly view
            # supports the standard orthographic + iso quartet only. Typed per-view
            # error, never a crash (the never-500 contract).
            views.append(
                DrawingViewResult(
                    view=view,
                    scale=scale,
                    edges=[],
                    error=FeatureError(
                        code="assembly_view_unsupported_projection",
                        message=(
                            "An assembly cannot be drawn as a section or a flat "
                            "pattern yet. Use a front, top, right or isometric "
                            "view."
                        ),
                    ),
                )
            )
            continue
        try:
            projection = project_view(
                body,
                cast(ViewDirection, view),
                scale=scale.numerator / scale.denominator,
                edge_signatures=naming.signatures,
                keep_seam=keep_seam,
            )
        except ViewProjectionError as exc:
            views.append(
                DrawingViewResult(
                    view=view,
                    scale=scale,
                    edges=[],
                    error=FeatureError(code="view_projection_failed", message=str(exc)),
                )
            )
            continue
        views.append(
            DrawingViewResult(
                view=view,
                scale=scale,
                edges=[projected_edge_dto(e, rims) for e in projection.edges],
                error=None,
            )
        )

    result = EvaluateAssemblyDrawingViewsResult(
        assembly_id=request.assembly.assembly_id,
        version=request.assembly.version,
        views=views,
        status=solved.status,
        diagnosis=solved.diagnosis,
        instance_errors=instance_errors,
        mate_errors=solved.mate_errors,
        assembly_error=None,
        incomplete=solved.incomplete(),
    )
    drawn = drawn_edges_by_view(views)
    measured = [
        MeasuredDimensionResult(
            id=item.id,
            view=item.view,
            measured=measure_dimension_dto(
                body,
                item.dimension,
                item.view,
                drawn.get(item.view, ()),
                replace(naming, part_of=partial(_owner, parts)),
            ),
        )
        for item in dimensions
    ]
    return result, measured, omitted


def _owner(parts: Sequence[BodyShape], edge: Edge) -> BodyShape | None:
    """The placed part *edge* belongs to: a hole is called out off its own part, never
    counted together with another part's."""
    return next((part for part in parts if index_of(part, edge) >= 0), None)


#: Characters of the sheet's one line that fit an A4 sheet's width.
_LINE_LENGTH = 86


def _assembly_incomplete(
    incomplete: OmittedOccurrences | None, omitted: OmittedOccurrences | None
) -> FeatureError | None:
    """The one line an assembly's sheet prints about its *incomplete* parts and
    those *omitted* for want of a body: by name while the names fit, even without the
    closing words (the line opens with NOT COMPLETE), else counted."""
    if incomplete is None and omitted is None:
        return None
    said = ""
    for named in (2, 1, 0):
        faults: list[str] = []
        if incomplete is not None:
            who = _listed(incomplete, named)
            lack = "lacks" if len(incomplete.parts) == 1 else "lack"
            faults.append(
                f"features of {who} were not built"
                if omitted is None
                else f"{who} {lack} features"
            )
        if omitted is not None:
            have = "has" if len(omitted.parts) == 1 else "have"
            faults.append(f"{_listed(omitted, named)} {have} no body")
        said = f"{' and '.join(faults)}, so the assembly is not complete."
        if len(said) > _LINE_LENGTH and named > 0:
            said = f"{' and '.join(faults)}."
        if len(said) <= _LINE_LENGTH:
            break
    return FeatureError(code=PART_INCOMPLETE, message=said[:1].upper() + said[1:])


def _listed(parts: OmittedOccurrences, named: int) -> str:
    """The parts' names, the first *named* of them before "and n more"."""
    total = len(parts.parts)
    if named == 0:
        return "1 part" if total == 1 else f"{total} parts"
    names = [part.name for part in parts.parts[:named]]
    if total > len(names):
        return f"{', '.join(names)} and {total - len(names)} more"
    return " and ".join(names)


def compose_drawing_evaluation(
    request: ComposeDrawingRequest,
) -> EvaluateDrawingViewsResult:
    """The projected-geometry source for a compose request (design §7, D4 slice a).

    The single seam where the compose pipeline (``/drawing/compose`` +
    ``/drawing/compose/sheet``) picks its evaluator:

    * ``request.assembly is None`` (the default) — a PART compose: delegate to
      :func:`geometry.drawings.evaluate.evaluate_drawing_views` VERBATIM, so an
      existing part/section/flat-pattern sheet composes byte-identically to the
      pre-assembly contract (the additive posture the ``section_params`` / notes
      slices carry).
    * ``request.assembly`` set — an ASSEMBLY compose: run
      :func:`evaluate_assembly_drawing_views` on the resolved graph (same views +
      scale) and fold its result into the :class:`EvaluateDrawingViewsResult`
      envelope ``place_sheet`` consumes — ``views`` map 1:1 (the SAME
      :class:`DrawingViewResult` shape, so a placed assembly view IS a placed part
      view to the composer), ``assembly_error`` rides the ``part_error`` channel
      (NO instance produced a body → every placed view a typed VIEW-FAILED
      placeholder inside a 200), and ``dimensions`` are measured on the same solved
      body (one that cannot be is that dimension's typed error). ``part_id`` /
      ``tree_version`` echo the request's inherited part fields (documents
      fills them with the assembly's id/version;
      the composer never reads them). The richer solve context
      (``instance_errors`` / ``mate_errors`` / ``status``) has no envelope slot
      here — a bad instance is DROPPED from the projection by
      :func:`evaluate_assembly_drawing_views` (the rest still project), and the
      full context stays queryable via ``POST /drawing/assembly/evaluate``.

    Total — never raises for an evaluation outcome (both branches are total), so
    a failing solve / bodyless instance composes typed failed views, never a 500.
    """
    if request.assembly is None:
        return evaluate_drawing_views(request)
    assembly_result, dimensions, omitted = _project(
        EvaluateAssemblyDrawingViewsRequest(
            assembly=request.assembly,
            views=request.views,
            scale=request.scale,
            view_scales=request.view_scales,
        ),
        request.dimensions,
    )
    return EvaluateDrawingViewsResult(
        part_id=request.part_id,
        tree_version=request.tree_version,
        views=assembly_result.views,
        dimensions=dimensions,
        part_error=assembly_result.assembly_error,
        part_incomplete=_assembly_incomplete(assembly_result.incomplete, omitted),
        incomplete_parts=joined(assembly_result.incomplete, omitted),
    )
