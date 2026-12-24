"""Face appearances (APPEARANCE-PER-FACE), and colours in the part's history
(APPEARANCE-UNDO, APPEARANCE-RESTORE-UNDO)."""

import asyncio
import hashlib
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

HEADERS = {PRINCIPAL_HEADER: "6f3f6b64-0000-4000-8000-0000000037d7"}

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


class _Part:
    """A part with a sketch and an extrude, driven over the API."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        made = client.post(
            "/api/v1/parts", json={"name": f"Housing {uuid.uuid4()}"}, headers=HEADERS
        )
        assert made.status_code == 201, made.text
        self.id = str(made.json()["id"])
        self.sketch = self.add("Sketch1", SKETCH)
        self.extrude = self.add(
            "Extrude1",
            {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": self.sketch},
                    "distance_mm": 10.0,
                    "operation": "add",
                    "direction": "normal",
                },
            },
        )

    def row(self) -> dict[str, Any]:
        got = self.client.get(f"/api/v1/parts/{self.id}", headers=HEADERS)
        assert got.status_code == 200, got.text
        return got.json()

    def send(self, method: str, path: str, body: dict[str, Any]) -> dict[str, Any]:
        body = {"expected_tree_version": self.row()["tree_version"], **body}
        got = self.client.request(
            method, f"/api/v1/parts/{self.id}{path}", json=body, headers=HEADERS
        )
        assert got.status_code in (200, 201), got.text
        return got.json()

    def add(self, name: str, feature: Any) -> str:
        made = self.send("POST", "/features", {"name": name, "feature": feature})
        return str(made["feature"]["id"])

    def face(self, color: str = "#c2552e", label: str = "end") -> dict[str, Any]:
        return {
            "base_feature_id": self.extrude,
            "topo_name": f"{self.extrude}:{label}",
            "finish": "custom",
            "color": color,
        }

    def body(self, color: str = "#2e6db4") -> dict[str, Any]:
        return {"base_feature_id": self.extrude, "finish": "plastic", "color": color}

    def colours(self) -> tuple[list[str], list[str]]:
        row = self.row()
        return (
            [look["color"] for look in row["appearances"]],
            [look["color"] for look in row["face_appearances"]],
        )


def test_a_face_colour_is_stored_beside_the_body_colours(client: TestClient) -> None:
    part = _Part(client)
    assert part.row()["face_appearances"] == []
    part.send("PATCH", "", {"appearances": [part.body()]})
    stored = part.send("PATCH", "", {"face_appearances": [part.face("#C2552E")]})
    assert stored["face_appearances"] == [part.face()]
    assert part.colours() == (["#2e6db4"], ["#c2552e"])
    # Changing the body's colour leaves the face's; an empty list clears it.
    part.send("PATCH", "", {"appearances": []})
    assert part.colours() == ([], ["#c2552e"])
    part.send("PATCH", "", {"face_appearances": []})
    assert part.colours() == ([], [])


def test_two_colours_for_one_face_are_refused(client: TestClient) -> None:
    part = _Part(client)
    refused = client.patch(
        f"/api/v1/parts/{part.id}",
        json={
            "expected_tree_version": part.row()["tree_version"],
            "face_appearances": [part.face(), part.face("#ffffff")],
        },
        headers=HEADERS,
    )
    assert refused.status_code == 422
    assert part.colours() == ([], [])


def test_undo_and_redo_cover_colours_and_keep_the_evaluate(client: TestClient) -> None:
    part = _Part(client)
    recorded = client.put(
        f"/api/v1/parts/{part.id}/last-evaluation",
        json={"tree_version": part.row()["tree_version"], "status": "ok"},
        headers=HEADERS,
    )
    assert recorded.status_code in (200, 204), recorded.text
    part.send("PATCH", "", {"appearances": [part.body()]})
    part.send("PATCH", "", {"face_appearances": [part.face()]})
    part.send("POST", "/undo", {})
    assert part.colours() == (["#2e6db4"], [])
    # Only a colour changed, so what the part evaluated to still holds.
    assert part.row()["eval_state"] == "ok"
    part.send("POST", "/undo", {})
    assert part.colours() == ([], [])
    part.send("POST", "/redo", {})
    part.send("POST", "/redo", {})
    assert part.colours() == (["#2e6db4"], ["#c2552e"])
    assert part.row()["eval_state"] == "ok"
    # Two more undos from the top reach past the colours to the extrude.
    for _ in range(3):
        part.send("POST", "/undo", {})
    assert part.colours() == ([], [])
    assert part.row()["eval_state"] != "ok"


def test_a_rename_is_not_an_undo_step(client: TestClient) -> None:
    part = _Part(client)
    part.send("PATCH", "", {"appearances": [part.body()]})
    part.send("PATCH", "", {"name": f"Renamed {uuid.uuid4()}"})
    part.send("POST", "/undo", {})
    assert part.colours() == ([], [])
    assert part.row()["name"].startswith("Renamed")


def test_undoing_a_restore_brings_the_colours_back(client: TestClient) -> None:
    part = _Part(client)
    part.send("PATCH", "", {"face_appearances": [part.face("#111111")]})
    saved = client.post(
        f"/api/v1/parts/{part.id}/versions", json={"name": "Black"}, headers=HEADERS
    )
    assert saved.status_code == 201, saved.text
    part.send(
        "PATCH",
        "",
        {"appearances": [part.body()], "face_appearances": [part.face("#222222")]},
    )
    part.send("POST", f"/versions/{saved.json()['seq']}/restore", {})
    assert part.colours() == ([], ["#111111"])
    part.send("POST", "/undo", {})
    assert part.colours() == (["#2e6db4"], ["#222222"])


def _database(path: Path) -> str:
    url = f"sqlite:///{path}"

    async def create() -> None:
        engine = create_async_engine(async_dsn(url))
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        await engine.dispose()

    asyncio.run(create())
    return url


def _forget_colours(path: Path) -> None:
    """The history as a release from before colours were part of it wrote it."""
    with sqlite3.connect(path) as database:
        rows = database.execute("SELECT rowid, state FROM part_snapshots")
        for rowid, raw in rows.fetchall():
            state = json.loads(raw)
            del state["appearances"], state["face_appearances"]
            database.execute(
                "UPDATE part_snapshots SET state = ? WHERE rowid = ?",
                (json.dumps(state), rowid),
            )


def test_a_history_from_before_colours_keeps_and_undoes_them(tmp_path: Path) -> None:
    """Snapshots written before colours were part of the history say nothing
    about them: an undo past one leaves the colours alone, and the first colour
    edit on such a part can still be undone."""
    path = tmp_path / "documents.db"
    settings = DocumentsSettings(postgres_url=_database(path))
    with TestClient(build_app(settings)) as client:
        part = _Part(client)
        part.send("PATCH", "", {"appearances": [part.body()]})
        _forget_colours(path)
        part.send("PATCH", "", {"face_appearances": [part.face()]})
        part.send("POST", "/undo", {})
        assert part.colours() == (["#2e6db4"], [])
        part.send("POST", "/undo", {})
        assert part.colours() == (["#2e6db4"], [])


def test_undoing_a_restore_on_a_part_from_before_colours(tmp_path: Path) -> None:
    path = tmp_path / "documents.db"
    settings = DocumentsSettings(postgres_url=_database(path))
    with TestClient(build_app(settings)) as client:
        part = _Part(client)
        saved = client.post(
            f"/api/v1/parts/{part.id}/versions", json={"name": "Grey"}, headers=HEADERS
        )
        part.send("PATCH", "", {"appearances": [part.body()]})
        _forget_colours(path)
        part.send("POST", f"/versions/{saved.json()['seq']}/restore", {})
        assert part.colours() == ([], [])
        part.send("POST", "/undo", {})
        assert part.colours() == (["#2e6db4"], [])


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:32]


def test_copies_and_loft_files_keep_face_colours(client: TestClient) -> None:
    """The copy's names carry the copy's feature ids, also inside the digests a
    name holds. A digest nothing is stored for cannot be renamed: the entry keeps
    its old name, which no face of the copy has."""
    part = _Part(client)

    def pair(sketch: str, extrude: str) -> str:
        return json.dumps(
            sorted([f"{sketch}:end", f"{extrude}:side:e1"]), separators=(",", ":")
        )

    def around(sketch: str, extrude: str) -> str:
        return json.dumps(sorted([f"{extrude}:side:e2", f"{sketch}:end"]))

    listed, label = around(part.sketch, part.extrude), pair(part.sketch, part.extrude)
    lost = part.face("#555555", label=f"end/{'0' * 32}")
    part.send(
        "PATCH",
        "",
        {
            "face_appearances": [
                part.face("#111111"),
                part.face("#222222", label=f"fillet:{label}"),
                {
                    **part.face("#333333", label=f"end/{_digest(listed)}"),
                    "digests": {_digest(listed): listed},
                },
                {
                    **part.face("#444444", label=f"#{_digest(label)}"),
                    "digests": {_digest(label): label},
                },
                lost,
            ]
        },
    )

    def check(part_id: str) -> None:
        tree = client.get(f"/api/v1/parts/{part_id}/features", headers=HEADERS).json()
        sketch, extrude = (feature["id"] for feature in tree["features"])
        assert extrude != part.extrude
        row = client.get(f"/api/v1/parts/{part_id}", headers=HEADERS).json()
        looks = {look["color"]: look for look in row["face_appearances"]}
        names = {color: look["topo_name"] for color, look in looks.items()}
        both, listed = pair(sketch, extrude), around(sketch, extrude)
        assert names == {
            "#111111": f"{extrude}:end",
            "#222222": f"{extrude}:fillet:{both}",
            "#333333": f"{extrude}:end/{_digest(listed)}",
            "#444444": f"{extrude}:#{_digest(both)}",
            "#555555": lost["topo_name"],
        }
        # Each on the copy's own body.
        assert {look["base_feature_id"] for look in looks.values()} == {
            extrude,
            lost["base_feature_id"],
        }
        # So that a copy of the copy can be renamed again.
        assert looks["#333333"]["digests"] == {_digest(listed): listed}

    copied = client.post(f"/api/v1/parts/{part.id}/duplicate", headers=HEADERS)
    assert copied.status_code == 201, copied.text
    check(copied.json()["id"])
    loft = client.get(f"/api/v1/parts/{part.id}/loft-tree", headers=HEADERS).json()
    assert len(loft["face_appearances"]) == 5
    imported = client.post(
        "/api/v1/parts/import-loft",
        json={"document_id": str(uuid.uuid4()), "tree": loft},
        headers=HEADERS,
    )
    assert imported.status_code == 201, imported.text
    check(imported.json()["id"])


def test_an_uncoloured_loft_tree_has_no_face_key(client: TestClient) -> None:
    part = _Part(client)
    loft = client.get(f"/api/v1/parts/{part.id}/loft-tree", headers=HEADERS).json()
    assert "face_appearances" not in loft
