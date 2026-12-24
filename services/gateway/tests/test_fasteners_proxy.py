"""gateway fastener routes (FASTENER-LIBRARY): proxied to documents verbatim.

Same harness as tests/test_instance_copy_proxy.py (self-contained: test modules
cannot import each other under ``--import-mode=importlib``).
"""

import asyncio
import json
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.main import GatewaySettings, build_app
from loft_wire.fasteners import fastener_catalog
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"

Handler = Callable[[httpx.Request], httpx.Response]

ASSEMBLY = uuid.UUID("00000000-0000-0000-0000-0000000000a5")
PLATE = uuid.UUID("00000000-0000-0000-0000-0000000000b1")
INSERT = f"/api/v1/assemblies/{ASSEMBLY}/fasteners"
NUT = {"kind": "hex_nut", "size": "m6"}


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


@pytest.fixture
def seen() -> list[httpx.Request]:
    return []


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


def _register(client: TestClient) -> tuple[str, dict[str, str]]:
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return body["user"]["id"], {"Authorization": f"Bearer {body['access_token']}"}


def _refusal(code: str) -> Handler:
    def handler(request: httpx.Request) -> httpx.Response:
        body = {"code": code, "message": "no.", "details": None, "request_id": "u"}
        return httpx.Response(422, json={"error": body})

    return handler


def _insert_body() -> dict[str, Any]:
    seam = {"x": 3.3, "y": 0.0, "z": 0.0}
    rim = {
        "instance_id": str(PLATE),
        "kind": "circle_centre",
        "signature": {
            "curve": "circle",
            "end_a": seam,
            "end_b": seam,
            "midpoint": {"x": -3.3, "y": 0.0, "z": 0.0},
            "length_mm": 20.734511513692635,
        },
    }
    return {"expected_version": 1, "fastener": NUT, "holes": [{"origin": rim}]}


def test_the_catalogue_is_documents_own(db_url: str, seen: list[httpx.Request]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=fastener_catalog().model_dump_json())

    with make_client(db_url, handler) as client:
        assert client.get("/api/v1/fasteners").status_code == 401
        assert seen == []
        user_id, bearer = _register(client)
        response = client.get("/api/v1/fasteners", headers=bearer)
    assert response.json() == fastener_catalog().model_dump(mode="json")
    [upstream] = seen
    assert upstream.url.path == "/api/v1/fasteners"
    assert upstream.headers[PRINCIPAL_HEADER] == user_id


@pytest.mark.parametrize(
    ("path", "body"),
    [("/api/v1/fasteners/preview", NUT), (INSERT, _insert_body())],
)
def test_a_post_is_forwarded_and_its_refusal_resurfaced(
    db_url: str, seen: list[httpx.Request], path: str, body: dict[str, Any]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return _refusal("instance_limit_exceeded")(request)

    with make_client(db_url, handler) as client:
        _, bearer = _register(client)
        response = client.post(path, json=body, headers=bearer)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "instance_limit_exceeded"
    [upstream] = seen
    assert upstream.url.path == path
    sent = json.loads(upstream.content)
    assert (sent.get("fastener") or sent)["kind"] == "hex_nut"


@pytest.mark.parametrize("method", ["PATCH", "POST"])
def test_an_edit_and_its_preview_are_forwarded(
    db_url: str, seen: list[httpx.Request], method: str
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return _refusal("fastener_edit_not_seated")(request)

    path = INSERT if method == "PATCH" else f"{INSERT}/edit-preview"
    body = {
        "expected_version": 1,
        "fastener": NUT,
        "targets": [{"instance_id": str(PLATE)}],
    }
    with make_client(db_url, handler) as client:
        _, bearer = _register(client)
        response = client.request(method, path, json=body, headers=bearer)
    assert response.json()["error"]["code"] == "fastener_edit_not_seated"
    [upstream] = seen
    assert (upstream.method, upstream.url.path) == (method, path)
    assert json.loads(upstream.content)["targets"][0]["instance_id"] == str(PLATE)


def test_an_unlisted_length_never_reaches_documents(
    db_url: str, seen: list[httpx.Request]
) -> None:
    with make_client(db_url, _refusal("unreachable")) as client:
        _, bearer = _register(client)
        response = client.post(
            "/api/v1/fasteners/preview",
            json={"kind": "hex_bolt", "size": "m6", "length_mm": 13.0},
            headers=bearer,
        )
    assert response.json()["error"]["code"] == "validation_error"
