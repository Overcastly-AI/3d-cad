"""Geometry REST API (``/api/v1``) — thin, typed shell over the kernel layer.

Kernel code stays in :mod:`geometry.kernel`; this module only translates
between HTTP and DTOs. Endpoints are sync ``def`` on purpose: kernel work is
CPU-bound and runs on the threadpool, keeping the event loop free. The arq
queue path (``geometry.worker``) calls the same core function.

ADMISSION CONTROL (``dependencies=[ADMISSION_CONTROL]``, docs/PERF.md CONC-2).
"Keeping the event loop free" was never the constraint: OCP does not release
the GIL, so the threadpool gave concurrency in NAME only — a worker held at
1.05-1.15 cores with 1, 2, 4 and 8 requests in flight, and sixteen simultaneous
evaluates all finished within 0.4 s of each other at ~40 s. Every OCCT route
below therefore queues behind :class:`py_kit.admission.AdmissionGate`: at most
``ADMISSION_CONCURRENCY`` (default 1, the worker's real core count) inside at a
time, the rest in order (sketch work first: :mod:`geometry.admission_kinds`), and
an honest 503 + ``Retry-After`` past the bound instead of admitting work that
cannot finish.

THREE ROUTES ARE DELIBERATELY NOT GATED, and the exemptions are the interesting
part of the design:

* ``/meshes/{id}`` — an object-store read, not kernel work. Queueing a 3 ms
  artifact fetch behind a 40 s rebuild would make the *cheapest* thing in the
  product the slowest, and it consumes none of the resource the gate protects.
* ``/warm`` and ``/warm/cancel`` — they only enqueue onto the warm scheduler
  and return; the speculation itself runs on that scheduler's own bounded
  thread. Gating them would queue the *scheduling*, i.e. make a prefetch wait
  for the very rebuild it exists to get ahead of. (The warm's CPU still
  competes with admitted work — that is CONC-6, and it is the warm scheduler's
  bound to fix, not this one's.)
"""

from collections.abc import Callable, Sequence
from copy import deepcopy
from functools import partial
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response
from loft_wire.appearance_resolve import (
    ResolveAppearancesRequest,
    ResolvedAppearances,
)

# Media types, filename rule, and the shared OpenAPI responses blocks live in
# py-kit (single source of truth, shared with the gateway proxy).
from loft_wire.assemblies import (
    MAX_INTERFERENCE_INSTANCES,
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    ExportAssemblyRequest,
    InterferenceResult,
    assembly_export_filename,
    count_leaf_instances,
)
from loft_wire.body_names import solid_names
from loft_wire.component_patterns import PatternCountsResult
from loft_wire.cut_list import BodyExtentsResult
from loft_wire.drawing_export import DRAWING_INCOMPLETE
from loft_wire.drawings import (
    ARTIFACT_MEDIA_TYPES,
    Annotation,
    ComposeDrawingRequest,
    ComposedSheet,
    DrawingDimensionInput,
    EvaluateAssemblyDrawingViewsRequest,
    EvaluateAssemblyDrawingViewsResult,
    EvaluateDrawingViewsRequest,
    EvaluateDrawingViewsResult,
    FlatPatternDxfRequest,
    SheetFitResult,
    SheetLayout,
    SheetPoint,
    SheetViewPlacement,
    ViewScale,
    artifact_filename,
    flat_pattern_filename,
)
from loft_wire.edge_preview import (
    BlendPreviewRequest,
    BlendPreviewResult,
    EdgePreviewRequest,
    EdgePreviewResult,
)
from loft_wire.features import (
    EvaluateTreeRequest,
    EvaluateTreeResult,
    ExportTreeRequest,
    WarmCancelRequest,
    WarmTreeRequest,
    WarmTreeResult,
    export_tree_filename,
)
from loft_wire.geometry import (
    EXPORT_MEDIA_TYPES,
    GLB_MEDIA_TYPE,
    PROPERTIES_HEADER,
    export_filename,
    export_responses,
    tessellate_responses,
)
from loft_wire.incomplete import (
    INCOMPLETE_HEADER,
    incomplete_headers,
    incomplete_part,
    partial_filename,
    parts_headers,
    with_incomplete_header,
)
from loft_wire.measure import MeasureRequest, MeasureResult
from loft_wire.omitted_occurrences import (
    OMITTED_OCCURRENCES_HEADER,
    assembly_export_responses,
    encode_omitted_header,
)
from loft_wire.overlay import OverlayRequest, OverlayResult
from loft_wire.ref_names import RefNamesReport
from loft_wire.rib_preview import RibPreviewRequest, RibPreviewResult
from loft_wire.sketch import (
    Point2D,
    SketchDefinition,
    SketchEditRequest,
    SketchEditResult,
    SketchEntity,
)
from loft_wire.sketch_check import SketchCheckResult
from loft_wire.sketch_corner import (
    SketchChamferRequest,
    SketchCornerResult,
    SketchFilletRequest,
)
from loft_wire.sketch_offset_mirror import (
    SketchChainOffsetRequest,
    SketchChainOffsetResult,
    SketchMirrorRequest,
    SketchMirrorResult,
    SketchOffsetRequest,
    SketchOffsetResult,
)
from loft_wire.step_import import (
    StepAssemblyImportRequest,
    StepAssemblyImportResult,
)
from py_kit.admission import ADMISSION_CONTROL
from py_kit.errors import ClientGoneError, NotFoundError, ValidationApiError

from geometry.appearance import place, resolve_appearances
from geometry.assembly import (
    AssemblyExportError,
    check_interference,
    count_patterns,
    evaluate_assembly,
    export_assembly_reporting,
    import_step_assembly,
)
from geometry.blend_preview import evaluate_blend_preview
from geometry.body_extents import evaluate_body_extents
from geometry.callers import Caller, evaluate_caller
from geometry.drawing_store import (
    drawing_artifact_key,
    fetch_drawing_artifact,
    store_drawing_artifact,
)
from geometry.drawings import (
    FlatPatternExportError,
    compose_drawing_evaluation,
    evaluate_assembly_drawing_views,
    evaluate_drawing_views,
    place_sheet,
    serialize_dxf,
    serialize_flat_pattern_dxf,
    serialize_pdf,
    serialize_svg,
    thread_schedule_rows,
)
from geometry.drawings.fit import fit_sheet
from geometry.drawings.print_gaps import gaps_sentence, print_gaps
from geometry.edge_preview import evaluate_edge_preview
from geometry.faults import unexpected_query_failure
from geometry.features import evaluate_tree, tree_no_body_error
from geometry.features.evaluate import EvaluationDroppedError, tree_has_twist
from geometry.features.ref_backfill import ref_names_report
from geometry.kernel import (
    ImportNoSolidError,
    ImportParseError,
    ImportParseTimeoutError,
    ImportResponseTooLargeError,
    ImportTooManyProductsError,
    MeshExportNotManifoldError,
    MeshExportTooDenseError,
    evaluate_export,
    evaluate_tessellation,
    export_solid,
)
from geometry.measure import evaluate_measure
from geometry.mesh_store import fetch_mesh_glb
from geometry.overlay import evaluate_overlay
from geometry.rib_preview import evaluate_rib_preview
from geometry.schemas import ExportRequest, TessellateRequest, TessellationMetadata
from geometry.sketch import (
    SketchEditError,
    chamfer_sketch,
    extend_sketch,
    fillet_sketch,
    mirror_sketch,
    offset_sketch,
    trim_sketch,
)
from geometry.sketch.offset_edit import chain_offset_sketch
from geometry.sketch.overdefined import diagnose_overdefinition
from geometry.sketch.solver import SketchDefinitionError
from geometry.warm import warm_scheduler, warm_work

