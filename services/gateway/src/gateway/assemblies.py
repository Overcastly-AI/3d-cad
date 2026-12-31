"""``/api/v1/assemblies`` — auth-protected assembly-graph aggregation over the
documents service.

Same posture as :mod:`gateway.parts` / :mod:`gateway.features` (apps/web talks
ONLY to the gateway, CLAUDE.md service boundaries): every route resolves the
caller through the JWT bearer dependency and forwards via
:func:`gateway.parts.forward_documents`, which attaches the verified principal
header (``X-Loft-User``). Documents owns owner-scoping, optimistic concurrency
(``expected_version`` → 422 on stale), the delete-with-dependents 409, and
uniform 404 visibility — the gateway proxies faithfully and re-surfaces those
envelopes verbatim under its own request id. DTOs are the shared py-kit
assembly models (single source of truth, never hand-duplicated), so request
bodies are fully validated at the gateway before anything goes upstream.

Every route is auth-gated from day one (``user: CurrentUser``) — heeding
engineering audit F7 (the tessellate/export unauthenticated-route class): an
assembly graph is a signed-in user's document, never anonymously reachable.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, status
from loft_wire.assemblies import (
    AssemblyBomResponse,
    AssemblyCreate,
    AssemblyExtentsResponse,
    AssemblyGraphResponse,
    AssemblyListResponse,
    AssemblyResponse,
    AssemblyUndoRedoRequest,
    AssemblyUpdate,
    ComponentMutationResponse,
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    InstanceBatch,
    InstanceCopy,
    InstanceCreate,
    InstanceMutationResponse,
    InstanceUpdate,
    MateCreate,
    MateMutationResponse,
)
from loft_wire.design_parts import ComponentCreate, PartCopyHere, PartSaveOut
from loft_wire.joints import MateUpdate

from gateway.affinity import forward_geometry
from gateway.assembly_patterns import resolved_counts
from gateway.auth import CurrentUser
from gateway.db import User
from gateway.parts import DEPENDENCY_CONFLICT_RESPONSE, forward_documents
from gateway.ratelimit import COMPUTE_RATE_LIMIT
from gateway.upstream import raise_upstream_error

#: Human-readable upstream name for shared error surfaces.
_SERVICE = "Documents"

#: The OTHER upstream this module reaches, on the extents path only: an
#: assembly's SIZE is a mate solve, and geometry is the sole evaluator.
_GEOMETRY = "Geometry"

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])


# --- assembly routes --------------------------------------------------------------


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_assembly(
    request: AssemblyCreate, user: CurrentUser, http_request: Request
) -> AssemblyResponse:
    """Create an assembly owned by the caller (201; 409 envelope on duplicate name)."""
    upstream = await forward_documents(
        http_request, user, "POST", "/api/v1/assemblies", request.model_dump_json()
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyResponse.model_validate_json(upstream.content)


@router.get("")
async def list_assemblies(
    user: CurrentUser, http_request: Request
) -> AssemblyListResponse:
    """The caller's assemblies, oldest first."""
    upstream = await forward_documents(http_request, user, "GET", "/api/v1/assemblies")
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyListResponse.model_validate_json(upstream.content)


