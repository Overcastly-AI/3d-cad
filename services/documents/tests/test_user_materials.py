"""``/api/v1/materials/mine``, and the copy a part keeps.

Pinned here: a part changes only when it is told to; its copy goes wherever the
part goes (undo, versions, duplicates, a design's copy, ``.loft``) and works for
someone who has no such material; one account never reaches another's.
"""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.features import EvaluateTreeRequest
from loft_wire.materials import density_kg_m3
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000044d1"
OTHER = "6f3f6b64-0000-4000-8000-0000000044d2"
MINE = "/api/v1/materials/mine"
BAR = {
    "name": "7075 bar",
    "density_text": "0.1010",
    "density_unit": "lb/in3",
    "look": "aluminum_machined",
    "source_text": "Mill certificate 4411",
}

EMPTY_SKETCH: dict[str, Any] = {
    "plane": {"kind": "datum_plane", "plane": "XY"},
    "entities": [],
    "constraints": [],
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as made:
        made.headers[PRINCIPAL_HEADER] = OWNER
        yield made


def _ok(response: Any, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json() if response.content else None


def _code(response: Any, status: int) -> str:
    return str(_ok(response, status)["error"]["code"])


def _make(client: TestClient, **changes: Any) -> dict[str, Any]:
    made: dict[str, Any] = _ok(client.post(MINE, json={**BAR, **changes}), 201)
    return made


def _copy_of(material: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in material.items() if k not in ("version", "updated_at")}


def _all_of(material: dict[str, Any]) -> dict[str, Any]:
    return {
        "default_material": f"custom:{material['id']}",
        "bodies": [],
        "custom": [_copy_of(material)],
    }


def _mine(client: TestClient) -> list[dict[str, Any]]:
    """What is listed, without the time (SQLite drops its zone)."""
    return [_copy_of(m) for m in _ok(client.get(MINE))["materials"]]


def _part(client: TestClient, material: dict[str, Any] | None = None) -> str:
    part = str(_ok(client.post("/api/v1/parts", json={"name": "Bracket"}), 201)["id"])
    if material is not None:
        _give(client, part, _all_of(material))
    return part


def _held(client: TestClient, part: str) -> dict[str, Any]:
    found: dict[str, Any] = _ok(client.get(f"/api/v1/parts/{part}"))
    return found


def _give(client: TestClient, part: str, materials: Any) -> dict[str, Any]:
    body = {
        "expected_tree_version": _held(client, part)["tree_version"],
        "materials": materials,
    }
    given: dict[str, Any] = _ok(client.patch(f"/api/v1/parts/{part}", json=body))
    return given


def _edited(client: TestClient, material: dict[str, Any]) -> dict[str, Any]:
    body = {**BAR, "density_text": "0.2", "expected_version": material["version"]}
    edited: dict[str, Any] = _ok(client.put(f"{MINE}/{material['id']}", json=body))
    return edited


def test_a_material_reads_back_as_typed(client: TestClient) -> None:
    made = _make(client)
    assert {name: made[name] for name in BAR} == BAR
    assert made["density_kg_m3"] == pytest.approx(2795.6703757, rel=1e-9)
    assert _mine(client) == [_copy_of(made)]


def test_names_are_one_each_and_edits_are_not_lost(client: TestClient) -> None:
    made = _make(client)
    assert _code(client.post(MINE, json={**BAR, "name": "7075 BAR"}), 409) == (
        "user_material_name_taken"
    )
    other = _make(client, name="Alloy 20")
    names = [m["name"] for m in _ok(client.get(MINE))["materials"]]
    assert names == ["7075 bar", "Alloy 20"]
    assert _edited(client, made)["version"] == 2
    stale = {**BAR, "expected_version": 1}
    assert _code(client.put(f"{MINE}/{made['id']}", json=stale), 409) == (
        "user_material_stale"
    )
    taken = {**BAR, "expected_version": 1}
    assert _code(client.put(f"{MINE}/{other['id']}", json=taken), 409) == (
        "user_material_name_taken"
    )


def test_another_account_reaches_none_of_it(client: TestClient) -> None:
    made = _make(client)
    them = {PRINCIPAL_HEADER: OTHER}
    path = f"{MINE}/{made['id']}"
    assert _ok(client.get(MINE, headers=them)) == {"materials": []}
    edit = {**BAR, "expected_version": 1}
    assert _code(client.put(path, json=edit, headers=them), 404) == (
        "user_material_not_found"
    )
    assert _code(client.delete(path, headers=them), 404) == "user_material_not_found"
    # They may keep one like it, under the id their document names it by.
    kept = _ok(client.post(MINE, json={**BAR, "id": made["id"]}, headers=them), 201)
    assert kept["id"] == made["id"]
    _ok(client.delete(path, headers=them), 204)
    assert _mine(client) == [_copy_of(made)]


def test_there_is_a_most(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("documents.user_materials.MAX_USER_MATERIALS", 1)
    _make(client)
    refused = client.post(MINE, json={**BAR, "name": "Two"})
    assert _code(refused, 409) == "user_material_limit"


def test_a_part_changes_only_when_told_to_and_in_one_step(client: TestClient) -> None:
    first = _make(client)
    part = _part(client, first)
    before = _held(client, part)

    second = _edited(client, first)
    assert _held(client, part) == before

    updated = _give(client, part, _all_of(second))
    assert updated["materials"] == _all_of(second)
    assert updated["tree_version"] == before["tree_version"] + 1

    _ok(client.delete(f"{MINE}/{first['id']}"), 204)
    assert _held(client, part)["materials"] == _all_of(second)
    body = {"expected_tree_version": updated["tree_version"]}
    _ok(client.post(f"/api/v1/parts/{part}/undo", json=body))
    assert _held(client, part)["materials"] == _all_of(first)


def test_a_copy_nothing_is_made_of_is_dropped(client: TestClient) -> None:
    made = _make(client)
    part = _part(client, made)
    given = _give(client, part, {**_all_of(made), "default_material": "steel_1018"})
    assert given["materials"] == {"default_material": "steel_1018", "bodies": []}


def test_a_part_is_refused_a_material_it_does_not_hold(client: TestClient) -> None:
    made = _make(client)
    part = _part(client)
    for materials in (
        {"default_material": f"custom:{made['id']}"},
        {**_all_of(made), "custom": [{**_copy_of(made), "density_kg_m3": 1.0}]},
    ):
        body = {"expected_tree_version": 0, "materials": materials}
        _ok(client.patch(f"/api/v1/parts/{part}", json=body), 422)


def test_a_version_keeps_the_density_it_was_saved_with(client: TestClient) -> None:
    first = _make(client)
    part = _part(client, first)
    versions = f"/api/v1/parts/{part}/versions"
    seq = _ok(client.post(versions, json={"name": "Rev A"}), 201)["seq"]
    now = _give(client, part, _all_of(_edited(client, first)))
    body = {"expected_tree_version": now["tree_version"]}
    _ok(client.post(f"{versions}/{seq}/restore", json=body))
    assert _held(client, part)["materials"] == _all_of(first)


def test_every_copy_of_a_part_carries_it(client: TestClient) -> None:
    """A duplicate, and a design's own part when the design is copied."""
    made = _make(client)
    twin = _ok(client.post(f"/api/v1/parts/{_part(client, made)}/duplicate"), 201)
    assert _held(client, twin["id"])["materials"] == _all_of(made)

    hinge = _ok(client.post("/api/v1/assemblies", json={"name": "Hinge"}), 201)["id"]
    body = {"expected_version": 0, "name": "Leaf"}
    made_in = client.post(f"/api/v1/assemblies/{hinge}/components", json=body)
    leaf = _ok(made_in, 201)["instance"]["ref_document_id"]
    _give(client, leaf, _all_of(made))
    copy = _ok(client.post(f"/api/v1/assemblies/{hinge}/duplicate"), 201)["id"]
    [instance] = _ok(client.get(f"/api/v1/assemblies/{copy}"))["instances"]
    assert instance["ref_document_id"] != leaf
    # The first design's part takes the update; the copy's keeps what it had.
    second = _edited(client, made)
    _give(client, leaf, _all_of(second))
    copied = _held(client, instance["ref_document_id"])
    assert copied["materials"] == _all_of(made)


def test_a_loft_file_brings_it_to_an_account_without_it(client: TestClient) -> None:
    made = _make(client)
    part = _part(client, made)
    tree = _ok(client.get(f"/api/v1/parts/{part}/loft-tree"))
    client.headers[PRINCIPAL_HEADER] = OTHER
    opened_id = ""
    # Twice: the second is a copy with new ids beside the first.
    for _ in range(2):
        body = {"document_id": part, "tree": tree}
        opened = _ok(client.post("/api/v1/parts/import-loft", json=body), 201)
        opened_id = opened.get("id") or opened["part"]["id"]
        assert _held(client, opened_id)["materials"] == _all_of(made)
    assert _mine(client) == []
    sent = EvaluateTreeRequest.model_validate(
        _ok(client.get(f"/api/v1/parts/{opened_id}/evaluation-request"))
    )
    assert sent.materials is not None
    assert density_kg_m3(sent.materials.default_material, sent.materials) == (
        pytest.approx(2795.6703757, rel=1e-9)
    )


def _named_as_its_feature(
    client: TestClient, part: str, **changes: Any
) -> dict[str, Any]:
    """Make *part* of a material that has the id of the part's own feature, on
    the whole part and on that body. Returns the material's copy."""
    sketch = {"type": "sketch", "version": 1, "params": EMPTY_SKETCH}
    body = {
        "name": "Sketch1",
        "feature": sketch,
        "expected_tree_version": _held(client, part)["tree_version"],
    }
    made = _ok(client.post(f"/api/v1/parts/{part}/features", json=body), 201)
    feature = made["feature"]["id"]
    copy = _copy_of(_make(client, id=feature, **changes))
    key = f"custom:{feature}"
    given = {
        "default_material": key,
        "bodies": [{"base_feature_id": feature, "material": key}],
        "custom": [copy],
    }
    _give(client, part, given)
    return copy


def _is_of(client: TestClient, part: str, copy: dict[str, Any]) -> None:
    """*part* reads, alone and in the list, and is made of *copy* throughout."""
    [feature] = _ok(client.get(f"/api/v1/parts/{part}/features"))["features"]
    key = f"custom:{copy['id']}"
    assert _held(client, part)["materials"] == {
        "default_material": key,
        "bodies": [{"base_feature_id": feature["id"], "material": key}],
        "custom": [copy],
    }
    assert _ok(client.get("/api/v1/parts"))
    twin = _ok(client.post(f"/api/v1/parts/{part}/duplicate"), 201)["id"]
    assert _held(client, twin)["materials"]["custom"] == [copy]


def test_a_material_with_a_features_id_is_copied_whole(client: TestClient) -> None:
    part = _part(client)
    copy = _named_as_its_feature(client, part)
    twin = _ok(client.post(f"/api/v1/parts/{part}/duplicate"), 201)["id"]
    _is_of(client, twin, copy)

    hinge = _ok(client.post("/api/v1/assemblies", json={"name": "Hinge"}), 201)["id"]
    body = {"expected_version": 0, "name": "Leaf"}
    made_in = client.post(f"/api/v1/assemblies/{hinge}/components", json=body)
    leaf = _ok(made_in, 201)["instance"]["ref_document_id"]
    held = _named_as_its_feature(client, leaf, name="Leaf bar")
    design = _ok(client.post(f"/api/v1/assemblies/{hinge}/duplicate"), 201)["id"]
    [instance] = _ok(client.get(f"/api/v1/assemblies/{design}"))["instances"]
    assert instance["ref_document_id"] != leaf
    _is_of(client, instance["ref_document_id"], held)


@pytest.mark.parametrize("taken", [False, True])
def test_a_material_with_a_features_id_is_imported_whole(
    client: TestClient, taken: bool
) -> None:
    part = _part(client)
    copy = _named_as_its_feature(client, part)
    tree = _ok(client.get(f"/api/v1/parts/{part}/loft-tree"))
    version = {
        "seq": 1,
        "name": "Rev A",
        "message": "",
        "created_at": "2026-12-31T00:00:00Z",
        "tree": tree,
    }
    if not taken:
        _ok(client.delete(f"/api/v1/parts/{part}"), 204)
    client.headers[PRINCIPAL_HEADER] = OTHER
    body = {"document_id": part, "tree": tree, "versions": [version]}
    opened = _ok(client.post("/api/v1/parts/import-loft", json=body), 201)["id"]
    assert (opened != part) is taken
    _is_of(client, opened, copy)
    # The saved version reads, and restores to the same.
    versions = f"/api/v1/parts/{opened}/versions"
    assert _ok(client.get(versions))
    now = _give(client, opened, {"default_material": None, "bodies": []})
    back = {"expected_tree_version": now["tree_version"]}
    _ok(client.post(f"{versions}/1/restore", json=back))
    _is_of(client, opened, copy)


def test_a_copy_that_could_not_be_read_is_not_stored(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from documents import part_copy

    part = _part(client, _make(client))

    def without_its_copy(stored: dict[str, Any], _mapping: object) -> dict[str, Any]:
        return {**stored, "custom": []}

    monkeypatch.setattr(part_copy, "remap_materials", without_its_copy)
    refused = client.post(f"/api/v1/parts/{part}/duplicate")
    assert _code(refused, 422) == "part_copy_invalid"
    [only] = _ok(client.get("/api/v1/parts"))["parts"]
    assert only["id"] == part


def test_a_look_is_one_there_is(client: TestClient) -> None:
    assert client.post(MINE, json={**BAR, "look": "moon_dust"}).status_code == 422
    part, made = _part(client), _make(client)
    strange = {**_copy_of(made), "look": "moon_dust"}
    body = {
        "expected_tree_version": 0,
        "materials": {**_all_of(made), "custom": [strange]},
    }
    refused = client.patch(f"/api/v1/parts/{part}", json=body)
    assert _code(refused, 422) == "unknown_look"


def test_what_was_typed_is_never_taken_for_an_id(client: TestClient) -> None:
    """A source that reads like a feature's id is still text in a copy."""
    from documents.id_remap import remap_ids

    old, new = str(uuid.uuid4()), str(uuid.uuid4())
    held = {"custom": [{"name": old, "source_text": old}]}
    assert remap_ids(held, {old: new}) == held