router = APIRouter(prefix="/api/v1", tags=["geometry"])

_TESSELLATE_RESPONSES = tessellate_responses(
    "Binary glTF (GLB) mesh of the requested shape. The "
    f"`{PROPERTIES_HEADER}` header carries `TessellationMetadata` "
    "as compact JSON (see `POST /api/v1/tessellate/meta` for the "
    "same payload as a typed JSON body)."
)

_EXPORT_RESPONSES = export_responses(
    "The exported CAD file: STEP AP214 part 21 (`model/step`, exact B-rep, "
    "mm), binary STL (`model/stl`, faceted mesh, mm), 3MF (`model/3mf`, "
    "faceted mesh in an OPC package that DECLARES millimeters and carries one "
    "object per body) or binary glTF (`model/gltf-binary`, faceted mesh in "
    "**meters and Y-up** per the glTF spec — the same payload the viewport is "
    "served). `Content-Disposition` carries the suggested download filename. "
    "Byte-deterministic: identical requests produce identical files."
)

_TREE_EXPORT_RESPONSES = with_incomplete_header(deepcopy(_EXPORT_RESPONSES))

_ASSEMBLY_EXPORT_RESPONSES = with_incomplete_header(
    assembly_export_responses(
        "The exported assembly file, in the same four formats as a part, differing "
        "in how much assembly structure they keep: STEP AP214 part 21 "
        "(`model/step`, exact B-rep) with INSTANCED product structure — each "
        "instance a named occurrence of its part at its solved world placement; "
        "3MF (`model/3mf`) with one NAMED OBJECT per instance; STL (`model/stl`) "
        "and binary glTF (`model/gltf-binary`, meters and Y-up) as one faceted "
        "compound with placements baked in. `Content-Disposition` carries the "
        "suggested download filename; `X-Loft-Omitted-Occurrences` names the "
        "occurrences left out because their part produced no body. "
        "Byte-deterministic: identical requests produce identical files."
    )
)


@router.post(
    "/tessellate",
    response_class=Response,
    responses=_TESSELLATE_RESPONSES,
    dependencies=[ADMISSION_CONTROL],
)
def tessellate(request: TessellateRequest) -> Response:
    """Build a parametric shape, tessellate it, return the GLB mesh."""
    glb, metadata = evaluate_tessellation(request)
    return Response(
        content=glb,
        media_type=GLB_MEDIA_TYPE,
        headers={PROPERTIES_HEADER: metadata.model_dump_json()},
    )


@router.post(
    "/tessellate/meta",
    dependencies=[ADMISSION_CONTROL],
)
def tessellate_meta(request: TessellateRequest) -> TessellationMetadata:
    """JSON twin of ``/tessellate``: mass properties + mesh stats, no mesh."""
    _glb, metadata = evaluate_tessellation(request)
    return metadata


@router.post(
    "/evaluate",
    dependencies=[Depends(evaluate_caller), ADMISSION_CONTROL],
)
def evaluate(
    request: EvaluateTreeRequest, caller: Annotated[Caller, Depends(evaluate_caller)]
) -> EvaluateTreeResult:
    """Evaluate an ordered feature-tree prefix (feature-tree design §4).

    Stateless: documents sends the full ordered, validated, current-version
    feature list (rollback bar already applied); the response is per-feature
    statuses plus object-storage artifact references. A feature that fails is
    ``error``; a later one that needs it is ``skipped`` with
    ``waiting_for_feature``, and the rest still build (RESEARCH §39). A feature
    failure is a **200 with per-feature errors**; the py-kit error envelope
    stays reserved for transport/validation failures of this call itself.
    """
    # The one route that stops when its caller leaves (:mod:`geometry.callers`).
    try:
        return evaluate_tree(request, dropped=caller.nobody_waits).result
    except EvaluationDroppedError as exc:
        raise ClientGoneError(str(exc)) from exc


@router.post(
    "/ref-names",
    dependencies=[ADMISSION_CONTROL],
)
def ref_names(request: EvaluateTreeRequest) -> RefNamesReport:
    """History names for a tree's stored picks that lack them
    (DESIGN-INTENT-BACKFILL; RESEARCH §14, "Backfill").

    Reports one outcome per stored face or edge reference of the WHOLE request,
    noted while each feature was built, so a part that was just evaluated is
    answered from the rebuild cache and anything else is built first. A name
    is reported only for a reference the strict signature tier matches to
    exactly one subshape whose name alone pins it back (the round trip);
    never from the durable, adjacent or named tiers. Stateless and read-only:
    documents decides whether to write, under its part-row lock.
    """
    return ref_names_report(request)


@router.post("/warm")
def warm(request: WarmTreeRequest) -> WarmTreeResult:
    """Speculatively cache a feature-tree prefix. **Publishes nothing.**

    The prefetch route (docs/PERF.md PERF-1b). It returns as soon as the work is
    QUEUED — the warm itself runs on the worker's single speculation thread — and
    its reply carries no geometry at all (:class:`WarmTreeResult`), because the
    one thing a speculative rebuild must never become is an answer. All it can do
    is leave an evaluator checkpoint under the ordinary content-addressed key, so
    a later *real* request that hashes to the identical prefix resumes there.

    Why it is safe to spend CPU on a guess:

    * **one warm per worker, ever** — :class:`~geometry.rebuild_cache.WarmScheduler`
      holds a single slot, so speculation costs at most one core no matter how
      many clients ask (the reason this is not "an evaluate nobody awaits", which
      would scale the DoS with the client count);
    * **a newer ticket supersedes an older one**, and ``POST /warm/cancel``
      retires one outright — both observed between features, so a warm stops
      within one OCCT call of the editor closing or the travel stop moving;
    * **a spent budget just means a shorter prefix**, which is still a legitimate
      resume point.

    Always a 200 with ``accepted``; a warm has no failure mode a caller could act
    on, since a miss is only ever slower.
    """
    accepted = warm_scheduler().submit(request.ticket, warm_work(request))
    return WarmTreeResult(ticket=request.ticket, accepted=accepted)


@router.post("/warm/cancel")
def warm_cancel(request: WarmCancelRequest) -> WarmTreeResult:
    """Retire a warm ticket (the editor closed, the drag ended, the tab left).

    Prefetch hides latency; it does not reduce work — so the intent going away
    must stop the speculation it funded rather than let it finish out of
    politeness. ``accepted=false`` simply means it had already finished or was
    never running.
    """
    return WarmTreeResult(
        ticket=request.ticket, accepted=warm_scheduler().cancel(request.ticket)
    )


