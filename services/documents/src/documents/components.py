"""``POST /api/v1/assemblies/{id}/components``: a new part inside a design.

Fusion's New Component (docs/design/one-file): one step makes an empty part that
belongs to the design and places it at the origin. The part takes the design's
units and is in no list. The first component is grounded, as the first of a STEP
import is; a later one is free to move, or held on the face it was started on
(:mod:`documents.holds`).

Undoing the step takes the component out and keeps the part's row, so redo (or
an undo of a later delete) brings back everything drawn in it since
(:mod:`documents.own_parts`). No kernel import (CLAUDE.md boundaries).
"""

import uuid
from collections.abc import Collection

from fastapi import APIRouter, status
from loft_wire.assemblies import (
    IDENTITY_PLACEMENT,
    MAX_ASSEMBLY_INSTANCES,
    ComponentMutationResponse,
    InstanceResponse,
)
from loft_wire.design_parts import ComponentCreate
from loft_wire.parts import PartResponse
from py_kit import ValidationApiError, get_logger
from py_kit.db import SessionDep

from documents import db
from documents.assemblies import ensure_fresh
from documents.assembly_history import ASSEMBLY_HISTORY, ordered_instances
from documents.component_names import copy_instance_name
from documents.db_document_settings import DOCUMENT_SETTINGS
from documents.holds import start_hold
from documents.occurrences import reject_oversize
from documents.own_parts import placed_own_parts
from documents.parts import Principal, get_owned_assembly

_logger = get_logger("documents.components")

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])


def _next_part_name(taken: Collection[str]) -> str:
    """The first of "Part 1", "Part 2" ... that no part in the design has. One kept for
    its undo does not count: the two are never placed together."""
    number = 1
    while f"Part {number}" in taken:
        number += 1
    return f"Part {number}"


@router.post("/{assembly_id}/components", status_code=status.HTTP_201_CREATED)
async def create_component(
    assembly_id: uuid.UUID,
    request: ComponentCreate,
    owner_id: Principal,
    session: SessionDep,
) -> ComponentMutationResponse:
    """Make a part inside the design, at the origin or on a face (201).

    One undo step. Refusals are an insert's: another user's assembly is a
    uniform 404, a stale ``expected_version`` is 422 ``stale_assembly_version``,
    and a full assembly is 422 ``instance_limit_exceeded``. A face on no part of the
    assembly is 422 ``hold_host_unknown``.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    siblings = await ordered_instances(session, assembly_id)
    if len(siblings) >= MAX_ASSEMBLY_INSTANCES:
        raise ValidationApiError(
            f"An assembly holds at most {MAX_ASSEMBLY_INSTANCES} instances "
            "(per-request work bound); delete instances before adding more.",
            code="instance_limit_exceeded",
            details={"max_instances": MAX_ASSEMBLY_INSTANCES},
        )
    hold, placement = None, IDENTITY_PLACEMENT
    if request.on is not None:
        hold, placement = await start_hold(session, owner_id, assembly_id, request.on)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    name = request.name or _next_part_name(
        {part.name for part in await placed_own_parts(session, assembly_id)}
    )
    part = db.Part(
        id=uuid.uuid4(),
        # The design's owner, never the request's word for it.
        owner_id=assembly.owner_id,
        design_id=assembly.id,
        name=name,
        **{column: getattr(assembly, column) for column in DOCUMENT_SETTINGS},
    )
    await reject_oversize(session, owner_id, assembly_id, adding=("part", part.id))
    session.add(part)
    await session.flush()
    instance = db.Instance(
        id=uuid.uuid4(),
        assembly_id=assembly_id,
        ref_document_id=part.id,
        ref_document_kind="part",
        ref_pinned_version=None,
        name=copy_instance_name(name, (row.name for row in siblings)),
        grounded=not siblings,
        placement=placement.model_dump(mode="json"),
        hold=None if hold is None else hold.model_dump(mode="json"),
        order_index=len(siblings),
    )
    session.add(instance)
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "component_created",
        assembly_id=str(assembly_id),
        instance_id=str(instance.id),
        part_id=str(part.id),
        doc_version=assembly.doc_version,
    )
    return ComponentMutationResponse(
        instance=InstanceResponse.model_validate(instance),
        part=PartResponse.model_validate(part),
        doc_version=assembly.doc_version,
    )
