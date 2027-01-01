"""documents shape-request: which tree, and where in it the step is
(:mod:`documents.step_shapes`). Same database posture as test_evaluation_request.py.
"""

# pyright: reportPrivateUsage=false

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents import custom_features, features, step_shapes
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_plugins import PluginRegistry
from loft_plugins.testing_deck import DECK_B1
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.step_shapes import StepShapeRequest

OWNER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-00000000000a"}
OTHER = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-00000000000b"}

SKETCH: dict[str, Any] = {
    "plane": {"kind": "datum_plane", "plane": "XY"},
    "entities": [
        {
            "id": "e1",
            "kind": "line",
            "start": {"x": 0.0, "y": 0.0},
            "end": {"x": 40.0, "y": 0.0},
        }
    ],
    "constraints": [],
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as client:
        yield client


def _add(
    client: TestClient, part_id: str, kind: str, params: dict[str, Any], version: int
) -> str:
    made = client.post(
        f"/api/v1/parts/{part_id}/features",
        json={
            "name": f"Step {version}",
            "feature": {"type": kind, "version": 1, "params": params},
            "expected_tree_version": version,
        },
        headers=OWNER,
    )
    assert made.status_code == 201, made.text
    feature_id: str = made.json()["feature"]["id"]
    return feature_id


def _part(client: TestClient, sketches: int) -> tuple[str, list[str]]:
    part = client.post(
        "/api/v1/parts", json={"name": f"plate {uuid.uuid4()}"}, headers=OWNER
    )
    assert part.status_code == 201, part.text
    part_id: str = part.json()["id"]
    return part_id, [
        _add(client, part_id, "sketch", SKETCH, version) for version in range(sketches)
    ]


def _ask(client: TestClient, part_id: str, step: str) -> StepShapeRequest:
    response = client.get(
        f"/api/v1/parts/{part_id}/features/{step}/shape-request", headers=OWNER
    )
    assert response.status_code == 200, response.text
    return StepShapeRequest.model_validate_json(response.content)


def _ids(request: StepShapeRequest) -> list[str]:
    return [str(item.id) for item in request.tree.features]


def test_the_whole_tree_and_the_step_in_it(client: TestClient) -> None:
    part_id, ids = _part(client, 3)
    for at, step in enumerate(ids):
        request = _ask(client, part_id, step)
        assert (request.start, request.end) == (at, at + 1)
        assert _ids(request) == ids
        assert request.tree.tree_version == 3
        assert request.solids is False


def test_a_step_past_the_bar_and_the_bar_stays(client: TestClient) -> None:
    part_id, ids = _part(client, 3)
    moved = client.put(
        f"/api/v1/parts/{part_id}/rollback",
        json={"expected_tree_version": 3, "rollback_feature_id": ids[1]},
        headers=OWNER,
    )
    assert moved.status_code == 200, moved.text
    url = f"/api/v1/parts/{part_id}/features"
    stored = client.get(url, headers=OWNER).json()

    # Up to the bar: the very tree the open part is evaluated with.
    assert _ids(_ask(client, part_id, ids[1])) == ids[:2]
    past = _ask(client, part_id, ids[2])
    assert (past.start, past.end, _ids(past)) == (2, 3, ids)
    assert client.get(url, headers=OWNER).json() == stored


def test_unknown_and_foreign_ids_are_a_404(client: TestClient) -> None:
    part_id, ids = _part(client, 1)
    _, other_ids = _part(client, 1)
    url = "/api/v1/parts/{}/features/{}/shape-request"
    for part, step, who in (
        (part_id, ids[0], OTHER),
        (part_id, str(uuid.uuid4()), OWNER),
        (part_id, other_ids[0], OWNER),
        (str(uuid.uuid4()), ids[0], OWNER),
    ):
        assert client.get(url.format(part, step), headers=who).status_code == 404
    unsigned = client.get(url.format(part_id, ids[0]))
    assert unsigned.status_code in (401, 422)


def test_a_step_deleted_between_the_two_reads_is_a_404(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    part_id, ids = _part(client, 2)
    read = features._ordered_features

    async def without_the_step(*args: Any) -> list[Any]:
        return [row for row in await read(*args) if str(row.id) != ids[1]]

    monkeypatch.setattr(step_shapes, "_ordered_features", without_the_step)
    response = client.get(
        f"/api/v1/parts/{part_id}/features/{ids[1]}/shape-request", headers=OWNER
    )
    assert response.status_code == 404, response.text
    assert response.json()["error"]["code"] == "feature_not_found"


def test_a_custom_feature_is_one_step(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Its 46 members all belong to it, and the feature after it starts behind them."""
    monkeypatch.setattr(custom_features, "PLUGINS", PluginRegistry([DECK_B1]))
    part_id, ids = _part(client, 1)
    deck: dict[str, Any] = {
        "plugin_id": "test.deck_b1",
        "plugin_version": "1.0.0",
        "inputs": {},
    }
    custom = _add(client, part_id, "custom", deck, 1)
    last = _add(client, part_id, "sketch", SKETCH, 2)

    step = _ask(client, part_id, custom)
    count = len(step.tree.features)
    assert (step.start, step.end) == (1, count - 1)
    assert count >= 2 + 46
    assert (_ids(step)[0], _ids(step)[-1]) == (ids[0], last)
    behind = _ask(client, part_id, last)
    assert (behind.start, behind.end) == (count - 1, count)
