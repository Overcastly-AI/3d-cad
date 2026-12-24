"""``Content-Disposition`` for a download named after a user's document.

A document name is free text, so the filename built from it is too. The header
carries it twice (RFC 6266): ``filename=`` as plain printable ASCII with
anything else replaced by ``_``, for clients that read only that, and
``filename*=UTF-8''...`` (RFC 5987) percent-encoded, for the rest. Neither
may carry a control, bidi or line-separator character
(:mod:`loft_wire.names`): one can break the header, the other can disguise the
file's extension in a download bar.
"""

from collections.abc import Mapping
from typing import Protocol
from urllib.parse import quote

from loft_wire.incomplete import INCOMPLETE_HEADER
from loft_wire.names import is_unsafe_name_char


class _HasHeaders(Protocol):
    @property
    def headers(self) -> Mapping[str, str]: ...


def relayed_incomplete(upstream: _HasHeaders) -> dict[str, str]:
    """Geometry's ``X-Loft-Incomplete``, to pass on verbatim; empty for a file of
    whole parts. Geometry already bounded and ASCII-encoded it."""
    value = upstream.headers.get(INCOMPLETE_HEADER)
    return {} if value is None else {INCOMPLETE_HEADER: value}


def attachment_disposition(filename: str) -> str:
    """The ``Content-Disposition`` header value for *filename*."""
    clean = "".join(char for char in filename if not is_unsafe_name_char(char))
    ascii_name = "".join(
        char if " " <= char <= "~" and char not in '"\\' else "_" for char in clean
    )
    return (
        f'attachment; filename="{ascii_name}"; '
        f"filename*=UTF-8''{quote(clean, safe='')}"
    )
