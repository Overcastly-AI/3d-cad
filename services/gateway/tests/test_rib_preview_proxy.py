"""gateway ``POST /api/v1/geometry/rib-preview``: auth-gated, validated here,
the typed result passed through, upstream envelopes re-surfaced, no principal
upstream. The edge-preview proxy's harness."""

import sys
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from loft_wire.geometry import Vec3
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.rib_preview import RibPreviewRequest, RibPreviewResult
from test_edge_preview_proxy import _register  # pyright: ignore[reportPrivateUsage]
from test_overlay_proxy import TREE, db_url, make_client

__all__ = ["db_url"]

URL = "/api/v1/geometry/rib-preview"
REQUEST: dict[str, Any] = {
    "tree": TREE,
    "params": {
        "profile": {
            "kind": "feature",
            "feature_id": "00000000-0000-0000-0000-00000000aaaa",
        },
        "thickness_mm": 3.0,
    },
}
RESULT = RibPreviewResult(
    triangles=[0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
    edges=[[Vec3(x=0.0, y=0.0, z=0.0), Vec3(x=1.0, y=0.0, z=0.0)]],
    volume_mm3=12.5,
)


def test_it_proxies_the_typed_result(db_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    with make_client(db_url, handler) as client:
        response = client.post(URL, json=REQUEST, headers=_register(client))
    assert response.status_code == 200
    assert RibPreviewResult.model_validate(response.json()) == RESULT
    [upstream] = seen
    assert upstream.url.path == "/api/v1/rib-preview"
    sent = RibPreviewRequest.model_validate_json(upstream.content)
    assert sent == RibPreviewRequest.model_validate(REQUEST)
    assert PRINCIPAL_HEADER not in upstream.headers


def test_an_upstream_refusal_keeps_its_code(db_url: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        error = {"code": "rib_preview_failed", "message": "no"}
        return httpx.Response(422, json={"error": error})

    with make_client(db_url, handler) as client:
        response = client.post(URL, json=REQUEST, headers=_register(client))
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "rib_preview_failed"


@pytest.mark.parametrize("signed_in", [True, False])
def test_bad_or_anonymous_requests_go_no_further(db_url: str, signed_in: bool) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    bad = {**REQUEST, "params": {**REQUEST["params"], "thickness_mm": 0}}
    with make_client(db_url, handler) as client:
        response = client.post(
            URL,
            json=bad if signed_in else REQUEST,
            headers=_register(client) if signed_in else {},
        )
    assert response.status_code == (422 if signed_in else 401)
    assert seen == []
