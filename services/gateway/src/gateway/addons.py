"""``/api/v1/addons``: the caller's add-on switches (ADD-ONS).

Thin, auth-gated forwards over :mod:`documents.addons`, as the price book's:
the caller comes from the JWT and documents scopes the switches to that user,
so they follow the user to another computer.
"""

from typing import Annotated

from fastapi import APIRouter, Path, Request, status
from loft_wire.addons import AddonsResponse, AddonUpdate

from gateway.auth import CurrentUser
from gateway.parts import forward_documents
from gateway.upstream import raise_upstream_error

_SERVICE = "Documents"

router = APIRouter(prefix="/api/v1/addons", tags=["addons"])


@router.get("")
async def list_addons(user: CurrentUser, http_request: Request) -> AddonsResponse:
    """Every add-on this server has, by name, and whether you have it on. An
    add-on is a set of tools; off hides its commands and never changes a part."""
    upstream = await forward_documents(http_request, user, "GET", "/api/v1/addons")
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AddonsResponse.model_validate_json(upstream.content)


@router.put("/{addon_id}")
async def set_addon(
    addon_id: Annotated[str, Path(pattern=r"^[a-z][a-z0-9_]{0,63}$")],
    request: AddonUpdate,
    user: CurrentUser,
    http_request: Request,
) -> AddonsResponse:
    """Turn one add-on on or off for you, on every computer you sign in from."""
    upstream = await forward_documents(
        http_request,
        user,
        "PUT",
        f"/api/v1/addons/{addon_id}",
        request.model_dump_json(),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service=_SERVICE)
    return AddonsResponse.model_validate_json(upstream.content)
