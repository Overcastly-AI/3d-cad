"""``POST /api/v1/assemblies/{id}/instances/batch``: one thing done to several.

What the assembly tree does to all the copies of a part at once: ground them,
unground them, or remove them with the mates that name them. All of them or
none, one ``doc_version`` bump and one undo step, whatever the count.

Split from :mod:`documents.assemblies` to keep that module under the
file-size ratchet. No kernel import (CLAUDE.md boundaries).
"""

import uuid

from fastapi import APIRouter
from loft_wire.assemblies import AssemblyGraphResponse, InstanceBatch
from py_kit import get_logger
from py_kit.db import SessionDep

from documents.assemblies import (
    ensure_fresh,
    get_instance,
    graph_response,
    remove_instance,
)
from documents.assembly_history import ASSEMBLY_HISTORY
from documents.parts import Principal, get_owned_assembly

_logger = get_logger("documents.instance_batch")

router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])


@router.post("/{assembly_id}/instances/batch")
async def batch_instances(
    assembly_id: uuid.UUID,
    request: InstanceBatch,
    owner_id: Principal,
    session: SessionDep,
) -> AssemblyGraphResponse:
    """Ground, unground or remove several instances; returns the updated graph.

    An id that is not an instance of this assembly is a 404 and nothing is
    written; a stale ``expected_version`` is 422 ``stale_assembly_version``.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    # An id named twice counts once; the order given is kept.
    instances = [
        await get_instance(session, assembly, instance_id)
        for instance_id in dict.fromkeys(request.instance_ids)
    ]
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    for instance in instances:
        if request.action == "remove":
            # The one before it moved this one's place in the list.
            await session.refresh(instance)
            await remove_instance(session, owner_id, instance)
        else:
            instance.grounded = request.action == "ground"
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    await session.commit()
    _logger.info(
        "instances_batched",
        assembly_id=str(assembly_id),
        action=request.action,
        count=len(instances),
        doc_version=assembly.doc_version,
    )
    return await graph_response(session, assembly)
