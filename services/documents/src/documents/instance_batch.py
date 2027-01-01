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
from py_kit import NotFoundError, get_logger
from py_kit.db import SessionDep

from documents.assemblies import ensure_fresh, graph_response
from documents.assembly_history import ASSEMBLY_HISTORY, ordered_instances
from documents.expansion import check_budget
from documents.holds import refuse_held
from documents.instance_removal import remove_instances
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
    written; a stale ``expected_version`` is 422 ``stale_assembly_version``. A
    write past the request's budget is 503 with nothing written: the gateway
    has stopped waiting by then, and it must not land after that.
    """
    assembly = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    ensure_fresh(assembly, request.expected_version)
    asked = set(request.instance_ids)
    instances = [
        row for row in await ordered_instances(session, assembly_id) if row.id in asked
    ]
    if len(instances) != len(asked):
        raise NotFoundError("Instance not found.", code="instance_not_found")
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, assembly)
    if request.action == "remove":
        await remove_instances(session, owner_id, assembly_id, asked)
    else:
        for instance in instances:
            if request.action == "ground":
                refuse_held(instance)
            instance.grounded = request.action == "ground"
    assembly.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, assembly, pre_op)
    # Read before the commit, so nothing slow is left once it is written.
    graph = await graph_response(session, assembly)
    check_budget("Changing these components")
    await session.commit()
    _logger.info(
        "instances_batched",
        assembly_id=str(assembly_id),
        action=request.action,
        count=len(instances),
        doc_version=assembly.doc_version,
    )
    return graph
