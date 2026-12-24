"""gateway ``POST /api/v1/geometry/blend-preview`` — the draft fillet/chamfer
result proxy. Same harness as tests/test_edge_preview_proxy.py: auth-gated, the
shared BlendPreviewRequest validated here, the typed result passed through, and
no principal upstream."""

import http.client
import json
import sys
import threading
import time
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from gateway import geometry as proxy
from gateway.main import GatewaySettings, build_app

sys.path.insert(0, str(Path(__file__).resolve().parent))
from loft_wire.edge_preview import (
    BlendPreviewFace,
    BlendPreviewRequest,
    BlendPreviewResult,
)
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.rib_preview import RibPreviewRequest, RibPreviewResult
from py_kit.admission import ADMISSION_CONTROL
from py_kit.app import create_app
from py_kit.config import BaseServiceSettings
from py_kit.loopback import LoopbackServer
from test_edge_preview_proxy import REQUEST as EDGES
from test_edge_preview_proxy import register
from test_overlay_proxy import TEST_JWT_SECRET, db_url, make_client
from test_rib_preview_proxy import REQUEST as RIB_REQUEST
from test_rib_preview_proxy import RESULT as RIB_RESULT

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


@pytest.mark.parametrize("preview", ["blend", "rib"])
def test_an_abandoned_preview_never_runs_in_geometry(
    db_url: str, monkeypatch: pytest.MonkeyPatch, preview: str
) -> None:
    """Browser -> gateway -> geometry over real sockets: the browser of a QUEUED
    preview hangs up, the gateway drops its call, and geometry skips the job."""
    ran: list[float] = []
    started, release = threading.Event(), threading.Event()
    geometry = create_app(BaseServiceSettings(), title="g", version="0")

    @geometry.post("/api/v1/blend-preview", dependencies=[ADMISSION_CONTROL])
    def blend(request: BlendPreviewRequest) -> BlendPreviewResult:
        ran.append(request.size_mm)
        started.set()
        assert release.wait(20)
        return RESULT

    @geometry.post("/api/v1/rib-preview", dependencies=[ADMISSION_CONTROL])
    def rib(request: RibPreviewRequest) -> RibPreviewResult:
        ran.append(request.params.thickness_mm)
        started.set()
        assert release.wait(20)
        return RIB_RESULT

    monkeypatch.setattr(proxy, "_GONE_POLL_S", 0.02)
    upstream = LoopbackServer(geometry)
    upstream.start()
    front = LoopbackServer(
        build_app(
            GatewaySettings(
                geometry_url=upstream.url,
                postgres_url=db_url,
                loft_env="dev",
                jwt_secret=TEST_JWT_SECRET,
            )
        )
    )
    front.start()
    try:
        with httpx.Client(base_url=front.url) as client:
            headers = {
                **register(client),  # pyright: ignore[reportArgumentType]
                "Content-Type": "application/json",
            }

        def ask(size_mm: float) -> http.client.HTTPConnection:
            connection = http.client.HTTPConnection("127.0.0.1", front.port, timeout=20)
            body: dict[str, Any] = {**REQUEST, "size_mm": size_mm}
            if preview == "rib":
                params = {**RIB_REQUEST["params"], "thickness_mm": size_mm}
                body = {**RIB_REQUEST, "params": params}
            path = f"/api/v1/geometry/{preview}-preview"
            connection.request("POST", path, body=json.dumps(body), headers=headers)
            return connection

        def queued(count: int) -> None:
            until = time.monotonic() + 10
            while geometry.state.admission_gate._queued != count:
                assert time.monotonic() < until
                time.sleep(0.01)

        running = ask(1.0)
        assert started.wait(10)
        abandoned = ask(2.0)
        queued(1)
        saved = ask(3.0)
        queued(2)
        abandoned.close()
        time.sleep(0.5)  # the gateway's poll, then geometry's side of the hang-up
        release.set()
        for connection in (running, saved):
            assert connection.getresponse().status == 200
            connection.close()
    finally:
        release.set()
        front.stop()
        upstream.stop()
    assert ran == [1.0, 3.0]
