"""Parts that cross the line between a design and the parts list (docs/design/one-file).

``POST /api/v1/assemblies/{id}/parts/{part_id}/save-out`` ("Save as its own part")
takes one of the design's own parts out of it: the part gets a name and a folder in
Parts, and every component that shows it is linked from then on. It is the same part,
with the same id, so nothing that names it changes.

``POST /api/v1/assemblies/{id}/parts/{part_id}/copy-here`` ("Make a copy here") is the
other way: the design gets a copy of a linked part, and every component of the design
that showed the part shows the copy. The components stay, and their joints, patterns and
mirrors follow. What names a face of the part from further away (a sketch that follows
it, a drawing of the design, an assembly the design is placed in) is read through
:mod:`documents.part_copies`.

Each is one undo step of the design (:mod:`documents.part_ownership`). Locks are taken
in the order :mod:`documents.own_parts` states. No kernel import (CLAUDE.md boundaries).
"""

import uuid
from collections.abc import Iterator
from typing import Any, cast

from fastapi import APIRouter
from loft_wire.assemblies import AssemblyGraphResponse
from loft_wire.design_parts import PartCopyHere, PartSaveOut
from py_kit import ConflictError, NotFoundError, get_logger
from py_kit.db import SessionDep
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assemblies import ensure_fresh, graph_response
from documents.assembly_history import (
    ASSEMBLY_HISTORY,
    ordered_instances,
    ordered_mates,
    ordered_mirrors,
    ordered_patterns,
)
from documents.component_names import name_component
from documents.filing import resolve_destination
from documents.id_remap import Elsewhere, remap_ids
from documents.part_copies import copied_from
from documents.part_copy import read_tree, write_tree
from documents.part_ownership import SAVED_OUT, SavedOut, file_part
from documents.parts import Principal, get_owned_assembly, referenced_document_exists

_logger = get_logger("documents.part_moves")

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])


async def _shown_part(
    session: AsyncSession, owner_id: uuid.UUID, part_id: uuid.UUID, *, shown: bool
) -> db.Part:
    """The part a component of the design shows, read under the lock held on it."""
    part = await session.get(db.Part, part_id, populate_existing=True)
    if part is None or part.owner_id != owner_id or not shown:
        raise NotFoundError(
            "That part is not in this design any more.", code="component_not_found"
        )
    return part


@router.post("/{assembly_id}/parts/{part_id}/save-out")
async def save_out(
    assembly_id: uuid.UUID,
    part_id: uuid.UUID,
    request: PartSaveOut,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Save one of the design's own parts as a part of its own (module docstring).

    One undo step. 409 ``part_is_linked`` for a part that is not the design's, 409
    ``part_name_taken`` where the name is in use, 422 ``stale_assembly_version``.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    await resolve_destination(session, owner_id, request.folder_id, "part")
    instances = await ordered_instances(session, assembly_id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    await session.execute(
        select(db.Part.id)
        .where(db.Part.id == part_id, db.Part.owner_id == owner_id)
        .with_for_update()
    )
    part = await _shown_part(
        session,
        owner_id,
        part_id,
        shown=any(row.ref_document_id == part_id for row in instances),
    )
    if part.design_id != assembly_id:
        raise ConflictError(
            f"{part.name} is already a part of its own.", code="part_is_linked"
        )
    note = SavedOut(
        part_id=str(part_id),
        was=part.name,
        name=request.name,
        folder_id=None if request.folder_id is None else str(request.folder_id),
    )
    await file_part(session, part, request.name, request.folder_id)
    name_component(instances, part_id, request.name)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op, {SAVED_OUT: note})
    await session.commit()
    _logger.info(
        "part_saved_out",
        assembly_id=str(assembly_id),
        part_id=str(part_id),
        doc_version=assembly.doc_version,
    )
    return await graph_response(session, assembly)


def _named_occurrences(value: Any) -> Iterator[str]:
    """Every occurrence a joint's, pattern's or mirror's params take a face of."""
    if isinstance(value, dict):
        for key, item in cast(dict[str, Any], value).items():
            if key == "instance_id":
                yield str(item)
            else:
                yield from _named_occurrences(item)
    elif isinstance(value, list):
        for item in cast(list[Any], value):
            yield from _named_occurrences(item)


@router.post("/{assembly_id}/parts/{part_id}/copy-here")
async def copy_here(
    assembly_id: uuid.UUID,
    part_id: uuid.UUID,
    request: PartCopyHere,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Give the design its own copy of a linked part (module docstring).

    One undo step. The part itself, its versions and its drawings stay as they are.
    409 ``part_in_design`` for a part that is already the design's, 422
    ``stale_assembly_version``.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    instances = await ordered_instances(session, assembly_id)
    moving = [row for row in instances if row.ref_document_id == part_id]
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    # Held (shared) while it is read, so the copy is of one moment.
    held_row = await referenced_document_exists(session, owner_id, part_id, "part")
    part = await _shown_part(
        session, owner_id, part_id, shown=held_row and bool(moving)
    )
    if part.design_id == assembly_id:
        raise ConflictError(
            f"{part.name} already belongs to {assembly.name}.", code="part_in_design"
        )
    held = await read_tree(session, part)
    copy = db.Part(
        id=uuid.uuid4(),
        owner_id=owner_id,
        design_id=assembly_id,
        name=part.name,
        copied_from=copied_from(held, assembly_id),
    )
    await write_tree(session, held, copy, held.mapping)
    for row in moving:
        row.ref_document_id = copy.id
    direct = {str(row.id) for row in instances}
    for row in (
        *await ordered_mates(session, assembly_id),
        *await ordered_patterns(session, assembly_id),
        *await ordered_mirrors(session, assembly_id),
    ):
        # A linked sub-assembly may show the part too, and goes on showing it.
        inside = frozenset(set(_named_occurrences(row.params)) - direct)
        params = remap_ids(row.params, held.mapping, elsewhere=Elsewhere(inside, {}))
        if params != row.params:
            row.params = params
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "part_copied_here",
        assembly_id=str(assembly_id),
        source_part_id=str(part_id),
        part_id=str(copy.id),
        components=len(moving),
        doc_version=assembly.doc_version,
    )
    return await graph_response(session, assembly)
