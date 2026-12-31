"""``/api/v1/settings``: the caller's own settings (``user_settings``).

Only what the user chose is stored. A change names the settings it changes, so
two windows, or an old one, never write over each other's; of two changes to one
setting the last wins. Nothing that reads, rebuilds or exports a document looks
here.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter
from loft_wire.user_settings import (
    UserSettings,
    UserSettingsResponse,
    UserSettingsUpdate,
)
from py_kit import get_logger
from py_kit.db import SessionDep
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents.db import UserSettingsRow
from documents.parts import Principal

_logger = get_logger("documents.user_settings")

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


def _settings(chosen: dict[str, Any]) -> UserSettings:
    """*chosen* over the defaults. One this version does not take (written by a
    newer one) reads as its default; the others still hold."""
    good = {
        name: value
        for name, value in chosen.items()
        if name in UserSettings.model_fields and _takes(name, value)
    }
    return UserSettings.model_validate(good)


def _takes(name: str, value: object) -> bool:
    try:
        UserSettings.model_validate({name: value})
    except ValueError:
        return False
    return True


async def _row(
    session: AsyncSession, owner_id: uuid.UUID, *, for_update: bool = False
) -> UserSettingsRow | None:
    query = select(UserSettingsRow).where(UserSettingsRow.owner_id == owner_id)
    if for_update:
        query = query.with_for_update()
    return (await session.execute(query)).scalar_one_or_none()


async def _insert(
    session: AsyncSession, owner_id: uuid.UUID, chosen: dict[str, Any]
) -> bool:
    """Store the first settings; False when another window did meanwhile."""
    session.add(UserSettingsRow(owner_id=owner_id, chosen=chosen))
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return False
    return True


@router.get("")
async def get_settings(
    owner_id: Principal, session: SessionDep
) -> UserSettingsResponse:
    """The caller's settings, and whether the account has any of its own."""
    row = await _row(session, owner_id)
    return UserSettingsResponse(
        settings=_settings({} if row is None else row.chosen), stored=row is not None
    )


@router.patch("")
async def update_settings(
    request: UserSettingsUpdate, owner_id: Principal, session: SessionDep
) -> UserSettingsResponse:
    """Change the settings the request names; the others stay."""
    changes = request.model_dump(mode="json", exclude_none=True)
    row = await _row(session, owner_id, for_update=True)
    if row is None and not await _insert(session, owner_id, changes):
        row = await _row(session, owner_id, for_update=True)
    if row is not None:
        row.chosen = {**row.chosen, **changes}
        row.updated_at = datetime.now(UTC)
        await session.commit()
    _logger.info("settings_changed", owner_id=str(owner_id), names=sorted(changes))
    return await get_settings(owner_id, session)


@router.post("/adopt")
async def adopt_settings(
    request: UserSettingsUpdate, owner_id: Principal, session: SessionDep
) -> UserSettingsResponse:
    """Move in what a browser kept from before settings were on the account.

    Only while the account has none: a second browser, or an older one much
    later, changes nothing. The answer is what the account holds either way.
    """
    if await _row(session, owner_id) is None:
        moved = await _insert(
            session, owner_id, request.model_dump(mode="json", exclude_none=True)
        )
        _logger.info("settings_adopted", owner_id=str(owner_id), moved=moved)
    return await get_settings(owner_id, session)
