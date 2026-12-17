"""Request-body cap, enforced before routing, auth or any body read.

WHY A MIDDLEWARE. FastAPI reads a JSON body whole, decodes it and validates it
before the handler or its dependencies run, so a cap inside a route comes too
late: the audit measured an unauthenticated 32 MB POST costing 749 MB of
memory before the 401. This ASGI middleware sits in front of the router and
answers ``413 request_too_large`` in the standard error envelope:

* a declared ``Content-Length`` over the cap is refused after reading 0 bytes;
* a chunked body, or one whose ``Content-Length`` lies, is counted as it
  streams and cut off the moment it crosses the cap, so memory stays bounded
  by the cap plus one chunk.

WHAT THE CAP IS comes from a *policy* the service supplies: a callable from
the ASGI scope to a byte cap, or ``None`` for a route that streams and caps
its own body (the gateway's STEP and ``.loft`` uploads). The policy sees the
method AND the path: an exemption keyed on the path alone lets any other
method on that path through uncapped.

Installed by :func:`py_kit.app.create_app` inside the request-id middleware,
so the 413 carries the same ``request_id`` as every other envelope.
"""

from collections.abc import Callable
from typing import Final

from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from py_kit.errors import error_response

#: Scope -> byte cap for this request, or ``None`` to leave it uncapped.
BodyLimitPolicy = Callable[[Scope], int | None]

REQUEST_TOO_LARGE_CODE: Final = "request_too_large"


class _BodyTooLarge(StarletteHTTPException):
    """Raised from the wrapped ``receive`` once the stream crosses the cap.

    An HTTPException so FastAPI's body reader re-raises it rather than turning
    it into a 400; the middleware replaces whatever response follows anyway.
    """

    def __init__(self) -> None:
        super().__init__(status_code=413, detail="Request body too large.")


def _declared_length(scope: Scope) -> int | None:
    for name, value in scope.get("headers", ()):
        if name == b"content-length":
            text = value.decode("latin-1").strip()
            return int(text) if text.isdigit() else None
    return None


def _request_id(scope: Scope) -> str | None:
    state = scope.get("state")
    if isinstance(state, dict):
        value = state.get("request_id")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        return value if isinstance(value, str) else None
    return None


async def _send_413(
    scope: Scope, receive: Receive, send: Send, *, max_bytes: int, declared: int | None
) -> None:
    details: dict[str, int] = {"max_bytes": max_bytes}
    if declared is not None:
        details["content_length"] = declared
    response = error_response(
        status_code=413,
        code=REQUEST_TOO_LARGE_CODE,
        message=f"Request body exceeds the maximum size ({max_bytes} bytes).",
        details=details,
        request_id=_request_id(scope),
        # The rest of the body is never read, so the connection cannot be
        # reused for another request.
        headers={"Connection": "close"},
    )
    await response(scope, receive, send)


class BodyLimitMiddleware:
    """Refuse request bodies over the policy's cap with a 413 envelope."""

    def __init__(self, app: ASGIApp, *, policy: BodyLimitPolicy) -> None:
        self.app = app
        self.policy = policy

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        max_bytes = self.policy(scope)
        if max_bytes is None:
            await self.app(scope, receive, send)
            return
        declared = _declared_length(scope)
        if declared is not None and declared > max_bytes:
            await _send_413(
                scope, receive, send, max_bytes=max_bytes, declared=declared
            )
            return

        received = 0
        exceeded = False
        responded = False

        async def capped_receive() -> Message:
            nonlocal received, exceeded
            if exceeded:
                raise _BodyTooLarge()
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > max_bytes:
                    exceeded = True
                    raise _BodyTooLarge()
            return message

        async def guarded_send(message: Message) -> None:
            nonlocal responded
            if exceeded:
                # Whatever the app made of the aborted read (a 400, a 500, an
                # envelope for the HTTPException) is replaced by the 413.
                if not responded and message["type"] == "http.response.start":
                    responded = True
                    await _send_413(
                        scope, receive, send, max_bytes=max_bytes, declared=None
                    )
                return
            if message["type"] == "http.response.start":
                responded = True
            await send(message)

        try:
            await self.app(scope, capped_receive, guarded_send)
        except Exception:
            if not exceeded:
                raise
            if not responded:
                responded = True
                await _send_413(
                    scope, receive, send, max_bytes=max_bytes, declared=None
                )


def flat_policy(max_bytes: int) -> BodyLimitPolicy:
    """One cap for every request."""

    def policy(scope: Scope) -> int | None:
        del scope
        return max_bytes

    return policy
