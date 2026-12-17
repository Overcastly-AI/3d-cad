"""Body appearances (APPEARANCE): stored on the part as display metadata,
keyed by the body's creating feature, and carried by a duplicate and a
``.loft`` round trip. A part with none reads as an empty list (default grey)."""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER, PartResponse

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000033d7"}
OTHER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000033d8"}

SKETCH: dict[str, Any] = {
    "type": "sketch",
    "version": 1,
    "params": {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [
            {
                "construction": False,
                "id": "e1",
                "kind": "line",
                "start": {"x": 0.0, "y": 0.0},
                "end": {"x": 40.0, "y": 0.0},
            }
        ],
        "constraints": [],
    },
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as c:
        yield c


def _add(client: TestClient, part_id: str, name: str, feature: Any, v: int) -> str:
    response = client.post(
        f"/api/v1/parts/{part_id}/features",
        json={"name": name, "feature": feature, "expected_tree_version": v},
        headers=HEADERS,
    )
    assert response.status_code == 201, response.text
    return str(response.json()["feature"]["id"])


def _seeded(client: TestClient) -> tuple[str, str]:
    """A part with a sketch and the extrude that creates its one body."""
    response = client.post(
        "/api/v1/parts", json={"name": f"Enclosure {uuid.uuid4()}"}, headers=HEADERS
    )
    assert response.status_code == 201, response.text
    part_id = str(response.json()["id"])
    sketch = _add(client, part_id, "Sketch1", SKETCH, 0)
    extrude = _add(
        client,
        part_id,
        "Extrude1",
        {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": sketch},
                "distance_mm": 10.0,
                "operation": "add",
                "direction": "normal",
            },
        },
        1,
    )
    return part_id, extrude


def _part(client: TestClient, part_id: str) -> PartResponse:
    response = client.get(f"/api/v1/parts/{part_id}", headers=HEADERS)
    assert response.status_code == 200, response.text
    return PartResponse.model_validate_json(response.content)


def _colour(
    client: TestClient, part_id: str, entries: list[dict[str, str]]
) -> PartResponse:
    response = client.patch(
        f"/api/v1/parts/{part_id}",
        json={
            "expected_tree_version": _part(client, part_id).tree_version,
            "appearances": entries,
        },
        headers=HEADERS,
    )
    assert response.status_code == 200, response.text
    return PartResponse.model_validate_json(response.content)


def test_a_part_without_appearances_reads_an_empty_list(client: TestClient) -> None:
    part_id, _ = _seeded(client)
    assert _part(client, part_id).appearances == []


def test_an_appearance_persists_and_leaves_the_evaluate_current(
    client: TestClient,
) -> None:
    part_id, extrude = _seeded(client)
    record = client.put(
        f"/api/v1/parts/{part_id}/last-evaluation",
        json={"tree_version": _part(client, part_id).tree_version, "status": "ok"},
        headers=HEADERS,
    )
    assert record.status_code in (200, 204), record.text
    coloured = _colour(
        client,
        part_id,
        [{"base_feature_id": extrude, "finish": "custom", "color": "#1F6FEB"}],
    )
    assert [
        (str(a.base_feature_id), a.finish, a.color) for a in coloured.appearances
    ] == [(extrude, "custom", "#1f6feb")]
    # Display metadata: the recorded evaluate follows the version bump.
    assert coloured.eval_state == "ok"
    assert _part(client, part_id).appearances == coloured.appearances
    # An empty list clears them, back to the default grey.
    assert _colour(client, part_id, []).appearances == []


@pytest.mark.parametrize(
    "entries",
    [
        [
            {
                "base_feature_id": str(uuid.UUID(int=1)),
                "finish": "steel",
                "color": "#ffffff",
            }
        ]
        * 2,
        [
            {
                "base_feature_id": str(uuid.UUID(int=1)),
                "finish": "gold",
                "color": "#ffffff",
            }
        ],
        [{"base_feature_id": str(uuid.UUID(int=1)), "finish": "steel", "color": "red"}],
        [
            {
                "base_feature_id": str(uuid.UUID(int=1)),
                "finish": "steel",
                "color": "#fff",
            }
        ],
    ],
    ids=["duplicate", "unknown-finish", "named-colour", "short-hex"],
)
def test_a_bad_appearance_is_refused(
    client: TestClient, entries: list[dict[str, str]]
) -> None:
    part_id, _ = _seeded(client)
    response = client.patch(
        f"/api/v1/parts/{part_id}",
        json={"expected_tree_version": 2, "appearances": entries},
        headers=HEADERS,
    )
    assert response.status_code == 422, response.text
    assert _part(client, part_id).appearances == []


