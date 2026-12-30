"""Carrying ids over to a copy (DUPLICATE-NESTED-UUIDS, documents.id_remap)."""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents import db
from documents.id_remap import (
    naming_ids_of_copy,
    portable_overrides,
    remap_ids,
    welcome_members,
)
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.plugins import member_id

HEADERS = {PRINCIPAL_HEADER: str(uuid.uuid4())}
DIGEST = "0123456789abcdef0123456789abcdef"
OLD, NEW, OTHER = (str(uuid.UUID(int=n)) for n in (1, 9, 5))


def test_every_name_a_pick_holds_follows_the_copy() -> None:
    def params(own: str) -> dict[str, Any]:
        pair = sorted([f"{own}:end", f"{OTHER}:start"])
        return {
            "feature_id": own,
            "signature": {
                "topo_name": f'["{pair[0]}","{pair[1]}"]',
                "end_a_topo_name": f"{OTHER}:offset:{own}:start/{DIGEST}",
                "adjacent_faces": [
                    {"topo_name": f"{OTHER}:i2:{own}:end"},
                    {"topo_name": f"{own}:#{DIGEST}"},
                    {"topo_name": None},
                ],
            },
        }

    assert remap_ids(params(OLD), {OLD: NEW}) == params(NEW)
    assert remap_ids(params(OTHER), {OLD: NEW}) == params(OTHER)


def test_what_a_person_typed_is_never_rewritten() -> None:
    typed = {
        "text": OLD,
        "name": f"left/{OLD}",
        "prefix": OLD,
        "expression": OLD,
        "expressions": {"/distance_mm": OLD},
        "inputs": {"note": OLD, "wall": {"kind": "feature", "feature_id": OLD}},
    }
    assert remap_ids(typed, {OLD: NEW}) == {
        **typed,
        "inputs": {"note": OLD, "wall": {"kind": "feature", "feature_id": NEW}},
    }
    # A generated member is named after the door it belongs to.
    member = {"role": "stud", "index": 0, "id": OLD, "name": f"opening/{OLD}/0"}
    assert remap_ids(member, {OLD: NEW}) == {
        **member,
        "id": NEW,
        "name": f"opening/{NEW}/0",
    }


def test_onto_a_part_that_is_not_a_copy_a_digest_is_dropped() -> None:
    names = {"topo_name": f"{OLD}:end/{DIGEST}", "end_a_topo_name": f"{OLD}:end"}
    assert remap_ids(names, {OLD: NEW}, keep_digests=False) == {
        "topo_name": None,
        "end_a_topo_name": f"{NEW}:end",
    }
    other = {"topo_name": f"{OTHER}:#{DIGEST}"}
    assert remap_ids(other, {OLD: NEW}, keep_digests=False) == other


def test_a_copy_of_a_copy_names_the_first_original() -> None:
    first = naming_ids_of_copy(None, {"a": "b"}, ["a"])
    assert first == {"b": "a"}
    # "x" was added to the copy, so it is the first of its own.
    second = naming_ids_of_copy(first, {"b": "c", "x": "y"}, ["b", "x"])
    assert second == {"c": "a", "y": "x"}
    # An import that keeps the ids keeps what the file says.
    assert naming_ids_of_copy(second, {}, ["c", "y", "z"]) == second


def test_what_a_member_left_behind_waits_under_its_first_id() -> None:
    """COPY-DORMANT-MEMBERS, without the service."""
    wall, copied = uuid.UUID(int=21), uuid.UUID(int=22)
    was, now = (str(member_id(w, "stud", 3)) for w in (wall, copied))

    def look(body: str, color: str) -> dict[str, Any]:
        return {"base_feature_id": body, "finish": "custom", "color": color}

    part = db.Part(
        naming_ids={str(copied): str(wall)},
        materials={
            "default_material": "steel_1018",
            "bodies": [{"base_feature_id": was, "material": "abs"}],
        },
        body_names=[{"base_feature_id": was, "name": "Corner"}],
        appearances=[look(was, "#112233")],
        face_appearances=[{**look(was, "#445566"), "topo_name": f"{was}:end"}],
    )
    stud = {"id": now, "role": "stud", "index": 3}
    rows = [(copied, "custom", {"expansion": [stud]})]
    welcome_members(part, rows)
    assert part.naming_ids == {str(copied): str(wall), now: was}
    assert part.materials is not None
    assert part.materials["bodies"] == [{"base_feature_id": now, "material": "abs"}]
    assert part.body_names == [{"base_feature_id": now, "name": "Corner"}]
    assert part.appearances == [look(now, "#112233")]
    assert part.face_appearances == [
        {**look(now, "#445566"), "topo_name": f"{now}:end"}
    ]
    # Away again: the next copy takes the entries under the first id ...
    away = portable_overrides(part, {str(copied)})
    assert away.appearances == [look(was, "#112233")]
    # ... and while the member is there, under its own.
    held = portable_overrides(part, {str(copied), now})
    assert held.appearances == part.appearances


def test_an_entry_of_its_own_is_never_overwritten_by_one_that_waited() -> None:
    wall, copied = uuid.UUID(int=21), uuid.UUID(int=22)
    was, now = (str(member_id(w, "stud", 3)) for w in (wall, copied))
    names = [
        {"base_feature_id": now, "name": "Newer"},
        {"base_feature_id": was, "name": "Older"},
    ]
    part = db.Part(naming_ids={str(copied): str(wall)}, body_names=names)
    stud = {"id": now, "role": "stud", "index": 3}
    welcome_members(part, [(copied, "custom", {"expansion": [stud]})])
    assert part.body_names == names


