"""A part or assembly whose file lacks features that failed (RESEARCH §39).

Features that do not need a failed one still build, so a part can have a body
that is not the whole part. The app says so on screen; a file outlives the
screen, and a script never had one. So every export route sends
``X-Loft-Incomplete``, the file's name ends in ``-partial``, and a drawing
prints a line on the sheet. Pure pydantic.
"""

import uuid
from typing import Any

from pydantic import BaseModel, Field

from loft_wire.features import EvaluateTreeResult, FeatureError
from loft_wire.omitted_occurrences import (
    MAX_OMITTED_HEADER_BYTES,
    OmittedOccurrences,
    OmittedPart,
    encode_omitted_header,
)

#: Response header on every export route, present only when the file shows a part
#: without some of its features. Its value is :class:`OmittedOccurrences` naming
#: those parts, in the ASCII JSON of ``X-Loft-Omitted-Occurrences``.
INCOMPLETE_HEADER = "X-Loft-Incomplete"

PART_INCOMPLETE = "part_incomplete"


class DrawnPart(BaseModel):
    """What a drawing of one part says about features that were not built."""

    part_incomplete: FeatureError | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        description="Set when some of the part's features failed or wait for one "
        "that did: the views and dimensions show the part without them (none at all "
        "when `part_error` is set too). Omitted for a whole part.",
    )
    incomplete_parts: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        description="For a drawing of an assembly: the parts drawn without some of "
        "their features, then those left out because they have no body.",
    )


class DrawnAssemblyParts(BaseModel):
    """The same for a drawing of an assembly, by part."""

    incomplete: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        description="The parts drawn without some of their features, which failed or "
        "wait for one that did. Omitted when every part is whole.",
    )


def incomplete_part(result: EvaluateTreeResult) -> FeatureError | None:
    """Why the body of *result* is not the whole part, or ``None`` when it is:
    what an assembly, a drawing or a file of the part must say about it."""
    failed = next((f for f in result.features if f.status == "error"), None)
    if failed is None:
        return None
    missing = sum(f.status in ("error", "skipped") for f in result.features)
    count = "1 feature was" if missing == 1 else f"{missing} features were"
    why = "" if failed.error is None else f" The first problem: {failed.error.message}"
    return FeatureError(
        code=PART_INCOMPLETE,
        message=f"{count} not built, so the part is not complete.{why}",
        upstream_feature_id=failed.feature_id,
    )


def incomplete_headers(
    error: FeatureError | None, *, name: str | None, document_id: uuid.UUID
) -> dict[str, str]:
    """The headers of a file of ONE document that is incomplete for *error*;
    none for a whole one."""
    whole = None if error is None else one_part(error, name, document_id)
    return parts_headers(whole)


def parts_headers(parts: OmittedOccurrences | None) -> dict[str, str]:
    """The headers of a file that lacks something of *parts*; none for ``None``."""
    return {} if parts is None else {INCOMPLETE_HEADER: encode_omitted_header(parts)}


def one_part(
    error: FeatureError, name: str | None, document_id: uuid.UUID, count: int = 1
) -> OmittedOccurrences:
    """One document that is incomplete for *error*, placed *count* times."""
    part = OmittedPart(
        name=name or "Part",
        part_document_id=str(document_id),
        code=error.code,
        message=error.message,
        occurrences=count,
    )
    return OmittedOccurrences(count=count, parts=[part])


def joined(
    *several: OmittedOccurrences | None,
) -> OmittedOccurrences | None:
    """All the parts of *several*, in order; ``None`` when there are none."""
    parts = [part for some in several if some is not None for part in some.parts]
    if not parts:
        return None
    return OmittedOccurrences(count=sum(p.occurrences for p in parts), parts=parts)


def pieces_missing_line(parts: OmittedOccurrences | None) -> str | None:
    """The line a cut list or materials list ends with when features of a part
    were not built: nobody may buy from it unwarned. ``None`` for a whole list."""
    if parts is None:
        return None
    why = " ".join(f"{part.name}: {part.message}" for part in parts.parts)
    return f"NOT COMPLETE: pieces may be missing from this list. {why}"


def partial_filename(filename: str) -> str:
    """``bracket.step`` as ``bracket-partial.step``."""
    stem, dot, suffix = filename.rpartition(".")
    if stem.endswith("-partial"):
        return filename
    return f"{stem}-partial{dot}{suffix}"


def with_incomplete_header(
    responses: dict[int | str, dict[str, Any]],
) -> dict[int | str, dict[str, Any]]:
    """*responses* of an export route, declaring ``X-Loft-Incomplete`` on the 200."""
    responses[200].setdefault("headers", {})[INCOMPLETE_HEADER] = {
        "description": "Present only when the file shows a part without some of its "
        "features, because they failed or wait for one that did: "
        "`OmittedOccurrences` naming those parts, as ASCII-only compact JSON of at "
        f"most {MAX_OMITTED_HEADER_BYTES} bytes.",
        "schema": {"type": "string"},
    }
    return responses
