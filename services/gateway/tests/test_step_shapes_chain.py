"""The shape before a step over the REAL 3-service chain (:mod:`gateway.step_shapes`).

Booted as :mod:`tests.test_thumbnails_chain` does. Pinned here: the owner gets the
part before the step and what the step changed, with meshes that can be fetched;
nothing of the part moves, the rollback bar included; and nobody else is told
anything, not even that the part exists.
"""

import asyncio
import contextlib
import uuid
from collections.abc import AsyncGenerator
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from documents.db import Base as DocumentsBase
from documents.main import DocumentsSettings
from documents.main import build_app as build_documents_app
from fastapi import FastAPI
from gateway.db import Base as GatewayBase
from gateway.main import GatewaySettings
from gateway.main import build_app as build_gateway_app
from geometry.main import GeometrySettings
from geometry.main import build_app as build_geometry_app
from loft_wire.step_shapes import StepShape
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.orm import DeclarativeBase

pytestmark = pytest.mark.integration

TEST_JWT_SECRET = "step-shape-chain-jwt-secret-0123456789abcdef"


async def _create_schema(url: str, base: type[DeclarativeBase]) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(base.metadata.create_all)
    await engine.dispose()


@contextlib.asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncGenerator[None]:
    async with app.router.lifespan_context(app):
        yield


@contextlib.asynccontextmanager
async def _chain(tmp_path: Path) -> AsyncGenerator[httpx.AsyncClient]:
    documents_url = f"sqlite:///{tmp_path}/documents.db"
    gateway_url = f"sqlite:///{tmp_path}/gateway.db"
    await _create_schema(documents_url, DocumentsBase)
    await _create_schema(gateway_url, GatewayBase)
    geometry_app = build_geometry_app(GeometrySettings(s3_url=None))
    documents_app = build_documents_app(
        DocumentsSettings(postgres_url=documents_url, s3_url=None)
    )
    gateway_app = build_gateway_app(
        GatewaySettings(
            geometry_url="http://geometry.internal:8002",
            documents_url="http://documents.internal:8001",
            postgres_url=gateway_url,
            redis_url=None,
            loft_env="dev",
            jwt_secret=TEST_JWT_SECRET,
        ),
        geometry_transport=httpx.ASGITransport(geometry_app),
        documents_transport=httpx.ASGITransport(documents_app),
    )
    async with (
        _lifespan(geometry_app),
        _lifespan(documents_app),
        _lifespan(gateway_app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(gateway_app),
            base_url="http://gateway.test",
            timeout=120.0,
        ) as client,
    ):
        yield client


async def _register(client: httpx.AsyncClient, email: str) -> dict[str, str]:
    response = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": "hunter2-passphrase"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _sketch(points: list[tuple[float, float]], *, closed: bool = True) -> Any:
    count = len(points)
    segments = count if closed else count - 1
    return {
        "name": "Profile",
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "plane": {"kind": "datum_plane", "plane": "XY"},
                "entities": [
                    {
                        "id": f"e{index}",
                        "kind": "line",
                        "start": {"x": points[index][0], "y": points[index][1]},
                        "end": {
                            "x": points[(index + 1) % count][0],
                            "y": points[(index + 1) % count][1],
                        },
                    }
                    for index in range(segments)
                ],
                "constraints": [],
            },
        },
    }


def _extrude(sketch_id: str, depth: float) -> Any:
    return {
        "name": "Body",
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": sketch_id},
                "distance_mm": depth,
                "operation": "add",
                "direction": "normal",
            },
        },
    }


SQUARE = [(0.0, 0.0), (30.0, 0.0), (30.0, 20.0), (0.0, 20.0)]


