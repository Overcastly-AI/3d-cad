"""documents ``POST /assemblies/{id}/instances/batch``: several instances at once.

Runs against SQLite (always) and the real migrated scratch PostgreSQL (see
conftest.py). Helpers are self-contained: test modules cannot import each
other under ``--import-mode=importlib``.
"""

from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000000c1"
INTRUDER = "6f3f6b64-0000-4000-8000-0000000000c2"

#: Graph fields that legitimately change across undo/redo.
VOLATILE_GRAPH_FIELDS = frozenset({"doc_version", "can_undo", "can_redo"})
VOLATILE_HEADER_FIELDS = frozenset({"doc_version", "updated_at"})

TILTED: dict[str, Any] = {
    "position": {"x": 5.0, "y": -3.0, "z": 7.5},
    "orientation": {
        "x": 0.0,
        "y": 0.0,
        "z": 0.7071067811865476,
        "w": 0.7071067811865476,
    },
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    settings = DocumentsSettings(postgres_url=any_db_url)
    with TestClient(build_app(settings)) as test_client:
        yield test_client


def _headers(owner: str = OWNER) -> dict[str, str]:
    return {PRINCIPAL_HEADER: owner}


def _create_part(client: TestClient, name: str, owner: str = OWNER) -> str:
    response = client.post(
        "/api/v1/parts", json={"name": name}, headers=_headers(owner)
    )
    assert response.status_code == 201, response.text
    part_id: str = response.json()["id"]
    return part_id


def _create_assembly(client: TestClient, name: str, owner: str = OWNER) -> str:
    response = client.post(
        "/api/v1/assemblies", json={"name": name}, headers=_headers(owner)
    )
    assert response.status_code == 201, response.text
    assembly_id: str = response.json()["id"]
    return assembly_id


def _graph(client: TestClient, assembly_id: str) -> dict[str, Any]:
    response = client.get(f"/api/v1/assemblies/{assembly_id}", headers=_headers())
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _version(client: TestClient, assembly_id: str) -> int:
    version: int = _graph(client, assembly_id)["doc_version"]
    return version


def _add_instance(
    client: TestClient,
    assembly_id: str,
    part_id: str,
    name: str,
    *,
    grounded: bool = False,
    placement: dict[str, Any] | None = None,
    owner: str = OWNER,
) -> str:
    payload: dict[str, Any] = {
        "expected_version": _version(client, assembly_id) if owner == OWNER else 0,
        "ref_document_id": part_id,
        "ref_document_kind": "part",
        "name": name,
        "grounded": grounded,
    }
    if placement is not None:
        payload["placement"] = placement
    response = client.post(
        f"/api/v1/assemblies/{assembly_id}/instances",
        json=payload,
        headers=_headers(owner),
    )
    assert response.status_code == 201, response.text
    instance_id: str = response.json()["instance"]["id"]
    return instance_id


def _batch(
    client: TestClient,
    assembly_id: str,
    action: str,
    ids: list[str],
    *,
    expected_version: int | None = None,
    owner: str = OWNER,
) -> Any:
    version = _version(client, assembly_id)
    return client.post(
        f"/api/v1/assemblies/{assembly_id}/instances/batch",
        json={
            "expected_version": version
            if expected_version is None
            else expected_version,
            "instance_ids": ids,
            "action": action,
        },
        headers=_headers(owner),
    )


def _graph(client: TestClient, assembly_id: str) -> dict[str, Any]:
    response = client.get(f"/api/v1/assemblies/{assembly_id}", headers=_headers())
    assert response.status_code == 200, response.text
    graph: dict[str, Any] = response.json()
    return graph


def _comparable(graph: dict[str, Any]) -> dict[str, Any]:
    stripped = {k: v for k, v in graph.items() if k not in VOLATILE_GRAPH_FIELDS}
    stripped["assembly"] = {
        k: v for k, v in graph["assembly"].items() if k not in VOLATILE_HEADER_FIELDS
    }
    return stripped


def _rig(client: TestClient, name: str = "Batch rig") -> tuple[str, str, list[str]]:
    """A grounded base between two feet on each side, each locked to it."""
    foot = _create_part(client, f"{name} foot")
    plate = _create_part(client, f"{name} base")
    assembly = _create_assembly(client, name)
    feet = [_add_instance(client, assembly, foot, f"Foot <{n}>") for n in (1, 2)]
    base = _add_instance(client, assembly, plate, "Base <1>", grounded=True)
    feet += [_add_instance(client, assembly, foot, f"Foot <{n}>") for n in (3, 4)]
    for each in feet:
        response = client.post(
            f"/api/v1/assemblies/{assembly}/mates",
            json={
                "expected_version": _version(client, assembly),
                "mate": {"type": "lock", "a_instance_id": base, "b_instance_id": each},
            },
            headers=_headers(),
        )
        assert response.status_code == 201, response.text
    return assembly, base, feet


def test_remove_is_one_version_and_one_undo_step(client: TestClient) -> None:
    assembly, base, feet = _rig(client)
    before = _graph(client, assembly)
    # In no particular order, and one of them twice.
    response = _batch(client, assembly, "remove", [feet[2], feet[0], feet[3], feet[2]])
    assert response.status_code == 200, response.text
    after = response.json()
    assert after["doc_version"] == before["doc_version"] + 1
    assert [(i["id"], i["order_index"]) for i in after["instances"]] == [
        (feet[1], 0),
        (base, 1),
    ]
    assert [m["order_index"] for m in after["mates"]] == [0]
    assert after["mates"][0]["mate"]["b_instance_id"] == feet[1]

    undone = client.post(
        f"/api/v1/assemblies/{assembly}/undo",
        json={"expected_version": after["doc_version"]},
        headers=_headers(),
    )
    assert undone.status_code == 200, undone.text
    assert _comparable(undone.json()) == _comparable(before)


def test_ground_and_unground_all(client: TestClient) -> None:
    assembly, base, feet = _rig(client)
    version = _version(client, assembly)
    grounded = _batch(client, assembly, "ground", feet).json()
    assert grounded["doc_version"] == version + 1
    assert all(i["grounded"] for i in grounded["instances"])
    free = _batch(client, assembly, "unground", feet).json()
    assert [i["id"] for i in free["instances"] if i["grounded"]] == [base]


def test_all_or_nothing(client: TestClient) -> None:
    assembly, _, feet = _rig(client)
    other, _, theirs = _rig(client, "Another")
    before = _graph(client, assembly)
    refused = _batch(client, assembly, "remove", [feet[0], theirs[0]])
    assert refused.status_code == 404
    assert refused.json()["error"]["code"] == "instance_not_found"
    stale = _batch(client, assembly, "remove", feet, expected_version=0)
    assert stale.status_code == 422
    assert stale.json()["error"]["code"] == "stale_assembly_version"
    assert _batch(client, assembly, "remove", []).status_code == 422
    assert _batch(client, assembly, "melt", feet).status_code == 422
    assert _graph(client, assembly) == before
    assert len(_graph(client, other)["instances"]) == 5


def test_not_yours(client: TestClient) -> None:
    assembly, _, feet = _rig(client)
    response = _batch(client, assembly, "remove", feet, owner=INTRUDER)
    assert response.status_code == 404
