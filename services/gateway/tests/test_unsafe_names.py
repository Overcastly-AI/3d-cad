"""The names rule at the gateway: the STEP upload's ``name`` and the CSV
downloads' ``Content-Disposition`` (:mod:`loft_wire.names`)."""

import asyncio
import uuid
from pathlib import Path
from urllib.parse import unquote

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from gateway.db import Base
from gateway.disposition import attachment_disposition
from gateway.main import GatewaySettings, build_app
from loft_wire.names import has_unsafe_name_chars
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

TEST_JWT_SECRET = "unit-test-jwt-secret-0123456789abcdef"
PART = uuid.UUID("00000000-0000-0000-0000-0000000000c1")
STEP = b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n"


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


def _nothing_upstream(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"nothing may go upstream: {request.method} {request.url}")


@pytest.mark.parametrize(
    "url",
    [
        f"/api/v1/parts/{PART}/features/import?expected_tree_version=0",
        "/api/v1/assemblies/import",
    ],
)
@pytest.mark.parametrize("name", ["a\x00b", "a\tb", "a\x85b", "a\u202eb", "a\u2028b"])
def test_step_upload_name_refuses_unsafe_characters(
    db_url: str, url: str, name: str
) -> None:
    settings = GatewaySettings(
        geometry_url="http://geometry.internal:8002",
        documents_url="http://documents.internal:8001",
        postgres_url=db_url,
        loft_env="dev",
        jwt_secret=TEST_JWT_SECRET,
    )
    transport = httpx.MockTransport(_nothing_upstream)
    app = build_app(
        settings, documents_transport=transport, geometry_transport=transport
    )
    with TestClient(app, raise_server_exceptions=False) as client:
        registered = client.post(
            "/api/v1/auth/register",
            json={"email": "alice@example.com", "password": "hunter2-passphrase"},
        )
        assert registered.status_code == 201, registered.text
        bearer = {"Authorization": f"Bearer {registered.json()['access_token']}"}
        response = client.post(url, params={"name": name}, content=STEP, headers=bearer)
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "validation_error"


def test_disposition_is_safe_ascii_plus_rfc5987() -> None:
    header = attachment_disposition('Gärten\t"deck"\u202e\x85\u2028 cut list.csv')
    plain, _, extended = header.partition("; filename*=UTF-8''")
    assert plain == 'attachment; filename="G_rten_deck_ cut list.csv"'
    assert unquote(extended) == 'Gärten"deck" cut list.csv'
    assert header.isascii()
    assert not has_unsafe_name_chars(header)
    # A header value the server can always send.
    assert all(" " <= char <= "~" for char in header)