def test_a_part_that_is_not_a_copy_is_left_alone() -> None:
    names = [{"base_feature_id": OLD, "name": "A"}]
    part = db.Part(naming_ids=None, body_names=names)
    welcome_members(part, [(uuid.UUID(NEW), "custom", {"expansion": [{"id": OLD}]})])
    assert (part.naming_ids, part.body_names) == (None, names)


# --- through the service ------------------------------------------------------------


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as c:
        yield c


def _send(client: TestClient, method: str, path: str, body: Any = None) -> Any:
    response = client.request(
        method, f"/api/v1/parts{path}", json=body, headers=HEADERS
    )
    assert response.is_success, response.text
    return response.json()


def _tray(client: TestClient) -> str:
    """A box, a shell of it, and a plane on the shell's inside floor, whose stored
    name holds the shell's id, then the box's."""
    part: str = _send(client, "POST", "", {"name": "Tray"})["id"]
    ids: list[str] = []

    def add(kind: str, params: dict[str, Any]) -> None:
        made = _send(
            client,
            "POST",
            f"/{part}/features",
            {
                "name": kind,
                "feature": {"type": kind, "version": 1, "params": params},
                "expected_tree_version": len(ids),
            },
        )
        ids.append(made["feature"]["id"])

    def face(z: float, name: str) -> dict[str, Any]:
        signature = {
            "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
            "centroid": {"x": 30.0, "y": 20.0, "z": z},
            "area_mm2": 2400.0,
            "topo_name": name,
        }
        return {
            "kind": "subshape",
            "feature_id": ids[-1],
            "subshape_type": "face",
            "selector": {"selector_version": 1, "signature": signature},
        }

    corners = [(0.0, 0.0), (60.0, 0.0), (60.0, 40.0), (0.0, 40.0)]
    lines = [
        {
            "id": f"e{n}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for n, (a, b) in enumerate(
            zip(corners, [*corners[1:], corners[0]], strict=True), 1
        )
    ]
    plane = {"kind": "datum_plane", "plane": "XY"}
    add("sketch", {"plane": plane, "entities": lines, "constraints": []})
    profile = {"kind": "feature", "feature_id": ids[0]}
    add("extrude", {"profile": profile, "distance_mm": 30.0, "operation": "add"})
    top = {"kind": "faces", "refs": [face(30.0, f"{ids[1]}:end")]}
    add("shell", {"thickness_mm": 2.0, "faces": top})
    floor = face(2.0, f"{ids[2]}:offset:{ids[1]}:start/{DIGEST}")
    add("datum", {"kind": "on_face", "offset_mm": 0.0, "face": floor})
    return part


def _entries(client: TestClient, part: str) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = _send(client, "GET", f"/{part}/evaluation-request")[
        "features"
    ]
    return entries


def _check(client: TestClient, part: str, first: list[str]) -> None:
    """*part* is whole on its own, and says which ids its names' digests hold."""
    entries = _entries(client, part)
    _sketch, extrude, shell, plane = (entry["id"] for entry in entries)
    assert not {extrude, shell, plane} & set(first)
    signature = entries[3]["feature"]["params"]["face"]["selector"]["signature"]
    assert signature["topo_name"] == f"{shell}:offset:{extrude}:start/{DIGEST}"
    assert [entry["naming_id"] for entry in entries] == first
    # The browser composes its own requests from the tree: the same there.
    tree = _send(client, "GET", f"/{part}/features")["features"]
    assert [row["naming_ids"] for row in tree] == [
        {entry["id"]: entry["naming_id"]} for entry in entries
    ]


def test_every_way_to_copy_a_part_carries_its_names(client: TestClient) -> None:
    source = _tray(client)
    entries = _entries(client, source)
    assert not any("naming_id" in entry for entry in entries)
    first = [entry["id"] for entry in entries]

    def loft(part: str) -> str:
        tree = _send(client, "GET", f"/{part}/loft-tree")
        body = {"document_id": part, "tree": tree}
        made: str = _send(client, "POST", "/import-loft", body)["id"]
        return made

    def duplicate(part: str) -> str:
        made: str = _send(client, "POST", f"/{part}/duplicate")["id"]
        return made

    for copy in (duplicate, loft):
        once = copy(source)
        _check(client, once, first)
        _check(client, duplicate(once), first)
        _check(client, loft(once), first)
    assert _entries(client, source) == entries


def test_a_file_that_gives_two_features_one_name_is_refused(client: TestClient) -> None:
    part = _tray(client)
    tree = _send(client, "GET", f"/{part}/loft-tree")
    ids = [feature["id"] for feature in tree["features"]]
    tree["naming_ids"] = {ids[1]: ids[2]}
    response = client.post(
        "/api/v1/parts/import-loft",
        json={"document_id": part, "tree": tree},
        headers=HEADERS,
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "loft_naming_ids_invalid"
    # One that names features the tree does not hold says nothing.
    tree["naming_ids"] = {str(uuid.uuid4()): ids[2]}
    body = {"document_id": str(uuid.uuid4()), "tree": tree}
    assert _send(client, "POST", "/import-loft", body)["id"]