def test_another_owners_part_is_a_404(client: TestClient) -> None:
    part_id, extrude = _seeded(client)
    response = client.patch(
        f"/api/v1/parts/{part_id}",
        json={
            "expected_tree_version": 2,
            "appearances": [
                {"base_feature_id": extrude, "finish": "rubber", "color": "#222222"}
            ],
        },
        headers=OTHER,
    )
    assert response.status_code == 404


def test_a_duplicate_and_a_loft_round_trip_keep_the_appearances(
    client: TestClient,
) -> None:
    part_id, extrude = _seeded(client)
    _colour(
        client,
        part_id,
        [{"base_feature_id": extrude, "finish": "aluminium", "color": "#a8aeb6"}],
    )

    copy = client.post(f"/api/v1/parts/{part_id}/duplicate", headers=HEADERS)
    assert copy.status_code == 201, copy.text
    copy_id = copy.json()["id"]
    copied = _part(client, copy_id).appearances
    assert [(a.finish, a.color) for a in copied] == [("aluminium", "#a8aeb6")]
    # Keyed by the COPY's extrude, not the source's.
    tree = client.get(f"/api/v1/parts/{copy_id}/features", headers=HEADERS).json()
    assert str(copied[0].base_feature_id) == tree["features"][1]["id"]

    loft = client.get(f"/api/v1/parts/{part_id}/loft-tree", headers=HEADERS)
    assert loft.status_code == 200, loft.text
    assert loft.json()["appearances"] == [
        {"base_feature_id": extrude, "finish": "aluminium", "color": "#a8aeb6"}
    ]
    imported = client.post(
        "/api/v1/parts/import-loft",
        json={"document_id": str(uuid.uuid4()), "tree": loft.json()},
        headers=HEADERS,
    )
    assert imported.status_code == 201, imported.text
    looks = _part(client, imported.json()["id"]).appearances
    assert [(a.finish, a.color) for a in looks] == [("aluminium", "#a8aeb6")]
    assert str(looks[0].base_feature_id) != extrude


def test_restoring_a_version_restores_its_appearances(client: TestClient) -> None:
    """A version captures the body colours with the tree, so restoring it gives
    back the whole part as it was, colours included."""
    part_id, extrude = _seeded(client)
    _colour(
        client,
        part_id,
        [{"base_feature_id": extrude, "finish": "plastic", "color": "#2e6db4"}],
    )
    saved = client.post(
        f"/api/v1/parts/{part_id}/versions", json={"name": "Blue"}, headers=HEADERS
    )
    assert saved.status_code == 201, saved.text
    _colour(
        client,
        part_id,
        [{"base_feature_id": extrude, "finish": "rubber", "color": "#2a2d31"}],
    )
    restored = client.post(
        f"/api/v1/parts/{part_id}/versions/{saved.json()['seq']}/restore",
        json={"expected_tree_version": _part(client, part_id).tree_version},
        headers=HEADERS,
    )
    assert restored.status_code == 200, restored.text
    assert [
        (str(a.base_feature_id), a.finish, a.color)
        for a in _part(client, part_id).appearances
    ] == [(extrude, "plastic", "#2e6db4")]

    # A version saved uncoloured restores to the default grey.
    _colour(client, part_id, [])
    bare = client.post(
        f"/api/v1/parts/{part_id}/versions", json={"name": "Grey"}, headers=HEADERS
    )
    assert bare.status_code == 201, bare.text
    _colour(
        client,
        part_id,
        [{"base_feature_id": extrude, "finish": "steel", "color": "#6e7680"}],
    )
    restored = client.post(
        f"/api/v1/parts/{part_id}/versions/{bare.json()['seq']}/restore",
        json={"expected_tree_version": _part(client, part_id).tree_version},
        headers=HEADERS,
    )
    assert restored.status_code == 200, restored.text
    assert _part(client, part_id).appearances == []
