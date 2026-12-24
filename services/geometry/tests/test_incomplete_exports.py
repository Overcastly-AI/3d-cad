"""An incomplete part never leaves Loft looking whole, and a repair is exact
(docs/RESEARCH.md §39).

Every export route says that features are missing, for a script as much as for the
app: a header, the filename, and on a drawing a line on the sheet itself. And a
feature broken and then repaired gives back the same part: face names, drawing
dimensions and mated positions, with whatever the failure left in the cache.
"""

from __future__ import annotations

import copy
import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from geometry.drawing_store import configure_drawing_artifact_store
from geometry.features.tree import reset_rebuild_cache
from geometry.main import app
from loft_wire.incomplete import INCOMPLETE_HEADER, partial_filename
from loft_wire.omitted_occurrences import decode_omitted_header

ROOT = Path(__file__).resolve().parent.parent
PLATE = ROOT / "goldens" / "failed-boss-slot-builds-rounds-wait-80x60x10"
MISSING = str(uuid.UUID(int=0xDEAD))

client = TestClient(app)
Json = dict[str, Any]


@pytest.fixture(autouse=True)
def _cold_stores() -> Iterator[None]:
    reset_rebuild_cache()
    configure_drawing_artifact_store(None, "loft-test")
    yield
    reset_rebuild_cache()
    configure_drawing_artifact_store(None, "loft-test")


def _json(path: Path) -> Json:
    return json.loads(path.read_text(encoding="utf-8"))


def _post(path: str, body: Json) -> Any:
    response = client.post(f"/api/v1{path}", json=body)
    assert response.status_code == 200, response.text
    return response


def _whole(tree: Json) -> Json:
    """The plate golden without its failing boss (and what waits for it)."""
    out = copy.deepcopy(tree)
    refused = {r["feature_id"] for r in _json(PLATE / "expected.json")["refusals"]}
    out["features"] = [f for f in out["features"] if f["id"] not in refused]
    return out


def _named_parts(response: Any) -> list[str]:
    parts = decode_omitted_header(response.headers[INCOMPLETE_HEADER]).parts
    assert {p.code for p in parts} == {"part_incomplete"}
    return [p.name for p in parts]


@pytest.mark.parametrize("fmt", ["step", "stl", "3mf", "glb"])
def test_a_part_file_says_it_is_incomplete(fmt: str) -> None:
    tree = {**_json(PLATE / "model.json"), "format": fmt, "name": "Bracket"}
    short = _post("/export/tree", tree)
    assert _named_parts(short) == ["Bracket"]
    assert f'"bracket-partial.{fmt}"' in short.headers["content-disposition"]
    full = _post("/export/tree", _whole(tree))
    assert INCOMPLETE_HEADER not in full.headers
    assert f'"bracket.{fmt}"' in full.headers["content-disposition"]


def _assembly(features: list[Json]) -> Json:
    here = {
        "position": {"x": 0, "y": 0, "z": 0},
        "rotation": {"x": 0, "y": 0, "z": 0, "w": 1},
    }
    return {
        "assembly_id": str(uuid.UUID(int=7)),
        "version": 1,
        "instances": [
            {
                "instance_id": str(uuid.UUID(int=9)),
                "part_key": f"{uuid.UUID(int=8)}@1",
                "name": "Bracket <1>",
                "features": features,
                "placement": here,
                "grounded": True,
            }
        ],
        "mates": [],
    }


@pytest.mark.parametrize("fmt", ["step", "stl", "3mf", "glb"])
def test_an_assembly_file_names_its_incomplete_parts(fmt: str) -> None:
    tree = _json(PLATE / "model.json")
    more = {"format": fmt, "name": "Mount"}
    short = _post("/assembly/export", {**_assembly(tree["features"]), **more})
    assert _named_parts(short) == ["Bracket"]
    assert f'"mount-partial.{fmt}"' in short.headers["content-disposition"]
    full = _post("/assembly/export", {**_assembly(_whole(tree)["features"]), **more})
    assert INCOMPLETE_HEADER not in full.headers
    assert f'"mount.{fmt}"' in full.headers["content-disposition"]


def _drawing(tree: Json, fmt: str, *, assembly: bool = False) -> Json:
    scale = {"numerator": 1, "denominator": 1}
    body: Json = {
        "part_id": tree["part_id"],
        "tree_version": 1,
        "features": [] if assembly else tree["features"],
        "views": ["top"],
        "scale": scale,
        "dimensions": [],
        "layout": {
            "size": "A4",
            "orientation": "landscape",
            "title": "Bracket",
            "views": [
                {
                    "projection": "top",
                    "position": {"x_mm": 120.0, "y_mm": 100.0},
                    "scale": scale,
                }
            ],
        },
        "format": fmt,
    }
    if assembly:
        body["assembly"] = _assembly(tree["features"])
    return body