@router.post(
    "/assembly/evaluate",
    dependencies=[ADMISSION_CONTROL],
)
def evaluate_assembly_route(
    request: EvaluateAssemblyRequest,
) -> EvaluateAssemblyResult:
    """Evaluate an assembly to solved placements + shared meshes (design §4).

    Stateless (CLAUDE.md): documents sends the assembly graph — each instance's
    part feature list + authored placement + the ordered mates — and geometry is
    the sole evaluator. Each UNIQUE part is evaluated + tessellated ONCE
    (content-addressed; two instances of a part share one mesh), the mate solver
    produces a solved world :class:`Placement` per instance, and the response
    carries per-instance ``{shared mesh id, solved placement}`` + an analytic
    combined mass-property roll-up. The SOLVED transform is applied at RENDER
    time (per-instance transform over the shared mesh), never baked into the GLB.

    A bad part / mate / solve is a **200 with a typed per-entry error or a
    non-``well_constrained`` status** (mirroring ``/evaluate``'s strict-prefix
    posture, §4.3); the py-kit envelope stays reserved for transport/validation
    failures of this call itself.
    """
    return evaluate_assembly(request)


@router.post(
    "/assembly/pattern-counts",
    dependencies=[ADMISSION_CONTROL],
)
def assembly_pattern_counts_route(
    request: EvaluateAssemblyRequest,
) -> PatternCountsResult:
    """How many each component pattern of the assembly places (ASM-A3).

    A hole-driven pattern's count is the driving part's hole count, which only
    an evaluation knows; the gateway asks here so the bill of materials and the
    instance bound count every copy. Every pattern at every level, once each,
    with its count per seed (the seed included) or the typed reason it places
    none. The same solve as ``/assembly/evaluate``, so the counts are exactly
    what evaluation places.
    """
    return count_patterns(request)


@router.post(
    "/assembly/interference",
    dependencies=[ADMISSION_CONTROL],
)
def assembly_interference_route(
    request: EvaluateAssemblyRequest,
) -> InterferenceResult:
    """Detect interfering instance pairs in a solved assembly (design §4).

    Stateless (CLAUDE.md): documents sends the SAME assembly graph the evaluate
    route takes; geometry solves it through the identical pipeline
    (``solve_assembly`` — each unique part evaluated once, the mate graph solved
    to per-instance world placements), then runs a pairwise ``BRepAlgoAPI_Common``
    over the solved world-placed instance bodies. The response is the clash list
    ``[{instance_a, instance_b, overlap_volume_mm3}]`` (each unordered pair once,
    a merely-touching pair reported as NO clash) plus the solve's own status /
    diagnosis / per-mate errors. A non-overlapping assembly is ``clashes: []``.
    O(N²) over bodied instances (accepted v1 bound; broad-phase AABB pre-filter is
    the v2 follow-up).

    **Per-request work bound (audit G2):** because the scan is quadratic, this
    route enforces a TIGHTER instance ceiling than the parse-time
    ``MAX_ASSEMBLY_INSTANCES`` — ``MAX_INTERFERENCE_INSTANCES`` (~19,900
    pairwise exact booleans at the cap; the constant's rationale comment in
    :mod:`loft_wire.assemblies` documents the N² math). Over the cap is a
    typed 422 ``interference_too_many_instances``, never an unbounded scan.
    Cross-field (route-specific, not a property of the shared request model),
    so it is a handler check rather than a Field constraint.

    A bad part / mate / solve is a **200 with a typed status / diagnosis and a
    (possibly empty) clash list** (mirroring ``/assembly/evaluate``'s never-500
    posture, §4.3); the py-kit envelope stays reserved for transport/validation
    failures of this call itself.
    """
    # A sub-assembly counts by the parts it places: those are what get paired.
    placed_parts = count_leaf_instances(
        request.instances, request.patterns, request.mirrors
    )
    if placed_parts > MAX_INTERFERENCE_INSTANCES:
        raise ValidationApiError(
            f"Interference can be checked on at most {MAX_INTERFERENCE_INSTANCES} "
            f"parts at once, and this assembly places {placed_parts}. Suppress some "
            "components, or check a sub-assembly on its own.",
            code="interference_too_many_instances",
        )
    return check_interference(request)


@router.post(
    "/assembly/export",
    response_class=Response,
    responses=_ASSEMBLY_EXPORT_RESPONSES,
    dependencies=[ADMISSION_CONTROL],
)
def export_assembly_route(request: ExportAssemblyRequest) -> Response:
    """Evaluate an assembly and export it as ONE multi-instance CAD download.

    Stateless (CLAUDE.md): documents sends the assembly graph (the SAME
    ``EvaluateAssemblyRequest`` fields the evaluate route takes, plus the export
    ``format``), geometry solves it through the identical pipeline
    (``solve_assembly`` — each unique part evaluated once, the mate graph solved
    to per-instance world placements), and composes every instance that produced
    a body into a single file. STEP writes **AP214 product structure**: each
    instance is a named PRODUCT at its solved placement, so a re-import recovers
    each part traceable to its instance; STL bakes the placements into one
    faceted compound. Deterministic (RESEARCH §9): the STEP timestamp is pinned
    and the per-occurrence ids canonicalized, so identical requests produce
    byte-identical files.

    An assembly where NO instance produced a body is a clean 422
    ``assembly_export_no_body`` envelope (never a zero-solid file or a 500,
    mirroring ``/export/tree``'s no-body posture, §4.3); a bad part/mate/solve is
    absorbed by the solve into a best-fit placement, not a failure. An assembly
    where SOME occurrences produced no body is still a 200, and the file is
    short, so ``X-Loft-Omitted-Occurrences`` names them by part with their
    counts (ASM-FAILED-PART-API); a file holding every occurrence sends no such
    header. ``X-Loft-Incomplete`` names the parts whose body lacks features that
    failed. Either way the filename ends in ``-partial``. The py-kit
    error envelope stays reserved for transport/validation failures of this call.
    """
    try:
        data, omitted, incomplete = export_assembly_reporting(request)
    except (
        AssemblyExportError,
        MeshExportNotManifoldError,
        MeshExportTooDenseError,
    ) as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    filename = assembly_export_filename(request)
    headers: dict[str, str] = {}
    if omitted is not None:
        headers[OMITTED_OCCURRENCES_HEADER] = encode_omitted_header(omitted)
    if incomplete is not None:
        headers[INCOMPLETE_HEADER] = encode_omitted_header(incomplete)
    if headers:  # the file outlives the screen that explained it
        filename = partial_filename(filename)
    headers["Content-Disposition"] = f'attachment; filename="{filename}"'
    return Response(
        content=data,
        media_type=EXPORT_MEDIA_TYPES[request.format],
        headers=headers,
    )


