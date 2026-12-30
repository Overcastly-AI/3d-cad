"""documents ``POST /assemblies/{id}/instances/batch``: several instances at once.

Runs against SQLite (always) and the real migrated scratch PostgreSQL (see
conftest.py). Helpers are self-contained: test modules cannot import each
other under ``--import-mode=importlib``.
"""

import random
import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents import expansion
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.assemblies import nested_occurrence_id
from loft_wire.parts import PRINCIPAL_HEADER
from sqlalchemy import event
from sqlalchemy.engine import Engine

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


EDGE: dict[str, Any] = {
    "curve": "circle",
    "end_a": {"x": 5.0, "y": 0.0, "z": 0.0},
    "end_b": {"x": 5.0, "y": 0.0, "z": 0.0},
    "midpoint": {"x": -5.0, "y": 0.0, "z": 0.0},
    "length_mm": 31.41592653589793,
}
FACE: dict[str, Any] = {
    "normal": {"x": 1.0, "y": 0.0, "z": 0.0},
    "centroid": {"x": 60.0, "y": 5.0, "z": 5.0},
    "area_mm2": 100.0,
}


def _send(client: TestClient, method: str, path: str, body: dict[str, Any]) -> Any:
    response = client.request(
        method, f"/api/v1/assemblies/{path}", json=body, headers=_headers()
    )
    assert response.status_code in (200, 201), response.text
    return response.json()


def _tangle(client: TestClient, rng: random.Random, name: str) -> tuple[str, list[str]]:
    """An assembly of parts and sub-assemblies with everything that can name a
    component: mates to it or to a part inside it, patterns and mirrors that
    repeat it or read their geometry from it."""
    part = _create_part(client, f"{name} part")
    wheel = _create_assembly(client, f"{name} wheel")
    rim = _add_instance(client, wheel, part, "Rim <1>")
    assembly = _create_assembly(client, name)
    top: list[str] = []
    #: What geometry can be picked on, by the component it moves with.
    ends: list[tuple[str, str]] = []
    for n in range(10):
        if n % 4 == 3:
            made = _send(
                client,
                "POST",
                f"{assembly}/instances",
                {
                    "expected_version": _version(client, assembly),
                    "ref_document_id": wheel,
                    "ref_document_kind": "assembly",
                    "name": f"Wheel <{n}>",
                },
            )["instance"]["id"]
            inside = nested_occurrence_id(uuid.UUID(made), uuid.UUID(rim))
            ends.append((made, str(inside)))
        else:
            made = _add_instance(client, assembly, part, f"Part <{n}>")
            ends.append((made, made))
        top.append(made)

    def add(kind: str, what: dict[str, Any]) -> None:
        version = _version(client, assembly)
        _send(
            client,
            "POST",
            f"{assembly}/{kind}s",
            {"expected_version": version, kind: what},
        )

    for _ in range(12):
        (_, a), (_, b) = rng.sample(ends, 2)
        add("mate", {"type": "lock", "a_instance_id": a, "b_instance_id": b})
    for n in range(5):
        seeds = rng.sample(top, rng.randint(1, 3))
        others = [end for group, end in ends if group not in seeds]
        axis: dict[str, Any] = {"kind": "origin_axis", "axis": "x"}
        if n % 2:
            axis = {
                "kind": "edge",
                "instance_id": rng.choice(others),
                "signature": EDGE,
            }
        add(
            "pattern",
            {"type": "circular", "seed_instance_ids": seeds, "axis": axis, "count": 3},
        )
    for n in range(4):
        seeds = rng.sample(top, rng.randint(1, 3))
        others = [end for group, end in ends if group not in seeds]
        plane: dict[str, Any] = {"kind": "origin_plane", "plane": "yz"}
        if n % 2:
            plane = {
                "kind": "face",
                "instance_id": rng.choice(others),
                "signature": FACE,
            }
        add(
            "mirror",
            {
                "seed_instance_ids": seeds,
                "plane": plane,
                # Only a part has an opposite hand.
                "opposite_hand_instance_ids": [
                    each for each in seeds if (each, each) in ends
                ][:1],
            },
        )
    return assembly, top


def _without_times(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            k: _without_times(v)
            for k, v in value.items()  # pyright: ignore[reportUnknownVariableType]
            if k != "updated_at"
        }
    if isinstance(value, list):
        return [_without_times(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return value


@pytest.mark.parametrize("seed", range(6))
def test_removing_together_is_removing_one_by_one(
    client: TestClient, seed: int
) -> None:
    rng = random.Random(seed)
    assembly, top = _tangle(client, rng, f"Tangle {seed}")
    start = _comparable(_graph(client, assembly))
    for _ in range(3):
        gone = rng.sample(top, rng.randint(2, len(top)))
        together = _batch(client, assembly, "remove", gone)
        assert together.status_code == 200, together.text
        _send(
            client,
            "POST",
            f"{assembly}/undo",
            {"expected_version": _version(client, assembly)},
        )
        assert _comparable(_graph(client, assembly)) == start
        for each in rng.sample(gone, len(gone)):
            response = client.delete(
                f"/api/v1/assemblies/{assembly}/instances/{each}",
                params={"expected_version": _version(client, assembly)},
                headers=_headers(),
            )
            assert response.status_code == 200, response.text
        apart = _graph(client, assembly)
        assert _without_times(_comparable(together.json())) == _without_times(
            _comparable(apart)
        )
        for _ in gone:
            _send(
                client,
                "POST",
                f"{assembly}/undo",
                {"expected_version": _version(client, assembly)},
            )


def test_the_work_does_not_grow_with_the_count(client: TestClient) -> None:
    """Removing used to renumber every later row once for each one removed."""
    foot = _create_part(client, "Foot")
    assembly = _create_assembly(client, "Many")
    feet = [_add_instance(client, assembly, foot, f"Foot <{n}>") for n in range(26)]
    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(args[2])

    def cost(action: str, ids: list[str]) -> int:
        version = _version(client, assembly)
        statements.clear()
        response = _batch(client, assembly, action, ids, expected_version=version)
        assert response.status_code == 200, response.text
        return len(statements)

    event.listen(Engine, "before_cursor_execute", count)
    try:
        assert cost("ground", feet[:20]) <= cost("ground", feet[20:22]) + 2
        assert cost("remove", feet[:20]) <= cost("remove", feet[20:22]) + 2
    finally:
        event.remove(Engine, "before_cursor_execute", count)
    assert [i["order_index"] for i in _graph(client, assembly)["instances"]] == [
        *range(4)
    ]


def test_never_committed_past_the_budget(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assembly, _, feet = _rig(client)
    before = _graph(client, assembly)
    monkeypatch.setattr(expansion, "DOCUMENTS_COMMIT_BUDGET_S", -1.0)
    for action in ("ground", "remove"):
        refused = _batch(client, assembly, action, feet)
        assert refused.status_code == 503, refused.text
        assert refused.json()["error"]["code"] == "documents_over_budget"
    monkeypatch.undo()
    assert _graph(client, assembly) == before