@pytest.mark.parametrize("assembly", [False, True])
def test_a_drawing_prints_that_it_is_incomplete(assembly: bool) -> None:
    tree = _json(PLATE / "model.json")
    said = (
        "NOT COMPLETE: Features of Bracket were not built, so the assembly is not "
        "complete."
        if assembly
        else "NOT COMPLETE: 2 features were not built, so the part is not complete."
    )
    for fmt in ("svg", "dxf", "pdf"):
        short = _post("/drawing/compose", _drawing(tree, fmt, assembly=assembly))
        assert _named_parts(short) == ["Bracket"]
        assert f'"bracket-partial.{fmt}"' in short.headers["content-disposition"]
        if fmt != "pdf":  # a PDF's text is compressed; its bytes are compared below
            assert said in short.text
        # Said every time: a stored artifact could not carry the header.
        again = _post("/drawing/compose", _drawing(tree, fmt, assembly=assembly))
        assert _named_parts(again) == ["Bracket"]
        assert again.content == short.content

        whole = _drawing(_whole(tree), fmt, assembly=assembly)
        full = _post("/drawing/compose", whole)
        assert INCOMPLETE_HEADER not in full.headers
        assert f'"bracket.{fmt}"' in full.headers["content-disposition"]
        assert b"NOT COMPLETE" not in full.content
        assert full.content != short.content  # the same body: only the line differs
        assert _post("/drawing/compose", whole).headers["x-loft-artifact-cache"] == (
            "hit"
        )

    sheet = _post(
        "/drawing/compose/sheet", _drawing(tree, "svg", assembly=assembly)
    ).json()
    [note] = sheet["notes"]
    assert note["text"] == said
    # In the margin above the border, clear of everything drawn.
    assert 0 < note["y"] < sheet["margin_mm"]


def _with_a_failed_pin(tree: Json) -> Json:
    """An assembly of a bracket and a pin whose only body feature fails."""
    assembly = _assembly(tree["features"])
    pin = copy.deepcopy(assembly["instances"][0])
    pin.update(
        instance_id=str(uuid.UUID(int=11)),
        part_key=f"{uuid.UUID(int=10)}@1",
        name="Pin <1>",
        features=_break(tree["features"][:2], 1),
        grounded=False,
    )
    assembly["instances"].append(pin)
    return assembly


@pytest.mark.parametrize("fmt", ["svg", "dxf", "pdf"])
def test_an_assembly_drawing_names_a_part_with_no_body(fmt: str) -> None:
    broken = _json(PLATE / "model.json")
    whole = _whole(broken)
    both = "Bracket lacks features and Pin has no body"
    for tree, said, parts in (
        (whole, "Pin has no body", {"Pin"}),
        (broken, both, {"Bracket", "Pin"}),
    ):
        body = _drawing(tree, fmt, assembly=True)
        body["assembly"] = _with_a_failed_pin(tree)
        file = _post("/drawing/compose", body)
        named = decode_omitted_header(file.headers[INCOMPLETE_HEADER]).parts
        assert {p.name for p in named} == parts
        assert f'"bracket-partial.{fmt}"' in file.headers["content-disposition"]
        line = f"NOT COMPLETE: {said}, so the assembly is not complete."
        sheet = _post("/drawing/compose/sheet", body).json()
        assert [n["text"] for n in sheet["notes"]] == [line]
        if fmt != "pdf":
            assert line in file.text


def test_the_printed_line_fits_an_a4_sheet() -> None:
    tree = _json(PLATE / "model.json")
    body = _drawing(tree, "svg", assembly=True)
    body["assembly"] = _with_a_failed_pin(tree)
    bracket, pin = body["assembly"]["instances"]
    bracket["name"], pin["name"] = "Front bracket <1>", "Hinge pin M8 <1>"
    [note] = _post("/drawing/compose/sheet", body).json()["notes"]
    assert note["text"] == (
        "NOT COMPLETE: Front bracket lacks features and Hinge pin M8 has no body."
    )
    bracket["name"] = pin["name"] = "A very long component name " * 3
    [note] = _post("/drawing/compose/sheet", body).json()["notes"]
    assert note["text"] == (
        "NOT COMPLETE: 1 part lacks features and 1 part has no body, so the assembly "
        "is not complete."
    )


