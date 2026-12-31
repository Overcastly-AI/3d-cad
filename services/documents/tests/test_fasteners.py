"""documents Insert > Fastener (FASTENER-LIBRARY): one part per size, one
instance and one rigid joint per hole, in one write and one undo step.

Runs against SQLite and the real migrated scratch PostgreSQL (conftest.py).
"""

import math
from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000000f1"
INTRUDER = "6f3f6b64-0000-4000-8000-0000000000f2"
CAP_SCREW = {"kind": "socket_head_cap_screw", "size": "m6", "length_mm": 20.0}
COUNTERSUNK = {"kind": "countersunk_screw", "size": "m6", "length_mm": 20.0}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    settings = DocumentsSettings(postgres_url=any_db_url)
    with TestClient(build_app(settings)) as test_client:
        yield test_client


def _headers(owner: str = OWNER) -> dict[str, str]:
    return {PRINCIPAL_HEADER: owner}


def _json(response: Any, status: int) -> Any:
    assert response.status_code == status, response.text
    return response.json()


def _get(client: TestClient, path: str) -> Any:
    return _json(client.get(f"/api/v1{path}", headers=_headers()), 200)


def _post(client: TestClient, path: str, body: dict[str, Any], status: int) -> Any:
    return _json(client.post(f"/api/v1{path}", json=body, headers=_headers()), status)


def _plate(client: TestClient) -> tuple[str, str]:
    """An assembly with one grounded (empty) plate; geometry is not asked."""
    part = _post(client, "/parts", {"name": "Plate"}, 201)["id"]
    assembly = _post(client, "/assemblies", {"name": "Joint"}, 201)["id"]
    plate = _post(
        client,
        f"/assemblies/{assembly}/instances",
        {
            "expected_version": 0,
            "ref_document_id": part,
            "ref_document_kind": "part",
            "name": "Plate <1>",
            "grounded": True,
        },
        201,
    )["instance"]["id"]
    return assembly, plate


def _rim(instance: str, x: float, *, kind: str = "circle_centre") -> dict[str, Any]:
    seam = {"x": x + 3.3, "y": 0.0, "z": 10.0}
    return {
        "instance_id": instance,
        "kind": kind,
        "signature": {
            "subshape_type": "edge",
            "curve": "circle",
            "end_a": seam,
            "end_b": seam,
            "midpoint": {"x": x - 3.3, "y": 0.0, "z": 10.0},
            "length_mm": 20.734511513692635,
        },
    }


def _insert(
    client: TestClient,
    assembly: str,
    holes: list[dict[str, Any]],
    fastener: dict[str, Any] = CAP_SCREW,
    *,
    status: int = 201,
    owner: str = OWNER,
) -> Any:
    version = _get(client, f"/assemblies/{assembly}")["doc_version"]
    return _json(
        client.post(
            f"/api/v1/assemblies/{assembly}/fasteners",
            json={
                "expected_version": version,
                "fastener": fastener,
                "holes": [{"origin": hole} for hole in holes],
            },
            headers=_headers(owner),
        ),
        status,
    )


def test_one_insert_fills_every_hole_from_one_part(client: TestClient) -> None:
    assembly, plate = _plate(client)
    body = _insert(client, assembly, [_rim(plate, 0.0), _rim(plate, 20.0)])

    assert body["part_created"] is True
    part = _get(client, f"/parts/{body['part_id']}")
    assert part["name"] == "ISO 4762 M6 x 20"
    assert part["materials"]["default_material"] == "steel_fastener"
    # It belongs to the assembly: the parts list and its folders stay as they were.
    assert part["folder_id"] is None
    assert [row["id"] for row in body["graph"]["own_parts"]] == [body["part_id"]]
    assert [row["name"] for row in _get(client, "/parts")["parts"]] == ["Plate"]
    assert _get(client, "/folders?kind=part")["folders"] == []

    graph = body["graph"]
    assert graph["doc_version"] == 2
    screws = graph["instances"][1:]
    assert [row["id"] for row in screws] == body["instance_ids"]
    assert [row["name"] for row in screws] == [
        "ISO 4762 M6 x 20 <1>",
        "ISO 4762 M6 x 20 <2>",
    ]
    assert {row["ref_document_id"] for row in screws} == {body["part_id"]}
    for screw, mate, x in zip(screws, graph["mates"], (0.0, 20.0), strict=True):
        joint = mate["mate"]
        assert (joint["type"], joint["motion"]) == ("joint", "rigid")
        assert joint["a"]["instance_id"] == plate
        assert joint["a"]["signature"]["midpoint"]["x"] == x - 3.3
        assert joint["b"]["instance_id"] == screw["id"]
        assert joint["b"]["flip"] is False

    lines = _get(client, f"/assemblies/{assembly}/bom")["lines"]
    assert [(line["name"], line["quantity"]) for line in lines] == [
        ("ISO 4762 M6 x 20", 2),
        ("Plate", 1),
    ]


