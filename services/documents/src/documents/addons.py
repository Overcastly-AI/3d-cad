"""``/api/v1/addons``: the caller's add-on switches (ADD-ONS).

The add-ons come from the plugin manifests; what is stored is each user's
choice (``user_addons``). Owner scoping is :mod:`documents.parts`': the gateway
forwards the verified user id and there is no other id to name.

Nothing that reads, expands, evaluates or exports a part looks here: a switch
only decides which commands the web offers.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter
from loft_wire.addons import (
    ADDON_NOT_FOUND,
    AddonSetting,
    AddonsResponse,
    AddonUpdate,
)
from py_kit import get_logger
from py_kit.db import SessionDep
from py_kit.errors import NotFoundError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import custom_features
from documents.db import UserAddon
from documents.parts import Principal

_logger = get_logger("documents.addons")

router = APIRouter(prefix="/api/v1/addons", tags=["addons"])


async def _settings(session: AsyncSession, owner_id: uuid.UUID) -> AddonsResponse:
    rows = await session.execute(
        select(UserAddon.addon, UserAddon.enabled).where(UserAddon.owner_id == owner_id)
    )
    chosen = {addon: enabled for addon, enabled in rows}
    return AddonsResponse(
        addons=[
            AddonSetting(
                **addon.model_dump(),
                enabled=chosen.get(addon.id, False),
                chosen=addon.id in chosen,
            )
            for addon in custom_features.PLUGINS.addons()
        ]
    )


@router.get("")
async def list_addons(owner_id: Principal, session: SessionDep) -> AddonsResponse:
    """Every add-on this server has, by name, and whether the caller has it on."""
    return await _settings(session, owner_id)


@router.put("/{addon_id}")
async def set_addon(
    addon_id: str, request: AddonUpdate, owner_id: Principal, session: SessionDep
) -> AddonsResponse:
    """Turn one add-on on or off for the caller. The last write wins."""
    if addon_id not in {addon.id for addon in custom_features.PLUGINS.addons()}:
        raise NotFoundError("This server has no such add-on.", code=ADDON_NOT_FOUND)
    row = await session.get(UserAddon, (owner_id, addon_id))
    if row is None:
        session.add(
            UserAddon(owner_id=owner_id, addon=addon_id, enabled=request.enabled)
        )
        try:
            await session.flush()
        except IntegrityError:
            # Another tab chose first: this write is the later one.
            await session.rollback()
            row = await session.get_one(UserAddon, (owner_id, addon_id))
    if row is not None:
        row.enabled = request.enabled
        row.updated_at = datetime.now(UTC)
    await session.commit()
    _logger.info(
        "addon_set", owner_id=str(owner_id), addon=addon_id, enabled=request.enabled
    )
    return await _settings(session, owner_id)
