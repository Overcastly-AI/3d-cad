"""The colours of an assembly's parts, for its export (APPEARANCE-ASSEMBLY-MIXED).

A part's colours are stored with the part, not in the assembly graph an export
is asked for with, so they are read here: once per part however often it is
used, for the caller's own parts only.
"""

import asyncio
import uuid
from collections.abc import Iterator

from fastapi import Request
from loft_wire.assemblies import EvaluatedInstance, ExportAssemblyRequest
from loft_wire.face_appearances import PartAppearances
from loft_wire.loft_file import LoftTree, LoftVersionList
from loft_wire.parts import PartResponse
from pydantic import ValidationError

from gateway.db import User
from gateway.parts import forward_documents
from gateway.upstream import raise_upstream_error

#: Part reads in flight at once for one export.
_CONCURRENCY = 8


def _part_keys(instances: list[EvaluatedInstance]) -> Iterator[str]:
    for instance in instances:
        if instance.sub_assembly is not None:
            yield from _part_keys(instance.sub_assembly.instances)
        else:
            yield instance.part_key


def _part_ref(part_key: str) -> tuple[uuid.UUID, int | None] | None:
    """The part a ``part_key`` (``<part id>@<version or tip>``) names, and the
    saved version an occurrence is pinned to (``None``: the part as it is)."""
    part, _, version = part_key.partition("@")
    try:
        return uuid.UUID(part), None if version in ("", "tip") else int(version)
    except ValueError:
        return None


async def with_part_colours(
    request: ExportAssemblyRequest, user: User, http_request: Request
) -> ExportAssemblyRequest:
    """*request* with the stored colours of its parts, unless it already states
    them or the format (STL) holds none. An occurrence pinned to a saved version
    takes that version's colours. A part the caller does not own exports
    uncoloured, as its name would stay unknown."""
    if request.format == "stl" or "part_appearances" in request.model_fields_set:
        return request
    keys = {
        key: ref
        for key in dict.fromkeys(_part_keys(request.instances))
        if (ref := _part_ref(key)) is not None
    }
    gate = asyncio.Semaphore(_CONCURRENCY)

    async def read(
        key: str, part_id: uuid.UUID, seq: int | None
    ) -> PartAppearances | None:
        path = f"/api/v1/parts/{part_id}"
        async with gate:
            upstream = await forward_documents(
                http_request,
                user,
                "GET",
                path if seq is None else f"{path}/loft-versions",
            )
        if upstream.status_code >= 500:
            raise_upstream_error(upstream, service="Documents")
        if upstream.status_code != 200:
            return None
        part: PartResponse | LoftTree | None
        try:
            if seq is None:
                part = PartResponse.model_validate_json(upstream.content)
            else:
                saved = LoftVersionList.model_validate_json(upstream.content).versions
                part = next((v.tree for v in saved if v.seq == seq), None)
        except ValidationError:
            # As for the assembly's name: never a failed export over it.
            return None
        if part is None:
            return None
        if not part.appearances and not part.face_appearances:
            return None
        return PartAppearances(
            part_key=key,
            appearances=part.appearances,
            face_appearances=part.face_appearances,
        )

    found = await asyncio.gather(
        *(read(key, part, seq) for key, (part, seq) in keys.items())
    )
    coloured = [entry for entry in found if entry is not None]
    if not coloured:
        return request
    return request.model_copy(update={"part_appearances": coloured})