def test_the_same_size_reuses_the_part_and_another_makes_one(
    client: TestClient,
) -> None:
    assembly, plate = _plate(client)
    first = _insert(client, assembly, [_rim(plate, 0.0)])
    # Renamed, it is still this screw; its one component is renamed with it.
    _json(
        client.patch(
            f"/api/v1/parts/{first['part_id']}",
            json={"name": "Our M6 screw", "expected_tree_version": 1},
            headers=_headers(),
        ),
        200,
    )
    again = _insert(client, assembly, [_rim(plate, 20.0)])
    assert (again["part_id"], again["part_created"]) == (first["part_id"], False)
    assert [row["name"] for row in again["graph"]["instances"]] == [
        "Plate <1>",
        "Our M6 screw <1>",
        "Our M6 screw <2>",
    ]

    longer = _insert(
        client, assembly, [_rim(plate, 40.0)], {**CAP_SCREW, "length_mm": 25.0}
    )
    nut = _insert(
        client, assembly, [_rim(plate, 60.0)], {"kind": "hex_nut", "size": "m6"}
    )
    assert longer["part_created"] and nut["part_created"]
    names = [
        line["name"] for line in _get(client, f"/assemblies/{assembly}/bom")["lines"]
    ]
    assert names == ["ISO 4032 M6", "ISO 4762 M6 x 25", "Our M6 screw", "Plate"]


def test_it_is_one_undo_step_and_the_part_is_kept_for_next_time(
    client: TestClient,
) -> None:
    assembly, plate = _plate(client)
    body = _insert(client, assembly, [_rim(plate, 0.0), _rim(plate, 20.0)])
    undone = _post(
        client,
        f"/assemblies/{assembly}/undo",
        {"expected_version": body["graph"]["doc_version"]},
        200,
    )
    assert (len(undone["instances"]), undone["mates"]) == (1, [])
    again = _insert(client, assembly, [_rim(plate, 0.0)])
    assert (again["part_id"], again["part_created"]) == (body["part_id"], False)


def test_the_part_and_the_assembly_say_it_is_a_fastener(client: TestClient) -> None:
    assembly, plate = _plate(client)
    body = _insert(client, assembly, [_rim(plate, 0.0)])
    tree = _get(client, f"/parts/{body['part_id']}/features")
    assert tree["fastener"]["designation"] == "ISO 4762 M6 x 20"
    assert tree["fastener"]["thread"]["z_min_mm"] == -20.0

    request = _get(client, f"/assemblies/{assembly}/evaluation-request")
    bare, screw = request["instances"]
    assert "fastener" not in bare
    assert screw["fastener"] == tree["fastener"]
    assert screw["materials"]["default_material"] == "steel_fastener"
    # The stored part and the preview build the same features.
    preview = _post(client, "/fasteners/preview", CAP_SCREW, 200)
    assert [f["feature"]["type"] for f in screw["features"]] == [
        f["feature"]["type"] for f in preview["instance"]["features"]
    ]
    assert preview["instance"]["fastener"] == tree["fastener"]

    # Cut into, it is the user's own part, and no longer reused.
    _post(
        client,
        f"/parts/{body['part_id']}/features",
        {
            "expected_tree_version": tree["tree_version"],
            "name": "Sketch",
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": [],
                    "constraints": [],
                },
            },
        },
        201,
    )
    assert "fastener" not in _get(client, f"/parts/{body['part_id']}/features")
    again = _insert(client, assembly, [_rim(plate, 20.0)])
    assert again["part_created"] is True
    assert _get(client, f"/parts/{again['part_id']}")["name"] == "ISO 4762 M6 x 20 (2)"


def test_a_fastener_sized_by_a_formula_is_not_reused(client: TestClient) -> None:
    """It is an M6 x 20 only until its parameter changes, which would then
    resize every screw inserted onto it."""
    assembly, plate = _plate(client)
    part = _post(client, "/parts", {"name": "My screw"}, 201)["id"]
    _json(
        client.put(
            f"/api/v1/parts/{part}/parameters",
            json={
                "expected_tree_version": 0,
                "parameters": [
                    {
                        "id": "6f3f6b64-0000-4000-8000-0000000000a1",
                        "name": "reach",
                        "expression": "20 mm",
                        "unit": "length",
                    }
                ],
            },
            headers=_headers(),
        ),
        200,
    )
    version = _get(client, f"/parts/{part}/features")["tree_version"]
    _post(
        client,
        f"/parts/{part}/features",
        {
            "expected_tree_version": version,
            "name": "Fastener",
            "feature": {
                "type": "custom",
                "version": 1,
                "params": {
                    "plugin_id": "loft.fastener",
                    "plugin_version": "1.0.0",
                    "inputs": CAP_SCREW,
                },
                "expressions": {"/inputs/length_mm": "reach"},
            },
        },
        201,
    )
    tree = _get(client, f"/parts/{part}/features")
    assert tree["fastener"]["designation"] == "ISO 4762 M6 x 20"

    inserted = _insert(client, assembly, [_rim(plate, 0.0)])
    assert inserted["part_created"] is True
    assert inserted["part_id"] != part