@router.post(
    "/assembly/import",
    dependencies=[ADMISSION_CONTROL],
)
def import_assembly_route(
    request: StepAssemblyImportRequest,
) -> StepAssemblyImportResult:
    """Read an assembly STEP into its structured product list (BACKLOG P1, §4).

    Stateless (CLAUDE.md): the inverse of ``/assembly/export`` — geometry walks
    the file's AP214 XDE product tree (``STEPCAFControl_Reader`` →
    ``XCAFDoc_ShapeTool``) into N positioned, NAMED products, each surfaced by
    reference: a content-addressed shared presentation mesh + its own mass
    properties (no B-rep / kernel type crosses the boundary). ``has_assembly_
    structure`` is true when the file carried ``NEXT_ASSEMBLY_USAGE_OCCURRENCE``
    product structure; a flat / single-body STEP returns false with one product
    at identity, the backward-compatible signal to fall back to the single-body
    MB-4b import (slice 2 wires that + the documents assembly-document creation).
    Deterministic (RESEARCH §9): units pinned to mm, per-product meshes
    content-addressed.

    A malformed / bodyless / adversarial file is a clean 422
    (``import_parse_failed`` / ``import_no_solid`` / ``import_parse_timeout`` — the
    untrusted XCAF read runs under the SAME killable CPU/wall DoS bound as the
    single-body import, design §6), never a 500 — the same typed taxonomy the
    single-body import uses (design §5). The parse's OUTPUT is bounded too, against
    response amplification (slice-2b security review): ``import_too_many_products``
    (leaf-occurrence count over ``MAX_IMPORT_ASSEMBLY_PRODUCTS``, rejected inside
    the CPU-bounded child) and ``import_response_too_large`` (total emitted
    ``body_step`` bytes over ``MAX_IMPORT_RESPONSE_BYTES``, the absolute bound that
    also catches one large body instanced many times) — both clean 422s. The
    py-kit error envelope stays reserved for transport/validation failures of this
    call itself.
    """
    try:
        return import_step_assembly(request)
    except ImportTooManyProductsError as exc:
        raise ValidationApiError(str(exc), code="import_too_many_products") from exc
    except ImportResponseTooLargeError as exc:
        raise ValidationApiError(str(exc), code="import_response_too_large") from exc
    except ImportParseTimeoutError as exc:
        raise ValidationApiError(str(exc), code="import_parse_timeout") from exc
    except ImportNoSolidError as exc:
        raise ValidationApiError(str(exc), code="import_no_solid") from exc
    except ImportParseError as exc:
        raise ValidationApiError(str(exc), code="import_parse_failed") from exc


@router.post(
    "/drawing/evaluate",
    dependencies=[ADMISSION_CONTROL],
)
def evaluate_drawing_route(
    request: EvaluateDrawingViewsRequest,
) -> EvaluateDrawingViewsResult:
    """Project a part into its requested standard drawing views (design §1.2/§4).

    Stateless (CLAUDE.md): documents sends INTENT — the referenced part's ordered
    feature prefix + the requested standard views (front/top/right/iso) + scale —
    and geometry is the sole evaluator. The part body is evaluated ONCE (reusing
    ``evaluate_tree``), then exact HLR (``HLRBRep_Algo``) runs per requested view,
    yielding per-view canonically-ordered neutral 2D edges (visible = solid, hidden
    = dashed; a hole projects to a real circle a Ø dimension reads off, §1.1). No
    kernel/OCCT type crosses the boundary — the response is pure pydantic.

    A body-less part is a **200 with a whole-request ``part_error``** (empty
    ``views``); a per-view HLR failure is a **200 with that view's typed
    ``view_projection_failed`` error** (the other views still project) — mirroring
    ``/evaluate`` and ``/assembly/evaluate``'s never-500 posture (§1.5/§4.3). The
    py-kit error envelope stays reserved for transport/validation failures of this
    call itself. Identity-free: the gateway owns auth (same posture as
    ``/assembly/evaluate``). Sheet auto-layout, dimension measurement, and SVG
    export are later slices (design §7).
    """
    return evaluate_drawing_views(request)


@router.post(
    "/drawing/assembly/evaluate",
    dependencies=[ADMISSION_CONTROL],
)
def evaluate_assembly_drawing_route(
    request: EvaluateAssemblyDrawingViewsRequest,
) -> EvaluateAssemblyDrawingViewsResult:
    """Project a solved ASSEMBLY into its requested standard drawing views (§7).

    Stateless (CLAUDE.md): documents sends INTENT — the assembly graph (the SAME
    ``EvaluateAssemblyRequest`` the ``/assembly/evaluate`` route takes, reused
    VERBATIM) plus the standard views (front/top/right/iso) + scale — and geometry is
    the sole evaluator. The assembly is solved ONCE (``solve_assembly`` — each unique
    part evaluated once, the mate graph solved to per-instance world placements),
    every bodied instance is placed at its solved pose and composed into one compound,
    then exact HLR (``HLRBRep_Algo``) runs per requested view. The projected edges are
    the SAME neutral :class:`ProjectedViewEdge` shape a part view emits — hidden lines
    dashed exactly where one instance occludes another. No kernel/OCCT type crosses
    the boundary.

    A body-less assembly (no instance produced a body) is a **200 with a whole-request
    ``assembly_error``** (empty ``views``); a bodyless instance is a typed per-instance
    error (dropped, the rest still project); a per-view HLR failure that view's typed
    ``view_projection_failed``; a flat_pattern / section view kind a typed
    ``assembly_view_unsupported_projection`` — mirroring ``/drawing/evaluate`` and
    ``/assembly/evaluate``'s never-500 posture (§1.5/§4/§7). Identity-free: the gateway
    owns auth. BOM / balloons + the gateway/documents/web wiring are follow-up slices.
    """
    return evaluate_assembly_drawing_views(request)


#: Response header reporting whether the compose route served a stored artifact
#: (``hit``) or composed it fresh (``miss``) — the DE-4 cache signal. An internal
#: observability header (not part of the pydantic contract, not forwarded by the
#: gateway pass-through), so adding it is not a schema change.
ARTIFACT_CACHE_HEADER = "X-Loft-Artifact-Cache"

_COMPOSE_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "description": (
            "The composed drawing artifact bytes (`image/svg+xml`, "
            "`application/pdf`, or `image/vnd.dxf` per `format`). "
            "`Content-Disposition` carries the suggested download filename. "
            "Byte-deterministic: identical requests produce identical bytes. "
            "`X-Loft-Artifact-Cache` reports `hit` (served from the "
            "content-addressed store) or `miss` (composed fresh)."
        ),
        "content": {
            media: {"schema": {"type": "string", "format": "binary"}}
            for media in ARTIFACT_MEDIA_TYPES.values()
        },
    }
}


def compose_sheet(request: ComposeDrawingRequest) -> ComposedSheet:
    """The shared ``/drawing/compose`` + ``/drawing/compose/sheet`` pipeline.

    ``compose_drawing_evaluation`` picks the projected-geometry source (design §7,
    D4 slice a): a PART compose (``assembly is None``) delegates to
    ``evaluate_drawing_views`` VERBATIM (byte-identical to the pre-assembly
    contract); an ASSEMBLY compose projects the solved compound
    (``evaluate_assembly_drawing_views``) and folds its per-view results into the
    same envelope. Either way ``place_sheet`` consumes ONE result shape — an
    assembly view is placed exactly as a part view. Dimensions are measured
    and placed on either; one that cannot be is drawn as lost, never left out.
    """
    return _place(
        request,
        compose_drawing_evaluation(request),
        request.layout,
        request.annotations,
        request.dimensions,
    )


def _place(
    request: ComposeDrawingRequest,
    evaluation: EvaluateDrawingViewsResult,
    layout: SheetLayout,
    annotations: Sequence[Annotation],
    dimensions: Sequence[DrawingDimensionInput],
) -> ComposedSheet:
    # With no body at all every view says so, and nothing was measured.
    if evaluation.part_error is not None:
        dimensions = []
    # Tapped-hole callouts are DERIVED from the part's feature params on every
    # compose (BACKLOG #50) — never stored, so a re-tapped hole cannot leave a stale
    # thread on the next print. An ASSEMBLY compose has no single feature tree (its
    # inherited `features` is empty by contract), so it schedules nothing rather than
    # calling out a thread it cannot attribute to a part.
    threads = thread_schedule_rows(request.features) if request.assembly is None else []
    return place_sheet(
        evaluation,
        dimensions,
        layout,
        annotations,
        threads=threads,
        kind="part" if request.assembly is None else "assembly",
        materials=request.materials,
    )


