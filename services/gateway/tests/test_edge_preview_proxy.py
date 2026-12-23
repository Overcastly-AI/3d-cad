"""gateway ``POST /api/v1/geometry/edge-preview`` — the fillet/chamfer rule
preview proxy. Same harness as tests/test_overlay_proxy.py: auth-gated, the
shared EdgePreviewRequest validated here, the typed result passed through,
upstream envelopes re-surfaced, and no principal upstream."""

import sys
from pathlib import Path
from typing import Any

import httpx2 as httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fastapi.testclient import TestClient
from loft_wire.edge_preview import EdgePreviewRequest, EdgePreviewResult, PreviewEdge
from loft_wire.geometry import Vec3
from loft_wire.parts import PRINCIPAL_HEADER
from test_overlay_proxy import TREE, db_url, make_client

__all__ = ["db_url"]

REQUEST: dict[str, Any] = {
    "tree": TREE,
    "edges": {
        "kind": "feature_edges",
        "source": {
            "features": [
                {
                    "kind": "feature",
                    "feature_id": "00000000-0000-0000-0000-00000000bbbb",
                }
            ]
        },
        "convexity": "convex",
    },
}


def register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


RESULT = EdgePreviewResult(
    edges=[
        PreviewEdge(
            index=0,
            polyline=[Vec3(x=0.0, y=0.0, z=0.0), Vec3(x=10.0, y=0.0, z=0.0)],
            chained=False,
            corner="convex",
            length_mm=10.0,
        )
    ]
)


def test_edge_preview_proxies_typed_result(db_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    with make_client(db_url, handler) as client:
        bearer = register(client)
        response = client.post(
            "/api/v1/geometry/edge-preview", json=REQUEST, headers=bearer
        )

    assert response.status_code == 200
    assert EdgePreviewResult.model_validate(response.json()) == RESULT
    [upstream] = seen
    assert upstream.url.path == "/api/v1/edge-preview"
    assert EdgePreviewRequest.model_validate_json(
        upstream.content
    ) == EdgePreviewRequest.model_validate(REQUEST)
    assert PRINCIPAL_HEADER not in upstream.headers


def test_an_empty_rule_side_is_a_422_at_the_gateway(db_url: str) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=RESULT.model_dump_json())

    bad: dict[str, Any] = {**REQUEST, "edges": {"kind": "feature_edges", "source": {}}}
    with make_client(db_url, handler) as client:
        bearer = register(client)
        response = client.post(
            "/api/v1/geometry/edge-preview", json=bad, headers=bearer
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
        response = client.post("/api/v1/geometry/edge-preview", json=REQUEST)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"
    assert seen == []