def test_the_size_of_a_library_part_cannot_be_edited(client: TestClient) -> None:
    assembly, plate = _plate(client)
    part = _insert(client, assembly, [_rim(plate, 0.0)])["part_id"]
    tree = _get(client, f"/parts/{part}/features")
    (row,) = tree["features"]
    edited = {**row["feature"], "params": {**row["feature"]["params"]}}
    edited["params"]["inputs"] = {**edited["params"]["inputs"], "length_mm": 25.0}

    def save(feature: dict[str, Any]) -> Any:
        return client.patch(
            f"/api/v1/parts/{part}/features/{row['id']}",
            json={"expected_tree_version": tree["tree_version"], "feature": feature},
            headers=_headers(),
        )

    assert _json(save(edited), 422)["error"]["code"] == "fastener_read_only"
    _json(save(row["feature"]), 200)  # an unchanged save is no edit


@pytest.mark.parametrize(
    ("holes", "fastener", "code"),
    [
        ([], CAP_SCREW, "validation_error"),
        (["face_centre"], CAP_SCREW, "validation_error"),
        (["circle_centre"], {**CAP_SCREW, "length_mm": 21.0}, "validation_error"),
        (["elsewhere"], CAP_SCREW, "mate_instance_unknown"),
    ],
)
def test_a_refused_insert_writes_nothing(
    client: TestClient, holes: list[str], fastener: dict[str, Any], code: str
) -> None:
    assembly, plate = _plate(client)
    before = _get(client, f"/assemblies/{assembly}")
    origins = [
        _rim(OWNER, 0.0) if kind == "elsewhere" else _rim(plate, 0.0, kind=kind)
        for kind in holes
    ]
    body = _insert(client, assembly, origins, fastener, status=422)
    assert body["error"]["code"] == code
    assert _get(client, f"/assemblies/{assembly}") == before
    assert [p["name"] for p in _get(client, "/parts")["parts"]] == ["Plate"]


