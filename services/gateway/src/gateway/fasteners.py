"""The fastener library (FASTENER-LIBRARY), proxied from documents.

Documents owns it: the table is served, a fastener is expanded for a preview,
and an insert writes the library part, its instances and their joints in one
step. Refusals re-surface verbatim.
"""

import uuid

from fastapi import APIRouter, Request, status
from loft_wire.fastener_insert import (
    FastenerInsert,
    FastenerInsertResponse,
    FastenerPreview,
)
from loft_wire.fasteners import FastenerCatalog, FastenerSpec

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
    """Put one fastener in each picked hole, seated and jointed (201)."""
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
