"""Ids of a Hole feature's drill points: filled in on save, never lost after it.

A drawing's dimension follows a hole by its point's id (docs/RESEARCH.md section 33),
so an id must survive every way a feature is written or copied, and a feature nobody
saves must stay the bytes it was.
"""

import asyncio
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy as sa
from documents.db import Base, Feature
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-00000000000a"}


async def _on_db(url: str, *statements: Any) -> None:
    engine = create_async_engine(async_dsn(url))
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
        for statement in statements:
            await connection.execute(statement)
    await engine.dispose()


@pytest.fixture
def db_url(tmp_path: Path) -> str:
    url = f"sqlite:///{tmp_path}/documents.db"
    asyncio.run(_on_db(url))
    return url


@pytest.fixture
def client(db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=db_url))) as found:
        yield found


def _ok(response: Any) -> Any:
    assert response.status_code in (200, 201), response.text
    return response.json()


def _at(x: float, id: str | None = None) -> dict[str, Any]:
    return {"x": x, "y": 30.0, "z": 8.0} | ({} if id is None else {"id": id})


def _hole(base: str, *points: dict[str, Any], **extra: Any) -> dict[str, Any]:
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": 50.0, "y": 30.0, "z": 8.0},
        "area_mm2": 6000.0,
    }
    face = {
        "kind": "subshape",
        "feature_id": base,
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }
    params = {
        "face": face,
        "position": points[0],
        "diameter_mm": 6.0,
        "depth": {"kind": "through_all"},
        **({"extra_positions": list(points[1:])} if len(points) > 1 else {}),
        **extra,
    }
    return {"type": "hole", "version": 1, "params": params}


class Bench:
    """A part with a plate, and a Hole on it."""

    def __init__(self, client: TestClient, *points: dict[str, Any]) -> None:
        self.client = client
        made = client.post(
            "/api/v1/parts", json={"name": f"Plate {uuid.uuid4()}"}, headers=HEADERS
        )
        self.part = _ok(made)["id"]
        circle = {
            "construction": False,
            "id": "e1",
            "kind": "circle",
            "center": {"x": 0.0, "y": 0.0},
            "radius": 12.0,
        }
        plane = {"kind": "datum_plane", "plane": "XY"}
        sketch = self.add(
            "sketch", {"plane": plane, "entities": [circle], "constraints": []}
        )
        self.base = self.add(
            "extrude",
            {
                "profile": {"kind": "feature", "feature_id": sketch},
                "distance_mm": 8.0,
                "operation": "add",
                "direction": "normal",
            },
        )
        self.hole = self.add("hole", _hole(self.base, *points)["params"])

    def tree(self, part: str | None = None) -> dict[str, Any]:
        url = f"/api/v1/parts/{part or self.part}/features"
        return _ok(self.client.get(url, headers=HEADERS))

    def add(self, kind: str, params: dict[str, Any]) -> str:
        body = {
            "name": kind,
            "feature": {"type": kind, "version": 1, "params": params},
            "expected_tree_version": self.tree()["tree_version"],
        }
        url = f"/api/v1/parts/{self.part}/features"
        return _ok(self.client.post(url, json=body, headers=HEADERS))["feature"]["id"]

    def save(self, *points: dict[str, Any], **extra: Any) -> None:
        body = {
            "feature": _hole(self.base, *points, **extra),
            "expected_tree_version": self.tree()["tree_version"],
        }
        url = f"/api/v1/parts/{self.part}/features/{self.hole}"
        _ok(self.client.patch(url, json=body, headers=HEADERS))

    def step(self, which: str) -> None:
        body = {"expected_tree_version": self.tree()["tree_version"]}
        url = f"/api/v1/parts/{self.part}/{which}"
        _ok(self.client.post(url, json=body, headers=HEADERS))

    def points(self, part: str | None = None) -> list[tuple[float, str | None]]:
        params = self.tree(part)["features"][-1]["feature"]["params"]
        every = [params["position"], *params.get("extra_positions", [])]
        return [(p["x"], p.get("id")) for p in every]


