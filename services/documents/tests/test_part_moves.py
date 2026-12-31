"""Parts that cross the line between a design and the parts list (docs/design/one-file,
slice 2), on both databases.

The hinge of ``test_design_parts``: leaf B follows an edge of leaf A, and a washer from
its own file is placed too. The rules held here:

- saving a leaf as its own part changes whose it is and nothing that names it;
- a copy of a linked part takes over every component of the design, their joints
  included, and what names the part from elsewhere is told what the copy came from;
- each is one undo step, there and back, with later work kept;
- an undo never takes back a part another assembly shows by then.
"""

# pyright: reportPrivateUsage=false

import asyncio
import json
import sys
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from documents import db
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

sys.path.insert(0, str(Path(__file__).parent))
from test_design_parts import (
    OWNER,
    STRANGER,
    Hinge,
    _circle,
    _design,
    _edge,
    _error,
    _feature,
    _graph,
    _new,
    _ok,
    _part,
    _place,
    _remove,
    _solid,
    _step,
    _tree,
)


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as made:
        made.headers[PRINCIPAL_HEADER] = OWNER
        yield made


def _post(client: TestClient, design: str, part: str, verb: str, **body: Any) -> Any:
    body.setdefault("expected_version", _graph(client, design)["doc_version"])
    return client.post(f"/api/v1/assemblies/{design}/parts/{part}/{verb}", json=body)


def _save_out(
    client: TestClient, design: str, part: str, name: str, folder: str | None = None
) -> dict[str, Any]:
    made = _post(client, design, part, "save-out", name=name, folder_id=folder)
    graph: dict[str, Any] = _ok(made)
    return graph


def _copy_here(client: TestClient, design: str, part: str) -> dict[str, Any]:
    graph: dict[str, Any] = _ok(_post(client, design, part, "copy-here"))
    return graph


def _header(client: TestClient, part: str) -> dict[str, Any]:
    header: dict[str, Any] = _ok(client.get(f"/api/v1/parts/{part}"))
    return header


def _listed(client: TestClient) -> set[str]:
    return {row["id"] for row in _ok(client.get("/api/v1/parts"))["parts"]}


def _own(graph: dict[str, Any]) -> set[str]:
    return {row["id"] for row in graph.get("own_parts", [])}


def _shows(graph: dict[str, Any]) -> dict[str, str]:
    return {row["id"]: row["ref_document_id"] for row in graph["instances"]}


def _folder(client: TestClient, name: str) -> str:
    body = {"kind": "part", "name": name}
    return str(_ok(client.post("/api/v1/folders", json=body), 201)["id"])


def _joint(client: TestClient, assembly: str, a: Any, b: Any) -> None:
    body = {
        "expected_version": _graph(client, assembly)["doc_version"],
        "mate": {"type": "joint", "motion": "revolute", "a": a, "b": b},
    }
    _ok(client.post(f"/api/v1/assemblies/{assembly}/mates", json=body), 201)


def _origin(instance: str, extrude: str) -> dict[str, Any]:
    edge = _edge(extrude)
    return {"instance_id": instance, "kind": "circle_centre", "signature": edge}


# --- save as its own part ---------------------------------------------------------


def test_a_leaf_saved_out_is_the_same_part_in_the_list(client: TestClient) -> None:
    hinge = Hinge(client)
    folder = _folder(client, "Hinges")
    before = _graph(client, hinge.id)
    tree = _tree(client, hinge.a)
    graph = _save_out(client, hinge.id, hinge.a, "Leaf A", folder)

    assert _own(graph) == {hinge.b}
    assert graph["instances"] == before["instances"]
    assert "notice" not in graph and "part_copies" not in graph
    assert hinge.a in _listed(client)
    header = _header(client, hinge.a)
    assert (header["name"], header["folder_id"]) == ("Leaf A", folder)
    # No edit of the part: what is open in another window can still be saved.
    assert _tree(client, hinge.a) == tree
    assert header.get("design_id") is None

    undone = _step(client, hinge.id, "undo")
    assert _own(undone) == {hinge.a, hinge.b} and "notice" not in undone
    assert hinge.a not in _listed(client)
    redone = _step(client, hinge.id, "redo")
    assert _own(redone) == {hinge.b}
    assert _header(client, hinge.a)["folder_id"] == folder


