"""The warning a script gets for a file that is not the whole part.

A failed feature stops only what needs it, so a part with a failed feature still
exports a body. The app says so on screen and the file's own name says
``-partial``, but a script names its file itself: it is told here, from the
``X-Loft-Incomplete`` header geometry writes.
"""

from __future__ import annotations

import warnings

from loft_wire.incomplete import INCOMPLETE_HEADER
from loft_wire.omitted_occurrences import OmittedOccurrences, decode_omitted_header

from loft.transport import FileResponse

__all__ = ["IncompletePartWarning", "warn_if_incomplete"]


class IncompletePartWarning(UserWarning):
    """An exported file holds a part without some of its features.

    ``parts`` is the decoded header: each such part by name, and how many times
    the file holds it.
    """

    def __init__(self, message: str, parts: OmittedOccurrences) -> None:
        super().__init__(message)
        self.parts = parts


def warn_if_incomplete(exported: FileResponse, target: str, *, stacklevel: int) -> None:
    header = exported.headers.get(INCOMPLETE_HEADER)
    if header is None:
        return
    parts = decode_omitted_header(header)
    names = [part.name for part in parts.parts]
    if not parts.complete:
        names.append("more not listed")
    warnings.warn(
        IncompletePartWarning(
            f"{target} is not complete: features that failed are missing from "
            f"{', '.join(names)}. Part.evaluate() says which.",
            parts,
        ),
        stacklevel=stacklevel,
    )
