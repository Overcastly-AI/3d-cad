"""In-context links: carry geometry's resolved values to documents
(ASM-A3-IN-CONTEXT, RESEARCH §24).

Geometry resolves each in-context link inside its context assembly's
evaluation and says which values changed; documents stores the last resolved
value so the edited part rebuilds the same way out of context. Neither talks
to the other (CLAUDE.md), so the gateway joins them after
``/geometry/assembly/evaluate``.

Only a COMMITTED evaluation may write. The caller opts in (``write_back``;
the workspace's own evaluation does, a live preview of a draft joint or move
never does), and the gateway then checks that the request is the assembly as
stored at its version: the same instances at the same poses, the same mates
and patterns. Anything else is a draft, and nothing is written. One documents
write per edited part, as the caller (documents checks ownership and that each
item's link is still exactly the one resolved). A failed write is logged and
the evaluation still answers: the next committed evaluation writes it again.

The places of components held on a face (:mod:`loft_wire.component_hold`) go the same
way, in one documents write for the assembly. A place is what an evaluation finds, so
two requests that differ only there are the same assembly.
"""

import uuid
from collections import defaultdict
from typing import Any

from fastapi import Request
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    EvaluatedInstance,
    Placement,
)
from loft_wire.component_hold import HoldPlaceItem, HoldPlaceWrite
from loft_wire.in_context import InContextResolvedItem, InContextResolvedWrite
from py_kit import get_logger

from gateway.db import User
from gateway.parts import forward_documents

_logger = get_logger("gateway.in_context")


def resolved_writes(
    result: EvaluateAssemblyResult,
) -> dict[uuid.UUID, InContextResolvedWrite]:
    """The changed resolved values of *result*, grouped by edited part."""
    items: dict[uuid.UUID, list[InContextResolvedItem]] = defaultdict(list)
    for status in result.in_context:
        if status.state != "ok" or not status.changed or status.resolved is None:
            continue
        items[status.part_id].append(
            InContextResolvedItem(
                feature_id=status.feature_id,
                entity_id=status.entity_id,
                assembly_id=result.assembly_id,
                host_occurrence_id=status.host_occurrence_id,
                occurrence_id=status.occurrence_id,
                part_id=status.referenced_part_id,
                edge=status.edge,
                resolved=status.resolved,
            )
        )
    return {
        part_id: InContextResolvedWrite(items=part_items)
        for part_id, part_items in items.items()
    }


#: A pose that differs by less (mm, or a quaternion's part) is the same one.
_SAME = 1e-9


def _numbers(at: Placement) -> tuple[float, ...]:
    p, q = at.position, at.orientation
    return (p.x, p.y, p.z, q.x, q.y, q.z, q.w)


def held_places(
    request: EvaluateAssemblyRequest, result: EvaluateAssemblyResult
) -> HoldPlaceWrite | None:
    """Where the held components stand now, in their host and in the assembly, if that
    is not what *request* says; ``None`` when none moved. One whose face is lost keeps
    its place in the host, and still goes where the host goes."""
    sent = {inst.instance_id: inst for inst in request.instances}
    items: list[HoldPlaceItem] = []
    for status in result.holds:
        inst = sent.get(status.instance_id)
        if inst is None or inst.hold is None:
            continue
        was, now = _numbers(inst.placement), _numbers(status.placement)
        stood = all(abs(a - b) <= _SAME for a, b in zip(was, now, strict=True))
        if status.changed or not stood:
            hold = inst.hold.model_copy(update={"place": status.place})
            items.append(
                HoldPlaceItem(
                    instance_id=status.instance_id,
                    hold=hold,
                    placement=status.placement,
                )
            )
    return HoldPlaceWrite(items=items) if items else None


def _pose(inst: EvaluatedInstance) -> str:
    """Where a component stands, or, for a held one, what it is held on."""
    if inst.hold is None:
        return inst.placement.model_dump_json()
    return "held " + inst.hold.model_dump_json(exclude={"place"})


def structure_of(request: EvaluateAssemblyRequest) -> Any:
    """What makes a request the stored assembly (and not a draft): its
    version, and every instance's pose, grounding, part and sub-assembly
    structure, every mate, every pattern and every mirror, at every level. Part features
    are left out: a part edit is not an assembly draft."""

    def level(req: EvaluateAssemblyRequest) -> Any:
        return {
            "instances": sorted(
                (
                    str(inst.instance_id),
                    inst.part_key,
                    _pose(inst),
                    inst.grounded,
                    None if inst.sub_assembly is None else level(inst.sub_assembly),
                )
                for inst in req.instances
            ),
            "mates": sorted(
                (str(m.mate_id), m.order_index, m.mate.model_dump_json())
                for m in req.mates
            ),
            "patterns": sorted(p.model_dump_json() for p in req.patterns),
            "mirrors": sorted(m.model_dump_json() for m in req.mirrors),
        }

    return (str(request.assembly_id), request.version, level(request))


async def _is_committed(
    http_request: Request, user: User, request: EvaluateAssemblyRequest
) -> bool:
    """Whether *request* is the assembly as documents stores it now."""
    upstream = await forward_documents(
        http_request,
        user,
        "GET",
        f"/api/v1/assemblies/{request.assembly_id}/evaluation-request",
    )
    if upstream.status_code != 200:
        return False
    stored = EvaluateAssemblyRequest.model_validate_json(upstream.content)
    return structure_of(stored) == structure_of(request)


async def write_back(
    http_request: Request,
    user: User,
    request: EvaluateAssemblyRequest,
    result: EvaluateAssemblyResult,
) -> None:
    """Store every changed resolved value and held place of *result* in documents, when
    *request* is the committed assembly (module docstring)."""
    writes = {
        f"/api/v1/parts/{part_id}/in-context/resolved": body.model_dump_json()
        for part_id, body in resolved_writes(result).items()
    }
    held = held_places(request, result)
    if held is not None:
        path = f"/api/v1/assemblies/{request.assembly_id}/holds/places"
        writes[path] = held.model_dump_json()
    if not writes:
        return
    try:
        committed = await _is_committed(http_request, user, request)
    except Exception as exc:
        _logger.warning("in_context_check_failed", error=str(exc))
        return
    if not committed:
        _logger.info(
            "in_context_write_skipped_draft", assembly_id=str(request.assembly_id)
        )
        return
    for path, body in writes.items():
        try:
            upstream = await forward_documents(
                http_request, user, "POST", path, json_content=body
            )
        except Exception as exc:
            _logger.warning("in_context_write_failed", path=path, error=str(exc))
            continue
        if upstream.status_code != 200:
            _logger.warning(
                "in_context_write_refused", path=path, status=upstream.status_code
            )
