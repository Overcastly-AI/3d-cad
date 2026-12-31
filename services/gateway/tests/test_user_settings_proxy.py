"""gateway.user_settings: each user's own settings, proxied from documents and
auth-gated like every route. Harness as tests/test_addons_proxy.py."""

import asyncio
import json
from collections.abc import Callable
from pathlib import Path

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.user_settings import UserSettings, UserSettingsResponse
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"

ANSWER = UserSettingsResponse(settings=UserSettings(pan_speed="fast"), stored=True)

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


def _documents(seen: list[httpx.Request]) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=ANSWER.model_dump_json())

    return handler


def _register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_the_settings_are_the_callers_own(db_url: str) -> None:
    seen: list[httpx.Request] = []
    body = {"pan_speed": "fast"}
    with make_client(db_url, _documents(seen)) as client:
        headers = _register(client)
        me = client.get("/api/v1/auth/me", headers=headers).json()["id"]
        answers = [
            client.get("/api/v1/settings", headers=headers),
            client.patch("/api/v1/settings", json=body, headers=headers),
            client.post("/api/v1/settings/adopt", json=body, headers=headers),
        ]
    for answer in answers:
        assert answer.status_code == 200, answer.text
        assert UserSettingsResponse.model_validate(answer.json()) == ANSWER
    assert [(r.method, r.url.path) for r in seen] == [
        ("GET", "/api/v1/settings"),
        ("PATCH", "/api/v1/settings"),
        ("POST", "/api/v1/settings/adopt"),
    ]
    assert {r.headers[PRINCIPAL_HEADER] for r in seen} == {me}
    # Only what was named is sent on.
    assert [json.loads(r.content) for r in seen[1:]] == [body, body]


def test_refusals(db_url: str) -> None:
    seen: list[httpx.Request] = []
    with make_client(db_url, _documents(seen)) as client:
        path = "/api/v1/settings"
        assert client.get(path).status_code == 401
        assert client.patch(path, json={"pan_speed": "fast"}).status_code == 401
        headers = _register(client)
        bad = client.patch(path, json={"pan_speed": "warp"}, headers=headers)
    assert bad.status_code == 422
    assert seen == []