@router.post(
    "/drawing/compose",
    response_class=Response,
    responses=with_incomplete_header(_COMPOSE_RESPONSES),
    dependencies=[ADMISSION_CONTROL],
)
def compose_drawing_route(request: ComposeDrawingRequest) -> Response:
    """Compose a drawing into a placed sheet + serialized artifact (design §4.2).

    Approach C's server-composed export: geometry OWNS drafting placement. Reuses
    ``evaluate_drawing_views`` VERBATIM for the projected geometry + measured values
    (no re-projection; an ASSEMBLY compose — ``request.assembly`` set — projects the
    solved compound via ``evaluate_assembly_drawing_views`` instead, design §7),
    places the sheet (``place_sheet`` — bounds-aware view
    anchoring, dimension lines/arrowheads/angular arcs, sibling-collision flip),
    then serializes to the requested ``format``: ``svg`` (dependency-free),
    ``pdf`` (reportlab base-14) or ``dxf`` (ezdxf, real model-space entities) — all
    deterministic. Identity-free — the gateway owns auth (same posture as
    ``/export``). Deterministic (RESEARCH §9): same request ⇒ identical bytes.

    **Content-addressed cache (DE-4, drawing-export.md §8.3).** The composed bytes
    are stored keyed on a content address of the WHOLE request
    (:func:`~geometry.drawing_store.drawing_artifact_key`), so a repeat export of an
    unchanged drawing is served byte-identically from storage WITHOUT re-composing
    (``X-Loft-Artifact-Cache: hit``). Any edit — views/dimensions/title-block/sheet
    or the ``format`` — changes the key, misses (``miss``), and recomposes; a stale
    artifact is never served. The store is a cache, not state: a miss just composes.

    A sheet with a dimension or view that cannot be drawn is refused
    (``drawing_incomplete``) unless ``allow_incomplete`` is set, and then prints
    without it: the app's error text never reaches the artifact.
    """
    key = drawing_artifact_key(request)
    marker: dict[str, str] = {}
    cached = fetch_drawing_artifact(key)
    if cached is not None:
        body = cached
        cache_status = "hit"
    else:
        evaluation = compose_drawing_evaluation(request)
        marker = parts_headers(evaluation.incomplete_parts) or incomplete_headers(
            evaluation.part_incomplete,
            name=request.layout.title,
            document_id=request.part_id,
        )
        composed = _place(
            request,
            evaluation,
            request.layout,
            request.annotations,
            request.dimensions,
        )
        gaps = print_gaps(composed)
        if gaps and not request.allow_incomplete:
            raise ValidationApiError(
                gaps_sentence(gaps),
                code=DRAWING_INCOMPLETE,
                details={"left_off": [g.model_dump(mode="json") for g in gaps]},
            )
        if request.format == "pdf":
            body = serialize_pdf(composed)
        elif request.format == "dxf":
            body = serialize_dxf(composed)
        else:
            body = serialize_svg(composed).encode("utf-8")
        # The store keeps bytes only, so an incomplete drawing, whose response must
        # say so in a header, is composed every time.
        if not marker:
            store_drawing_artifact(key, body)
        cache_status = "miss"
    filename = artifact_filename(request.layout.title, request.format)
    if marker:
        filename = partial_filename(filename)
    return Response(
        content=body,
        media_type=ARTIFACT_MEDIA_TYPES[request.format],
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            ARTIFACT_CACHE_HEADER: cache_status,
            **marker,
        },
    )


_FLAT_PATTERN_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "description": (
            "The profile-only flat pattern as DXF (`image/vnd.dxf`): the cut "
            "outline and fold lines at 1:1 in millimeters, on the `VISIBLE` and "
            "`BEND` layers, with no sheet border, title block, bend table or "
            "dimensions. `Content-Disposition` carries the suggested download "
            "filename. Byte-deterministic: identical requests produce identical "
            "bytes."
        ),
        "content": {
            "image/vnd.dxf": {"schema": {"type": "string", "format": "binary"}}
        },
    },
    422: {
        "description": (
            "The part has no flat pattern to cut — a `flat_pattern_not_sheet_metal` "
            "/ `flat_pattern_failed` / `flat_pattern_empty` envelope. NEVER an empty "
            "DXF: a shop cannot tell an empty file from a broken export."
        )
    },
}

#: The canonical single-view 1:1 layout the profile-only export composes through.
#: A4 landscape is arbitrary here and never reaches the file — no border, title block
#: or bend table is emitted, and the blank is translated to the origin — but composing
#: through the SAME `place_sheet` the drawing uses is what keeps this artifact's cut
#: path identical to the one the drawing shows (one unfold, one truth). 1:1 is the
#: only scale offered, which is what makes the F-1 defect unrepresentable here.
_FLAT_PATTERN_SCALE = ViewScale(numerator=1, denominator=1)


@router.post(
    "/drawing/flat-pattern/dxf",
    response_class=Response,
    responses=with_incomplete_header(_FLAT_PATTERN_RESPONSES),
    dependencies=[ADMISSION_CONTROL],
)
def flat_pattern_dxf_route(request: FlatPatternDxfRequest) -> Response:
    """Export a sheet-metal part's flat pattern as a PROFILE-ONLY DXF (F-2a).

    The one-action flat pattern every incumbent ships and we did not: the cut path a
    laser/turret/waterjet vendor's nesting and quoting software ingests unmodified.
    Until now the only flat pattern we could produce was a whole A4 DRAWING SHEET —
    the product audit measured the cut geometry at **5 of 29 entities**, extents
    10..287 x 10..200 mm — so an operator had to import the sheet and delete the
    furniture by hand for every revision.

    Takes a PART's feature tree, not a drawing: this must be reachable without
    authoring a drawing sheet first. Internally it evaluates and places the pattern
    through the SAME ``evaluate_drawing_views`` / ``place_sheet`` pipeline the drawing
    uses, so the exported cut path and the drawn one are the same geometry, then
    serializes only that view's edges. **1:1 by construction** — the request has no
    scale to ask otherwise with. Identity-free (the gateway owns auth); deterministic
    (RESEARCH §9): same request => identical bytes.

    A part with no developable flat pattern is a typed 422, never an empty file.
    """
    layout = SheetLayout(
        size="A4",
        orientation="landscape",
        title="flat pattern",
        views=[
            SheetViewPlacement(
                projection="flat_pattern",
                position=SheetPoint(x_mm=0.0, y_mm=0.0),
                scale=_FLAT_PATTERN_SCALE,
            )
        ],
    )
    compose_request = ComposeDrawingRequest(
        part_id=request.part_id,
        tree_version=request.tree_version,
        features=request.features,
        views=["flat_pattern"],
        scale=_FLAT_PATTERN_SCALE,
        dimensions=[],
        layout=layout,
        format="dxf",
    )
    evaluation = evaluate_drawing_views(compose_request)
    composed = place_sheet(evaluation, [], layout)
    try:
        body = serialize_flat_pattern_dxf(composed)
    except FlatPatternExportError as exc:
        raise ValidationApiError(exc.message, code=exc.code) from exc
    filename = flat_pattern_filename(request)
    if evaluation.part_incomplete is not None:
        filename = partial_filename(filename)
    return Response(
        content=body,
        media_type=ARTIFACT_MEDIA_TYPES["dxf"],
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            **incomplete_headers(
                evaluation.part_incomplete,
                name=request.name,
                document_id=request.part_id,
            ),
        },
    )