@router.get("/{assembly_id}")
async def get_assembly(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> AssemblyGraphResponse:
    """One owned assembly with its full instance + mate graph (uniform 404)."""
    upstream = await forward_documents(
        http_request, user, "GET", f"/api/v1/assemblies/{assembly_id}"
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.get("/{assembly_id}/bom")
async def get_assembly_bom(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> AssemblyBomResponse:
    """The assembly's bill of materials: top level, indented and parts only.

    Documents aggregates the read model (one line per referenced document,
    quantity = shared-reference count, current name + kind, deleted-ref lines
    flagged ``missing``); the gateway proxies faithfully under the same
    auth/ownership posture as :func:`get_assembly`.
    """
    path = f"/api/v1/assemblies/{assembly_id}/bom"
    upstream = await forward_documents(http_request, user, "GET", path)
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    bom = AssemblyBomResponse.model_validate_json(upstream.content)
    if not bom.unresolved_patterns:
        return bom
    # Hole-driven patterns: their counts follow the driving part, which only
    # geometry knows (gateway.assembly_patterns).
    counts = await resolved_counts(http_request, user, assembly_id)
    if not counts:
        return bom
    upstream = await forward_documents(
        http_request, user, "GET", path, params={"pattern_count": counts}
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyBomResponse.model_validate_json(upstream.content)


@router.get("/{assembly_id}/evaluation-request")
async def get_assembly_evaluation_request(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> EvaluateAssemblyRequest:
    """The assembly's evaluation-ready graph, exactly as geometry solves it.

    Documents resolves each part instance to its feature prefix and each
    sub-assembly instance to that assembly's own request, nested to any depth
    (ASM-A3). The web embeds this for a sub-assembly it inserts, so the parent's
    evaluate, export and interference requests carry the whole tree without the
    browser walking it. Owner-scoped with the uniform 404; a tree too large or
    too deep to evaluate is documents' typed 422.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "GET",
        f"/api/v1/assemblies/{assembly_id}/evaluation-request",
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return EvaluateAssemblyRequest.model_validate_json(upstream.content)


@router.get("/{assembly_id}/extents", dependencies=[COMPUTE_RATE_LIMIT])
async def get_assembly_extents(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> AssemblyExtentsResponse:
    """How big this assembly is once its mates are SOLVED (assemblies §4).

    The two-hop aggregation ``POST /parts/{id}/evaluate`` already gives a part
    caller, narrowed to the one quantity a caller who holds only an id can
    otherwise not obtain: documents resolves the instance + mate graph
    (``/assemblies/{id}/evaluation-request`` — principal-scoped, so ownership
    and the uniform 404 come for free), geometry solves it, and the solved
    compound's AABB comes back with the status it was solved under. Rolling
    this by hand meant reproducing the whole graph-plus-part-trees read the
    assembly editor does, which is why a drawing sheet drafting an assembly
    could not fit its scale and overflowed its title block.

    **SOLVED, not seeded.** The bbox is the union over each instance's part
    bbox at its MATE-SOLVED world pose; the authored seed placements are what
    produce the wrong (usually far too large) answer, so this route deliberately
    pays for the solve rather than folding the graph's seeds client-side.

    A GET because it is a read: nothing is persisted, the same assembly yields
    the same extents (RESEARCH §9 determinism), and the caller sends no body.
    Rate-limited on the compute bucket all the same — a solve IS geometry CPU,
    whatever the verb.

    Cost note: geometry has no mesh-free solve route, so this pays for the
    per-unique-part tessellation as well. That is not free, but it is not waste
    either — the default ``linear_deflection`` is used deliberately, so the
    meshes warmed here are the SAME content-addressed meshes the viewport's own
    ``/geometry/assembly/evaluate`` asks for. A ``tessellate: false`` request
    flag is the follow-up if a profile ever shows this on a hot path.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "GET",
        f"/api/v1/assemblies/{assembly_id}/evaluation-request",
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    evaluation_request = EvaluateAssemblyRequest.model_validate_json(upstream.content)

    evaluated = await forward_geometry(
        http_request,
        str(user.id),
        "POST",
        "/api/v1/assembly/evaluate",
        service=_GEOMETRY,
        json_content=evaluation_request.model_dump_json(),
    )
    if evaluated.status_code != status.HTTP_200_OK:
        raise_upstream_error(evaluated, service=_GEOMETRY)
    result = EvaluateAssemblyResult.model_validate_json(evaluated.content)
    return AssemblyExtentsResponse(
        assembly_id=result.assembly_id,
        version=result.version,
        bounding_box=result.bounding_box,
        status=result.status,
        conflicting_mates=(
            result.diagnosis.conflicting_mates if result.diagnosis else []
        ),
        mate_errors=result.mate_errors,
        sub_assembly_faults=result.sub_assembly_faults,
        pattern_errors=[s for s in result.pattern_states if s.error_code is not None],
        omitted=result.omitted,
        incomplete=result.incomplete,
    )


@router.patch("/{assembly_id}")
async def update_assembly(
    assembly_id: uuid.UUID,
    request: AssemblyUpdate,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyResponse:
    """Rename an assembly (bumps ``doc_version``; 422 stale / 409 name clash)."""
    upstream = await forward_documents(
        http_request,
        user,
        "PATCH",
        f"/api/v1/assemblies/{assembly_id}",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_assembly(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> AssemblyResponse:
    """Copy an assembly with the parts that belong to it (201).

    Linked parts are not copied: both assemblies show the same ones afterwards,
    and a change to one of those shows up in both. See
    :mod:`documents.duplicate` for the full statement of what a copy carries.
    The copy's name is the server's to assign and the created assembly is
    returned.
    """
    upstream = await forward_documents(
        http_request, user, "POST", f"/api/v1/assemblies/{assembly_id}/duplicate"
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyResponse.model_validate_json(upstream.content)


@router.delete(
    "/{assembly_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=DEPENDENCY_CONFLICT_RESPONSE,
)
async def delete_assembly(
    assembly_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> None:
    """Delete an owned assembly and the parts that belong to it, for good (204).

    409 while another assembly or a drawing shows it or one of those parts. The
    refusal NAMES the referencing documents in ``details.dependents``
    (:data:`~gateway.parts.DEPENDENCY_CONFLICT_RESPONSE`).
    """
    upstream = await forward_documents(
        http_request, user, "DELETE", f"/api/v1/assemblies/{assembly_id}"
    )
    if upstream.status_code != status.HTTP_204_NO_CONTENT:
        raise_upstream_error(upstream, service=_SERVICE)


# --- instance routes --------------------------------------------------------------


@router.post("/{assembly_id}/instances", status_code=status.HTTP_201_CREATED)
async def create_instance(
    assembly_id: uuid.UUID,
    request: InstanceCreate,
    user: CurrentUser,
    http_request: Request,
) -> InstanceMutationResponse:
    """Add an instance referencing a part / sub-assembly (201).

    Documents enforces cross-document integrity (existence + acyclicity) and
    the optimistic-concurrency guard; its 422 envelopes (``ref_document_not_found``,
    ``assembly_cycle``, ``stale_assembly_version``) are re-surfaced verbatim.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/instances",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return InstanceMutationResponse.model_validate_json(upstream.content)


@router.patch("/{assembly_id}/instances/{instance_id}")
async def update_instance(
    assembly_id: uuid.UUID,
    instance_id: uuid.UUID,
    request: InstanceUpdate,
    user: CurrentUser,
    http_request: Request,
) -> InstanceMutationResponse:
    """Re-place / rename / (un)ground / reorder an instance (bumps ``doc_version``)."""
    upstream = await forward_documents(
        http_request,
        user,
        "PATCH",
        f"/api/v1/assemblies/{assembly_id}/instances/{instance_id}",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return InstanceMutationResponse.model_validate_json(upstream.content)


@router.post(
    "/{assembly_id}/instances/{instance_id}/copy",
    status_code=status.HTTP_201_CREATED,
)
async def copy_instance(
    assembly_id: uuid.UUID,
    instance_id: uuid.UUID,
    request: InstanceCopy,
    user: CurrentUser,
    http_request: Request,
) -> InstanceMutationResponse:
    """Copy one instance within its assembly and return the copy (201).

    Fusion's Copy and Paste: same referenced document, next free ``<n>`` name,
    the source's pose offset by ``offset`` (+20 mm X by default), not
    grounded, no mates or joints copied. Bumps ``doc_version`` and records one
    undo step; documents' 404 / 422 envelopes are re-surfaced verbatim.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/instances/{instance_id}/copy",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return InstanceMutationResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/instances/batch")
async def batch_instances(
    assembly_id: uuid.UUID,
    request: InstanceBatch,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Ground, unground or remove several instances in one undo step."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/instances/batch",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/components", status_code=status.HTTP_201_CREATED)
async def create_component(
    assembly_id: uuid.UUID,
    request: ComponentCreate,
    user: CurrentUser,
    http_request: Request,
) -> ComponentMutationResponse:
    """New component: an empty part that belongs to this design, placed at its
    origin (201). One undo step; the part is in no list and goes with the design."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/components",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return ComponentMutationResponse.model_validate_json(upstream.content)


async def _move_part(
    http_request: Request,
    user: User,
    path: str,
    request: PartSaveOut | PartCopyHere,
) -> AssemblyGraphResponse:
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{path}",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/parts/{part_id}/save-out")
async def save_part_out(
    assembly_id: uuid.UUID,
    part_id: uuid.UUID,
    request: PartSaveOut,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Save one of the design's own parts as a part of its own, under a name and in a
    folder: the same part, which the design shows linked from then on. One undo step;
    the undo takes it back, unless another assembly uses it by then (`notice`)."""
    path = f"{assembly_id}/parts/{part_id}/save-out"
    return await _move_part(http_request, user, path, request)


@router.post("/{assembly_id}/parts/{part_id}/copy-here")
async def copy_part_here(
    assembly_id: uuid.UUID,
    part_id: uuid.UUID,
    request: PartCopyHere,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Give the design its own copy of a linked part: every component that showed the
    part shows the copy, joints included. The part itself stays as it is. One undo
    step."""
    path = f"{assembly_id}/parts/{part_id}/copy-here"
    return await _move_part(http_request, user, path, request)


@router.delete("/{assembly_id}/instances/{instance_id}")
async def delete_instance(
    assembly_id: uuid.UUID,
    instance_id: uuid.UUID,
    expected_version: Annotated[
        int, Query(ge=0, description="Optimistic-concurrency guard")
    ],
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Remove an instance (cascades mates naming it); returns the updated graph."""
    upstream = await forward_documents(
        http_request,
        user,
        "DELETE",
        f"/api/v1/assemblies/{assembly_id}/instances/{instance_id}",
        params={"expected_version": str(expected_version)},
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


# --- mate routes ------------------------------------------------------------------


@router.post("/{assembly_id}/mates", status_code=status.HTTP_201_CREATED)
async def create_mate(
    assembly_id: uuid.UUID,
    request: MateCreate,
    user: CurrentUser,
    http_request: Request,
) -> MateMutationResponse:
    """Add a mate (201). Documents checks every named instance belongs to the
    assembly (``mate_instance_unknown`` / ``mate_self_reference`` 422 otherwise)."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/mates",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return MateMutationResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/undo")
async def undo_assembly(
    assembly_id: uuid.UUID,
    request: AssemblyUndoRedoRequest,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Undo one assembly-graph history step (docs/design/undo-redo.md UR3).

    The restored graph comes back with its new ``doc_version`` (and
    ``can_undo``/``can_redo``); at the ring's floor this is documents' clean
    no-op (current graph, version unchanged). Stale ``expected_version`` →
    422, resurfaced verbatim.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/undo",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.post("/{assembly_id}/redo")
async def redo_assembly(
    assembly_id: uuid.UUID,
    request: AssemblyUndoRedoRequest,
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Redo one assembly-graph history step (clean no-op at the ring's top)."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/redo",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.delete("/{assembly_id}/mates/{mate_id}")
async def delete_mate(
    assembly_id: uuid.UUID,
    mate_id: uuid.UUID,
    expected_version: Annotated[
        int, Query(ge=0, description="Optimistic-concurrency guard")
    ],
    user: CurrentUser,
    http_request: Request,
) -> AssemblyGraphResponse:
    """Remove a mate; returns the updated graph (bumps ``doc_version``)."""
    upstream = await forward_documents(
        http_request,
        user,
        "DELETE",
        f"/api/v1/assemblies/{assembly_id}/mates/{mate_id}",
        params={"expected_version": str(expected_version)},
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AssemblyGraphResponse.model_validate_json(upstream.content)


@router.patch("/{assembly_id}/mates/{mate_id}")
async def update_mate(
    assembly_id: uuid.UUID,
    mate_id: uuid.UUID,
    request: MateUpdate,
    user: CurrentUser,
    http_request: Request,
) -> MateMutationResponse:
    """Edit a joint's value / limits / offsets / B orientation (bumps
    ``doc_version``, one undo step). Documents refuses a value outside the
    limits with 422 ``joint_value_out_of_limits``, resurfaced verbatim.

    Forwarded with ``exclude_unset``: an explicit ``limits: null`` removes the
    limits while an absent ``limits`` keeps them, and a full dump would turn
    every absent field into an explicit null.
    """
    upstream = await forward_documents(
        http_request,
        user,
        "PATCH",
        f"/api/v1/assemblies/{assembly_id}/mates/{mate_id}",
        request.model_dump_json(exclude_unset=True),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return MateMutationResponse.model_validate_json(upstream.content)