async def _add_feature(
    client: httpx.AsyncClient, headers: dict[str, str], part_id: str, body: Any
) -> dict[str, Any]:
    current = await client.get(f"/api/v1/parts/{part_id}", headers=headers)
    created = await client.post(
        f"/api/v1/parts/{part_id}/features",
        json={**body, "expected_tree_version": current.json()["tree_version"]},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    feature: dict[str, Any] = created.json()["feature"]
    return feature


async def _block_part(
    client: httpx.AsyncClient, headers: dict[str, str], name: str
) -> str:
    part = await client.post("/api/v1/parts", json={"name": name}, headers=headers)
    assert part.status_code == 201, part.text
    part_id: str = part.json()["id"]
    sketch = await _add_feature(client, headers, part_id, _sketch(SQUARE))
    await _add_feature(client, headers, part_id, _extrude(sketch["id"], 10.0))
    return part_id


POCKET = [(5.0, 5.0), (15.0, 5.0), (15.0, 15.0), (5.0, 15.0)]


def _cut(sketch_id: str, depth: float) -> Any:
    body = _extrude(sketch_id, depth)
    body["feature"]["params"]["operation"] = "cut"
    return body


async def _shape(
    client: httpx.AsyncClient, headers: dict[str, str], part_id: str, step: str
) -> StepShape:
    response = await client.get(
        f"/api/v1/parts/{part_id}/features/{step}/shape", headers=headers
    )
    assert response.status_code == 200, response.text
    return StepShape.model_validate_json(response.content)


def test_the_owner_sees_the_step_and_nobody_else(tmp_path: Path) -> None:
    asyncio.run(_the_owner_sees_the_step_and_nobody_else(tmp_path))


async def _the_owner_sees_the_step_and_nobody_else(tmp_path: Path) -> None:
    async with _chain(tmp_path) as client:
        owner = await _register(client, "owner@example.com")
        part_id = await _block_part(client, owner, "Block")
        sketch = await _add_feature(client, owner, part_id, _sketch(POCKET))
        cut = (await _add_feature(client, owner, part_id, _cut(sketch["id"], 4.0)))[
            "id"
        ]
        tree_url = f"/api/v1/parts/{part_id}/features"
        url = f"{tree_url}/{cut}/shape"

        shape = await _shape(client, owner, part_id, cut)
        assert (shape.status, shape.solids) == ("ok", "ready")
        assert shape.removed_mm3 == pytest.approx(10 * 10 * 4, rel=1e-9)
        assert (shape.added_mm3, shape.added_mesh_id) == (0.0, None)
        for mesh_id in (shape.before_mesh_id, shape.removed_mesh_id):
            mesh = await client.get(f"/api/v1/geometry/meshes/{mesh_id}", headers=owner)
            assert mesh.status_code == 200, mesh.text
            assert mesh.content.startswith(b"glTF")

        # The same step with the bar above it: the same answer, and the bar stays.
        moved = await client.put(
            f"/api/v1/parts/{part_id}/rollback",
            json={
                "expected_tree_version": shape.tree_version,
                "rollback_feature_id": sketch["id"],
            },
            headers=owner,
        )
        assert moved.status_code == 200, moved.text
        stored = (await client.get(tree_url, headers=owner)).json()
        past = await _shape(client, owner, part_id, cut)
        assert past == shape.model_copy(update={"tree_version": stored["tree_version"]})
        assert (await client.get(tree_url, headers=owner)).json() == stored

        # Cached by now, which must not matter to anyone else.
        stranger = await _register(client, "stranger@example.com")
        unknown = f"/api/v1/parts/{uuid.uuid4()}/features/{cut}/shape"
        for solids in ("", "?solids=true"):
            refused = await client.get(url + solids, headers=stranger)
            missing = await client.get(unknown + solids, headers=stranger)
            assert (refused.status_code, missing.status_code) == (404, 404)
            assert (
                refused.json()["error"]["message"] == missing.json()["error"]["message"]
            )
        assert (await client.get(url)).status_code == 401
        nowhere = f"{tree_url}/{uuid.uuid4()}/shape"
        assert (await client.get(nowhere, headers=owner)).status_code == 404