def test_a_materials_sheet_of_a_part_with_no_body_left_says_so() -> None:
    """It has no view of the body, so nothing else on the paper would."""
    tree = _json(PLATE / "model.json")
    body = _drawing({**tree, "features": _break(tree["features"][:2], 1)}, "svg")
    body["views"] = ["materials"]
    body["layout"]["views"][0]["projection"] = "materials"
    body["materials"] = {
        "name": "Bracket",
        "currency": "USD",
        "total": "",
        "total_cents": None,
        "total_label": "Total",
    }
    body["allow_incomplete"] = True
    file = _post("/drawing/compose", body)
    assert "NOT COMPLETE: 1 feature was not built" in file.text
    assert _named_parts(file) == ["Bracket"]


def test_measured_bodies_say_when_one_may_be_missing() -> None:
    """The cut list's source: a failed New Body leaves nothing else to notice."""
    tree = _json(PLATE / "model.json")
    fields = ("part_id", "tree_version", "features", "linear_deflection")
    body = {key: tree[key] for key in fields if key in tree}
    assert _post("/bodies/extents", body).json()["incomplete"]["code"] == (
        "part_incomplete"
    )
    whole = {key: v for key, v in _whole(body).items()}
    assert "incomplete" not in _post("/bodies/extents", whole).json()


def test_a_flat_pattern_says_it_is_incomplete() -> None:
    tree = _json(ROOT / "goldens-sheet-metal" / "u-channel-edge-flange/model.json")
    lost = {
        "id": str(uuid.UUID(int=0xF1)),
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": MISSING},
                "distance_mm": 5,
                "operation": "cut",
                "direction": "normal",
            },
        },
    }
    body = {
        "part_id": tree["part_id"],
        "tree_version": 1,
        "features": tree["features"],
        "name": "Sheet",
    }
    full = _post("/drawing/flat-pattern/dxf", body)
    assert INCOMPLETE_HEADER not in full.headers
    short = _post(
        "/drawing/flat-pattern/dxf", {**body, "features": [*tree["features"], lost]}
    )
    assert _named_parts(short) == ["Sheet"]
    name = full.headers["content-disposition"].split('"')[1]
    assert short.headers["content-disposition"].split('"')[1] == partial_filename(name)


# --- broken, then repaired ------------------------------------------------------


def _breakable(features: list[Json]) -> list[int]:
    return [i for i, f in enumerate(features) if "profile" in f["feature"]["params"]]


def _break(features: list[Json], index: int) -> list[Json]:
    """*features* with the profile of feature *index* gone: a real failure."""
    out = copy.deepcopy(features)
    out[index]["feature"]["params"]["profile"]["feature_id"] = MISSING
    return out


def test_a_repaired_part_gets_its_dimensions_and_face_names_back() -> None:
    drawing = _json(ROOT / "tests" / "compose_goldens" / "request.json")
    assert drawing["dimensions"], "the drawing measures something"
    keys = ("part_id", "tree_version", "features")
    tree = {key: drawing[key] for key in keys}

    def seen(features: list[Json]) -> list[Any]:
        part = {**tree, "features": features}
        return [
            _post("/evaluate", part).json(),
            _post("/overlay", {"tree": part}).json(),
            _post("/drawing/compose/sheet", {**drawing, "features": features}).json(),
        ]

    before = seen(tree["features"])
    indices = _breakable(tree["features"])
    assert indices
    for index in indices:
        broken = {**tree, "features": _break(tree["features"], index)}
        failed = _post("/evaluate", broken).json()["features"][index]
        assert failed["status"] == "error"
        # These may have no body to show: what matters is what they leave behind.
        client.post("/api/v1/overlay", json={"tree": broken})
        client.post("/api/v1/drawing/compose/sheet", json={**drawing, **broken})
        assert seen(tree["features"]) == before  # out of the cache the failure left
    reset_rebuild_cache()
    assert seen(tree["features"]) == before


@pytest.mark.parametrize(
    "name", ["assembly-hinge-revolute", "assembly-lead-screw-by-faces-m12-to-m14"]
)
def test_a_repaired_part_gets_its_mates_back(name: str) -> None:
    model = _json(ROOT / "goldens-assembly" / name / "model.json")
    model.pop("name", None)
    before = _post("/assembly/evaluate", model).json()
    assert model["mates"]
    tried = 0
    for instance in model["instances"]:
        for index in _breakable(instance["features"]):
            broken = copy.deepcopy(model)
            for other in broken["instances"]:  # one part, placed once or more
                if other["part_key"] == instance["part_key"]:
                    other["features"] = _break(instance["features"], index)
            assert _post("/assembly/evaluate", broken).json() != before
            assert _post("/assembly/evaluate", model).json() == before
            tried += 1
    assert tried > 0
