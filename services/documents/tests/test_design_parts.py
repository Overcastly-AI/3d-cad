"""Parts that belong to a design (docs/design/one-file, slice 1), on both
databases.

A hinge is made in one assembly: two leaves of its own, the second following an
edge of the first, and one linked washer. The rules held here:

- a new component is one undo step, and its part is in no list and takes no name;
- deleting a component and undoing it brings the part back whole;
- deleting the design takes its parts, and is refused while anything else shows
  one of them;
- a copy has parts of its own, and everything that named the originals (links,
  joints, face names) names the copies;
- another account reaches an own part by none of the part routes.
"""

import asyncio
import json
import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from documents import db
from documents.assemblies import delete_assembly
from documents.main import DocumentsSettings, build_app
from documents.parts import referenced_document_exists
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER
from loft_wire.signatures import EdgeSignature
from py_kit import ConflictError
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

OWNER = "6f3f6b64-0000-4000-8000-0000000000d1"
STRANGER = "6f3f6b64-0000-4000-8000-0000000000d2"


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    with TestClient(build_app(DocumentsSettings(postgres_url=any_db_url))) as made:
        made.headers[PRINCIPAL_HEADER] = OWNER
        yield made


def _ok(response: Any, status: int = 200) -> Any:
    assert response.status_code == status, response.text
    return response.json() if response.content else None


def _error(response: Any, status: int) -> dict[str, Any]:
    error: dict[str, Any] = _ok(response, status)["error"]
    return error


def _graph(client: TestClient, assembly: str) -> dict[str, Any]:
    graph: dict[str, Any] = _ok(client.get(f"/api/v1/assemblies/{assembly}"))
    return graph


def _part(client: TestClient, name: str) -> str:
    return str(_ok(client.post("/api/v1/parts", json={"name": name}), 201)["id"])


def _design(client: TestClient, name: str, **settings: Any) -> str:
    body = {"name": name, **settings}
    return str(_ok(client.post("/api/v1/assemblies", json=body), 201)["id"])


