"""A part or assembly whose file lacks features that failed (RESEARCH §38).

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
        description="Set when the part HAS a body but some of its features failed "
        "or wait for one that did: the views and dimensions show the part without "
        "them. Omitted for a whole part.",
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
    if error is None:
        return {}
    part = OmittedPart(
        name=name or "Part",
        part_document_id=str(document_id),
        code=error.code,
        occurrences=1,
    )
    return {
        INCOMPLETE_HEADER: encode_omitted_header(
            OmittedOccurrences(count=1, parts=[part])
        )
    }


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
