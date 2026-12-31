"""gateway.user_materials: each user's own materials, proxied from documents and
auth-gated like every route. Harness as tests/test_user_settings_proxy.py."""

import asyncio
import json
from collections.abc import Callable
from pathlib import Path

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from loft_wire.custom_materials import UserMaterial, UserMaterialList
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"

PATH = "/api/v1/materials/mine"
BAR = {
    "name": "7075 bar",
    "density_text": "2.810",
    "density_unit": "g/cm3",
    "look": "aluminum_machined",
    "source_text": "",
}
ANSWER = UserMaterial.model_validate(
    {
        **BAR,
        "id": "6f3f6b64-0000-4000-8000-0000000044aa",
        "density_kg_m3": 2810.0,
        "version": 1,
        "updated_at": "2026-12-31T00:00:00Z",
    }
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


def _documents(seen: list[httpx.Request]) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.method == "DELETE":
            return httpx.Response(204)
        if request.method == "GET":
            listed = UserMaterialList(materials=[ANSWER])
            return httpx.Response(200, content=listed.model_dump_json())
        return httpx.Response(
            201 if request.method == "POST" else 200, content=ANSWER.model_dump_json()
        )

    return handler


def _register(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_the_materials_are_the_callers_own(db_url: str) -> None:
    seen: list[httpx.Request] = []
    one = f"{PATH}/{ANSWER.id}"
    edit = {**BAR, "expected_version": 1}
    with make_client(db_url, _documents(seen)) as client:
        assert client.get(PATH).status_code == 401
        headers = _register(client)
        me = client.get("/api/v1/auth/me", headers=headers).json()["id"]
        listed = client.get(PATH, headers=headers)
        made = client.post(PATH, json=BAR, headers=headers)
        changed = client.put(one, json=edit, headers=headers)
        gone = client.delete(one, headers=headers)
    assert UserMaterialList.model_validate(listed.json()).materials == [ANSWER]
    assert (made.status_code, changed.status_code) == (201, 200)
    assert UserMaterial.model_validate(made.json()) == ANSWER
    assert (gone.status_code, gone.content) == (204, b"")
    assert [(r.method, r.url.path) for r in seen] == [
        ("GET", PATH),
        ("POST", PATH),
        ("PUT", one),
        ("DELETE", one),
    ]
    assert {r.headers[PRINCIPAL_HEADER] for r in seen} == {me}
    assert json.loads(seen[1].content) == {**BAR, "id": None}
    assert json.loads(seen[2].content) == edit


def test_a_density_no_material_has_goes_no_further(db_url: str) -> None:
    seen: list[httpx.Request] = []
    with make_client(db_url, _documents(seen)) as client:
        body = {**BAR, "density_text": "0"}
        refused = client.post(PATH, json=body, headers=_register(client))
    assert refused.status_code == 422
    assert seen == []


def test_the_reason_for_a_refusal_reaches_the_caller(db_url: str) -> None:
    error = {"code": "user_material_name_taken", "message": "Taken."}

    def refuse(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(409, json={"error": error})

    with make_client(db_url, refuse) as client:
        refused = client.post(PATH, json=BAR, headers=_register(client))
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "user_material_name_taken"