def test_an_insert_past_the_instance_limit_is_refused(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from documents import fasteners

    monkeypatch.setattr(fasteners, "MAX_ASSEMBLY_INSTANCES", 2)
    assembly, plate = _plate(client)
    body = _insert(client, assembly, [_rim(plate, 0.0), _rim(plate, 20.0)], status=422)
    assert body["error"]["code"] == "instance_limit_exceeded"


WHOLE = {"head_washer": True, "nut": True, "nut_washer": True}


def _insert_stack(
    client: TestClient,
    assembly: str,
    holes: list[dict[str, Any]],
    stack: dict[str, bool],
    *,
    status: int = 201,
    **extra: Any,
) -> Any:
    version = _get(client, f"/assemblies/{assembly}")["doc_version"]
    return _post(
        client,
        f"/assemblies/{assembly}/fasteners",
        {
            "expected_version": version,
            "fastener": CAP_SCREW,
            "stack": stack,
            "holes": holes,
            **extra,
        },
        status,
    )


def test_a_stack_is_jointed_to_both_sides_of_its_hole(client: TestClient) -> None:
    """Head side on the picked rim, nut side on the far one, each member off
    its plate by the washer under it (ISO 7089 M6 is 1.6 thick)."""
    assembly, plate = _plate(client)
    near, far = _rim(plate, 0.0), _rim(plate, 50.0)
    body = _insert_stack(client, assembly, [{"origin": near, "far": far}], WHOLE)
    graph = body["graph"]
    names = [row["name"] for row in graph["instances"][1:]]
    assert names == [
        "ISO 4762 M6 x 20 <1>",
        "ISO 7089 M6 <1>",
        "ISO 7089 M6 <2>",
        "ISO 4032 M6 <1>",
    ]
    assert body["instance_ids"] == [row["id"] for row in graph["instances"][1:]]
    joints = [mate["mate"] for mate in graph["mates"]]
    assert [(j["fastener"]["role"], j["offset_mm"]) for j in joints] == [
        ("screw", 1.6),
        ("head_washer", 0.0),
        ("nut_washer", 0.0),
        ("nut", 1.6),
    ]
    assert len({j["fastener"]["stack_id"] for j in joints}) == 1
    assert [j["a"]["signature"]["midpoint"]["x"] for j in joints] == [
        -3.3,
        -3.3,
        46.7,
        46.7,
    ]
    lines = _get(client, f"/assemblies/{assembly}/bom")["lines"]
    assert [(line["name"], line["quantity"]) for line in lines] == [
        ("ISO 4032 M6", 1),
        ("ISO 4762 M6 x 20", 1),
        ("ISO 7089 M6", 2),
        ("Plate", 1),
    ]
    undone = _post(
        client,
        f"/assemblies/{assembly}/undo",
        {"expected_version": graph["doc_version"]},
        200,
    )
    assert (len(undone["instances"]), undone["mates"]) == (1, [])


def test_a_lone_fastener_joint_is_stored_as_it_always_was(client: TestClient) -> None:
    assembly, plate = _plate(client)
    graph = _insert(client, assembly, [_rim(plate, 0.0)])["graph"]
    assert "fastener" not in graph["mates"][0]["mate"]


def test_a_stack_is_repeated_at_every_hole_as_one_group(client: TestClient) -> None:
    assembly, plate = _plate(client)
    body = _insert_stack(
        client,
        assembly,
        [{"origin": _rim(plate, 0.0), "far": _rim(plate, 50.0), "every_hole": True}],
        WHOLE,
        driven_counts=[6],
    )
    (pattern,) = body["graph"]["patterns"]
    assert pattern["pattern"]["seed_instance_ids"] == body["instance_ids"]
    assert pattern["pattern"]["seed_hole"]["instance_id"] == plate
    undone = _post(
        client,
        f"/assemblies/{assembly}/undo",
        {"expected_version": body["graph"]["doc_version"]},
        200,
    )
    assert (len(undone["instances"]), undone.get("patterns", [])) == (1, [])


def test_the_only_hole_of_its_kind_makes_no_pattern(client: TestClient) -> None:
    assembly, plate = _plate(client)
    hole = {"origin": _rim(plate, 0.0), "every_hole": True}
    body = _insert_stack(client, assembly, [hole], {}, driven_counts=[1])
    assert body["graph"].get("patterns", []) == []


def test_a_repeated_stack_past_the_instance_limit_is_refused(
    client: TestClient,
) -> None:
    assembly, plate = _plate(client)
    hole = {"origin": _rim(plate, 0.0), "far": _rim(plate, 50.0), "every_hole": True}
    body = _insert_stack(
        client, assembly, [hole], WHOLE, status=422, driven_counts=[200]
    )
    assert body["error"]["code"] == "assembly_too_large"
    assert len(_get(client, f"/assemblies/{assembly}")["instances"]) == 1


@pytest.mark.parametrize(
    ("stack", "extra"),
    [
        ({"nut": True}, {}),  # no far side given
        ({"nut_washer": True}, {}),  # nothing to hold it
        ({"head_washer": True}, {"fastener": {"kind": "hex_nut", "size": "m6"}}),
        ({"head_washer": True}, {"fastener": COUNTERSUNK}),  # bears on its cone
    ],
)
def test_a_stack_that_cannot_be_built_is_refused(
    client: TestClient, stack: dict[str, bool], extra: dict[str, Any]
) -> None:
    assembly, plate = _plate(client)
    hole = {"origin": _rim(plate, 0.0)}
    body = _insert_stack(client, assembly, [hole], stack, status=422, **extra)
    assert body["error"]["code"] == "validation_error"


def test_libraries_are_per_owner(client: TestClient) -> None:
    assembly, plate = _plate(client)
    _insert(client, assembly, [_rim(plate, 0.0)], owner=INTRUDER, status=404)
    mine = _insert(client, assembly, [_rim(plate, 0.0)])["part_id"]

    theirs = client.post(
        "/api/v1/assemblies", json={"name": "Theirs"}, headers=_headers(INTRUDER)
    ).json()["id"]
    part = client.post(
        "/api/v1/parts", json={"name": "Plate"}, headers=_headers(INTRUDER)
    ).json()["id"]
    other = client.post(
        f"/api/v1/assemblies/{theirs}/instances",
        json={
            "expected_version": 0,
            "ref_document_id": part,
            "ref_document_kind": "part",
            "name": "Plate <1>",
        },
        headers=_headers(INTRUDER),
    ).json()["instance"]["id"]
    response = client.post(
        f"/api/v1/assemblies/{theirs}/fasteners",
        json={
            "expected_version": 1,
            "fastener": CAP_SCREW,
            "holes": [{"origin": _rim(other, 0.0)}],
        },
        headers=_headers(INTRUDER),
    )
    assert _json(response, 201)["part_id"] != mine


def test_the_catalogue(client: TestClient) -> None:
    catalog = _get(client, "/fasteners")
    assert [t["standard"] for t in catalog["types"]] == [
        "ISO 4762",
        "ISO 10642",
        "ISO 4017",
        "ISO 4032",
        "ISO 7089",
    ]
    m6 = next(h for h in catalog["holes"] if h["size"] == "m6")
    assert (m6["clearance_medium_mm"], m6["tapped_min_mm"]) == (6.6, 4.917)


# --- change in place (FASTENER-RESIZE) ------------------------------------------------

M8 = {"kind": "socket_head_cap_screw", "size": "m8", "length_mm": 40.0}


def _edit(
    client: TestClient,
    assembly: str,
    targets: list[dict[str, Any]],
    fastener: dict[str, Any],
    stack: dict[str, bool] | None = None,
    *,
    status: int = 200,
    preview: bool = False,
) -> Any:
    path = f"/api/v1/assemblies/{assembly}/fasteners"
    body = {
        "expected_version": _get(client, f"/assemblies/{assembly}")["doc_version"],
        "fastener": fastener,
        "stack": stack,
        "targets": targets,
    }
    send = client.post if preview else client.patch
    return _json(
        send(
            f"{path}/edit-preview" if preview else path, json=body, headers=_headers()
        ),
        status,
    )


def _patterned_stack(client: TestClient) -> tuple[str, str, Any]:
    assembly, plate = _plate(client)
    hole = {"origin": _rim(plate, 0.0), "far": _rim(plate, 50.0), "every_hole": True}
    body = _insert_stack(client, assembly, [hole], WHOLE, driven_counts=[6])
    return assembly, plate, body


def _bom(client: TestClient, assembly: str, pattern: str) -> dict[str, int]:
    query = f"?pattern_count={pattern}:6"
    lines = _get(client, f"/assemblies/{assembly}/bom{query}")["lines"]
    return {line["name"]: line["quantity"] for line in lines}


def test_a_resized_stack_keeps_its_instances_pattern_and_joints(
    client: TestClient,
) -> None:
    assembly, plate, inserted = _patterned_stack(client)
    ids = inserted["instance_ids"]
    before = inserted["graph"]
    body = _edit(client, assembly, [{"instance_id": ids[0]}], M8, WHOLE)
    graph = body["graph"]

    assert body["instance_ids"] == ids
    assert [row["id"] for row in graph["instances"]] == [plate, *ids]
    assert [row["name"] for row in graph["instances"][1:]] == [
        "ISO 4762 M8 x 40 <1>",
        "ISO 7089 M8 <1>",
        "ISO 7089 M8 <2>",
        "ISO 4032 M8 <1>",
    ]
    assert graph["patterns"] == before["patterns"]
    for old, new in zip(before["mates"], graph["mates"], strict=True):
        assert new["id"] == old["id"]
        assert new["mate"]["a"] == old["mate"]["a"]
        assert new["mate"]["fastener"] == old["mate"]["fastener"]
        assert new["mate"]["offset_mm"] == old["mate"]["offset_mm"]  # both 1.6
    # The seat circles are the new sizes' (shank, bore, bore, minor diameter).
    assert [m["mate"]["b"]["signature"]["end_a"]["x"] for m in graph["mates"]] == [
        4.0,
        4.2,
        4.2,
        pytest.approx(3.3235),
    ]
    assert _bom(client, assembly, graph["patterns"][0]["id"]) == {
        "Plate": 1,
        "ISO 4762 M8 x 40": 6,
        "ISO 7089 M8": 12,
        "ISO 4032 M8": 6,
    }

    undone = _post(
        client,
        f"/assemblies/{assembly}/undo",
        {"expected_version": graph["doc_version"]},
        200,
    )
    for part in ("instances", "mates", "patterns"):
        assert undone[part] == before[part]


def test_a_linked_screw_is_changed_in_the_design_and_never_in_its_file(
    client: TestClient,
) -> None:
    """A screw placed from a file, as every one was before designs owned theirs: another
    size is a part of the design's own, and the file stays as it is."""
    first, plate = _plate(client)
    made = _insert(client, first, [_rim(plate, 0.0)])["part_id"]
    screw = _post(client, f"/parts/{made}/duplicate", {}, 201)["id"]
    assembly = _post(client, "/assemblies", {"name": "Older"}, 201)["id"]
    ids = [
        _post(
            client,
            f"/assemblies/{assembly}/instances",
            {
                "expected_version": n,
                "ref_document_id": screw,
                "ref_document_kind": "part",
                "name": f"ISO 4762 M6 x 20 <{n + 1}>",
            },
            201,
        )["instance"]["id"]
        for n in range(2)
    ]

    def file() -> list[Any]:
        return [_get(client, f"/parts/{screw}{at}") for at in ("", "/features")]

    before = file()
    graph = _edit(client, assembly, [{"instance_id": ids[0]}], M8)["graph"]
    changed, kept = (row["ref_document_id"] for row in graph["instances"])
    assert (kept, file()) == (screw, before)
    assert [row["id"] for row in graph["own_parts"]] == [changed]
    # And back again: the file's screw is still in the design, so it is that one.
    graph = _edit(client, assembly, [{"instance_id": ids[0]}], CAP_SCREW)["graph"]
    assert [row["ref_document_id"] for row in graph["instances"]] == [screw, screw]
    assert file() == before


def test_a_drawings_item_numbers_survive_an_edit(client: TestClient) -> None:
    """The drawing's parts list, and so its balloons: the edited screw keeps its
    item number under its new name."""
    assembly, _, body = _patterned_stack(client)
    drawing = _post(client, "/drawings", {"name": "Joint"}, 201)["id"]
    sheet = _post(
        client,
        f"/drawings/{drawing}/sheets",
        {"expected_version": 0, "name": "Sheet 1"},
        201,
    )
    view = {
        "expected_version": sheet["doc_version"],
        "ref_document_id": assembly,
        "ref_document_kind": "assembly",
        "projection": "front",
        "position": {"x_mm": 50.0, "y_mm": 50.0},
    }
    path = f"/drawings/{drawing}/sheets/{sheet['sheet']['id']}/views"
    _post(client, path, view, 201)

    def items() -> list[tuple[int, str]]:
        lines = _get(client, f"/drawings/{drawing}/bom")["lines"]
        return [(line["item_number"], line["name"]) for line in lines]

    hardware = ["ISO 7089 M6", "ISO 4032 M6"]
    assert items() == list(enumerate(["Plate", "ISO 4762 M6 x 20", *hardware], 1))
    longer = {**CAP_SCREW, "length_mm": 25.0}
    targets = [{"instance_id": body["instance_ids"][0]}]
    _edit(client, assembly, targets, longer, WHOLE)
    assert items() == list(enumerate(["Plate", "ISO 4762 M6 x 25", *hardware], 1))
    assert len(_get(client, f"/drawings/{drawing}")["sheets"][0]["views"]) == 1


def test_what_else_is_picked_on_a_fastener_follows_it(client: TestClient) -> None:
    """A mate on another face of the screw names the feature that made it: the
    same feature of the new part. A pick on its seat circle is the new circle."""
    assembly, plate = _plate(client)
    inserted = _insert(client, assembly, [_rim(plate, 0.0)])
    (screw,) = inserted["instance_ids"]
    old = _get(client, f"/parts/{inserted['part_id']}/features")["features"][0]
    socket = next(
        m for m in old["feature"]["params"]["expansion"] if m["role"] == "socket"
    )
    top = {
        "instance_id": screw,
        "signature": {
            "subshape_type": "face",
            "surface": "plane",
            "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
            "centroid": {"x": 0.0, "y": 0.0, "z": 3.0},
            "area_mm2": 21.65,
            "topo_name": f"{socket['id']}:cap_end",
        },
    }
    face = {**top, "instance_id": plate}
    face["signature"] = {**top["signature"], "topo_name": None}
    seat = inserted["graph"]["mates"][0]["mate"]["b"]
    axis = {"instance_id": screw, "signature": seat["signature"]}
    hole = {"instance_id": plate, "signature": _rim(plate, 20.0)["signature"]}
    for mate in (
        {"type": "distance", "a": top, "b": face, "distance_mm": 5.0},
        {"type": "concentric", "a": axis, "b": hole},
    ):
        version = _get(client, f"/assemblies/{assembly}")["doc_version"]
        _post(
            client,
            f"/assemblies/{assembly}/mates",
            {"expected_version": version, "mate": mate},
            201,
        )
    graph = _edit(client, assembly, [{"instance_id": screw}], M8)["graph"]
    part_id = graph["instances"][1]["ref_document_id"]
    new = _get(client, f"/parts/{part_id}/features")["features"][0]
    renamed = next(
        m for m in new["feature"]["params"]["expansion"] if m["role"] == "socket"
    )
    assert renamed["id"] != socket["id"]
    _, distance, concentric = [row["mate"] for row in graph["mates"]]
    assert distance["a"]["signature"]["topo_name"] == f"{renamed['id']}:cap_end"
    assert distance["b"]["instance_id"] == plate
    assert concentric["a"]["signature"]["end_a"]["x"] == 4.0
    assert concentric["b"]["signature"]["end_a"]["x"] == 23.3


def test_washers_and_a_nut_can_be_added_and_taken_away(client: TestClient) -> None:
    assembly, plate = _plate(client)
    hole = {"origin": _rim(plate, 0.0), "every_hole": True}
    inserted = _insert_stack(client, assembly, [hole], {}, driven_counts=[6])
    (screw,) = inserted["instance_ids"]
    target = {"instance_id": screw}

    refused = _edit(client, assembly, [target], CAP_SCREW, WHOLE, status=422)
    assert refused["error"]["code"] == "fastener_edit_no_far_side"

    full = _edit(
        client,
        assembly,
        [{**target, "far": _rim(plate, 50.0)}],
        CAP_SCREW,
        WHOLE,
    )
    graph = full["graph"]
    assert full["instance_ids"][0] == screw
    seeds = graph["patterns"][0]["pattern"]["seed_instance_ids"]
    assert seeds == full["instance_ids"]
    assert [
        (m["mate"]["fastener"]["role"], m["mate"]["offset_mm"]) for m in graph["mates"]
    ] == [("screw", 1.6), ("head_washer", 0.0), ("nut_washer", 0.0), ("nut", 1.6)]

    # The nut keeps its side; only the washers go.
    graph = _edit(client, assembly, [target], CAP_SCREW, {"nut": True})["graph"]
    assert [row["name"] for row in graph["instances"]] == [
        "Plate <1>",
        "ISO 4762 M6 x 20 <1>",
        "ISO 4032 M6 <1>",
    ]
    assert [
        (m["mate"]["fastener"]["role"], m["mate"]["offset_mm"]) for m in graph["mates"]
    ] == [("screw", 0.0), ("nut", 0.0)]
    assert len(graph["patterns"][0]["pattern"]["seed_instance_ids"]) == 2

    alone = _edit(client, assembly, [target], CAP_SCREW)["graph"]
    assert alone["patterns"][0]["pattern"]["seed_instance_ids"] == [screw]
    assert "fastener" not in alone["mates"][0]["mate"]


def test_the_edit_keeps_what_the_user_set(client: TestClient) -> None:
    """A name of their own, and a gap added on the joint."""
    assembly, plate = _plate(client)
    inserted = _insert(client, assembly, [_rim(plate, 0.0), _rim(plate, 20.0)])
    first, second = inserted["instance_ids"]
    _json(
        client.patch(
            f"/api/v1/assemblies/{assembly}/instances/{first}",
            json={"expected_version": 2, "name": "Clamp screw"},
            headers=_headers(),
        ),
        200,
    )
    _json(
        client.patch(
            f"/api/v1/assemblies/{assembly}/mates/{inserted['graph']['mates'][0]['id']}",
            json={"expected_version": 3, "offset_mm": 0.5},
            headers=_headers(),
        ),
        200,
    )
    targets = [{"instance_id": first}, {"instance_id": second}]
    graph = _edit(client, assembly, targets, M8, {"head_washer": True})["graph"]
    assert [row["name"] for row in graph["instances"][1:]] == [
        "Clamp screw",
        "ISO 4762 M8 x 40 <1>",
        "ISO 7089 M8 <1>",
        "ISO 7089 M8 <2>",
    ]
    assert [m["mate"]["offset_mm"] for m in graph["mates"]] == [2.1, 1.6, 0.0, 0.0]


def _csk_rim(instance: str, x: float, diameter: float) -> dict[str, Any]:
    rim = _rim(instance, x)
    seam = {"x": x + diameter / 2, "y": 0.0, "z": 10.0}
    rim["signature"] |= {
        "end_a": seam,
        "end_b": seam,
        "midpoint": {"x": x - diameter / 2, "y": 0.0, "z": 10.0},
        "length_mm": math.pi * diameter,
    }
    return rim


def _seats(graph: Any) -> list[tuple[float, bool]]:
    joints = [row["mate"] for row in graph["mates"]]
    return [(round(j["offset_mm"], 9), j["b"]["flip"]) for j in joints]


def test_a_countersunk_head_sits_as_deep_as_its_countersink(
    client: TestClient,
) -> None:
    """An M6 head is a 90 degree cone, 13.44 across its top: flush in a
    countersink that wide, 0.5 proud of one 1 mm narrower. Its seat circle is
    the edge of its top, which faces up, so that side of the joint is turned."""
    assembly, plate = _plate(client)
    holes = [_csk_rim(plate, 0.0, 13.44), _csk_rim(plate, 30.0, 12.44)]
    graph = _insert(client, assembly, holes, COUNTERSUNK)["graph"]
    assert _seats(graph) == [(0.0, True), (0.5, True)]

    # As a cap screw each stands on the face; back again, each in its cone.
    targets = [{"instance_id": row["id"]} for row in graph["instances"][1:]]
    capped = _edit(client, assembly, targets, CAP_SCREW, {"head_washer": True})
    screws = [row for row in _seats(capped["graph"]) if row != (0.0, False)]
    assert screws == [(1.6, False), (1.6, False)]
    again = _edit(client, assembly, targets, COUNTERSUNK)["graph"]
    assert _seats(again) == [(0.0, True), (0.5, True)]
    assert [row["id"] for row in again["instances"]] == [
        row["id"] for row in graph["instances"]
    ]
    # Another size of the same type: M5 is 11.2 across, so it sinks.
    small = {"kind": "countersunk_screw", "size": "m5", "length_mm": 20.0}
    assert _seats(_edit(client, assembly, targets, small)["graph"]) == [
        (-1.12, True),
        (-0.62, True),
    ]


def test_a_resized_countersink_seats_the_new_screw_flush(client: TestClient) -> None:
    """The countersink was opened up from M6 to M8 since: the edit names the rim
    as it is now, and an M8 head (17.92 across) is flush in it."""
    assembly, plate = _plate(client)
    old = _insert(client, assembly, [_csk_rim(plate, 0.0, 13.44)], COUNTERSUNK)
    target = {
        "instance_id": old["instance_ids"][0],
        "origin": _csk_rim(plate, 0.0, 17.92),
    }
    m8 = {"kind": "countersunk_screw", "size": "m8", "length_mm": 30.0}
    assert _seats(_edit(client, assembly, [target], m8)["graph"]) == [(0.0, True)]


def _grouped(client: TestClient, group: str, count: int) -> tuple[str, Any]:
    """*count* screws that one pattern or mirror repeats, and the edit that
    gives each two washers and a nut."""
    assembly, plate = _plate(client)
    rims = [_rim(plate, 20.0 * i) for i in range(count)]
    inserted = _insert(client, assembly, rims)
    ids = inserted["instance_ids"]
    plane = {"kind": "origin_plane", "plane": "zx", "offset_mm": -50}
    params: dict[str, Any] = (
        {"seed_instance_ids": ids, "plane": plane}
        if group == "mirror"
        else {
            "type": "linear",
            "seed_instance_ids": ids,
            "direction": {"kind": "origin_axis", "axis": "y"},
            "count": 2,
            "spacing_mm": 30,
        }
    )
    body = {"expected_version": inserted["graph"]["doc_version"], group: params}
    _post(client, f"/assemblies/{assembly}/{group}s", body, 201)
    targets = [
        {"instance_id": screw, "far": _rim(plate, 1000.0 + 20.0 * i)}
        for i, screw in enumerate(ids)
    ]
    return assembly, targets


@pytest.mark.parametrize("group", ["mirror", "pattern"])
def test_an_edit_past_a_groups_limit_is_refused(client: TestClient, group: str) -> None:
    """13 screws with two washers and a nut each are 52 seeds; one pattern or
    mirror holds 50. Stored, the assembly could not be read again."""
    assembly, targets = _grouped(client, group, 13)
    before = _get(client, f"/assemblies/{assembly}")
    for preview in (True, False):
        refused = _edit(
            client, assembly, targets, CAP_SCREW, WHOLE, status=422, preview=preview
        )
        assert refused["error"]["code"] == "fastener_edit_too_many_seeds"
        assert f"A {group} repeats at most 50 components" in refused["error"]["message"]
    assert _get(client, f"/assemblies/{assembly}") == before
    # Twelve are 48.
    _edit(client, assembly, targets[:12], CAP_SCREW, WHOLE)
    after = _get(client, f"/assemblies/{assembly}")
    assert len(after[f"{group}s"][0][group]["seed_instance_ids"]) == 49


def test_an_edit_cannot_push_a_joint_past_its_limit(client: TestClient) -> None:
    assembly, plate = _plate(client)
    graph = _insert(client, assembly, [_rim(plate, 0.0)])["graph"]
    screw, mate = graph["instances"][1]["id"], graph["mates"][0]
    moved = client.patch(
        f"/api/v1/assemblies/{assembly}/mates/{mate['id']}",
        headers=_headers(),
        json={"expected_version": graph["doc_version"], "offset_mm": 100_000.0},
    )
    assert moved.status_code == 200, moved.text
    refused = _edit(
        client,
        assembly,
        [{"instance_id": screw}],
        CAP_SCREW,
        {"head_washer": True},
        status=422,
    )
    assert refused["error"]["code"] == "fastener_edit_offset_too_large"
    _get(client, f"/assemblies/{assembly}")


def test_an_edit_preview_stores_nothing(client: TestClient) -> None:
    assembly, _, inserted = _patterned_stack(client)
    screw = inserted["instance_ids"][0]
    parts = _get(client, "/parts")
    graph = _get(client, f"/assemblies/{assembly}")
    preview = _edit(
        client, assembly, [{"instance_id": screw}], M8, {"nut": True}, preview=True
    )
    assert _get(client, "/parts") == parts
    assert _get(client, f"/assemblies/{assembly}") == graph
    # What the edit then writes is what the preview evaluated.
    _edit(client, assembly, [{"instance_id": screw}], M8, {"nut": True})
    written = _get(client, f"/assemblies/{assembly}/evaluation-request")

    def shape(request: Any) -> Any:
        return (
            [
                (i["instance_id"], i["name"], i["fastener"]["designation"])
                for i in request["instances"]
                if "fastener" in i
            ],
            request["mates"],
            request["patterns"],
        )

    assert shape(preview["request"]) == shape(written)
    assert preview["instance_ids"] == [inserted["instance_ids"][i] for i in (0, 3)]


def test_only_a_fastener_is_edited(client: TestClient) -> None:
    assembly, plate, inserted = _patterned_stack(client)
    washer = inserted["instance_ids"][1]
    for instance, code in (
        (plate, "fastener_edit_not_a_fastener"),
        (washer, "fastener_edit_not_the_screw"),
    ):
        body = _edit(client, assembly, [{"instance_id": instance}], M8, status=422)
        assert body["error"]["code"] == code
    missing = _edit(client, assembly, [{"instance_id": OWNER}], M8, status=404)
    assert missing["error"]["code"] == "instance_not_found"