def test_a_leaf_saved_under_another_name_takes_its_component_along(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    was = [row["name"] for row in _graph(client, hinge.id)["instances"]]
    graph = _save_out(client, hinge.id, hinge.a, "Wide leaf")
    assert [r["name"] for r in graph["instances"]] == ["Wide leaf <1>", *was[1:]]

    # Work done since is kept by the undo; the name is the design's again.
    pad = _feature(client, hinge.a, "Pad", "sketch", _circle())
    undone = _step(client, hinge.id, "undo")
    assert [row["name"] for row in undone["instances"]] == was
    assert _header(client, hinge.a)["name"] == "Leaf A"
    assert pad in {row["id"] for row in _tree(client, hinge.a)["features"]}
    _step(client, hinge.id, "redo")
    assert _header(client, hinge.a)["name"] == "Wide leaf"
    assert pad in {row["id"] for row in _tree(client, hinge.a)["features"]}


def test_a_taken_name_is_refused_by_the_save_and_by_its_redo(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    _part(client, "Leaf")
    before = _graph(client, hinge.id)
    refused = _error(_post(client, hinge.id, hinge.a, "save-out", name="Leaf"), 409)
    assert refused["code"] == "part_name_taken" and "Leaf" in refused["message"]
    assert _graph(client, hinge.id) == before

    _save_out(client, hinge.id, hinge.a, "Leaf A")
    _step(client, hinge.id, "undo")
    _part(client, "Leaf A")
    undone = _graph(client, hinge.id)
    again = client.post(
        f"/api/v1/assemblies/{hinge.id}/redo",
        json={"expected_version": undone["doc_version"]},
    )
    assert _error(again, 409)["code"] == "part_name_taken"
    assert _graph(client, hinge.id) == undone


def test_an_undo_leaves_out_a_part_another_assembly_uses_and_says_so_once(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    _save_out(client, hinge.id, hinge.a, "Wide leaf")
    mount = _design(client, "Motor mount")
    placed = _place(client, mount, hinge.a)

    undone = _step(client, hinge.id, "undo")
    assert undone["notice"] == "Wide leaf stays its own part: Motor mount uses it."
    assert _own(undone) == {hinge.b} and hinge.a in _listed(client)
    # The rest of the step is undone.
    assert undone["instances"][0]["name"] == "Leaf A <1>"
    assert "notice" not in _graph(client, hinge.id)

    # Further back, and all the way forward again, without another word.
    further = _step(client, hinge.id, "undo")
    assert "notice" not in further and len(further["instances"]) == 2
    for _ in range(2):
        assert further["can_redo"]
        further = _step(client, hinge.id, "redo")
        assert "notice" not in further and _own(further) == {hinge.b}
    assert _header(client, hinge.a)["name"] == "Wide leaf"

    # So deleting the design leaves Motor mount whole.
    _ok(client.delete(f"/api/v1/assemblies/{hinge.id}"), 204)
    assert _shows(_graph(client, mount)) == {placed: hinge.a}
    assert len(_tree(client, hinge.a)["features"]) == 2


def test_a_part_no_longer_used_elsewhere_is_taken_back(client: TestClient) -> None:
    hinge = Hinge(client)
    _save_out(client, hinge.id, hinge.a, "Leaf A")
    names = ["Arm", "Base", "Cover"]
    mounts = [_design(client, name) for name in names]
    placed = [_place(client, mount, hinge.a) for mount in mounts]
    notice = _step(client, hinge.id, "undo")["notice"]
    assert notice == "Leaf A stays its own part: Arm and 2 others use it."
    _step(client, hinge.id, "redo")
    for mount, instance in zip(mounts, placed, strict=True):
        _remove(client, mount, instance)
    assert _own(_step(client, hinge.id, "undo")) == {hinge.a, hinge.b}


def test_a_drawing_of_a_leaf_goes_through_the_save_and_its_undo(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    drawing = _ok(client.post("/api/v1/drawings", json={"name": "Leaf"}), 201)["id"]
    sheet = _ok(
        client.post(
            f"/api/v1/drawings/{drawing}/sheets",
            json={
                "expected_version": 0,
                "name": "Sheet 1",
                "size": "A3",
                "orientation": "landscape",
                "projection": "third_angle",
            },
        ),
        201,
    )["sheet"]["id"]
    _ok(
        client.post(
            f"/api/v1/drawings/{drawing}/sheets/{sheet}/views",
            json={
                "expected_version": 1,
                "ref_document_id": hinge.a,
                "ref_document_kind": "part",
                "projection": "front",
                "position": {"x_mm": 100.0, "y_mm": 100.0},
            },
        ),
        201,
    )

    def drawn() -> Any:
        return _ok(client.get(f"/api/v1/drawings/{drawing}"))

    before = drawn()
    _save_out(client, hinge.id, hinge.a, "Leaf A")
    assert drawn() == before
    # A drawing is no reason to leave the part out: it could be drawn before, too.
    assert hinge.a in _own(_step(client, hinge.id, "undo"))
    assert drawn() == before
    _step(client, hinge.id, "redo")
    assert drawn() == before


def test_steps_recorded_before_there_were_notes_leave_every_part_where_it_is(
    client: TestClient, any_db_url: str
) -> None:
    """The snapshots of an assembly that is older than this slice."""
    hinge = Hinge(client)
    _save_out(client, hinge.id, hinge.a, "Leaf A")

    async def forget() -> None:
        engine = create_async_engine(async_dsn(any_db_url))
        async with AsyncSession(engine) as session:
            rows = await session.scalars(
                select(db.AssemblySnapshot).where(
                    db.AssemblySnapshot.assembly_id == uuid.UUID(hinge.id)
                )
            )
            noted = 0
            for row in rows:
                state = dict(row.state)
                noted += state.pop("saved_out", None) is not None
                row.state = state
            assert noted == 1
            await session.commit()
        await engine.dispose()

    asyncio.run(forget())
    for way in ("undo", "undo", "redo", "redo"):
        graph = _step(client, hinge.id, way)
        assert _own(graph) == {hinge.b} and "notice" not in graph


def test_a_change_of_units_after_a_save_does_not_lose_its_undo(
    client: TestClient,
) -> None:
    """That edit rewrites the step before it."""
    hinge = Hinge(client)
    graph = _save_out(client, hinge.id, hinge.a, "Leaf A")
    body = {"expected_version": graph["doc_version"], "length_unit": "in"}
    _ok(client.patch(f"/api/v1/assemblies/{hinge.id}", json=body))
    assert _own(_step(client, hinge.id, "undo")) == {hinge.b}
    assert _own(_step(client, hinge.id, "undo")) == {hinge.a, hinge.b}


# --- make a copy here -------------------------------------------------------------


def test_every_component_of_a_linked_part_shows_the_copy(client: TestClient) -> None:
    hinge = Hinge(client)
    second = _place(client, hinge.id, hinge.washer)
    _, hole = _solid(client, hinge.washer)
    _joint(
        client,
        hinge.id,
        _origin(hinge.a_at, hinge.a_extrude),
        _origin(hinge.washer_at, hole),
    )
    before = _graph(client, hinge.id)
    original = _header(client, hinge.washer), _tree(client, hinge.washer)

    graph = _copy_here(client, hinge.id, hinge.washer)
    (copy,) = _own(graph) - {hinge.a, hinge.b}
    assert _shows(graph) == {
        **_shows(before),
        hinge.washer_at: copy,
        second: copy,
    }
    assert (_header(client, hinge.washer), _tree(client, hinge.washer)) == original
    assert copy not in _listed(client)
    assert _header(client, copy)["name"] == original[0]["name"]
    # The joint names the copy's hole, and leaf A's as before.
    ids = {
        old["id"]: new["id"]
        for old, new in zip(
            original[1]["features"], _tree(client, copy)["features"], strict=True
        )
    }
    assert not set(ids) & set(ids.values())
    was, now = before["mates"][0]["mate"], graph["mates"][0]["mate"]
    assert now["a"] == was["a"]
    text = json.dumps(was["b"])
    for old, new in ids.items():
        text = text.replace(old, new)
    assert now["b"] == json.loads(text) != was["b"]
    # What anything else picked on the washer is read with.
    assert graph["part_copies"] == [
        {"part_id": copy, "sources": [{"part_id": hinge.washer, "ids": ids}]}
    ]
    request = _ok(client.get(f"/api/v1/assemblies/{hinge.id}/evaluation-request"))
    assert request["part_copies"] == graph["part_copies"]

    # An edit of the copy is the design's alone, and undo and redo keep it.
    pad = _feature(client, copy, "Pad", "sketch", _circle())
    undone = _step(client, hinge.id, "undo")
    assert _shows(undone) == _shows(before) and undone["mates"] == before["mates"]
    # A reference made to the copy meanwhile is still read, on the original.
    assert undone["part_copies"] == graph["part_copies"]
    redone = _step(client, hinge.id, "redo")
    assert _shows(redone) == _shows(graph) and redone["mates"] == graph["mates"]
    assert pad in {row["id"] for row in _tree(client, copy)["features"]}
    assert _tree(client, hinge.washer) == original[1]


def test_a_part_inside_a_linked_sub_assembly_stays_on_the_original(
    client: TestClient,
) -> None:
    """The design places a washer itself, and one inside a sub-assembly."""
    washer = _part(client, "Washer")
    _, hole = _solid(client, washer)
    pair = _design(client, "Pair")
    inner = _place(client, pair, washer)
    design = _design(client, "Frame")
    direct = _place(client, design, washer)
    nested = _place(client, design, pair, "assembly")
    inside = str(uuid.uuid5(uuid.UUID(nested), inner))
    _joint(client, design, _origin(direct, hole), _origin(inside, hole))

    graph = _copy_here(client, design, washer)
    assert _shows(graph)[nested] == pair
    assert _shows(_graph(client, pair)) == {inner: washer}
    mate = graph["mates"][0]["mate"]
    assert hole not in json.dumps(mate["a"]) and hole in json.dumps(mate["b"])


def test_a_copy_of_a_copy_knows_everything_it_comes_from(client: TestClient) -> None:
    hinge = Hinge(client)
    _, hole = _solid(client, hinge.washer)
    (first,) = _own(_copy_here(client, hinge.id, hinge.washer)) - {hinge.a, hinge.b}
    _save_out(client, hinge.id, first, "Washer B")
    graph = _copy_here(client, hinge.id, first)
    (second,) = _own(graph) - {hinge.a, hinge.b}
    row = next(c for c in graph["part_copies"] if c["part_id"] == second)
    assert [s["part_id"] for s in row["sources"]] == [first, hinge.washer]
    new = _tree(client, second)["features"][1]["id"]
    assert row["sources"][1]["ids"][hole] == new


def _follow(client: TestClient, part: str, feature: str, link: dict[str, Any]) -> Any:
    version = _tree(client, part)["tree_version"]
    params = _circle({"in_context": link})
    return client.patch(
        f"/api/v1/parts/{part}/features/{feature}",
        json={
            "expected_tree_version": version,
            "feature": {"type": "sketch", "version": 1, "params": params},
        },
    )


def _linked_leaf(client: TestClient) -> tuple[Hinge, str]:
    """The hinge with leaf A saved out, then copied here; leaf B follows A's edge
    still. Returns the copy."""
    hinge = Hinge(client)
    _save_out(client, hinge.id, hinge.a, "Leaf A")
    graph = _copy_here(client, hinge.id, hinge.a)
    return hinge, _shows(graph)[hinge.a_at]


def test_a_loop_through_a_copy_is_refused(client: TestClient) -> None:
    """Leaf B follows A, whose component shows a copy now: the copy may not follow B."""
    hinge, copy = _linked_leaf(client)
    sketch, extrude = (row["id"] for row in _tree(client, hinge.b)["features"])
    link = {
        "assembly_id": hinge.id,
        "host_occurrence_id": hinge.a_at,
        "occurrence_id": hinge.b_at,
        "part_id": hinge.b,
        "edge": _edge(extrude),
    }
    own_sketch = _tree(client, copy)["features"][0]["id"]
    refused = _error(_follow(client, copy, own_sketch, link), 422)
    assert refused["code"] == "in_context_cycle"
    # A save that leaves the old link as it is still goes through.
    _ok(_follow(client, hinge.b, sketch, hinge.link))


def test_a_duplicate_of_the_design_names_what_it_shows(client: TestClient) -> None:
    """Its leaf B follows ITS leaf A, though the link was picked on the original."""
    hinge, copy = _linked_leaf(client)
    twin = _ok(client.post(f"/api/v1/assemblies/{hinge.id}/duplicate"), 201)["id"]
    graph = _graph(client, twin)
    leaf_a, leaf_b = (graph["instances"][n]["ref_document_id"] for n in (0, 1))
    assert not {leaf_a, leaf_b} & {hinge.a, hinge.b, copy}
    assert "part_copies" not in graph
    tree = _tree(client, leaf_b)["features"][0]["feature"]["params"]
    link = tree["entities"][0]["projection"]["in_context"]
    assert (link["part_id"], link["assembly_id"]) == (leaf_a, twin)
    extrude = _tree(client, leaf_a)["features"][1]["id"]
    assert link["edge"]["topo_name"] == f"edge:{extrude}/cap/c1"
    # The design it was made from still says what it said.
    stored = _tree(client, hinge.b)["features"][0]["feature"]["params"]
    assert stored["entities"][0]["projection"]["in_context"]["part_id"] == hinge.a


# --- refusals ---------------------------------------------------------------------


@pytest.mark.parametrize("verb", ["save-out", "copy-here"])
def test_what_is_refused_changes_nothing(client: TestClient, verb: str) -> None:
    hinge = Hinge(client)
    body = {"name": "X"} if verb == "save-out" else {}
    before = _graph(client, hinge.id), _listed(client)
    # The wrong side of the line.
    wrong = hinge.washer if verb == "save-out" else hinge.a
    code = "part_is_linked" if verb == "save-out" else "part_in_design"
    right = hinge.a if verb == "save-out" else hinge.washer
    refused = _error(_post(client, hinge.id, wrong, verb, **body), 409)
    assert refused["code"] == code
    stale = _post(client, hinge.id, right, verb, expected_version=0, **body)
    assert _error(stale, 422)["code"] == "stale_assembly_version"
    elsewhere = _part(client, "Elsewhere")
    for part in (elsewhere, str(uuid.uuid4())):
        gone = _error(_post(client, hinge.id, part, verb, **body), 404)
        assert gone["code"] == "component_not_found"
    foreign = client.post(
        f"/api/v1/assemblies/{hinge.id}/parts/{right}/{verb}",
        json={"expected_version": before[0]["doc_version"], **body},
        headers={PRINCIPAL_HEADER: STRANGER},
    )
    assert _error(foreign, 404)["code"] == "assembly_not_found"
    assert _graph(client, hinge.id) == before[0]
    assert _listed(client) == before[1] | {elsewhere}


def test_a_part_kept_for_undo_is_not_saved_out(client: TestClient) -> None:
    hinge = Hinge(client)
    _remove(client, hinge.id, hinge.b_at)
    gone = _post(client, hinge.id, hinge.b, "save-out", name="Leaf B")
    assert _error(gone, 404)["code"] == "component_not_found"
    assert _own(_step(client, hinge.id, "undo")) == {hinge.a, hinge.b}


def test_a_new_leaf_after_a_partial_undo_starts_a_new_story(client: TestClient) -> None:
    """The part left out stays out, and nothing says so again."""
    hinge = Hinge(client)
    _save_out(client, hinge.id, hinge.a, "Leaf A")
    _place(client, _design(client, "Motor mount"), hinge.a)
    assert "notice" in _step(client, hinge.id, "undo")
    pin = _new(client, hinge.id, "Pin")["part"]["id"]
    undone = _step(client, hinge.id, "undo")
    assert "notice" not in undone and _own(undone) == {hinge.b}
    assert _own(_step(client, hinge.id, "redo")) == {hinge.b, pin}
