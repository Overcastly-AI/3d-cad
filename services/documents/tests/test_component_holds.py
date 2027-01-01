"""A component started on a face of another one, and held there (ONE-FILE slice 3):
what documents stores, and what it refuses."""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

Json = dict[str, Any]
STAYS = {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as made:
        made.headers[PRINCIPAL_HEADER] = "6f3f6b64-0000-4000-8000-0000000000e1"
        yield made


def _ok(response: Any, status: int = 200) -> Json:
    assert response.status_code == status, response.text
    body: Json = response.json()
    return body


def _at(x: float, y: float, z: float, turn: Json = STAYS) -> Json:
    return {"position": {"x": x, "y": y, "z": z}, "orientation": turn}


def _face(instance: str, x: float = 40.0) -> Json:
    """The bracket's upright: a face that looks along +X, its center at z 30."""
    return {
        "instance_id": instance,
        "signature": {
            "surface": "plane",
            "normal": {"x": 1.0, "y": 0.0, "z": 0.0},
            "centroid": {"x": x, "y": 5.0, "z": 30.0},
            "area_mm2": 2400.0,
        },
    }


class Design:
    """A design with a bracket, and a plate started on its upright."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        made = client.post("/api/v1/assemblies", json={"name": "Bracket"})
        self.id = str(_ok(made, 201)["id"])
        self.bracket = self.new("Bracket")
        self.plate = self.new("Plate", on=self.start())

    def start(self, host: str | None = None, at: Json | None = None) -> Json:
        named = self.bracket["instance"]["id"] if host is None else host
        return {"face": _face(named), "host_placement": at or _at(100.0, 0.0, 0.0)}

    def graph(self) -> Json:
        return _ok(self.client.get(f"/api/v1/assemblies/{self.id}"))

    def version(self) -> int:
        return int(self.graph()["doc_version"])

    def row(self, made: Json) -> Json:
        rows = self.graph()["instances"]
        return next(row for row in rows if row["id"] == made["instance"]["id"])

    def ask(self, name: str, **more: Any) -> Any:
        body = {"expected_version": self.version(), "name": name, **more}
        return self.client.post(f"/api/v1/assemblies/{self.id}/components", json=body)

    def new(self, name: str, **more: Any) -> Json:
        return _ok(self.ask(name, **more), 201)

    def patch(self, made: Json, **change: Any) -> Any:
        return self.client.patch(
            f"/api/v1/assemblies/{self.id}/instances/{made['instance']['id']}",
            json={"expected_version": self.version(), **change},
        )

    def remove(self, made: Json) -> None:
        path = f"/api/v1/assemblies/{self.id}/instances/{made['instance']['id']}"
        _ok(self.client.delete(path, params={"expected_version": self.version()}))

    def step(self, way: str) -> Json:
        body = {"expected_version": self.version()}
        return _ok(self.client.post(f"/api/v1/assemblies/{self.id}/{way}", json=body))

    def found(self, made: Json, z: float, **hold: Any) -> Json:
        """Geometry found the face again, and the plate now stands *z* out."""
        row = self.row(made)
        item = {
            "instance_id": row["id"],
            "hold": {**row["hold"], "place": _at(z, 5.0, 30.0), **hold},
            "placement": _at(100.0 + z, 5.0, 30.0),
        }
        path = f"/api/v1/assemblies/{self.id}/holds/places"
        return _ok(self.client.post(path, json={"items": [item]}))


@pytest.fixture
def design(client: TestClient) -> Design:
    return Design(client)


def test_a_component_starts_on_the_face(design: Design) -> None:
    row = design.row(design.plate)
    hold = row["hold"]
    assert hold["face"]["instance_id"] == design.bracket["instance"]["id"]
    assert hold["host_part_id"] == design.bracket["part"]["id"]
    assert hold["gap_mm"] == 0.0
    # Its origin on the face's center, in the bracket's frame and in the assembly.
    assert hold["place"]["position"] == {"x": 40.0, "y": 5.0, "z": 30.0}
    assert row["placement"]["position"] == {"x": 140.0, "y": 5.0, "z": 30.0}
    assert row["grounded"] is False
    # A free component says nothing of a hold.
    assert "hold" not in design.row(design.bracket)


def test_the_evaluation_request_carries_the_hold(design: Design) -> None:
    path = f"/api/v1/assemblies/{design.id}/evaluation-request"
    sent = _ok(design.client.get(path))["instances"]
    assert sent[1]["hold"] == design.row(design.plate)["hold"]
    assert "hold" not in sent[0]


def test_a_face_on_no_part_is_refused_and_nothing_is_made(design: Design) -> None:
    before = design.graph()
    answer = design.ask("Lid", on=design.start(str(uuid.uuid4())))
    assert answer.status_code == 422
    assert answer.json()["error"]["code"] == "hold_host_unknown"
    assert design.graph() == before


def test_a_new_place_is_stored_without_a_new_version_or_undo_step(
    design: Design,
) -> None:
    before = design.graph()
    assert design.found(design.plate, 44.0) == {"written": 1, "skipped": 0}
    after = design.graph()
    row = design.row(design.plate)
    assert row["hold"]["place"]["position"]["x"] == 44.0
    assert row["placement"]["position"]["x"] == 144.0
    for graph in (before, after):
        for one in graph["instances"]:
            one.pop("hold", None)
            one.pop("placement")
    # The version, the undo steps and when each was changed are as they were.
    assert after == before
    assert design.found(design.plate, 44.0) == {"written": 0, "skipped": 1}


def test_a_place_found_survives_undo_and_redo(design: Design) -> None:
    _ok(design.patch(design.bracket, name="Upright"))
    design.found(design.plate, 44.0)
    design.step("undo")
    design.step("redo")
    assert design.row(design.plate)["hold"]["place"]["position"]["x"] == 44.0


def test_a_place_of_another_hold_is_not_stored(design: Design) -> None:
    was = design.row(design.plate)
    other = {"face": _face(design.bracket["instance"]["id"], x=99.0)}
    assert design.found(design.plate, 44.0, **other) == {"written": 0, "skipped": 1}
    assert design.row(design.plate) == was


def test_component_and_hold_are_one_undo_step(design: Design) -> None:
    held = design.row(design.plate)["hold"]
    assert len(design.step("undo")["instances"]) == 1
    assert design.step("redo")["instances"][1]["hold"] == held


@pytest.mark.parametrize("change", [{"placement": _at(0, 0, 0)}, {"grounded": True}])
def test_a_held_component_is_not_moved_or_grounded(
    design: Design, change: Json
) -> None:
    before = design.graph()
    answer = design.patch(design.plate, **change)
    assert answer.status_code == 422
    assert answer.json()["error"]["code"] == "component_is_held"
    batch = {
        "expected_version": design.version(),
        "instance_ids": [row["id"] for row in before["instances"]],
        "action": "ground",
    }
    path = f"/api/v1/assemblies/{design.id}/instances/batch"
    assert design.client.post(path, json=batch).status_code == 422
    assert design.graph() == before


def test_released_it_stays_and_is_free(design: Design) -> None:
    stood = design.row(design.plate)["placement"]
    _ok(design.patch(design.plate, release=True))
    row = design.row(design.plate)
    assert "hold" not in row
    assert row["placement"] == stood
    _ok(design.patch(design.plate, placement=_at(1.0, 2.0, 3.0)))
    design.step("undo")
    assert "hold" in design.step("undo")["instances"][1]


def test_removing_the_host_lets_go_where_it_stands(design: Design) -> None:
    design.found(design.plate, 44.0)
    design.remove(design.bracket)
    (row,) = design.graph()["instances"]
    assert "hold" not in row
    assert row["placement"]["position"]["x"] == 144.0
    assert "hold" in design.step("undo")["instances"][1]


def test_removing_another_component_changes_no_hold(design: Design) -> None:
    lid = design.new("Lid", on=design.start(design.plate["instance"]["id"]))
    held = design.row(design.plate)["hold"]
    design.remove(lid)
    assert design.row(design.plate)["hold"] == held


def test_a_copy_of_a_held_component_is_free(design: Design) -> None:
    row = design.row(design.plate)
    path = f"/api/v1/assemblies/{design.id}/instances/{row['id']}/copy"
    body = {"expected_version": design.version()}
    assert "hold" not in _ok(design.client.post(path, json=body), 201)["instance"]


def test_a_copy_of_the_design_holds_its_own_plate_on_its_own_bracket(
    design: Design,
) -> None:
    path = f"/api/v1/assemblies/{design.id}/duplicate"
    other = _ok(design.client.post(path), 201)["id"]
    bracket, plate = _ok(design.client.get(f"/api/v1/assemblies/{other}"))["instances"]
    assert plate["hold"]["face"]["instance_id"] == bracket["id"]
    assert plate["hold"]["host_part_id"] == bracket["ref_document_id"]
    assert bracket["id"] != design.bracket["instance"]["id"]
    assert bracket["ref_document_id"] != design.bracket["part"]["id"]


def _follow(design: Design, editor: Json, other: Json) -> Any:
    """*editor*'s first sketch follows an edge of *other*."""
    rim = {"x": 3.0, "y": 0.0, "z": 0.0}
    edge = {
        "curve": "circle",
        "end_a": rim,
        "end_b": rim,
        "midpoint": {**rim, "x": -3.0},
        "length_mm": 18.85,
    }
    link = {
        "assembly_id": design.id,
        "host_occurrence_id": editor["instance"]["id"],
        "occurrence_id": other["instance"]["id"],
        "part_id": other["part"]["id"],
        "edge": edge,
    }
    hole = {
        "id": "c",
        "kind": "circle",
        "center": {"x": 0.0, "y": 0.0},
        "radius": 3.0,
        "projection": {"in_context": link},
    }
    params = {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [hole],
        "constraints": [],
    }
    path = f"/api/v1/parts/{editor['part']['id']}/features"
    version = _ok(design.client.get(path))["tree_version"]
    feature = {"type": "sketch", "version": 1, "params": params}
    body = {"expected_tree_version": version, "name": "Hole", "feature": feature}
    return design.client.post(path, json=body)


def test_the_held_part_may_follow_its_host(design: Design) -> None:
    _ok(_follow(design, design.plate, design.bracket), 201)


def test_the_host_may_not_follow_what_is_held_on_it(design: Design) -> None:
    answer = _follow(design, design.bracket, design.plate)
    assert answer.status_code == 422
    assert answer.json()["error"]["code"] == "in_context_cycle"
    assert "Bracket -> Plate -> Bracket" in answer.json()["error"]["message"]


def test_nor_through_a_component_held_on_that_one(design: Design) -> None:
    lid = design.new("Lid", on=design.start(design.plate["instance"]["id"]))
    answer = _follow(design, design.bracket, lid)
    assert answer.json()["error"]["code"] == "in_context_cycle"
    _ok(design.patch(design.plate, release=True))
    _ok(_follow(design, design.bracket, lid), 201)
