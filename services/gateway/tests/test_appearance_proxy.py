"""gateway ``POST /api/v1/geometry/appearance``: auth-gated, typed both ways,
identity-free upstream, geometry's own refusal re-surfaced (as the overlay
proxy, tests/test_overlay_proxy.py). And a part's own export carries its face
colours (APPEARANCE-PER-FACE)."""

import asyncio
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from loft_wire.appearance_resolve import (
    ResolveAppearancesRequest,
    ResolvedAppearances,
)
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

Handler = Callable[[httpx.Request], httpx.Response]
BODY: dict[str, Any] = {
    "tree": {
        "part_id": "00000000-0000-0000-0000-0000000000fb",
        "tree_version": 4,
        "features": [],
    },
    "appearances": [],
    "face_appearances": [
        {
            "base_feature_id": "00000000-0000-0000-0000-0000000000fc",
            "topo_name": "00000000-0000-0000-0000-0000000000fc:end",
            "finish": "custom",
            "color": "#c0392b",
        }
    ],
}


async def _create_schema(url: str) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await engine.dispose()


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path}/gateway.db"
    asyncio.run(_create_schema(url))
    return url


def _client(db_url: str, handler: Handler) -> TestClient:
    settings = GatewaySettings(
        geometry_url="http://geometry.internal:8002",
        postgres_url=db_url,
        loft_env="dev",
        jwt_secret="unit-test-jwt-secret-0123456789abcdef",
    )
    app = build_app(settings, geometry_transport=httpx.MockTransport(handler))
    return TestClient(app, raise_server_exceptions=False)


def _register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_appearance_proxies_a_typed_answer(db_url: str) -> None:
    answer = ResolvedAppearances.model_validate(
        {
            "mesh_glb_id": "a" * 64,
            "palette": ["#c0392b"],
            "face_colors": [None, 0],
            "entries": [{"state": "shown", "faces": [1]}],
        }
    )
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=answer.model_dump_json())

    with _client(db_url, handler) as client:
        refused = client.post("/api/v1/geometry/appearance", json=BODY)
        assert refused.status_code == 401 and seen == []
        got = client.post(
            "/api/v1/geometry/appearance", json=BODY, headers=_register(client)
        )

    assert got.status_code == 200, got.text
    assert ResolvedAppearances.model_validate(got.json()) == answer
    [upstream] = seen
    assert upstream.url.path == "/api/v1/appearance"
    assert ResolveAppearancesRequest.model_validate_json(
        upstream.content
    ) == ResolveAppearancesRequest.model_validate(BODY)
    assert PRINCIPAL_HEADER not in upstream.headers


def test_a_tree_without_a_body_is_geometrys_own_refusal(db_url: str) -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            422,
            json={
                "error": {
                    "code": "tree_appearance_failed",
                    "message": "There is no body to colour yet.",
                    "details": None,
                    "request_id": "upstream-id",
                }
            },
        )

    with _client(db_url, handler) as client:
        got = client.post(
            "/api/v1/geometry/appearance", json=BODY, headers=_register(client)
        )
    assert got.status_code == 422
    assert got.json()["error"]["code"] == "tree_appearance_failed"
