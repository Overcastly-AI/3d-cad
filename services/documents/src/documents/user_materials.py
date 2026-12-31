"""``/api/v1/materials/mine``: the caller's own materials.

Only the caller's: another account's id reads as unknown (404). No document
refers to these rows, each holds its own copy, so an edit or a delete here
changes no part (:mod:`loft_wire.custom_materials`).
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, status
from loft_wire.custom_materials import (
    MAX_USER_MATERIALS,
    CustomMaterialFields,
    UserMaterial,
    UserMaterialCreate,
    UserMaterialList,
    UserMaterialUpdate,
    density_of,
)
from py_kit import get_logger
from py_kit.db import SessionDep
from py_kit.errors import ConflictError, NotFoundError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents.db import UserMaterialRow
from documents.parts import Principal

_logger = get_logger("documents.user_materials")

router = APIRouter(prefix="/api/v1/materials/mine", tags=["materials"])


def _response(row: UserMaterialRow) -> UserMaterial:
    return UserMaterial.model_validate(row, from_attributes=True)


def _write(row: UserMaterialRow, fields: CustomMaterialFields) -> None:
    row.name = fields.name
    row.density_text = fields.density_text
    row.density_unit = fields.density_unit
    row.density_kg_m3 = density_of(fields.density_text, fields.density_unit)
    row.look = fields.look
    row.source_text = fields.source_text
    row.updated_at = datetime.now(UTC)


async def _owned(
    session: AsyncSession, owner_id: uuid.UUID, material_id: uuid.UUID
) -> UserMaterialRow:
    row = (
        await session.execute(
            select(UserMaterialRow)
            .where(
                UserMaterialRow.owner_id == owner_id,
                UserMaterialRow.id == material_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFoundError("Material not found.", code="user_material_not_found")
    return row


async def _commit(session: AsyncSession, name: str) -> None:
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            f"You already have a material named {name!r}.",
            code="user_material_name_taken",
        ) from None


@router.get("")
async def list_user_materials(
    owner_id: Principal, session: SessionDep
) -> UserMaterialList:
    """The caller's own materials, by name."""
    rows = await session.execute(
        select(UserMaterialRow)
        .where(UserMaterialRow.owner_id == owner_id)
        .order_by(func.lower(UserMaterialRow.name), UserMaterialRow.id)
    )
    return UserMaterialList(materials=[_response(row) for row in rows.scalars()])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_user_material(
    request: UserMaterialCreate, owner_id: Principal, session: SessionDep
) -> UserMaterial:
    """Make a material (409 for a name the caller has, or a 201st one)."""
    held = set(
        (
            await session.execute(
                select(UserMaterialRow.id).where(UserMaterialRow.owner_id == owner_id)
            )
        ).scalars()
    )
    if request.id in held:
        raise ConflictError(
            "You already have this material.", code="user_material_exists"
        )
    if len(held) >= MAX_USER_MATERIALS:
        raise ConflictError(
            f"You have {MAX_USER_MATERIALS} materials, the most there can be. "
            "Delete one first.",
            code="user_material_limit",
        )
    row = UserMaterialRow(owner_id=owner_id, id=request.id or uuid.uuid4(), version=1)
    _write(row, request)
    session.add(row)
    await _commit(session, request.name)
    _logger.info("user_material_created", owner_id=str(owner_id), id=str(row.id))
    return _response(row)


@router.put("/{material_id}")
async def update_user_material(
    material_id: uuid.UUID,
    request: UserMaterialUpdate,
    owner_id: Principal,
    session: SessionDep,
) -> UserMaterial:
    """Replace a material's fields. No part changes: each keeps its copy."""
    row = await _owned(session, owner_id, material_id)
    if row.version != request.expected_version:
        raise ConflictError(
            "This material was changed in another window. Open it again.",
            code="user_material_stale",
            details={"version": row.version},
        )
    _write(row, request)
    row.version += 1
    await _commit(session, request.name)
    _logger.info("user_material_updated", owner_id=str(owner_id), id=str(material_id))
    return _response(row)


@router.delete("/{material_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_material(
    material_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> None:
    """Delete a material from the caller's own. Parts made of it keep theirs."""
    await session.delete(await _owned(session, owner_id, material_id))
    await session.commit()
    _logger.info("user_material_deleted", owner_id=str(owner_id), id=str(material_id))
