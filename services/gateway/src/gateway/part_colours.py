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


def _part_id(part_key: str) -> uuid.UUID | None:
    """The part a ``part_key`` (``<part id>@<version or tip>``) names."""
    try:
        return uuid.UUID(part_key.partition("@")[0])
    except ValueError:
        return None


async def with_part_colours(
    request: ExportAssemblyRequest, user: User, http_request: Request
) -> ExportAssemblyRequest:
    """*request* with the stored colours of its parts, unless it already states
    them or the format (STL) holds none. A part the caller does not own exports
    uncoloured, as its name would stay unknown."""
    if request.format == "stl" or "part_appearances" in request.model_fields_set:
        return request
    keys = {
        key: part_id
        for key in dict.fromkeys(_part_keys(request.instances))
        if (part_id := _part_id(key)) is not None
    }
    gate = asyncio.Semaphore(_CONCURRENCY)

    async def read(key: str, part_id: uuid.UUID) -> PartAppearances | None:
        async with gate:
            upstream = await forward_documents(
                http_request, user, "GET", f"/api/v1/parts/{part_id}"
            )
        if upstream.status_code >= 500:
            raise_upstream_error(upstream, service="Documents")
        if upstream.status_code != 200:
            return None
        try:
            part = PartResponse.model_validate_json(upstream.content)
        except ValidationError:
            # As for the assembly's name: never a failed export over it.
            return None
        if not part.appearances and not part.face_appearances:
            return None
        return PartAppearances(
            part_key=key,
            appearances=part.appearances,
            face_appearances=part.face_appearances,
        )

    found = await asyncio.gather(*(read(key, part) for key, part in keys.items()))
    coloured = [entry for entry in found if entry is not None]
    if not coloured:
        return request
    return request.model_copy(update={"part_appearances": coloured})
