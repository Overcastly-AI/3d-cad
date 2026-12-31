"""``/api/v1/materials/mine``: the caller's own materials.

Thin, auth-gated forwards over :mod:`documents.user_materials`: the caller comes
from the JWT, so no id reaches another account's.
"""

import uuid

from fastapi import APIRouter, Request, Response, status
from loft_wire.custom_materials import (
    UserMaterial,
    UserMaterialCreate,
    UserMaterialList,
    UserMaterialUpdate,
)

from gateway.auth import CurrentUser
from gateway.db import User
from gateway.parts import forward_documents
from gateway.upstream import raise_upstream_error

_PATH = "/api/v1/materials/mine"

router = APIRouter(prefix=_PATH, tags=["materials"])


async def _forward(
    http_request: Request,
    user: User,
    method: str,
    expected: int,
    path: str = "",
    body: UserMaterialCreate | UserMaterialUpdate | None = None,
) -> bytes:
    upstream = await forward_documents(
        http_request,
        user,
        method,
        f"{_PATH}{path}",
        None if body is None else body.model_dump_json(),
    )
    if upstream.status_code != expected:
        raise_upstream_error(upstream, service="Documents")
    return upstream.content


@router.get("")
async def list_user_materials(
    user: CurrentUser, http_request: Request
) -> UserMaterialList:
    """Your own materials, by name."""
    return UserMaterialList.model_validate_json(
        await _forward(http_request, user, "GET", status.HTTP_200_OK)
    )


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_user_material(
    request: UserMaterialCreate, user: CurrentUser, http_request: Request
) -> UserMaterial:
    """Make a material of your own: a name, a density as you type it, a look."""
    return UserMaterial.model_validate_json(
        await _forward(
            http_request, user, "POST", status.HTTP_201_CREATED, body=request
        )
    )


@router.put("/{material_id}")
async def update_user_material(
    material_id: uuid.UUID,
    request: UserMaterialUpdate,
    user: CurrentUser,
    http_request: Request,
) -> UserMaterial:
    """Change a material. Parts made of it keep the copy they have."""
    return UserMaterial.model_validate_json(
        await _forward(
            http_request, user, "PUT", status.HTTP_200_OK, f"/{material_id}", request
        )
    )


@router.delete("/{material_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_material(
    material_id: uuid.UUID, user: CurrentUser, http_request: Request
) -> Response:
    """Delete a material from your own. Parts made of it keep theirs."""
    await _forward(
        http_request, user, "DELETE", status.HTTP_204_NO_CONTENT, f"/{material_id}"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
