"""Drawing-view evaluation — part → projected standard views (design §1.2/§4).

The Drawings v1 slice #3 pipeline: turn a part feature tree into its requested
standard drawing views over the wire. A stateless pure function of the request
(RESEARCH §9): same request in, byte-identical projected edges out, in-process AND
across an interpreter restart.

Pipeline (design §1.2):

1. Evaluate the part body ONCE via :func:`geometry.features.evaluate_tree` (reused
   VERBATIM — drawings add NO new part-evaluation path). A part that produces no
   body surfaces as a whole-request ``part_error`` (there is nothing to project).
2. Run exact HLR (:func:`geometry.drawings.project_view`) per requested view. An
   HLR failure on one view (a fragile body, §1.5) becomes THAT view's typed
   ``view_projection_failed`` error — never a 500, never failing the other views.
   A ``flat_pattern`` view (sheet-metal.md §7) instead SKIPS HLR and unfolds the
   sheet-metal body (:func:`geometry.drawings.flat_pattern_view_result`) into the
   SAME :class:`DrawingViewResult` shape (edge_role-tagged outline + bend table);
   a non-sheet-metal body is that view's typed ``flat_pattern_not_sheet_metal``.
3. Map the internal :class:`~geometry.drawings.ProjectedEdge` dataclasses → the
   neutral py-kit DTOs at this boundary. NO OCCT/kernel type crosses (CLAUDE.md).

The internal projection module owns determinism (the canonical edge order); this
module only orchestrates ``evaluate_tree`` + ``project_view`` and translates the
result to pure-pydantic DTOs. Mirrors :func:`geometry.assembly.evaluate_assembly`
in shape and error posture (a single part rather than an instance graph).
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import replace

from build123d import Edge, Plane
from loft_wire.drawings import (
    DrawingViewResult,
    EvaluateDrawingViewsRequest,
    EvaluateDrawingViewsResult,
    MeasuredDimensionResult,
    ProjectedPoint,
    ProjectedViewEdge,
    SectionFaceLoop,
    SectionLineResult,
    SectionViewParams,
    ViewProjection,
    ViewScale,
)
from loft_wire.features import (
    DatumPlaneRef,
    EdgeSignature,
    EvaluateTreeRequest,
    FeatureError,
    GeomRef,
)
from loft_wire.incomplete import incomplete_part
from loft_wire.materials import (
    MaterialAssignment,
    material_of,
    resolve_body_material,
)

from geometry.drawings.anchor import BodyNaming, body_naming
from geometry.drawings.flat_pattern import FLAT_PATTERN_VIEW, flat_pattern_view_result
from geometry.drawings.house import (
    ELEVATION_DIRECTIONS,
    HouseFacts,
    elevation_dimensions,
    house_facts,
    house_view_kind,
    plan_view_result,
    standard_direction,
)
from geometry.drawings.layout import ViewKey, view_key
from geometry.drawings.measure import measure_dimension_dto
from geometry.drawings.measure_holes import hole_features
from geometry.drawings.project import (
    Point2D,
    ProjectedEdge,
    ViewDirection,
    ViewProjectionError,
    project_view,
)
from geometry.drawings.seam_lines import measured_by
from geometry.drawings.section import (
    SectionEmptyError,
    SectionLoop2D,
    SectionMissesBodyError,
    SectionPlaneNotPrincipalError,
    section_cut,
)
from geometry.drawings.section_line import line_section
from geometry.drawings.section_refs import SectionEdges, hole_rims, section_edges
from geometry.features import TreeEvaluation, evaluate_tree
from geometry.kernel.datum import DATUM_PLANES
from geometry.kernel.types import BodyShape

#: The section view projection kind (drawings-section.md v1) — like ``flat_pattern``
#: it is NOT one of the third-angle quartet: it has its OWN evaluate + compose branch.
SECTION_VIEW = "section"


def _part_no_body_error(evaluation: TreeEvaluation) -> FeatureError:
    """The whole-request error for a part that evaluated to no body (design §4).

    Surfaces the first failed feature's own error when present (e.g.
    ``profile_not_closed``), else the honest ``no_body`` — a sketch-only / empty
    tree. Mirrors ``geometry.assembly.evaluate._part_no_body_error`` for the
    single part a drawing view references.
    """
    failed = next(
        (
            f
            for f in evaluation.result.features
            if f.status == "error" and f.error is not None
        ),
        None,
    )
    if failed is not None and failed.error is not None:
        return failed.error
    return FeatureError(
        code="no_body",
        message=(
            "This part has no body yet, so there is nothing to draw. Open the part "
            "and add a feature that makes one."
        ),
    )


def _to_point(point: Point2D) -> ProjectedPoint:
    """Internal 2D point → the neutral boundary point DTO (no kernel type)."""
    return ProjectedPoint(x_mm=point.x, y_mm=point.y)


def projected_edge_dto(
    edge: ProjectedEdge,
    rims: Sequence[bool | None] = (),
    walls: Sequence[bool] = (),
) -> ProjectedViewEdge:
    """Map one internal projected-edge dataclass → the neutral boundary DTO.

    *rims* / *walls* say, for each edge of the projected shape, whether it is a hole's
    rim and whether it is the wall of a sectioned bore or boss."""
    source = edge.source_index
    return ProjectedViewEdge(
        primitive=edge.primitive,
        visible=edge.visible,
        start=_to_point(edge.start),
        end=_to_point(edge.end),
        midpoint=_to_point(edge.midpoint),
        center=_to_point(edge.center) if edge.center is not None else None,
        radius=edge.radius,
        points=[_to_point(p) for p in edge.points],
        # Provenance (design §3.3): the shipped EdgeSignature crosses the boundary
        # verbatim (it is already a py-kit type), so a pick on a dimensionable edge
        # yields a ref that resolves + measures directly. `source_edge` is None for
        # silhouette/free-form/ambiguous edges (un-dimensionable, §1.5).
        source_edge=edge.source_edge,
        dimensionable=edge.dimensionable,
        # The model→projected endpoint correspondence (design §3.3) captured before
        # `start`/`end` were canonicalised — lets a picked projected end name the
        # correct model `end_a`/`end_b` without the caller re-projecting.
        start_is_end_a=edge.start_is_end_a,
        hole_rim=rims[source] if source is not None and source < len(rims) else None,
        round_wall=source is not None and source < len(walls) and walls[source],
        whole_start=None if edge.whole is None else _to_point(edge.whole[0]),
        whole_end=None if edge.whole is None else _to_point(edge.whole[1]),
    )


def drawn_edges_by_view(
    views: list[DrawingViewResult],
) -> dict[ViewKey, list[EdgeSignature]]:
    """The MODEL edges each projected view actually draws, keyed by projection.

    Provenance the projector already computed (``ProjectedViewEdge.source_edge``,
    design §3.3), collected once per request. It is the set a user could have PICKED
    in that view, which is what makes the tier-3 circle re-anchor honest rather than a
    coin flip (QA-3, :func:`geometry.drawings.anchor.resolve_anchor_edge`): a
    thickness edit slides a bore's rim along its own axis, and the two rims of a
    through hole are congruent — but the projector emits the drawn curve once, from
    the edge the viewer sees. Silhouette / un-tied edges carry no signature and simply
    do not appear here.
    """
    drawn: dict[ViewKey, list[EdgeSignature]] = {}
    for result in views:
        if result.error is not None:
            continue
        drawn[view_key(result.view, result.view_id)] = [
            edge.source_edge for edge in result.edges if edge.source_edge is not None
        ]
    return drawn


def _measure_dimensions(
    body: BodyShape,
    request: EvaluateDrawingViewsRequest,
    drawn_by_view: dict[ViewKey, list[EdgeSignature]],
    naming: BodyNaming | None = None,
    frames: dict[ViewKey, ViewDirection] | None = None,
    sections: dict[ViewKey, SectionEdges] | None = None,
) -> list[MeasuredDimensionResult]:
    """Measure every requested dimension off the SAME exact body (design §3/§5).

    A hole callout reads a Hole feature's own Ø and depth (``holes``) while the
    geometry agrees (:mod:`geometry.drawings.measure_holes`).

    Each dimension is measured in request order against ``body`` in its tagged
    ``view`` (which supplies ONLY the §3.2 foreshortening frame — the value is
    model-true regardless, design §3.1). A per-dimension resolution failure is
    folded onto that dimension's typed error channel by ``measure_dimension_dto``
    (``subshape_unresolved`` / ``subshape_ambiguous`` / ``dimension_wrong_type``) —
    never a raise, never failing the other dimensions or the projected views. The
    ``id`` correlation token is echoed straight back for client mapping.

    ``drawn_by_view`` hands each dimension the model edges ITS OWN view draws
    (:func:`drawn_edges_by_view`) — used only by the tier-3 circle re-anchor, and
    never by a measured value. ``naming`` (the part's persistent names) lets a
    reference follow an edge a resize carried elsewhere (QA-DRAWING-DIMS-DURABLE).
    ``sections`` holds the edges each section view's plane made, for the dimensions on
    that view.
    """
    holes = hole_features(request.features)

    def naming_in(view: ViewKey) -> BodyNaming | None:
        section = (sections or {}).get(view)
        return naming if naming is None else replace(naming, section=section)

    return [
        MeasuredDimensionResult(
            id=item.id,
            view=item.view,
            measured=measure_dimension_dto(
                body,
                item.dimension,
                item.view,
                drawn_by_view.get(view_key(item.view, item.view_id), ()),
                naming_in(view_key(item.view, item.view_id)),
                (frames or {}).get(view_key(item.view, item.view_id)),
                holes,
            ),
        )
        for item in request.dimensions
    ]


def _to_section_loop(loop: SectionLoop2D) -> SectionFaceLoop:
    """Internal 2D section loop → the neutral boundary DTO (no kernel type)."""
    return SectionFaceLoop(
        outer=[_to_point(p) for p in loop.outer],
        holes=[[_to_point(p) for p in hole] for hole in loop.holes],
        body=loop.body,
    )


def _resolve_section_plane(
    ref: GeomRef, evaluation: TreeEvaluation
) -> Plane | FeatureError:
    """Resolve a section view's cutting-plane reference to a concrete plane (§1).

    Reuses the SAME datum machinery a sketch's plane reference resolves through
    (drawings-section.md §1, DRY): a :class:`DatumPlaneRef` maps by name through the
    shipped ``DATUM_PLANES``; a :class:`FeatureRef` looks the datum feature's already-
    resolved plane up in ``evaluation.datum_planes`` (populated by ``evaluate_tree`` —
    never a re-resolution). A ref that does not resolve to a datum plane of this prefix
    (deleted / retargeted / a non-datum feature) is a typed ``subshape_unresolved`` (§7
    — the topological-naming honesty contract), never a wrong plane.
    """
    if isinstance(ref, DatumPlaneRef):
        return DATUM_PLANES[ref.plane]
    plane = evaluation.datum_planes.get(ref.feature_id)
    if plane is None:
        return FeatureError(
            code="subshape_unresolved",
            message=(
                "The section's cutting plane is missing, suppressed or failed. "
                "Pick an origin plane, or a plane parallel to one."
            ),
            upstream_feature_id=ref.feature_id,
        )
    return plane


def section_view_result(
    evaluation: TreeEvaluation,
    params: SectionViewParams | None,
    scale: ViewScale,
    scale_value: float,
    naming: BodyNaming | None = None,
    frames: dict[ViewKey, ViewDirection] | None = None,
    sections: dict[ViewKey, SectionEdges] | None = None,
    keep_seam: Callable[[Edge], bool] | None = None,
) -> DrawingViewResult:
    """Build the ``section`` :class:`DrawingViewResult` for an evaluated part (§2).

    ``frames``, when given, receives the frame the cut is drawn in (a cut-line
    section looks along its own sight, not down the top view), so a dimension
    on the section measures horizontal / vertical in the frame the user sees.
    ``sections``, when given, receives the references of its edges
    (:mod:`geometry.drawings.section_refs`), so a dimension on the section resolves.

    Resolves the cutting plane (§1), cuts the eye-side half through the shipped
    disjoint-tolerant boolean (:func:`geometry.drawings.section.section_cut`), projects
    the remaining behind-geometry through the shipped HLR seam with the derived STANDARD
    view direction (§3) — filtered to VISIBLE edges (a section omits hidden lines, §3) —
    and carries the canonical cross-section loops for the compose layer to hatch (§5).
    Total — never raises for a modelling outcome: a missing plane param, a non-principal
    normal, a plane that misses / swallows the body, an unresolved datum ref, or an HLR
    failure each become this view's typed error (drawings-section.md §7).
    """
    if params is None:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=FeatureError(
                code="section_params_missing",
                message=(
                    "This section view has no cutting plane. Edit the view and "
                    "pick one."
                ),
            ),
        )
    if evaluation.body is None:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=_part_no_body_error(evaluation),
        )
    bodies = list(evaluation.bodies.values())
    line: SectionLineResult | None = None
    try:
        if params.cut_line is not None:
            drawn = line_section(
                evaluation.body,
                params.cut_line,
                params.label or "A",
                flip=params.flip,
                scale=scale_value,
                bodies=bodies,
                naming=naming,
            )
            if isinstance(drawn, FeatureError):
                return DrawingViewResult(view=SECTION_VIEW, scale=scale, error=drawn)
            cut, line = drawn
        else:
            assert params.plane is not None  # the DTO holds exactly one cutter
            resolved = _resolve_section_plane(params.plane, evaluation)
            if isinstance(resolved, FeatureError):
                return DrawingViewResult(view=SECTION_VIEW, scale=scale, error=resolved)
            cut = section_cut(
                evaluation.body,
                resolved,
                flip=params.flip,
                scale=scale_value,
                bodies=bodies,
            )
    except SectionPlaneNotPrincipalError as exc:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=FeatureError(code="section_plane_not_principal", message=str(exc)),
        )
    except SectionMissesBodyError as exc:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=FeatureError(code="section_plane_misses_body", message=str(exc)),
        )
    except SectionEmptyError as exc:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=FeatureError(code="section_empty", message=str(exc)),
        )

    if naming is None:
        naming = body_naming(evaluation.body, evaluation.face_names())
    refs = section_edges(
        evaluation.body,
        cut.remaining,
        cut.faces,
        cut.axis,
        cut.offset,
        naming.identities,
        naming.signatures,
    )
    try:
        projection = project_view(
            cut.remaining,
            cut.view,
            scale=scale_value,
            edge_signatures=refs.signatures,
            keep_seam=keep_seam,
        )
    except ViewProjectionError as exc:
        return DrawingViewResult(
            view=SECTION_VIEW,
            scale=scale,
            error=FeatureError(code="view_projection_failed", message=str(exc)),
        )
    if frames is not None:
        frames[SECTION_VIEW] = cut.view
    if sections is not None:
        sections[SECTION_VIEW] = refs
    # A section view conventionally OMITS hidden lines (design §3) — the interior is
    # now exposed, so dashed occluded edges only add noise. Keep visible edges only.
    return DrawingViewResult(
        view=SECTION_VIEW,
        scale=scale,
        edges=[
            projected_edge_dto(e, refs.hole_rims, refs.round_walls)
            for e in projection.visible_edges
        ],
        section_faces=[_to_section_loop(lp) for lp in cut.loops],
        section_line=line,
        # Documents resolves an unlabelled section's letter on read; a bare
        # request (a test, the API) falls back to A.
        section_label=params.label or "A",
        error=None,
    )


def _part_mass(
    evaluation: TreeEvaluation, materials: MaterialAssignment | None
) -> tuple[str | None, float | None]:
    """The part's material name(s) and measured mass; None where unknown.

    One body without a material leaves the part's material unsaid: naming only the
    others would order the whole part in them. (Its mass is unknown already.)"""
    if materials is None:
        return None, None
    names: list[str] = []
    for body in evaluation.bodies:
        material = material_of(materials, resolve_body_material(materials, body))
        if material is None:
            return None, None
        name = material.name
        if name not in names:
            names.append(name)
    properties = evaluation.result.properties
    return " / ".join(names) or None, None if properties is None else properties.mass_g


def _house_view(
    view: ViewProjection,
    house: str,
    body: BodyShape,
    evaluation: TreeEvaluation,
    facts: HouseFacts | None,
    naming: BodyNaming,
    scale: ViewScale,
    keep_seam: Callable[[Edge], bool],
) -> DrawingViewResult:
    """A house view (HOUSE-DRAWINGS): the plan's cut, an elevation's visible
    lines (a builder's elevation draws no hidden lines), each with its automatic
    dimensions; a ``materials`` schedule view has no geometry at all."""
    scale_value = scale.numerator / scale.denominator
    if house == "materials" or facts is None:
        return DrawingViewResult(view=view, scale=scale)
    if house == "plan":
        return plan_view_result(evaluation.bodies, facts, scale, scale_value)
    try:
        projection = project_view(
            body,
            ELEVATION_DIRECTIONS[view],
            scale=scale_value,
            edge_signatures=naming.signatures,
            keep_seam=keep_seam,
        )
    except ViewProjectionError as exc:
        return DrawingViewResult(
            view=view,
            scale=scale,
            error=FeatureError(code="view_projection_failed", message=str(exc)),
        )
    return DrawingViewResult(
        view=view,
        scale=scale,
        edges=[projected_edge_dto(e) for e in projection.visible_edges],
        auto_dimensions=elevation_dimensions(facts, view, scale_value),
    )


def evaluate_drawing_views(
    request: EvaluateDrawingViewsRequest,
) -> EvaluateDrawingViewsResult:
    """Project a part into its requested standard drawing views + measure its
    dimensions (design §1.2/§3).

    Evaluates the part body ONCE (``evaluate_tree``) then runs exact HLR per
    requested view AND measures each requested dimension off that SAME exact body
    (model-true, design §3.1). Total — never raises for an evaluation outcome: a
    body-less part is a whole-request ``part_error`` (empty ``views`` +
    ``dimensions``), a per-view HLR failure is that view's typed
    ``view_projection_failed`` (the rest still project), and a per-dimension
    resolution failure is that dimension's typed error (the rest still measure).
    Deterministic (RESEARCH §9): byte-identical projected edges + measured values
    for the same request, in-process and across an interpreter restart.
    """
    evaluation = evaluate_tree(
        EvaluateTreeRequest(
            part_id=request.part_id,
            tree_version=request.tree_version,
            features=request.features,
            materials=request.part_materials,
        )
    )
    if evaluation.body is None:
        return EvaluateDrawingViewsResult(
            part_id=request.part_id,
            tree_version=request.tree_version,
            views=[],
            part_error=_part_no_body_error(evaluation),
            part_incomplete=incomplete_part(evaluation.result),
        )

    body = evaluation.body
    # The part's persistent naming, built ONCE: every standard view hands out the
    # pick-side signature (adjacency + history name) as its edges' provenance, and
    # every dimension resolves through it — so a dimension follows its edge through
    # a resize the way a joint or a fillet does (QA-DRAWING-DIMS-DURABLE).
    naming = body_naming(
        body,
        evaluation.face_names(),
        evaluation.described_face_names(),
        {("", str(k)): v for k, v in hole_features(request.features).items()},
    )
    views: list[DrawingViewResult] = []
    frames: dict[ViewKey, ViewDirection] = {}
    sections: dict[ViewKey, SectionEdges] = {}
    rims = hole_rims(body)
    keep_seam = measured_by(request.dimensions)
    # The house views (HOUSE-DRAWINGS) read the bodies by their plugin roles,
    # once per request, and only when the sheet has one.
    facts: HouseFacts | None = None
    for index, view in enumerate(request.views):
        # An exact rational scale (both terms >= 1): the strictly-positive float
        # project_view multiplies every coordinate by. A view may have its own.
        scale = request.view_scales.get(index, request.scale)
        scale_value = scale.numerator / scale.denominator
        house = house_view_kind(view)
        if house is not None:
            if facts is None and house != "materials":
                facts = house_facts(evaluation.bodies, request.members)
            views.append(
                _house_view(
                    view, house, body, evaluation, facts, naming, scale, keep_seam
                )
            )
            continue
        if view == FLAT_PATTERN_VIEW:
            # A flat_pattern view SKIPS HLR (sheet-metal.md §7): it unfolds the
            # sheet-metal body and feeds the edge_role-tagged outline + bend table
            # straight into the SAME DrawingViewResult shape. Non-sheet-metal /
            # unresolvable-bend cases are that view's typed error (handled inside).
            views.append(flat_pattern_view_result(evaluation, scale))
            continue
        if view == SECTION_VIEW:
            # A section view (drawings-section.md §2) resolves its cutting plane, cuts
            # the eye-side half, then projects the behind-geometry through the SAME HLR
            # seam with the derived standard direction (no frame refactor, §3) — its
            # own evaluate arm, mirroring flat_pattern. Handled entirely inside. Each
            # section view reads ITS OWN params from the per-view `section_params` map
            # (keyed by this view's index into `views`, §1) — the level-correct wire
            # that binds params to a specific view; a section view with no entry is a
            # typed `section_params_missing` inside `section_view_result`.
            cut_frame: dict[ViewKey, ViewDirection] = {}
            cut_edges: dict[ViewKey, SectionEdges] = {}
            section = section_view_result(
                evaluation,
                request.section_params.get(index),
                scale,
                scale_value,
                naming,
                cut_frame,
                cut_edges,
                keep_seam,
            )
            if index < len(request.view_ids):
                section.view_id = request.view_ids[index]
            key = view_key(SECTION_VIEW, section.view_id)
            if SECTION_VIEW in cut_frame:
                frames[key] = cut_frame[SECTION_VIEW]
            if SECTION_VIEW in cut_edges:
                sections[key] = cut_edges[SECTION_VIEW]
            views.append(section)
            continue
        try:
            projection = project_view(
                body,
                standard_direction(view),
                scale=scale_value,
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
    material, mass_g = _part_mass(evaluation, request.part_materials)
    return EvaluateDrawingViewsResult(
        part_id=request.part_id,
        tree_version=request.tree_version,
        material=material,
        mass_g=mass_g,
        views=views,
        dimensions=_measure_dimensions(
            body, request, drawn_edges_by_view(views), naming, frames, sections
        ),
        part_error=None,
        part_incomplete=incomplete_part(evaluation.result),
    )