def test_a_new_hole_gets_an_id_on_every_point(client: TestClient) -> None:
    assert Bench(client, _at(20)).points() == [(20.0, "p0")]
    assert Bench(client, _at(20), _at(40)).points() == [(20.0, "p0"), (40.0, "p1")]


def test_ids_follow_their_points_through_an_edit(client: TestClient) -> None:
    """Deleted, reordered, moved onto a neighbour's place, and a new one between."""
    bench = Bench(client, _at(20), _at(40), _at(60))
    bench.save(_at(60, "p2"), _at(50), _at(20, "p1"))
    (first, new, last) = bench.points()
    assert (first, last) == ((60.0, "p2"), (20.0, "p1"))
    assert new[0] == 50.0 and new[1] not in {None, "p0", "p1", "p2"}
    # Two points sent under one id are still two points.
    bench.save(_at(60, "p2"), _at(80, "p2"))
    (kept, copied) = bench.points()
    assert kept == (60.0, "p2") and copied[1] not in {None, "p2"}


def test_a_client_without_ids_keeps_them_only_when_the_list_says_so(
    client: TestClient,
) -> None:
    bench = Bench(client, _at(20), _at(40), _at(60))
    bench.save(_at(20), _at(40), _at(60))
    bench.save(_at(40), _at(60), _at(80))
    assert bench.points() == [(40.0, "p0"), (60.0, "p1"), (80.0, "p2")]
    # One gone, the rest shifted: nothing says which is which.
    bench.save(_at(40), _at(60))
    assert not {i for _x, i in bench.points()} & {"p0", "p1", "p2"}


def test_a_typed_coordinate_moves_the_first_point_and_keeps_its_id(
    client: TestClient,
) -> None:
    bench = Bench(client, _at(20), _at(40))
    bench.save(_at(20, "p0"), _at(40, "p1"), face_x_mm=25.0, face_y_mm=30.0)
    assert bench.points() == [(25.0, "p0"), (40.0, "p1")]


def test_undo_and_redo_restore_the_ids(client: TestClient) -> None:
    bench = Bench(client, _at(20), _at(40), _at(60))
    before = bench.tree()["features"]
    bench.save(_at(20, "p0"), _at(60, "p2"), _at(80))
    after = bench.points()
    bench.step("undo")
    assert bench.tree()["features"] == before
    bench.step("redo")
    assert bench.points() == after


def test_a_copy_of_the_part_and_a_loft_file_keep_the_ids(client: TestClient) -> None:
    bench = Bench(client, _at(20), _at(40))
    bench.save(_at(40, "p1"), _at(20, "p0"))
    url = f"/api/v1/parts/{bench.part}"
    copied = _ok(client.post(f"{url}/duplicate", json={}, headers=HEADERS))
    assert bench.points(copied["id"]) == bench.points()
    tree = _ok(client.get(f"{url}/loft-tree", headers=HEADERS))
    body = {"document_id": str(uuid.uuid4()), "tree": tree}
    made = _ok(client.post("/api/v1/parts/import-loft", json=body, headers=HEADERS))
    assert bench.points(made["id"]) == bench.points()


def test_a_hole_saved_before_ids_is_left_alone_until_it_is_saved(
    client: TestClient, db_url: str
) -> None:
    """Its stored params, and what geometry is sent, have no trace of an id. The first
    save writes out the ones its points answered to all along."""
    bench = Bench(client, _at(20), _at(40), _at(60))
    old = _hole(bench.base, _at(20), _at(40), _at(60))["params"]
    where = Feature.id == uuid.UUID(bench.hole)
    asyncio.run(_on_db(db_url, sa.update(Feature).where(where).values(params=old)))
    assert [i for _x, i in bench.points()] == [None, None, None]
    url = f"/api/v1/parts/{bench.part}/evaluation-request"
    sent = _ok(client.get(url, headers=HEADERS))["features"][-1]["feature"]["params"]
    assert "id" not in sent["position"]
    assert all("id" not in p for p in sent["extra_positions"])
    bench.save(_at(20), _at(40), _at(60))
    assert [i for _x, i in bench.points()] == ["p0", "p1", "p2"]
