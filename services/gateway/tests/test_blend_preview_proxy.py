"""gateway ``POST /api/v1/geometry/blend-preview`` — the draft fillet/chamfer
result proxy. Same harness as tests/test_edge_preview_proxy.py: auth-gated, the
shared BlendPreviewRequest validated here, the typed result passed through, and
no principal upstream."""

import asyncio
import sys
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from gateway import geometry as proxy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from loft_wire.edge_preview import (
    BlendPreviewFace,
    BlendPreviewRequest,
    BlendPreviewResult,
)
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.errors import ClientGoneError
from test_edge_preview_proxy import REQUEST as EDGES
from test_edge_preview_proxy import register
from test_overlay_proxy import db_url, make_client

__all__ = ["db_url"]

PATH = "/api/v1/geometry/blend-preview"
REQUEST: dict[str, Any] = {**EDGES, "size_mm": 0.5}
RESULT = BlendPreviewResult(
    mesh_glb_id="sha256:" + "0" * 64,
    faces=[BlendPreviewFace(index=7, corner="concave")],
)


def test_blend_preview_proxies_typed_result(db_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    with make_client(db_url, handler) as client:
        response = client.post(PATH, json=REQUEST, headers=register(client))

    assert response.status_code == 200
    assert BlendPreviewResult.model_validate(response.json()) == RESULT
    [upstream] = seen
    assert upstream.url.path == "/api/v1/blend-preview"
    assert BlendPreviewRequest.model_validate_json(
        upstream.content
    ) == BlendPreviewRequest.model_validate(REQUEST)
    assert PRINCIPAL_HEADER not in upstream.headers


@pytest.mark.parametrize("size", [0, -1, None, "NaN"])
def test_a_size_that_is_no_size_is_a_422_at_the_gateway(
    db_url: str, size: object
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    with make_client(db_url, handler) as client:
        response = client.post(
            PATH, json={**REQUEST, "size_mm": size}, headers=register(client)
        )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert seen == []


def test_unauthenticated_401_and_nothing_forwarded(db_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    with make_client(db_url, handler) as client:
        response = client.post(PATH, json=REQUEST)

    assert response.status_code == 401
    assert seen == []


class _Browser:
    """A request whose browser has gone away (or has not)."""

    def __init__(self, *, gone: bool) -> None:
        self.gone = gone

    async def is_disconnected(self) -> bool:
        return self.gone


@pytest.mark.parametrize("gone", [True, False])
def test_an_abandoned_preview_drops_its_upstream_call(
    gone: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Closing the upstream call is what makes geometry skip a queued preview."""
    dropped: list[bool] = []

    async def slow(*_: object) -> httpx.Response:
        try:
            await asyncio.sleep(0.1)
        except asyncio.CancelledError:
            dropped.append(True)
            raise
        return httpx.Response(200)

    monkeypatch.setattr(proxy, "_forward", slow)
    monkeypatch.setattr(proxy, "_GONE_POLL_S", 0.01)

    async def ask() -> int:
        answer = await proxy._forward_droppable(  # pyright: ignore[reportPrivateUsage]
            _Browser(gone=gone),  # pyright: ignore[reportArgumentType]
            None,  # pyright: ignore[reportArgumentType]
            PATH,
            RESULT,
        )
        await asyncio.sleep(0)
        return answer.status_code

    if gone:
        with pytest.raises(ClientGoneError):
            asyncio.run(ask())
    else:
        assert asyncio.run(ask()) == 200
    assert dropped == ([True] if gone else [])
