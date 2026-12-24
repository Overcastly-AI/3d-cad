"""The fastener library (FASTENER-LIBRARY), proxied from documents.

Documents owns it: the table is served, a fastener is expanded for a preview,
and an insert writes the library parts, their instances and joints in one step.
Refusals re-surface verbatim. A stack repeated at every hole like the picked
one (FASTENER-STACKS) is a hole-driven pattern, whose count only geometry
knows, so the gateway counts the holes first, as it does for any such pattern.
"""

import uuid

from fastapi import APIRouter, Request, status
from loft_wire.fastener_edit import (
    FastenerEdit,
    FastenerEditPreview,
    FastenerEditResponse,
)
from loft_wire.fastener_insert import (
    FastenerInsert,
    FastenerInsertResponse,
    FastenerPreview,
)
from loft_wire.fasteners import FastenerCatalog, FastenerSpec

from gateway.assembly_patterns import holes_like
from gateway.auth import CurrentUser
from gateway.parts import forward_documents
from gateway.upstream import raise_upstream_error

_SERVICE = "Documents"

router = APIRouter(prefix="/api/v1", tags=["fasteners"])


@router.get("/fasteners")
async def get_fasteners(user: CurrentUser, http_request: Request) -> FastenerCatalog:
    """The types, sizes and lengths, and the holes made for each size."""
    upstream = await forward_documents(http_request, user, "GET", "/api/v1/fasteners")
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return FastenerCatalog.model_validate_json(upstream.content)


@router.post("/fasteners/preview")
async def preview_fastener(
    request: FastenerSpec, user: CurrentUser, http_request: Request
) -> FastenerPreview:
    """One fastener as an evaluation carries it; nothing is stored."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        "/api/v1/fasteners/preview",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return FastenerPreview.model_validate_json(upstream.content)


@router.post("/assemblies/{assembly_id}/fasteners", status_code=status.HTTP_201_CREATED)
async def insert_fasteners(
    assembly_id: uuid.UUID,
    request: FastenerInsert,
    user: CurrentUser,
    http_request: Request,
) -> FastenerInsertResponse:
    """Put a fastener or a stack in each picked hole, seated and jointed (201)."""
    repeated = [hole.origin for hole in request.holes if hole.every_hole]
    counts: list[int] = []
    if repeated:
        preview = await preview_fastener(request.fastener, user, http_request)
        counts = await holes_like(http_request, user, assembly_id, preview, repeated)
    request = request.model_copy(update={"driven_counts": counts})
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/fasteners",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_201_CREATED:
        raise_upstream_error(upstream, service=_SERVICE)
    return FastenerInsertResponse.model_validate_json(upstream.content)


@router.patch("/assemblies/{assembly_id}/fasteners")
async def edit_fasteners(
    assembly_id: uuid.UUID,
    request: FastenerEdit,
    user: CurrentUser,
    http_request: Request,
) -> FastenerEditResponse:
    """Change placed fasteners in place: size, length, type, washers, nut."""
    upstream = await forward_documents(
        http_request,
        user,
        "PATCH",
        f"/api/v1/assemblies/{assembly_id}/fasteners",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return FastenerEditResponse.model_validate_json(upstream.content)


@router.post("/assemblies/{assembly_id}/fasteners/edit-preview")
async def preview_fastener_edit(
    assembly_id: uuid.UUID,
    request: FastenerEdit,
    user: CurrentUser,
    http_request: Request,
) -> FastenerEditPreview:
    """The assembly as the edit would leave it, to evaluate; nothing is stored."""
    upstream = await forward_documents(
        http_request,
        user,
        "POST",
        f"/api/v1/assemblies/{assembly_id}/fasteners/edit-preview",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return FastenerEditPreview.model_validate_json(upstream.content)