@router.post(
    "/drawing/compose/sheet",
    dependencies=[ADMISSION_CONTROL],
)
def compose_sheet_route(request: ComposeDrawingRequest) -> ComposedSheet:
    """Compose a drawing into the placed ``ComposedSheet`` MODEL (design §4.2, DE-1b).

    The JSON-model sibling of ``/drawing/compose``: it runs the SAME pipeline
    (``evaluate_drawing_views`` VERBATIM → ``place_sheet``) but returns the placed
    :class:`ComposedSheet` as typed JSON instead of serializing it to
    ``svg``/``pdf``/``dxf`` bytes. This is the one placement source the DE-1c client
    cutover renders from, deleting the frontend's duplicate placement engine
    (``apps/web/src/drawing/{dimensions,layout}.ts``). A DEDICATED route (rather than
    a ``format=json`` branch on ``/compose``) keeps the bytes formats and the JSON
    model as separate OpenAPI operations with distinct response TYPES — codegen emits
    ``ComposedSheet`` + its nested unions cleanly instead of a bytes/JSON union. The
    request's ``format`` field is inert here (no serialization). Identity-free — the
    gateway owns auth. Deterministic (RESEARCH §9): same request ⇒ identical sheet.
    """
    return compose_sheet(request)


@router.post("/drawing/compose/fit", dependencies=[ADMISSION_CONTROL])
def fit_sheet_route(request: ComposeDrawingRequest) -> SheetFitResult:
    """The sheet size, and the standard scale, at which this drawing's views fit.

    Same request as ``/drawing/compose/sheet`` (``format`` is inert). Changes nothing:
    the answer is an offer for the user to take or leave.
    """
    return fit_sheet(
        request, compose_drawing_evaluation(request), partial(_place, request)
    )


_MESH_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "content": {GLB_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}},
        "description": (
            "Binary glTF (GLB) mesh addressed by an `EvaluateTreeResult."
            "mesh_glb_id` content hash (`sha256:<hex>`). 404 = evicted or "
            "unknown: re-evaluate the tree (results are pure functions of "
            "the request; feature-tree design §4.4/§7.8)."
        ),
    }
}


@router.get("/meshes/{mesh_glb_id}", response_class=Response, responses=_MESH_RESPONSES)
def fetch_mesh(mesh_glb_id: str) -> Response:
    """Fetch the GLB artifact a tree evaluation returned by content address.

    The interim §7.8 mesh-delivery path: `mesh_glb_id` is a pure content
    address, so this route keeps the same contract when the in-process store
    is replaced by object storage (docs/design/feature-tree.md §7.8).
    """
    glb = fetch_mesh_glb(mesh_glb_id)
    if glb is None:
        raise NotFoundError(
            "Mesh artifact unknown or evicted; re-evaluate the tree to regenerate it.",
            code="mesh_not_found",
        )
    return Response(content=glb, media_type=GLB_MEDIA_TYPE)


@router.post(
    "/export",
    response_class=Response,
    responses=_EXPORT_RESPONSES,
    dependencies=[ADMISSION_CONTROL],
)
def export(request: ExportRequest) -> Response:
    """Build a parametric shape and export it as a STEP/STL/3MF/GLB download."""
    try:
        data = evaluate_export(request)
    except MeshExportNotManifoldError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    return Response(
        content=data,
        media_type=EXPORT_MEDIA_TYPES[request.format],
        headers={
            "Content-Disposition": f'attachment; filename="{export_filename(request)}"'
        },
    )


