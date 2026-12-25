"""The gateway's request-body caps, applied before routing and auth.

The cap itself is :class:`py_kit.body_limit.BodyLimitMiddleware`; this module
is the gateway's POLICY: which ``(method, path)`` gets which cap. Three tiers:

* **Everything else: 4 MiB** (:data:`SMALL_BODY_MAX_BYTES`): single records
  and edits (a part, a mate, a dimension, a price book of at most
  ``MAX_PRICE_BOOK_ENTRIES``), all far below it.
* **Routes that carry a feature tree, a whole sketch or inline STEP: 64 MiB**
  (:data:`LARGE_BODY_MAX_BYTES`, :data:`LARGE_BODY_ROUTES`) — but only with a valid
  bearer token; without one they get the small cap, so an anonymous client
  can never make the gateway buffer more than 4 MiB. One part's tree needs
  :data:`ONE_PART_TREE_BODY_BYTES` (40 MiB): an inline STEP of
  ``MAX_INLINE_STEP_CHARS``, which JSON escaping at most doubles (STEP is
  printable ASCII and line breaks), plus a tree up to ``MAX_LOFT_TREE_BYTES``.
  The sketch edits send the whole sketch, up to ``MAX_SKETCH_ENTITIES``
  splines of ``MAX_SPLINE_POINTS`` each (about 45 MB at that bound).
  An assembly request repeats each part's tree per instance, up to
  ``MAX_ASSEMBLY_INSTANCES``; that product (gigabytes) is not a servable
  body, and the deployed nginx has refused anything over 64 MiB since it
  shipped, so 64 MiB refuses nothing production accepted before.
* **The raw uploads are exempt** (:data:`SELF_CAPPED_UPLOADS`): they stream
  and cap their own body after auth (16 MiB STEP, 64 MiB ``.loft``).

Every tier is keyed on METHOD and path. ``PATCH /api/v1/parts/import`` is the
part-update route with ``part_id="import"``, not the upload, and must not
inherit the upload's exemption.

``deploy/docker/web/nginx.conf`` mirrors these tiers; a test holds them
together.
"""

import re
from collections.abc import Iterable
from typing import Final

from loft_wire.features import MAX_INLINE_STEP_CHARS
from loft_wire.loft_file import MAX_LOFT_TREE_BYTES, MAX_LOFT_UPLOAD_BYTES
from py_kit.routes import Operation
from starlette.routing import compile_path
from starlette.types import Scope

from gateway.auth.security import AuthConfig, TokenError, decode_access_token

_MIB: Final = 1024 * 1024

SMALL_BODY_MAX_BYTES: Final = 4 * _MIB
LARGE_BODY_MAX_BYTES: Final = 64 * _MIB
ONE_PART_TREE_BODY_BYTES: Final = 2 * MAX_INLINE_STEP_CHARS + MAX_LOFT_TREE_BYTES

#: Routes whose JSON body can carry a feature tree, a whole sketch or an inline
#: STEP import.
#: ``tests/test_body_limits.py`` derives this set from the OpenAPI schema and
#: fails if a new route starts carrying a tree without being listed here.
LARGE_BODY_ROUTES: Final[frozenset[Operation]] = frozenset(
    {
        ("POST", "/api/v1/geometry/appearance"),
        ("POST", "/api/v1/geometry/assembly/evaluate"),
        ("POST", "/api/v1/geometry/assembly/export"),
        ("POST", "/api/v1/geometry/assembly/interference"),
        ("POST", "/api/v1/geometry/blend-preview"),
        ("POST", "/api/v1/geometry/drawing/evaluate"),
        ("POST", "/api/v1/geometry/edge-preview"),
        ("POST", "/api/v1/geometry/measure"),
        ("POST", "/api/v1/geometry/overlay"),
        ("POST", "/api/v1/geometry/rib-preview"),
        ("POST", "/api/v1/geometry/sketch/chamfer"),
        ("POST", "/api/v1/geometry/sketch/check"),
        ("POST", "/api/v1/geometry/sketch/extend"),
        ("POST", "/api/v1/geometry/sketch/fillet"),
        ("POST", "/api/v1/geometry/sketch/mirror"),
        ("POST", "/api/v1/geometry/sketch/offset"),
        ("POST", "/api/v1/geometry/sketch/offset-chain"),
        ("POST", "/api/v1/geometry/sketch/trim"),
        ("POST", "/api/v1/parts/{part_id}/features"),
        ("PATCH", "/api/v1/parts/{part_id}/features/{feature_id}"),
    }
)

#: Raw-body uploads that stream and cap their own body AFTER auth, with the cap
#: each one enforces (:func:`gateway.step_import.read_capped_body`).
SELF_CAPPED_UPLOADS: Final[dict[Operation, int]] = {
    ("POST", "/api/v1/parts/{part_id}/features/import"): MAX_INLINE_STEP_CHARS,
    ("POST", "/api/v1/assemblies/import"): MAX_INLINE_STEP_CHARS,
    ("POST", "/api/v1/parts/import"): MAX_LOFT_UPLOAD_BYTES,
}


def _compile(operations: Iterable[Operation]) -> dict[str, list[re.Pattern[str]]]:
    by_method: dict[str, list[re.Pattern[str]]] = {}
    for method, path in operations:
        regex, _, _ = compile_path(path)
        by_method.setdefault(method, []).append(regex)
    return by_method


def _matches(table: dict[str, list[re.Pattern[str]]], method: str, path: str) -> bool:
    return any(regex.match(path) for regex in table.get(method, ()))


def _bearer_token(scope: Scope) -> str | None:
    for name, value in scope.get("headers", ()):
        if name == b"authorization":
            scheme, _, token = value.decode("latin-1").partition(" ")
            if scheme.lower() == "bearer" and token.strip():
                return token.strip()
            return None
    return None


class GatewayBodyLimits:
    """The :data:`py_kit.body_limit.BodyLimitPolicy` the gateway installs."""

    def __init__(self, auth_config: AuthConfig) -> None:
        self._auth_config = auth_config
        self._uploads = _compile(SELF_CAPPED_UPLOADS)
        self._trees = _compile(LARGE_BODY_ROUTES)

    def __call__(self, scope: Scope) -> int | None:
        method: str = scope["method"]
        path: str = scope["path"]
        if _matches(self._uploads, method, path):
            return None
        if _matches(self._trees, method, path) and self._signed_in(scope):
            return LARGE_BODY_MAX_BYTES
        return SMALL_BODY_MAX_BYTES

    def _signed_in(self, scope: Scope) -> bool:
        """A valid, unexpired access token: one HMAC, no database.

        The route's own ``CurrentUser`` still runs and also checks that the
        session is live; this only decides how much body to accept first.
        """
        token = _bearer_token(scope)
        if token is None:
            return False
        try:
            decode_access_token(token, self._auth_config)
        except TokenError:
            return False
        return True
