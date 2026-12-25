"""``/api/v1/addons`` (ADD-ONS): each user's switches, off until chosen.

Pinned here: everything is off for a new user; a choice is kept, is that
user's alone, and an unknown add-on is a 404; a part that holds a wall answers
its tree, its evaluation request and an edit the same with the add-on on, off
or never chosen.
"""

import asyncio
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from documents.db import Base
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.addons import ADDON_NOT_FOUND
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

_AS_OWNER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000039aa"}
_AS_OTHER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000039bb"}


async def _create_schema(url: str) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    await engine.dispose()


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    url = f"sqlite:///{tmp_path / 'documents.db'}"
    asyncio.run(_create_schema(url))
    with TestClient(build_app(DocumentsSettings(postgres_url=url))) as test_client:
        yield test_client


def _switches(body: Any) -> dict[str, tuple[bool, bool]]:
    return {a["id"]: (a["enabled"], a["chosen"]) for a in body["addons"]}


def _get(client: TestClient, headers: Any = _AS_OWNER) -> dict[str, tuple[bool, bool]]:
    response = client.get("/api/v1/addons", headers=headers)
    assert response.status_code == 200, response.text
    return _switches(response.json())


def _put(client: TestClient, addon: str, enabled: object, headers: Any = _AS_OWNER):
    return client.put(
        f"/api/v1/addons/{addon}", json={"enabled": enabled}, headers=headers
    )


def test_everything_is_off_until_the_user_chooses(client: TestClient) -> None:
    assert _get(client) == {
        "cabinets": (False, False),
        "construction": (False, False),
        "twisted_prism": (False, False),
    }


def test_a_choice_is_kept_and_is_that_users_alone(client: TestClient) -> None:
    on = _put(client, "construction", True)
    assert on.status_code == 200, on.text
    assert _switches(on.json())["construction"] == (True, True)
    assert _get(client)["construction"] == (True, True)
    assert _get(client)["cabinets"] == (False, False)
    assert _get(client, _AS_OTHER)["construction"] == (False, False)

    # Off again is a choice too, which is what ends the offer.
    _put(client, "construction", False)
    assert _get(client)["construction"] == (False, True)


def test_refusals(client: TestClient) -> None:
    unknown = _put(client, "plumbing", True)
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == ADDON_NOT_FOUND
    assert _put(client, "cabinets", "yes").status_code == 422
    assert client.get("/api/v1/addons").status_code == 401
    assert _put(client, "cabinets", True, headers={}).status_code == 401
    assert _get(client)["cabinets"] == (False, False)


def test_a_part_with_a_wall_is_the_same_whatever_the_switch_says(
    client: TestClient,
) -> None:
    part = client.post(
        "/api/v1/parts", json={"name": "Shed front"}, headers=_AS_OWNER
    ).json()["id"]
    features = f"/api/v1/parts/{part}/features"

    def wall(length: float) -> dict[str, Any]:
        return {
            "type": "custom",
            "version": 1,
            "params": {
                "plugin_id": "loft.wall",
                "plugin_version": "1.0.0",
                "inputs": {"length_mm": length},
            },
        }

    made = client.post(
        features,
        json={
            "name": "Front wall",
            "expected_tree_version": 0,
            "feature": wall(3048.0),
        },
        headers=_AS_OWNER,
    )
    assert made.status_code == 201, made.text

    def seen() -> tuple[Any, Any]:
        request = client.get(
            f"/api/v1/parts/{part}/evaluation-request", headers=_AS_OWNER
        )
        assert request.status_code == 200, request.text
        return client.get(features, headers=_AS_OWNER).json(), request.json()

    never_chosen = seen()
    for enabled in (True, False):
        _put(client, "construction", enabled)
        assert seen() == never_chosen

    tree = never_chosen[0]
    edited = client.patch(
        f"{features}/{tree['features'][0]['id']}",
        json={"expected_tree_version": tree["tree_version"], "feature": wall(3658.0)},
        headers=_AS_OWNER,
    )
    assert edited.status_code == 200, edited.text
