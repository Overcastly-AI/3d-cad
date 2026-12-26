"""What a user sets on a part outside its feature tree is one undo step and one
redo step each: materials, and with them body names and the display unit.

Before, such an edit was missing from the history, so Ctrl+Z after a wrong
material took back the last feature and left the material.
"""

import asyncio
import json
import sqlite3
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from documents.db import Base
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000039d7"}
NONE: dict[str, Any] = {"default_material": None, "bodies": []}
STEEL: dict[str, Any] = {"default_material": "steel_1018", "bodies": []}
ALUMINUM: dict[str, Any] = {"default_material": "aluminium_6061", "bodies": []}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as c:
        yield c


class _Part:
    """A part with one sketch, driven over the API."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        made = client.post(
            "/api/v1/parts", json={"name": f"Bracket {uuid.uuid4()}"}, headers=HEADERS
        )
        assert made.status_code == 201, made.text
        self.id = str(made.json()["id"])
        self.sketch = self.add("Sketch1")

    def get(self, path: str = "") -> dict[str, Any]:
        got = self.client.get(f"/api/v1/parts/{self.id}{path}", headers=HEADERS)
        assert got.status_code == 200, got.text
        return got.json()

    def send(self, method: str, path: str, body: dict[str, Any]) -> dict[str, Any]:
        body = {"expected_tree_version": self.get()["tree_version"], **body}
        got = self.client.request(
            method, f"/api/v1/parts/{self.id}{path}", json=body, headers=HEADERS
        )
        assert got.status_code in (200, 201), got.text
        return got.json()

    def add(self, name: str) -> str:
        line = {
            "id": "e1",
            "kind": "line",
            "start": {"x": 0.0, "y": 0.0},
            "end": {"x": 40.0, "y": 0.0},
        }
        params = {
            "plane": {"kind": "datum_plane", "plane": "XY"},
            "entities": [line],
            "constraints": [],
        }
        feature = {"type": "sketch", "version": 1, "params": params}
        made = self.send("POST", "/features", {"name": name, "feature": feature})
        return str(made["feature"]["id"])

    def patch(self, **fields: Any) -> dict[str, Any]:
        return self.send("PATCH", "", fields)

    def undo(self) -> dict[str, Any]:
        return self.send("POST", "/undo", {})

    def redo(self) -> dict[str, Any]:
        return self.send("POST", "/redo", {})

    def names(self) -> list[str]:
        return [feature["name"] for feature in self.get("/features")["features"]]

    def record_evaluate(self) -> None:
        got = self.client.put(
            f"/api/v1/parts/{self.id}/last-evaluation",
            json={"tree_version": self.get()["tree_version"], "status": "ok"},
            headers=HEADERS,
        )
        assert got.status_code == 200, got.text

    def state(self) -> str:
        """Every byte a user could see, without the counters an undo moves."""
        row, tree = self.get(), self.get("/features")
        for key in [key for key in row if key.startswith(("last_eval", "eval_"))]:
            del row[key]
        for gone in ("tree_version", "updated_at"):
            row.pop(gone, None)
        for gone in ("tree_version", "can_undo", "can_redo"):
            tree.pop(gone, None)
        return json.dumps([row, tree, self.get("/loft-tree")], sort_keys=True)


def test_a_wrong_material_is_taken_back_and_the_feature_stays(
    client: TestClient,
) -> None:
    part = _Part(client)
    part.patch(materials=STEEL)
    part.patch(materials=ALUMINUM)
    part.record_evaluate()
    part.undo()
    assert part.get()["materials"] == STEEL
    assert part.names() == ["Sketch1"]
    # Mass comes from the material, so the recorded evaluate no longer holds.
    assert part.get()["eval_state"] == "stale"
    part.undo()
    assert part.get()["materials"] == NONE
    assert part.names() == ["Sketch1"]
    part.redo()
    assert part.get()["materials"] == STEEL
    assert part.redo()["can_redo"] is False
    assert part.get()["materials"] == ALUMINUM


def test_several_bodies_in_one_write_are_one_step_and_so_is_clearing(
    client: TestClient,
) -> None:
    part = _Part(client)
    # The second id stands for a plugin member: a body no feature row has.
    bodies = [
        {"base_feature_id": part.sketch, "material": "steel_1018"},
        {"base_feature_id": str(uuid.uuid4()), "material": "aluminium_6061"},
    ]
    mixed = {"default_material": "steel_1018", "bodies": bodies}
    part.patch(materials=mixed)
    part.patch(materials=NONE)
    part.undo()
    assert part.get()["materials"] == mixed
    part.undo()
    assert part.get()["materials"] == NONE
    part.redo()
    assert part.get()["materials"] == mixed
    part.redo()
    assert part.get()["materials"] == NONE
    assert part.names() == ["Sketch1"]


def test_an_interleaved_history_restores_byte_identical_states(
    client: TestClient,
) -> None:
    part = _Part(client)
    look = {"base_feature_id": part.sketch, "finish": "plastic", "color": "#2e6db4"}
    body = {"base_feature_id": part.sketch, "material": "aluminium_6061"}
    edits = [
        lambda: part.patch(materials=STEEL),
        lambda: part.add("Sketch2"),
        lambda: part.patch(appearances=[look]),
        lambda: part.patch(materials={**STEEL, "bodies": [body]}),
        lambda: part.patch(
            body_names=[{"base_feature_id": part.sketch, "name": "Rib"}]
        ),
        lambda: part.add("Sketch3"),
        lambda: part.patch(length_unit="in"),
        lambda: part.patch(materials=ALUMINUM, appearances=[]),
        lambda: part.patch(materials=NONE),
        lambda: part.patch(body_names=[]),
    ]
    states = [part.state()]
    for edit in edits:
        edit()
        states.append(part.state())
    assert len(set(states)) == len(states)
    for _ in range(2):
        for expected in reversed(states[:-1]):
            part.undo()
            assert part.state() == expected
        for expected in states[1:]:
            part.redo()
            assert part.state() == expected


def test_a_body_rename_and_a_unit_change_undo_and_keep_the_evaluate(
    client: TestClient,
) -> None:
    part = _Part(client)
    part.record_evaluate()
    part.patch(body_names=[{"base_feature_id": part.sketch, "name": "Rib"}])
    part.patch(length_unit="in")
    part.undo()
    assert part.get()["length_unit"] == "mm"
    part.undo()
    row = part.get()
    assert row["body_names"] == []
    assert row["eval_state"] == "ok"
    assert part.names() == ["Sketch1"]


def test_an_undo_from_a_window_that_is_behind_is_refused(client: TestClient) -> None:
    part = _Part(client)
    behind = part.patch(materials=STEEL)["tree_version"]
    part.patch(materials=ALUMINUM)
    for step in ("undo", "redo"):
        refused = client.post(
            f"/api/v1/parts/{part.id}/{step}",
            json={"expected_tree_version": behind},
            headers=HEADERS,
        )
        assert refused.status_code == 422
        assert refused.json()["error"]["code"] == "stale_tree_version"
    assert part.get()["materials"] == ALUMINUM


def test_restoring_a_version_restores_its_materials_as_one_step(
    client: TestClient,
) -> None:
    part = _Part(client)

    def save(name: str) -> int:
        saved = client.post(
            f"/api/v1/parts/{part.id}/versions", json={"name": name}, headers=HEADERS
        )
        assert saved.status_code == 201, saved.text
        return int(saved.json()["seq"])

    bare = save("No material")
    part.patch(materials=STEEL)
    steel = save("Steel")
    part.patch(materials=ALUMINUM)
    part.send("POST", f"/versions/{steel}/restore", {})
    assert part.get()["materials"] == STEEL
    part.send("POST", f"/versions/{bare}/restore", {})
    assert part.get()["materials"] == NONE
    part.undo()
    assert part.get()["materials"] == STEEL
    part.undo()
    assert part.get()["materials"] == ALUMINUM
    part.redo()
    assert part.get()["materials"] == STEEL


def test_a_copy_and_an_imported_file_keep_their_material_through_undo(
    client: TestClient,
) -> None:
    """Both start a history of their own; its first step holds the material."""
    part = _Part(client)
    part.patch(materials=STEEL)
    copied = client.post(f"/api/v1/parts/{part.id}/duplicate", headers=HEADERS)
    assert copied.status_code == 201, copied.text
    imported = client.post(
        "/api/v1/parts/import-loft",
        json={"document_id": str(uuid.uuid4()), "tree": part.get("/loft-tree")},
        headers=HEADERS,
    )
    assert imported.status_code == 201, imported.text
    for made in (copied, imported):
        part.id = str(made.json()["id"])
        part.patch(materials=ALUMINUM)
        assert part.undo()["can_undo"] is False
        assert part.get()["materials"] == STEEL
        assert part.names() == ["Sketch1"]


def _database(path: Path) -> str:
    url = f"sqlite:///{path}"

    async def create() -> None:
        engine = create_async_engine(async_dsn(url))
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(create())
    return url


def _forget(path: Path, table: str, column: str, *keys: str) -> None:
    """Rewrite stored states as a release that did not know *keys* wrote them."""
    with sqlite3.connect(path) as database:
        rows = database.execute(f"SELECT rowid, {column} FROM {table}").fetchall()
        assert rows
        for rowid, raw in rows:
            state = json.loads(raw)
            for key in keys:
                del state[key]
            database.execute(
                f"UPDATE {table} SET {column} = ? WHERE rowid = ?",
                (json.dumps(state), rowid),
            )


def test_a_history_from_before_materials_never_wipes_one(tmp_path: Path) -> None:
    path = tmp_path / "documents.db"
    with TestClient(
        build_app(DocumentsSettings(postgres_url=_database(path)))
    ) as client:
        part = _Part(client)
        part.patch(materials=STEEL)
        part.add("Sketch2")
        part.add("Sketch3")
        part.undo()
        _forget(
            path, "part_snapshots", "state", "materials", "body_names", "length_unit"
        )
        # Old steps, in both directions, leave the material as it is.
        part.redo()
        assert (part.names()[-1], part.get()["materials"]) == ("Sketch3", STEEL)
        part.undo()
        part.undo()
        assert (part.names(), part.get()["materials"]) == (["Sketch1"], STEEL)
        part.redo()
        # The first material edit on top of an old step can be undone, and an
        # undo past it still says nothing about the material.
        part.patch(materials=ALUMINUM)
        part.undo()
        assert part.get()["materials"] == STEEL
        assert part.names() == ["Sketch1", "Sketch2"]
        part.undo()
        assert (part.names(), part.get()["materials"]) == (["Sketch1"], STEEL)
        part.redo()
        part.redo()
        assert part.get()["materials"] == ALUMINUM


def test_a_version_that_says_nothing_about_materials_keeps_them(
    tmp_path: Path,
) -> None:
    path = tmp_path / "documents.db"
    with TestClient(
        build_app(DocumentsSettings(postgres_url=_database(path)))
    ) as client:
        part = _Part(client)
        client.post(
            f"/api/v1/parts/{part.id}/versions", json={"name": "Old"}, headers=HEADERS
        )
        _forget(path, "part_versions", "tree", "materials")
        part.patch(materials=STEEL)
        part.send("POST", "/versions/1/restore", {})
        assert part.get()["materials"] == STEEL


def test_a_write_that_changes_nothing_is_no_step_and_keeps_redo(
    client: TestClient,
) -> None:
    part = _Part(client)
    other = str(uuid.uuid4())
    bodies = [
        {"base_feature_id": part.sketch, "material": "steel_1018"},
        {"base_feature_id": other, "material": "aluminium_6061"},
    ]
    look = {"base_feature_id": part.sketch, "finish": "plastic", "color": "#2e6db4"}
    face = {**look, "topo_name": f"{part.sketch}:end"}
    same: dict[str, Any] = {
        "materials": {"default_material": None, "bodies": bodies},
        "body_names": [{"base_feature_id": part.sketch, "name": "Rib"}],
        "appearances": [look],
        "face_appearances": [face],
        "length_unit": "in",
    }
    part.patch(**same)
    part.add("Sketch2")
    part.undo()
    before = part.get()
    for field, value in same.items():
        part.patch(**{field: value})
    part.patch(name=before["name"])
    part.patch(materials={"default_material": None, "bodies": bodies[::-1]})
    assert part.get() == before
    assert part.redo()["can_redo"] is False
    assert part.names() == ["Sketch1", "Sketch2"]
    part.undo()
    part.undo()
    assert part.get()["materials"] == NONE
    # Clearing what was never set is no step either.
    part.patch(materials=NONE, body_names=[], appearances=[], face_appearances=[])
    assert part.redo()["can_redo"] is True
    assert part.get()["materials"]["bodies"] == bodies


def test_a_stale_evaluate_stays_stale_through_edits_that_only_change_the_look(
    client: TestClient,
) -> None:
    part = _Part(client)
    part.record_evaluate()
    part.add("Sketch2")
    assert part.get()["eval_state"] == "stale"
    part.patch(length_unit="in")
    assert part.get()["eval_state"] == "stale"
    part.patch(name=f"Renamed {uuid.uuid4()}")
    assert part.get()["eval_state"] == "stale"
    part.undo()
    assert part.get()["eval_state"] == "stale"
    part.record_evaluate()
    part.redo()
    assert part.get()["eval_state"] == "ok"
