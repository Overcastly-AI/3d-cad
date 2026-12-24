"""documents Insert > Fastener (FASTENER-LIBRARY): one part per size, one
instance and one rigid joint per hole, in one write and one undo step.

Runs against SQLite and the real migrated scratch PostgreSQL (conftest.py).
"""

from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "6f3f6b64-0000-4000-8000-0000000000f1"
INTRUDER = "6f3f6b64-0000-4000-8000-0000000000f2"
CAP_SCREW = {"kind": "socket_head_cap_screw", "size": "m6", "length_mm": 20.0}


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
    folders = {
        f["id"]: f["name"] for f in _get(client, "/folders?kind=part")["folders"]
    }
    assert folders[part["folder_id"]] == "Fasteners"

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
    # Renamed and moved to another material, it is still this screw.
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
    assert again["graph"]["instances"][-1]["name"] == "Our M6 screw <1>"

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
        "ISO 4017",
        "ISO 4032",
        "ISO 7089",
    ]
    m6 = next(h for h in catalog["holes"] if h["size"] == "m6")
    assert (m6["clearance_medium_mm"], m6["tapped_min_mm"]) == (6.6, 4.917)
