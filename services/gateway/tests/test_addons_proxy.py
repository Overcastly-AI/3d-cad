"""gateway.addons (ADD-ONS): each user's switches, proxied from documents and
auth-gated like every route. Harness as tests/test_plugins_proxy.py."""

import asyncio
import json
from collections.abc import Callable
from pathlib import Path

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from loft_wire.addons import ADDON_NOT_FOUND, AddonSetting, AddonsResponse
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"

SWITCHES = AddonsResponse(
    addons=[
        AddonSetting(
            id="construction",
            title="Construction",
            description="Frame a house.",
            enabled=True,
            chosen=True,
        )
    ]
)

Handler = Callable[[httpx.Request], httpx.Response]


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


def make_client(db_url: str, handler: Handler) -> TestClient:
    settings = GatewaySettings(
        geometry_url="http://127.0.0.1:9",  # nothing listens; irrelevant here
        documents_url="http://documents.internal:8001",
        postgres_url=db_url,
        loft_env="dev",
        jwt_secret=TEST_JWT_SECRET,
    )
    app = build_app(settings, documents_transport=httpx.MockTransport(handler))
    return TestClient(app, raise_server_exceptions=False)


def _switches(seen: list[httpx.Request], status: int = 200) -> Handler:
    """The documents add-ons routes, canned."""

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if status != 200:
            error = {"code": ADDON_NOT_FOUND, "message": "No such add-on."}
            return httpx.Response(status, json={"error": error})
        return httpx.Response(200, content=SWITCHES.model_dump_json())

    return handler


def _register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_the_switches_are_the_callers_own(db_url: str) -> None:
    seen: list[httpx.Request] = []
    with make_client(db_url, _switches(seen)) as client:
        headers = _register(client)
        me = client.get("/api/v1/auth/me", headers=headers).json()["id"]
        listed = client.get("/api/v1/addons", headers=headers)
        put = client.put(
            "/api/v1/addons/construction", json={"enabled": True}, headers=headers
        )
    assert listed.status_code == put.status_code == 200, put.text
    assert AddonsResponse.model_validate(listed.json()) == SWITCHES
    assert AddonsResponse.model_validate(put.json()) == SWITCHES
    assert [(r.method, r.url.path) for r in seen] == [
        ("GET", "/api/v1/addons"),
        ("PUT", "/api/v1/addons/construction"),
    ]
    assert {r.headers[PRINCIPAL_HEADER] for r in seen} == {me}
    assert json.loads(seen[1].content) == {"enabled": True}


def test_refusals(db_url: str) -> None:
    seen: list[httpx.Request] = []
    with make_client(db_url, _switches(seen, 404)) as client:
        path = "/api/v1/addons/construction"
        assert client.get("/api/v1/addons").status_code == 401
        assert client.put(path, json={"enabled": True}).status_code == 401
        headers = _register(client)
        assert client.put(path, json={}, headers=headers).status_code == 422
        bad = client.put(
            "/api/v1/addons/a%2E%2E", json={"enabled": True}, headers=headers
        )
        assert bad.status_code == 422
        assert seen == []
        unknown = client.put(path, json={"enabled": True}, headers=headers)
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == ADDON_NOT_FOUND