def _new(client: TestClient, design: str, name: str | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {"expected_version": _graph(client, design)["doc_version"]}
    if name is not None:
        body["name"] = name
    made: dict[str, Any] = _ok(
        client.post(f"/api/v1/assemblies/{design}/components", json=body), 201
    )
    return made


def _place(client: TestClient, assembly: str, ref: str, kind: str = "part") -> str:
    body = {
        "expected_version": _graph(client, assembly)["doc_version"],
        "ref_document_id": ref,
        "ref_document_kind": kind,
        "name": "Washer <1>",
    }
    made = _ok(client.post(f"/api/v1/assemblies/{assembly}/instances", json=body), 201)
    return str(made["instance"]["id"])


def _remove(client: TestClient, assembly: str, instance: str) -> None:
    version = _graph(client, assembly)["doc_version"]
    _ok(
        client.delete(
            f"/api/v1/assemblies/{assembly}/instances/{instance}",
            params={"expected_version": version},
        )
    )


def _step(client: TestClient, assembly: str, way: str) -> dict[str, Any]:
    version = _graph(client, assembly)["doc_version"]
    graph: dict[str, Any] = _ok(
        client.post(
            f"/api/v1/assemblies/{assembly}/{way}", json={"expected_version": version}
        )
    )
    return graph


def _tree(client: TestClient, part: str) -> dict[str, Any]:
    tree: dict[str, Any] = _ok(client.get(f"/api/v1/parts/{part}/features"))
    return tree


def _feature(
    client: TestClient, part: str, name: str, kind: str, params: dict[str, Any]
) -> str:
    body = {
        "name": name,
        "expected_tree_version": _tree(client, part)["tree_version"],
        "feature": {"type": kind, "version": 1, "params": params},
    }
    made = _ok(client.post(f"/api/v1/parts/{part}/features", json=body), 201)
    return str(made["feature"]["id"])


def _circle(projection: dict[str, Any] | None = None) -> dict[str, Any]:
    circle: dict[str, Any] = {
        "id": "c1",
        "kind": "circle",
        "center": {"x": 12.5, "y": 40.0},
        "radius": 1.75,
    }
    if projection is not None:
        circle["projection"] = projection
    return {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": [circle],
        "constraints": [],
    }


def _solid(client: TestClient, part: str, projection: Any = None) -> tuple[str, str]:
    sketch = _feature(client, part, "Outline", "sketch", _circle(projection))
    extrude = _feature(
        client,
        part,
        "Plate",
        "extrude",
        {
            "profile": {"kind": "feature", "feature_id": sketch},
            "direction": "normal",
            "distance_mm": 3.0,
            "operation": "add",
        },
    )
    return sketch, extrude


def _edge(extrude: str) -> dict[str, Any]:
    """The rim of the first leaf's hole, named after the feature it is of, as it
    is stored."""
    end = {"x": 14.25, "y": 40.0, "z": 3.0}
    edge = {
        "subshape_type": "edge",
        "curve": "circle",
        "end_a": end,
        "end_b": end,
        "midpoint": {"x": 10.75, "y": 40.0, "z": 3.0},
        "length_mm": 10.995574287564276,
        "topo_name": f"edge:{extrude}/cap/c1",
    }
    stored: dict[str, Any] = EdgeSignature.model_validate(edge).model_dump(mode="json")
    assert stored["topo_name"] == edge["topo_name"]
    return stored


class Hinge:
    """Leaf A, leaf B that follows A's rim, and a washer from its own file."""

    def __init__(self, client: TestClient, name: str = "Hinge") -> None:
        self.id = _design(client, name)
        a, b = _new(client, self.id, "Leaf A"), _new(client, self.id, "Leaf B")
        self.a, self.a_at = str(a["part"]["id"]), str(a["instance"]["id"])
        self.b, self.b_at = str(b["part"]["id"]), str(b["instance"]["id"])
        self.washer = _part(client, f"Washer of {name}")
        self.washer_at = _place(client, self.id, self.washer)
        self.a_sketch, self.a_extrude = _solid(client, self.a)
        self.link = {
            "assembly_id": self.id,
            "host_occurrence_id": self.b_at,
            "occurrence_id": self.a_at,
            "part_id": self.a,
            "edge": _edge(self.a_extrude),
        }
        self.b_sketch, _ = _solid(client, self.b, {"in_context": self.link})


# --- a new component --------------------------------------------------------------


def test_a_new_component_is_a_part_of_the_design_at_its_origin(
    client: TestClient,
) -> None:
    design = _design(client, "Hinge", length_unit="in", decimal_places=2)
    first, second = _new(client, design), _new(client, design)
    named = _new(client, design, "Pin")

    assert [made["part"]["name"] for made in (first, second, named)] == [
        "Part 1",
        "Part 2",
        "Pin",
    ]
    assert [made["instance"]["name"] for made in (first, second, named)] == [
        "Part 1 <1>",
        "Part 2 <1>",
        "Pin <1>",
    ]
    assert [m["instance"]["grounded"] for m in (first, second, named)] == [
        True,
        False,
        False,
    ]
    pose = second["instance"]["placement"]
    assert pose["position"] == {"x": 0.0, "y": 0.0, "z": 0.0}
    assert pose["orientation"] == {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}
    part = _ok(client.get(f"/api/v1/parts/{first['part']['id']}"))
    assert part["design_id"] == design
    assert (part["length_unit"], part["decimal_places"]) == ("in", 2)
    assert _graph(client, design)["own_parts"] == [
        {"id": made["part"]["id"], "name": made["part"]["name"]}
        for made in (first, second, named)
    ]


def test_the_lists_show_the_design_and_what_it_holds(client: TestClient) -> None:
    hinge = Hinge(client)
    empty = _design(client, "Empty")
    parts = _ok(client.get("/api/v1/parts"))["parts"]
    assert [part["id"] for part in parts] == [hinge.washer]
    rows = _ok(client.get("/api/v1/assemblies"))["assemblies"]
    assert [
        (row["id"], row["component_count"], row["linked_count"]) for row in rows
    ] == [(hinge.id, 3, 1), (empty, 0, 0)]
    # No own part is what "linked" is; a graph without one says nothing of it.
    assert "own_parts" not in _graph(client, empty)


def test_a_new_component_is_one_undo_step_and_redo_keeps_what_was_drawn(
    client: TestClient,
) -> None:
    design = _design(client, "Hinge")
    made = _new(client, design)
    part = made["part"]["id"]
    _solid(client, part)
    drawn = _tree(client, part)

    undone = _step(client, design, "undo")
    assert undone["instances"] == []
    assert undone["can_undo"] is False
    assert _step(client, design, "redo")["instances"][0]["ref_document_id"] == part
    assert _tree(client, part) == drawn


def _names(client: TestClient, design: str, part: str) -> tuple[list[str], str]:
    """The components' names, and the part's: the tree's and the parts list's."""
    rows = _graph(client, design)["instances"]
    return (
        [row["name"] for row in rows if row["ref_document_id"] == part],
        _tree_part(client, part)["name"],
    )


def _tree_part(client: TestClient, part: str) -> dict[str, Any]:
    found: dict[str, Any] = _ok(client.get(f"/api/v1/parts/{part}"))
    return found


def _rename_component(
    client: TestClient, design: str, instance: str, name: str
) -> None:
    body = {"expected_version": _graph(client, design)["doc_version"], "name": name}
    _ok(client.patch(f"/api/v1/assemblies/{design}/instances/{instance}", json=body))


def _rename_part(client: TestClient, part: str, name: str) -> None:
    version = _tree_part(client, part)["tree_version"]
    body = {"expected_tree_version": version, "name": name}
    _ok(client.patch(f"/api/v1/parts/{part}", json=body))


def test_a_component_and_its_own_part_have_one_name(client: TestClient) -> None:
    design = _design(client, "Hinge")
    made = _new(client, design)
    part, instance = made["part"]["id"], made["instance"]["id"]
    _place(client, design, _part(client, "Washer"))

    _rename_component(client, design, instance, "Leaf")
    assert _names(client, design, part) == (["Leaf"], "Leaf")
    # From the part's own page, over a number somebody else's component has.
    _rename_part(client, part, "Washer")
    assert _names(client, design, part) == (["Washer <2>"], "Washer")
    _step(client, design, "undo")
    assert _names(client, design, part) == (["Leaf"], "Leaf")
    _step(client, design, "undo")
    assert _names(client, design, part) == (["Part 1 <1>"], "Part 1")
    _step(client, design, "redo")
    _step(client, design, "redo")
    assert _names(client, design, part) == (["Washer <2>"], "Washer")


def test_one_of_several_components_is_renamed_alone(client: TestClient) -> None:
    design = _design(client, "Hinge")
    made = _new(client, design, "Leaf")
    part = made["part"]["id"]
    version = _graph(client, design)["doc_version"]
    _ok(
        client.post(
            f"/api/v1/assemblies/{design}/instances/{made['instance']['id']}/copy",
            json={"expected_version": version},
        ),
        201,
    )
    _rename_component(client, design, made["instance"]["id"], "Left")
    assert _names(client, design, part) == (["Left", "Leaf <2>"], "Leaf")
    _rename_part(client, part, "Plate")
    assert _names(client, design, part) == (["Left", "Leaf <2>"], "Plate")


def test_renaming_a_linked_component_leaves_its_part(client: TestClient) -> None:
    design, washer = _design(client, "Hinge"), _part(client, "Washer")
    placed = _place(client, design, washer)
    _rename_component(client, design, placed, "Spacer")
    assert _names(client, design, washer) == (["Spacer"], "Washer")
    before = _graph(client, design)["doc_version"]
    _rename_part(client, washer, "Ring")
    assert _names(client, design, washer) == (["Spacer"], "Ring")
    assert _graph(client, design)["doc_version"] == before


def test_a_stale_or_foreign_new_component_makes_nothing(client: TestClient) -> None:
    design = _design(client, "Hinge")
    _new(client, design)
    path = f"/api/v1/assemblies/{design}/components"
    stale = _error(client.post(path, json={"expected_version": 0}), 422)
    assert stale["code"] == "stale_assembly_version"
    theirs = client.post(
        path, json={"expected_version": 1}, headers={PRINCIPAL_HEADER: STRANGER}
    )
    assert _error(theirs, 404)["code"] == "assembly_not_found"
    for name in ("", "  ", "x" * 201, "a\u202eb"):
        _error(client.post(path, json={"expected_version": 1, "name": name}), 422)
    assert len(_graph(client, design)["instances"]) == 1


def test_own_parts_take_no_name_from_anyone(client: TestClient) -> None:
    one, two = _design(client, "One"), _design(client, "Two")
    for design in (one, two):
        _new(client, design, "Leaf")
    leaf = _part(client, "Leaf")  # neither of them is in the way
    clash = client.post("/api/v1/parts", json={"name": "Leaf"})
    assert _error(clash, 409)["code"] == "part_name_taken"
    _new(client, one, "Leaf copy")
    copied = _ok(client.post(f"/api/v1/parts/{leaf}/duplicate"), 201)
    assert copied["name"] == "Leaf copy"


# --- deleting a component ---------------------------------------------------------


def test_undo_of_a_deleted_component_brings_the_part_back_whole(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    mass: dict[str, Any] = {"default_material": "steel_1018", "bodies": []}
    version = _tree(client, hinge.a)["tree_version"]
    _ok(
        client.patch(
            f"/api/v1/parts/{hinge.a}",
            json={"materials": mass, "expected_tree_version": version},
        )
    )
    part = _ok(client.get(f"/api/v1/parts/{hinge.a}"))
    tree, graph = _tree(client, hinge.a), _graph(client, hinge.id)

    _remove(client, hinge.id, hinge.a_at)
    without = _graph(client, hinge.id)
    assert [own["name"] for own in without["own_parts"]] == ["Leaf B"]
    assert [p["id"] for p in _ok(client.get("/api/v1/parts"))["parts"]] == [
        hinge.washer
    ]

    restored = _step(client, hinge.id, "undo")
    assert restored["instances"] == graph["instances"]
    assert restored["own_parts"] == graph["own_parts"]
    assert _ok(client.get(f"/api/v1/parts/{hinge.a}")) == part
    assert _tree(client, hinge.a) == tree
    # The part's own undo came back with it.
    assert _tree(client, hinge.a)["can_undo"] is True


def test_an_own_part_is_not_deleted_or_filed_apart_from_its_design(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    folder = _ok(
        client.post("/api/v1/folders", json={"kind": "part", "name": "Bits"}), 201
    )["id"]
    for response in (
        client.delete(f"/api/v1/parts/{hinge.a}"),
        client.post(f"/api/v1/parts/{hinge.a}/move", json={"folder_id": folder}),
    ):
        error = _error(response, 409)
        assert error["code"] == "part_in_design"
        assert error["details"]["dependents"] == [
            {"id": hinge.id, "name": "Hinge", "kind": "assembly"}
        ]
    # Nor after its component is gone: undo needs it.
    _remove(client, hinge.id, hinge.a_at)
    message = _error(client.delete(f"/api/v1/parts/{hinge.a}"), 409)["message"]
    assert message == (
        "Leaf A was already deleted from Hinge, which keeps it for undo. "
        "It goes when Hinge is deleted."
    )
    _step(client, hinge.id, "undo")


# --- deleting the design ----------------------------------------------------------


def test_deleting_a_design_takes_its_parts_and_leaves_the_linked_one(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    dropped = _new(client, hinge.id, "Dropped")
    _remove(client, hinge.id, dropped["instance"]["id"])
    _ok(client.delete(f"/api/v1/assemblies/{hinge.id}"), 204)
    for gone in (hinge.a, hinge.b, dropped["part"]["id"]):
        assert _error(client.get(f"/api/v1/parts/{gone}"), 404)
    assert _ok(client.get(f"/api/v1/parts/{hinge.washer}"))
    _ok(client.delete(f"/api/v1/parts/{hinge.washer}"), 204)


@pytest.mark.parametrize("still_placed", [True, False])
def test_a_design_stays_while_another_shows_one_of_its_parts(
    client: TestClient, still_placed: bool
) -> None:
    hinge = Hinge(client)
    door = _design(client, "Door")
    borrowed = _place(client, door, hinge.a)
    # What another design shows is linked there.
    assert "own_parts" not in _graph(client, door)
    if not still_placed:
        _remove(client, hinge.id, hinge.a_at)

    error = _error(client.delete(f"/api/v1/assemblies/{hinge.id}"), 409)
    assert error["code"] == "assembly_has_dependents"
    assert error["details"]["dependents"] == [
        {"id": door, "name": "Door", "kind": "assembly"}
    ]
    assert _ok(client.get(f"/api/v1/parts/{hinge.a}"))  # nothing went

    _remove(client, door, borrowed)
    _ok(client.delete(f"/api/v1/assemblies/{hinge.id}"), 204)
    # The door's undo now names a part that is gone: refused, not dangling.
    undo = client.post(
        f"/api/v1/assemblies/{door}/undo",
        json={"expected_version": _graph(client, door)["doc_version"]},
    )
    assert _error(undo, 409)["code"] == "assembly_restore_conflict"


def test_a_design_stays_while_a_drawing_shows_one_of_its_parts(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    drawing = _ok(client.post("/api/v1/drawings", json={"name": "Leaf"}), 201)["id"]
    sheet = _ok(
        client.post(
            f"/api/v1/drawings/{drawing}/sheets",
            json={"expected_version": 0, "name": "Sheet 1"},
        ),
        201,
    )["sheet"]["id"]
    _ok(
        client.post(
            f"/api/v1/drawings/{drawing}/sheets/{sheet}/views",
            json={
                "expected_version": 1,
                "ref_document_id": hinge.b,
                "ref_document_kind": "part",
                "projection": "front",
                "position": {"x_mm": 100.0, "y_mm": 100.0},
            },
        ),
        201,
    )
    error = _error(client.delete(f"/api/v1/assemblies/{hinge.id}"), 409)
    assert error["details"]["dependents"] == [
        {"id": drawing, "name": "Leaf", "kind": "drawing"}
    ]
    _ok(client.delete(f"/api/v1/drawings/{drawing}"), 204)
    _ok(client.delete(f"/api/v1/assemblies/{hinge.id}"), 204)


def test_a_reference_made_while_the_design_is_deleted_is_seen(pg_url: str) -> None:
    """Another window places one of the design's parts, and has not saved yet,
    when this one deletes the design: the delete waits, then is refused."""
    app = build_app(DocumentsSettings(postgres_url=pg_url))
    with TestClient(app) as client:
        client.headers[PRINCIPAL_HEADER] = OWNER
        hinge = Hinge(client)
        door = _design(client, "Door")

    async def race() -> None:
        engine = create_async_engine(async_dsn(pg_url))
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        owner = uuid.UUID(OWNER)

        async def delete_it() -> None:
            async with sessions() as session:
                await delete_assembly(uuid.UUID(hinge.id), owner, session)

        async with sessions() as session:
            part = uuid.UUID(hinge.a)
            assert await referenced_document_exists(session, owner, part, "part")
            deleting = asyncio.create_task(delete_it())
            done, _ = await asyncio.wait({deleting}, timeout=1.0)
            assert not done
            session.add(
                db.Instance(
                    assembly_id=uuid.UUID(door),
                    ref_document_id=part,
                    ref_document_kind="part",
                    name="Leaf <1>",
                    grounded=False,
                    placement={},
                    order_index=0,
                )
            )
            await session.commit()
        with pytest.raises(ConflictError) as refused:
            await deleting
        assert refused.value.code == "assembly_has_dependents"
        await engine.dispose()

    asyncio.run(race())


# --- copying the design -----------------------------------------------------------


def _copy(client: TestClient, design: str) -> dict[str, Any]:
    made = _ok(client.post(f"/api/v1/assemblies/{design}/duplicate"), 201)
    return _graph(client, made["id"])


def _ids_of(client: TestClient, hinge: Hinge) -> set[str]:
    """Every id that is the original's own: what a copy may not name."""
    ids = {hinge.id, hinge.a, hinge.b}
    ids |= {row["id"] for row in _graph(client, hinge.id)["instances"]}
    ids |= {row["id"] for row in _graph(client, hinge.id)["mates"]}
    for part in (hinge.a, hinge.b):
        ids |= {row["id"] for row in _tree(client, part)["features"]}
    return ids


def test_a_copy_has_parts_of_its_own_and_every_link_is_between_them(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    version = _graph(client, hinge.id)["doc_version"]
    face = {
        "centroid": {"x": 12.5, "y": 40.0, "z": 3.0},
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "area_mm2": 9.62,
        "topo_name": f"face:{hinge.a_extrude}/cap",
    }
    washer_face = {**face, "topo_name": "face:washer/cap"}
    _ok(
        client.post(
            f"/api/v1/assemblies/{hinge.id}/mates",
            json={
                "expected_version": version,
                "mate": {
                    "type": "coincident",
                    "a": {"instance_id": hinge.a_at, "signature": face},
                    "b": {"instance_id": hinge.washer_at, "signature": washer_face},
                },
            },
        ),
        201,
    )
    originals = _ids_of(client, hinge)
    before = [_tree(client, part) for part in (hinge.a, hinge.b)]

    copy = _copy(client, hinge.id)
    own = {part["name"]: part["id"] for part in copy["own_parts"]}
    assert set(own) == {"Leaf A", "Leaf B"}
    a_at, b_at, washer_at = copy["instances"]
    assert a_at["ref_document_id"] == own["Leaf A"]
    assert b_at["ref_document_id"] == own["Leaf B"]
    assert washer_at["ref_document_id"] == hinge.washer  # linked: the same one

    a_tree, b_tree = _tree(client, own["Leaf A"]), _tree(client, own["Leaf B"])
    link = b_tree["features"][0]["feature"]["params"]["entities"][0]["projection"]
    new_extrude = a_tree["features"][1]["id"]
    assert link["in_context"] == {
        "assembly_id": copy["assembly"]["id"],
        "host_occurrence_id": b_at["id"],
        "occurrence_id": a_at["id"],
        "part_id": own["Leaf A"],
        "edge": _edge(new_extrude),
    }
    mate = copy["mates"][0]["mate"]
    assert mate["a"]["signature"]["topo_name"] == f"face:{new_extrude}/cap"
    assert mate["b"]["signature"]["topo_name"] == "face:washer/cap"
    # Nothing the copy stores names anything of the original, but for the ids its
    # faces were first named with, which geometry computes their digests from.
    stored = [
        {key: value for key, value in row.items() if key != "naming_ids"}
        for tree in (a_tree, b_tree)
        for row in tree["features"]
    ]
    text = json.dumps([copy, stored])
    assert [found for found in originals if found in text] == []

    # Editing the copy leaves the original as it was, and deleting the original
    # leaves the copy.
    depth = {**a_tree["features"][1]["feature"]["params"], "distance_mm": 9.0}
    _ok(
        client.patch(
            f"/api/v1/parts/{own['Leaf A']}/features/{new_extrude}",
            json={
                "expected_tree_version": a_tree["tree_version"],
                "feature": {"type": "extrude", "version": 1, "params": depth},
            },
        )
    )
    assert [_tree(client, part) for part in (hinge.a, hinge.b)] == before
    _ok(client.delete(f"/api/v1/assemblies/{hinge.id}"), 204)
    assert _tree(client, own["Leaf B"]) == b_tree
    # A copy of the copy: its faces still go by the first one's names.
    again = _copy(client, copy["assembly"]["id"])
    request = _ok(
        client.get(f"/api/v1/parts/{again['own_parts'][0]['id']}/evaluation-request")
    )
    assert [entry["naming_id"] for entry in request["features"]] == [
        hinge.a_sketch,
        hinge.a_extrude,
    ]


def test_a_link_to_a_deleted_component_stays_broken_in_the_copy(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    _remove(client, hinge.id, hinge.a_at)
    copy = _copy(client, hinge.id)
    assert [part["name"] for part in copy["own_parts"]] == ["Leaf B"]
    tree = _tree(client, copy["own_parts"][0]["id"])
    entity = tree["features"][0]["feature"]["params"]["entities"][0]
    link = entity["projection"]["in_context"]
    assert link["assembly_id"] == copy["assembly"]["id"]
    named = {link["part_id"], link["occurrence_id"], link["host_occurrence_id"]}
    assert named.isdisjoint({hinge.a, hinge.a_at, hinge.b_at})

    # The original's undo brings its leaf back; the copy's link is not it.
    _step(client, hinge.id, "undo")
    assert _tree(client, copy["own_parts"][0]["id"]) == tree


def test_a_copy_keeps_a_rolled_back_part_rolled_back(client: TestClient) -> None:
    hinge = Hinge(client)
    version = _tree(client, hinge.a)["tree_version"]
    _ok(
        client.put(
            f"/api/v1/parts/{hinge.a}/rollback",
            json={
                "rollback_feature_id": hinge.a_sketch,
                "expected_tree_version": version,
            },
        )
    )
    copy = _copy(client, hinge.id)
    tree = _tree(client, copy["own_parts"][0]["id"])
    assert tree["rollback_feature_id"] == tree["features"][0]["id"]


def test_a_link_through_a_sub_assembly_follows_the_copy(client: TestClient) -> None:
    """The leaf follows an edge of a part inside a linked sub-assembly: the
    occurrence is named through the copy's own component."""
    from loft_wire.assemblies import nested_occurrence_id

    bracket = _part(client, "Bracket")
    frame = _design(client, "Frame")
    bracket_at = _place(client, frame, bracket)
    design = _design(client, "Hinge")
    leaf = _new(client, design, "Leaf")
    frame_at = _place(client, design, frame, "assembly")
    nested = nested_occurrence_id(uuid.UUID(frame_at), uuid.UUID(bracket_at))
    link = {
        "assembly_id": design,
        "host_occurrence_id": leaf["instance"]["id"],
        "occurrence_id": str(nested),
        "part_id": bracket,
        "edge": _edge("somewhere"),
    }
    _solid(client, leaf["part"]["id"], {"in_context": link})

    copy = _copy(client, design)
    leaf_at, frame_copy = copy["instances"]
    assert frame_copy["ref_document_id"] == frame
    tree = _tree(client, copy["own_parts"][0]["id"])
    entity = tree["features"][0]["feature"]["params"]["entities"][0]
    found = entity["projection"]["in_context"]
    assert found == {
        **link,
        "assembly_id": copy["assembly"]["id"],
        "host_occurrence_id": leaf_at["id"],
        "occurrence_id": str(
            nested_occurrence_id(uuid.UUID(frame_copy["id"]), uuid.UUID(bracket_at))
        ),
    }


def test_a_link_to_an_own_part_shown_by_a_sub_assembly_stays_on_it(
    client: TestClient,
) -> None:
    """The first leaf is also in a linked frame. The copy's frame shows the
    original leaf, so what names it there keeps the original's ids."""
    from loft_wire.assemblies import nested_occurrence_id

    hinge = Hinge(client)
    frame = _design(client, "Frame")
    inside = _place(client, frame, hinge.a)
    frame_at = _place(client, hinge.id, frame, "assembly")
    nested = str(nested_occurrence_id(uuid.UUID(frame_at), uuid.UUID(inside)))
    pin = _new(client, hinge.id, "Pin")
    link = {
        "assembly_id": hinge.id,
        "host_occurrence_id": pin["instance"]["id"],
        "occurrence_id": nested,
        "part_id": hinge.a,
        "edge": _edge(hinge.a_extrude),
    }
    _solid(client, pin["part"]["id"], {"in_context": link})

    copy = _copy(client, hinge.id)
    own = {part["name"]: part["id"] for part in copy["own_parts"]}
    at = {row["ref_document_id"]: row["id"] for row in copy["instances"]}
    params = _tree(client, own["Pin"])["features"][0]["feature"]["params"]
    assert params["entities"][0]["projection"]["in_context"] == {
        **link,
        "assembly_id": copy["assembly"]["id"],
        "host_occurrence_id": at[own["Pin"]],
        "occurrence_id": str(
            nested_occurrence_id(uuid.UUID(at[frame]), uuid.UUID(inside))
        ),
    }
    # The second leaf's link to the first beside it goes to the copied one.
    params = _tree(client, own["Leaf B"])["features"][0]["feature"]["params"]
    beside = params["entities"][0]["projection"]["in_context"]
    assert beside["part_id"] == own["Leaf A"]


def test_a_new_component_is_numbered_by_what_is_in_the_design(
    client: TestClient,
) -> None:
    design = _design(client, "Hinge")
    first = _new(client, design)
    _remove(client, design, first["instance"]["id"])
    assert _new(client, design)["part"]["name"] == "Part 1"
    assert _new(client, design)["part"]["name"] == "Part 2"


def test_undo_looks_for_each_document_once(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    design, washer = _design(client, "Hinge"), _part(client, "Washer")
    for _ in range(4):
        _place(client, design, washer)
    seen: list[uuid.UUID] = []

    async def counted(
        session: AsyncSession, owner: uuid.UUID, ref: uuid.UUID, kind: str
    ) -> bool:
        seen.append(ref)
        return await referenced_document_exists(session, owner, ref, kind)

    monkeypatch.setattr("documents.assemblies.referenced_document_exists", counted)
    assert len(_step(client, design, "undo")["instances"]) == 3
    assert seen == [uuid.UUID(washer)]


def test_a_copy_of_an_own_part_is_a_part_in_the_list(client: TestClient) -> None:
    hinge = Hinge(client)
    copy = _ok(client.post(f"/api/v1/parts/{hinge.a}/duplicate"), 201)
    assert (copy["name"], copy["design_id"]) == ("Leaf A copy", None)
    assert copy["id"] in [p["id"] for p in _ok(client.get("/api/v1/parts"))["parts"]]
    assert len(_graph(client, hinge.id)["own_parts"]) == 2


# --- who else may use one ---------------------------------------------------------


def test_a_new_screw_is_the_designs_and_an_identical_one_is_used_again(
    client: TestClient,
) -> None:
    """Its own, or one linked from a file, but never one of another design."""
    design = _design(client, "Hinge")
    plate = _new(client, design)["instance"]["id"]
    seam = {"x": 3.3, "y": 0.0, "z": 10.0}
    rim = {
        "subshape_type": "edge",
        "curve": "circle",
        "end_a": seam,
        "end_b": seam,
        "midpoint": {"x": -3.3, "y": 0.0, "z": 10.0},
        "length_mm": 20.734511513692635,
    }

    def insert(design: str, plate: str, length: float = 20.0) -> dict[str, Any]:
        origin = {"instance_id": plate, "kind": "circle_centre", "signature": rim}
        body = {
            "expected_version": _graph(client, design)["doc_version"],
            "fastener": {
                "kind": "socket_head_cap_screw",
                "size": "m6",
                "length_mm": length,
            },
            "holes": [{"origin": origin}],
        }
        made: dict[str, Any] = _ok(
            client.post(f"/api/v1/assemblies/{design}/fasteners", json=body), 201
        )
        return made

    def own(design: str) -> set[str]:
        return {row["id"] for row in _graph(client, design)["own_parts"]}

    lists = "/api/v1/parts", "/api/v1/folders?kind=part"
    before = [_ok(client.get(path)) for path in lists]
    first = insert(design, plate)
    assert first["part_created"] and first["part_id"] in own(design)
    again = insert(design, plate)
    assert (again["part_id"], again["part_created"]) == (first["part_id"], False)
    longer = insert(design, plate, 25.0)
    assert longer["part_id"] != first["part_id"] and longer["part_id"] in own(design)
    # Nothing new in the parts list, nor a folder for it.
    assert [_ok(client.get(path)) for path in lists] == before
    # Undone and inserted again: the same part, not a second one kept beside it.
    _step(client, design, "undo")
    assert insert(design, plate, 25.0)["part_id"] == longer["part_id"]

    other = _design(client, "Frame")
    bar = _new(client, other)["instance"]["id"]
    theirs = insert(other, bar)["part_id"]
    assert theirs != first["part_id"] and theirs in own(other)

    # One from a file, as designs made before this have them: used again, still linked.
    linked = _ok(client.post(f"/api/v1/parts/{theirs}/duplicate"), 201)["id"]
    third = _design(client, "Mount")
    base = _new(client, third)["instance"]["id"]
    _place(client, third, linked)
    kept = _tree(client, linked)
    used = insert(third, base)
    assert (used["part_id"], used["part_created"]) == (linked, False)
    assert linked not in own(third) and _tree(client, linked) == kept


#: Every part route, with a body it accepts, so that what refuses the stranger is
#: whose part it is. A new route has to be added here.
_BODIES: dict[tuple[str, str], Any] = {
    ("DELETE", ""): None,
    ("DELETE", "/features/{feature_id}"): None,
    ("GET", ""): None,
    ("GET", "/body-names"): None,
    ("GET", "/cut-list-request"): None,
    ("GET", "/evaluation-request"): None,
    ("GET", "/features"): None,
    ("GET", "/features/{feature_id}"): None,
    ("GET", "/features/{feature_id}/dependents"): None,
    ("GET", "/features/{feature_id}/shape-request"): None,
    ("GET", "/loft-tree"): None,
    ("GET", "/loft-versions"): None,
    ("GET", "/parameters"): None,
    ("GET", "/ref-names-request"): None,
    ("GET", "/versions"): None,
    ("PATCH", ""): {"name": "Mine", "expected_tree_version": 0},
    ("PATCH", "/features/{feature_id}"): {"expected_tree_version": 0, "name": "Mine"},
    ("PATCH", "/features/{feature_id}/suppress"): {
        "expected_tree_version": 0,
        "suppressed": True,
    },
    ("POST", "/duplicate"): None,
    ("POST", "/features"): {
        "name": "Mine",
        "expected_tree_version": 0,
        "feature": {"type": "sketch", "version": 1, "params": _circle()},
    },
    ("POST", "/features/plugin-updates"): {"expected_tree_version": 0},
    ("POST", "/in-context/resolved"): {"items": []},
    ("POST", "/move"): {"folder_id": None},
    ("POST", "/redo"): {"expected_tree_version": 0},
    ("POST", "/ref-names"): {
        "tree_version": 0,
        "report": {"tree_version": 0, "kernel": "x", "outcomes": []},
    },
    ("POST", "/ref-names/failure"): {"tree_version": 0, "reason": "timeout"},
    ("POST", "/ref-names/revert"): None,
    ("POST", "/undo"): {"expected_tree_version": 0},
    ("POST", "/versions"): {"name": "A"},
    ("POST", "/versions/{seq}/restore"): {"expected_tree_version": 0},
    ("PUT", "/features/order"): {"expected_tree_version": 0, "order": []},
    ("PUT", "/last-evaluation"): {"tree_version": 0, "status": "ok"},
    ("PUT", "/parameters"): {"expected_tree_version": 0, "parameters": []},
    ("PUT", "/rollback"): {"expected_tree_version": 0, "rollback_feature_id": None},
}


def test_no_part_route_lets_another_account_reach_an_own_part(
    client: TestClient,
) -> None:
    hinge = Hinge(client)
    before = _tree(client, hinge.a), _ok(client.get(f"/api/v1/parts/{hinge.a}"))
    prefix = "/api/v1/parts/{part_id}"
    schema = _ok(client.get("/openapi.json"))["paths"]
    routes = {
        (method.upper(), path.removeprefix(prefix))
        for path, methods in schema.items()
        if path.startswith(prefix)
        for method in methods
    }
    assert routes == set(_BODIES)
    params = {"expected_tree_version": 0}
    for (method, tail), body in _BODIES.items():
        path = prefix.format(part_id=hinge.a) + tail.format(
            feature_id=hinge.a_sketch, seq=1
        )
        response = client.request(
            method,
            path,
            json=body,
            params=params if method == "DELETE" else None,
            headers={PRINCIPAL_HEADER: STRANGER},
        )
        assert response.status_code == 404, (method, tail, response.text)
        assert response.json()["error"]["code"] == "part_not_found", (method, tail)
    assert before == (
        _tree(client, hinge.a),
        _ok(client.get(f"/api/v1/parts/{hinge.a}")),
    )
    # Nor by placing it in a design of theirs.
    headers = {PRINCIPAL_HEADER: STRANGER}
    theirs = _ok(
        client.post("/api/v1/assemblies", json={"name": "Mine"}, headers=headers), 201
    )["id"]
    placed = client.post(
        f"/api/v1/assemblies/{theirs}/instances",
        json={
            "expected_version": 0,
            "ref_document_id": hinge.a,
            "ref_document_kind": "part",
            "name": "x",
        },
        headers=headers,
    )
    assert _error(placed, 422)["code"] == "ref_document_not_found"
