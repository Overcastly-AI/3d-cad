"""py_kit.body_limit — the pre-routing request-body cap (413 request_too_large)."""

import asyncio
from collections.abc import Iterator
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from py_kit.app import REQUEST_ID_HEADER, create_app
from py_kit.body_limit import REQUEST_TOO_LARGE_CODE, BodyLimitMiddleware
from py_kit.config import BaseServiceSettings
from pydantic import BaseModel
from starlette.types import Message, Scope

CAP = 1024
_JSON = {"Content-Type": "application/json"}


class _Payload(BaseModel):
    blob: str


def _policy(scope: Scope) -> int | None:
    """Cap everything except POST /exempt: keyed on method AND path."""
    if scope["method"] == "POST" and scope["path"] == "/exempt":
        return None
    return CAP


def _app() -> FastAPI:
    app = create_app(
        BaseServiceSettings(service_name="test-svc"),
        title="t",
        version="0",
        body_limit=_policy,
    )
    reached: list[str] = []
    app.state.reached = reached

    @app.post("/echo")
    async def echo(payload: _Payload) -> dict[str, int]:
        reached.append("echo")
        return {"length": len(payload.blob)}

    @app.post("/exempt")
    @app.patch("/exempt")
    async def exempt(payload: _Payload) -> dict[str, int]:
        reached.append("exempt")
        return {"length": len(payload.blob)}

    return app


def _body(size: int) -> bytes:
    return b'{"blob": "' + b"x" * size + b'"}'


def _chunks(data: bytes, size: int = 256) -> Iterator[bytes]:
    for start in range(0, len(data), size):
        yield data[start : start + size]


def _assert_413(response: Any) -> dict[str, Any]:
    assert response.status_code == 413, response.text
    error = response.json()["error"]
    assert error["code"] == REQUEST_TOO_LARGE_CODE
    assert error["details"]["max_bytes"] == CAP
    # Same id in the envelope and the header: the cap runs inside request-id.
    assert error["request_id"] == response.headers[REQUEST_ID_HEADER]
    return error


def test_under_the_cap_passes() -> None:
    app = _app()
    with TestClient(app, headers=_JSON) as client:
        response = client.post("/echo", content=_body(100))
    assert response.status_code == 200
    assert response.json() == {"length": 100}


def test_declared_length_over_the_cap_is_refused_before_the_handler() -> None:
    app = _app()
    with TestClient(app) as client:
        response = client.post(
            "/echo", content=_body(CAP), headers={REQUEST_ID_HEADER: "rid-1"}
        )
    error = _assert_413(response)
    assert error["request_id"] == "rid-1"
    assert error["details"]["content_length"] == len(_body(CAP))
    assert app.state.reached == []


def test_chunked_body_over_the_cap_is_cut_off() -> None:
    app = _app()
    with TestClient(app) as client:
        response = client.post("/echo", content=_chunks(_body(CAP * 4)))
    error = _assert_413(response)
    assert "content_length" not in error["details"]
    assert app.state.reached == []


def test_exemption_is_per_method() -> None:
    """POST /exempt is uncapped; PATCH on the same path is not."""
    app = _app()
    with TestClient(app, headers=_JSON) as client:
        assert client.post("/exempt", content=_body(CAP * 4)).status_code == 200
        _assert_413(client.patch("/exempt", content=_body(CAP * 4)))
        _assert_413(client.patch("/exempt", content=_chunks(_body(CAP * 4))))
    assert app.state.reached == ["exempt"]


def test_unknown_route_is_capped_too() -> None:
    """The cap runs before routing: a 404 path cannot be used to buffer."""
    with TestClient(_app()) as client:
        _assert_413(client.post("/nowhere", content=_body(CAP)))


def test_declared_refusal_reads_zero_bytes() -> None:
    """Driven at the ASGI level, so the count of body reads is exact."""

    async def downstream(scope: Scope, receive: Any, send: Any) -> None:
        raise AssertionError("the app must not be called")

    middleware = BodyLimitMiddleware(downstream, policy=lambda scope: CAP)
    reads = 0
    sent: list[Message] = []

    async def receive() -> Message:
        nonlocal reads
        reads += 1
        return {"type": "http.request", "body": b"x" * 10, "more_body": True}

    async def send(message: Message) -> None:
        sent.append(message)

    scope: Scope = {
        "type": "http",
        "method": "POST",
        "path": "/x",
        "headers": [(b"content-length", str(CAP + 1).encode())],
    }
    asyncio.run(middleware(scope, receive, send))
    assert reads == 0
    assert sent[0]["status"] == 413


def test_lying_content_length_is_counted() -> None:
    """A small declared length with a large stream is cut off at the cap."""
    reads = 0

    async def downstream(scope: Scope, receive: Any, send: Any) -> None:
        while True:
            message = await receive()
            if not message.get("more_body"):
                break
        raise AssertionError("the stream must be cut off")

    async def receive() -> Message:
        nonlocal reads
        reads += 1
        return {"type": "http.request", "body": b"x" * 100, "more_body": True}

    sent: list[Message] = []

    async def send(message: Message) -> None:
        sent.append(message)

    middleware = BodyLimitMiddleware(downstream, policy=lambda scope: CAP)
    scope: Scope = {
        "type": "http",
        "method": "POST",
        "path": "/x",
        "headers": [(b"content-length", b"10")],
    }
    asyncio.run(middleware(scope, receive, send))
    assert sent[0]["status"] == 413
    # Cut off on the read that crossed the cap, not at the end of the stream.
    assert reads == CAP // 100 + 1


def test_no_policy_means_no_middleware() -> None:
    app = create_app(BaseServiceSettings(service_name="t"), title="t", version="0")
    assert all(m.cls is not BodyLimitMiddleware for m in app.user_middleware)
