"""``/api/v1/settings``: the caller's own settings.

Thin, auth-gated forwards over :mod:`documents.user_settings`, as the add-ons':
the caller comes from the JWT, so the settings follow them to another computer.
"""

from fastapi import APIRouter, Request, status
from loft_wire.user_settings import UserSettingsResponse, UserSettingsUpdate

from gateway.auth import CurrentUser
from gateway.parts import forward_documents
from gateway.upstream import raise_upstream_error

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


async def _forward(
    http_request: Request,
    user: CurrentUser,
    method: str,
    path: str = "",
    body: UserSettingsUpdate | None = None,
) -> UserSettingsResponse:
    upstream = await forward_documents(
        http_request,
        user,
        method,
        f"/api/v1/settings{path}",
        None if body is None else body.model_dump_json(exclude_none=True),
    )
    if upstream.status_code != status.HTTP_200_OK:
        raise_upstream_error(upstream, service="Documents")
    return UserSettingsResponse.model_validate_json(upstream.content)


@router.get("")
async def get_settings(
    user: CurrentUser, http_request: Request
) -> UserSettingsResponse:
    """Your settings, the same on every computer you sign in from."""
    return await _forward(http_request, user, "GET")


@router.patch("")
async def update_settings(
    request: UserSettingsUpdate, user: CurrentUser, http_request: Request
) -> UserSettingsResponse:
    """Change the settings you name; the others stay as they are."""
    return await _forward(http_request, user, "PATCH", "", request)


@router.post("/adopt")
async def adopt_settings(
    request: UserSettingsUpdate, user: CurrentUser, http_request: Request
) -> UserSettingsResponse:
    """Move in the settings this browser kept, only while your account has none."""
    return await _forward(http_request, user, "POST", "/adopt", request)