@router.post(
    "/measure",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def measure(request: MeasureRequest) -> MeasureResult:
    """Exact nearest distance between two transient measurement targets.

    **Stateless** (CLAUDE.md): a one-shot query, nothing persisted. Each
    target is either a POINT (explicit world coordinates — a picked
    vertex/snap point, exact on its own) or an EDGE (a transient 0-based index
    into the deterministic edge list of a body geometry recomputes from the
    supplied ``tree``). Distances come from the exact B-rep via OCCT, so every
    supported case — point-point, point-edge, edge-edge, straight OR curved —
    is EXACT; nothing is read from the tessellation. The response carries the
    minimum distance, its (dx, dy, dz) components, the two witness points, and
    (for two straight edges) the acute angle between them. See
    :mod:`loft_wire.measure` for the full contract + fidelity rationale.

    A tree that recomputes to no body is a clean 422 ``tree_measure_failed``
    envelope; an out-of-range edge index is a 422 ``edge_index_out_of_range``.
    """
    return evaluate_measure(request)


@router.post(
    "/bodies/extents",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def bodies_extents(request: EvaluateTreeRequest) -> BodyExtentsResult:
    """Every last-good body's extents along its own axes, for the cut list.

    Evaluates the tree as ``/evaluate`` does (the rebuild cache serves a repeat)
    and measures each body on the exact B-rep: its frame is the normals of its
    two largest perpendicular planar faces (else its principal axes), and its
    extents in that frame, longest first, are a straight member's length and
    section whatever its orientation. A tree with no body gives an empty list.
    """
    return evaluate_body_extents(request)


@router.post(
    "/appearance",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def appearance(request: ResolveAppearancesRequest) -> ResolvedAppearances:
    """The color of every face of an evaluated feature tree's mesh.

    Stateless: places the stored body and face appearances on the body
    ``request.tree`` makes, by the persistent names faces are stored under, and
    says for each face entry whether it still colors a face. A color is no
    input to the tree, so this re-evaluates nothing an ``/evaluate`` of the same
    tree has built. A tree that makes no body is a 422 ``tree_appearance_failed``.
    """
    return resolve_appearances(request)


@router.post(
    "/overlay",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def overlay(request: OverlayRequest) -> OverlayResult:
    """Pickable selection geometry of an evaluated feature tree's body (#6b).

    **Stateless** (CLAUDE.md): recomputes ``request.tree`` (the SAME ordered
    dispatch + strict-prefix rule as ``/evaluate`` and ``/measure``, reusing
    ``evaluate_tree``) and returns the last-good body's EXACT pickable geometry:
    ``vertices`` (world-mm snap points in ``body.vertices()`` order — echo one
    back as a measure ``PointTarget`` for an exact point measurement) and
    ``edges`` in ``body.edges()`` order — the SAME enumeration ``/measure``
    resolves ``EdgeTarget.index`` against, so ``edges[i]`` IS the edge
    ``EdgeTarget(index=i)`` measures. Each edge carries a kind tag, its two
    endpoint coordinates, and a polyline sampled at the tree's
    ``linear_deflection`` (the SAME tolerance the mesh uses — no new epsilon).

    Both index spaces are TRANSIENT — valid for this request/tree only, NOT
    stable across edits (stable named references are topological naming, Phase
    2). A tree that recomputes to no body is a clean 422 ``tree_overlay_failed``
    envelope. See :mod:`loft_wire.overlay` for the full contract.
    """
    return evaluate_overlay(request)


@router.post(
    "/edge-preview",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def edge_preview(request: EdgePreviewRequest) -> EdgePreviewResult:
    """The edges a fillet/chamfer selector takes, before Apply.

    **Stateless**: recomputes ``request.tree`` and resolves ``request.edges`` on
    its last-good body exactly as the fillet/chamfer evaluators do (same
    resolver, same per-face feature attribution, same face names), returning
    each edge's transient ``body.edges()`` index and polyline. Edges the blend
    adds along a tangent chain come back marked ``chained``. A selector that
    cannot be resolved is a 200 with ``error``; a rule that finds nothing a 200
    with the feature's ``rule_no_edges`` warning. See
    :mod:`loft_wire.edge_preview`.
    """
    return evaluate_edge_preview(request)


@router.post(
    "/rib-preview",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def rib_preview(request: RibPreviewRequest) -> RibPreviewResult:
    """The material a Rib or Web would add, before Create.

    **Stateless**: recomputes ``request.tree`` and builds ``request.params`` on
    its last-good body with the rib feature's own evaluator. A rib the feature
    would refuse is a 200 with that typed ``error``. See
    :mod:`loft_wire.rib_preview`.
    """
    return evaluate_rib_preview(request)


@router.post(
    "/blend-preview",
    tags=["geometry"],
    dependencies=[ADMISSION_CONTROL],
)
def blend_preview(request: BlendPreviewRequest) -> BlendPreviewResult:
    """The part with a draft fillet/chamfer built, before Apply.

    **Stateless**: recomputes ``request.tree``, resolves ``request.edges`` as
    ``/edge-preview`` does and runs the feature's own blend at ``size_mm`` on
    its last-good body, returning the result's mesh by content address
    (``GET /meshes/{id}``) and which of its faces the blend created. Nothing is
    stored in the tree. A blend that cannot be built is a 200 with ``error``
    and, when the kernel can tell, the edges that fail. See
    :mod:`loft_wire.edge_preview`.
    """
    return evaluate_blend_preview(request)


_SketchEdit = Callable[[list[SketchEntity], str, Point2D], list[SketchEntity]]


def _run_sketch_edit(
    op: _SketchEdit, request: SketchEditRequest, *, action: str
) -> SketchEditResult:
    """Run a stateless trim/extend edit, mapping failures to 422 (never 500).

    A diagnosed edit failure (:class:`SketchEditError`) rides its legible code
    into the envelope; a raw analytic raise is sanitized to the belt-and-braces
    ``sketch_{action}_failed`` (same posture as measure/overlay,
    :mod:`geometry.faults`). Pure function of the request — deterministic.
    """
    try:
        entities = op(request.entities, request.target, request.pick)
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code=f"sketch_{action}_failed", action=f"sketch {action}"
        ) from exc
    return SketchEditResult(entities=entities)


@router.post(
    "/sketch/check",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_check(request: SketchDefinition) -> SketchCheckResult:
    """Say whether a sketch is over-defined, and by which constraints together.

    **Stateless**: the sketcher asks as a dimension or relation is added, and
    offers to make a dimension driven (SolidWorks, Fusion 360). Deterministic.
    A malformed sketch (a bad reference, an expression that does not evaluate)
    is a 422 ``sketch_invalid``.
    """
    try:
        found = diagnose_overdefinition(request)
    except SketchDefinitionError as exc:
        raise ValidationApiError(str(exc), code="sketch_invalid") from exc
    except Exception as exc:  # belt and braces: a check is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_check_failed", action="sketch check"
        ) from exc
    if found is None:
        return SketchCheckResult(classification=None, constraints=[])
    return SketchCheckResult(
        classification=found.classification, constraints=found.constraints
    )


@router.post(
    "/sketch/trim",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_trim(request: SketchEditRequest) -> SketchEditResult:
    """Trim a sketch curve at the pick, returning the rewritten entity list.

    **Stateless** (CLAUDE.md): a one-shot geometry edit, nothing persisted and
    no kernel type crosses the boundary. The target curve is cut at its nearest
    intersection with the other entities on each side of ``pick`` and the picked
    segment removed (Onshape/Fusion "cut at intersection"); an unbounded side
    runs to the curve end, and a curve with no intersection at all is deleted
    whole. Splits may add a second entity with a fresh deterministic id (see
    :class:`loft_wire.sketch.SketchEditResult`). Deterministic (RESEARCH
    §9): identical input yields coordinate-identical output.

    Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``
    (target id absent), ``sketch_unsupported_entity`` (a free-point target),
    ``sketch_pick_not_on_target`` (pick projects off the curve's extent).
    """
    return _run_sketch_edit(trim_sketch, request, action="trim")


@router.post(
    "/sketch/extend",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_extend(request: SketchEditRequest) -> SketchEditResult:
    """Extend a sketch curve's picked end to the nearest neighbor it meets.

    **Stateless** (CLAUDE.md): the picked end (the endpoint nearer ``pick``)
    grows along the target's own supporting line/circle to the closest entity
    in that direction. Line and arc targets are supported; a circle or point
    has no free end (``sketch_unsupported_entity``). Deterministic (RESEARCH
    §9). Errors are 422s: ``sketch_target_not_found``,
    ``sketch_unsupported_entity``, ``sketch_extend_no_target`` (nothing to meet
    in the extension direction), ``sketch_degenerate_result``.
    """
    return _run_sketch_edit(extend_sketch, request, action="extend")


@router.post(
    "/sketch/offset",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_offset(request: SketchOffsetRequest) -> SketchOffsetResult:
    """Offset a sketch curve — a parallel copy at a signed distance (rib/web).

    **Stateless** (CLAUDE.md): a one-shot geometry op, nothing persisted and no
    kernel type crosses the boundary. Unlike trim (which rewrites the target),
    offset **ADDS** geometry: the source is unchanged and the response carries
    only the NEW offset entity, with a fresh deterministic id ``f"{target}.{n}"``
    inheriting the source's construction flag. Sign convention: the copy is
    displaced along the curve's **left-hand normal** (forward direction rotated
    +90° CCW), so ``+distance`` = left of the directed curve; a CCW arc/circle's
    left normal points inward, so ``+distance`` shrinks its radius. Line / arc /
    circle are supported (single-entity v1; chain offset is deferred).
    Exact closed-form and deterministic (RESEARCH §9).

    Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``,
    ``sketch_unsupported_entity`` (a free-point target),
    ``sketch_offset_zero_distance`` (zero/NaN/inf distance),
    ``sketch_degenerate_result`` (inward offset drives an arc/circle radius ≤ 0).
    """
    try:
        entities = offset_sketch(request.entities, request.target, request.distance)
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_offset_failed", action="sketch offset"
        ) from exc
    return SketchOffsetResult(entities=entities)


@router.post(
    "/sketch/offset-chain",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_offset_chain(request: SketchChainOffsetRequest) -> SketchChainOffsetResult:
    """Offset a chain associatively (SKETCH-OFFSET-CHAIN): the Offset tool's
    preview and commit, SolidWorks' Offset Entities with "Select chain".

    **Stateless**: the chain joined to ``seed`` (or ``seed`` alone) offset by
    ``distance_mm`` to its default side (left of an open chain, outward for a
    closed one) or, with ``flip``, the other; the response is the new curves
    and the ``offset`` constraint that keeps them on the chain through every
    solve. The same kernel function places them on a rebuild. Errors are 422s:
    ``sketch_target_not_found``, ``sketch_unsupported_entity`` (a point or a
    spline), ``sketch_degenerate_result`` (the distance collapses a curve or
    two offsets never meet).
    """
    try:
        return chain_offset_sketch(request)
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_offset_failed", action="sketch offset"
        ) from exc


@router.post(
    "/sketch/mirror",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_mirror(request: SketchMirrorRequest) -> SketchMirrorResult:
    """Mirror sketch curves — reflected copies about an axis line (symmetry).

    **Stateless** (CLAUDE.md): a one-shot geometry op, nothing persisted and no
    kernel type crosses the boundary. Like offset (and unlike trim), mirror
    **ADDS** geometry: the sources are unchanged and the response carries only
    the NEW reflected copies — one per ``target``, in order — each with a fresh
    deterministic id ``f"{source}.{n}"`` inheriting the source's construction
    flag. Every entity kind is reflectable; a mirrored **arc** is start/end-
    swapped to stay CCW (reflection reverses orientation). The axis is a line
    entity id or two points (see ``MirrorAxis``).

    Distinct from the ``symmetric`` CONSTRAINT: this CREATES geometry, it does
    not enforce symmetry, and v1 does NOT auto-add symmetric constraints between
    a source and its copy (geometry-only). Exact closed-form (rational foot-of-
    perpendicular) and deterministic (RESEARCH §9).

    Every entity kind (point, line, circle, arc) is reflectable, so there is no
    unsupported-target path. Errors are 422s with legible codes, never 500s:
    ``sketch_target_not_found`` (a target id — or a ``MirrorAxisEntity`` axis id
    — absent), ``sketch_mirror_axis_not_line`` (axis entity is not a line),
    ``sketch_mirror_degenerate_axis`` (zero-length axis).
    """
    try:
        entities = mirror_sketch(request.entities, request.targets, request.axis)
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_mirror_failed", action="sketch mirror"
        ) from exc
    return SketchMirrorResult(entities=entities)


@router.post(
    "/sketch/fillet",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_fillet(request: SketchFilletRequest) -> SketchCornerResult:
    """Round a sketch corner between two lines with a tangent arc (BACKLOG #5).

    **Stateless** (CLAUDE.md): a one-shot geometry edit, nothing persisted and no
    kernel type crosses the boundary. The corner between lines ``a`` and ``b`` is
    replaced by a tangent arc of ``radius``: both lines are trimmed to their
    tangent points (ids preserved) and the arc is appended with a fresh
    deterministic id ``f"{a}.{n}"`` (see
    :class:`loft_wire.sketch.SketchCornerResult`). Exact closed-form and
    deterministic (RESEARCH §9). **v1 is line-line only.**

    Errors are 422s with legible codes, never 500s: ``sketch_target_not_found``
    (a target id absent), ``sketch_unsupported_entity`` (a non-line target — a
    line-arc/arc-arc corner is deferred), ``sketch_corner_not_found`` (the lines
    are parallel/collinear or the same entity — no isolated corner),
    ``sketch_corner_too_large`` (radius exceeds a leg's available length),
    ``sketch_degenerate_result`` (a zero-length result).
    """
    try:
        entities = fillet_sketch(request.entities, request.a, request.b, request.radius)
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_fillet_failed", action="sketch fillet"
        ) from exc
    return SketchCornerResult(entities=entities)


@router.post(
    "/sketch/chamfer",
    dependencies=[ADMISSION_CONTROL],
)
def sketch_chamfer(request: SketchChamferRequest) -> SketchCornerResult:
    """Bevel a sketch corner between two lines with a straight line (BACKLOG #5).

    **Stateless** (CLAUDE.md): the corner between lines ``a`` and ``b`` is
    replaced by a straight chamfer line across two equal-setback points at
    ``distance`` along each leg: both lines are trimmed to those points (ids
    preserved) and the chamfer line is appended with a fresh deterministic id
    ``f"{a}.{n}"``. Same corner contract, result shape, and determinism as
    ``/sketch/fillet``. **v1 is line-line only.**

    Errors are the same 422 codes as fillet: ``sketch_target_not_found``,
    ``sketch_unsupported_entity``, ``sketch_corner_not_found``,
    ``sketch_corner_too_large`` (distance exceeds a leg's available length),
    ``sketch_degenerate_result``.
    """
    try:
        entities = chamfer_sketch(
            request.entities, request.a, request.b, request.distance
        )
    except SketchEditError as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    except Exception as exc:  # belt and braces — an edit is never a 500
        raise unexpected_query_failure(
            exc, code="sketch_chamfer_failed", action="sketch chamfer"
        ) from exc
    return SketchCornerResult(entities=entities)


@router.post(
    "/export/tree",
    response_class=Response,
    responses=_TREE_EXPORT_RESPONSES,
    dependencies=[ADMISSION_CONTROL],
)
def export_tree(request: ExportTreeRequest) -> Response:
    """Evaluate a feature tree and export its LAST-GOOD body as a CAD file.

    Reuses the evaluate-tree machinery verbatim (``evaluate_tree`` — the same
    ordered dispatch + strict-prefix rule as ``POST /api/v1/evaluate``, no
    duplicated logic), then exports the resulting kernel body through the
    SAME format dispatch parametric shapes use (``export_solid``). A tree that
    produces no body is a clean 422 ``tree_export_failed`` envelope (never a
    500); the failing ``FeatureError``, if any, rides in the envelope details.
    A body that lacks a failed feature, or one waiting for it, is exported with
    ``-partial`` in its filename and an ``X-Loft-Incomplete`` header.
    Deterministic: the STEP timestamp is pinned exactly as on the shape path.
    """
    evaluation = evaluate_tree(request)
    if evaluation.body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_export_failed", action="export"
        )
    try:
        data = export_solid(
            evaluation.body,
            request.format,
            request.linear_deflection,
            request.angular_deflection,
            name=request.name,
            twisted=tree_has_twist(request),
            # BODY-NAMES: each body's name on its solids, in the body set's
            # order (the order the exported compound is built in).
            solid_names=solid_names(
                [
                    (body.base_feature_id, body.lumps)
                    for body in evaluation.result.bodies
                ],
                request.body_names,
            ),
            # APPEARANCE: the colours of its bodies and faces.
            colours=place(
                evaluation, request.appearances, request.face_appearances
            ).colours()
            if request.appearances or request.face_appearances
            else None,
        )
    except (MeshExportNotManifoldError, MeshExportTooDenseError) as exc:
        raise ValidationApiError(str(exc), code=exc.code) from exc
    filename = export_tree_filename(request)
    incomplete = incomplete_part(evaluation.result)
    if incomplete is not None:
        # The file outlives the screen that explained it, and a script has none.
        filename = partial_filename(filename)
    return Response(
        content=data,
        media_type=EXPORT_MEDIA_TYPES[request.format],
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            **incomplete_headers(
                incomplete, name=request.name, document_id=request.part_id
            ),
        },
    )
