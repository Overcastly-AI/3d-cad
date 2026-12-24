"""What a drawing needs to be released: tolerances, the title block, revisions and
several sections (docs/reference-parts/benchmark-2026-12b.md, gaps 8 and 9)."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.parts import PRINCIPAL_HEADER

OWNER = "11111111-1111-4111-8111-111111111111"
_HEADERS = {PRINCIPAL_HEADER: OWNER}
_EDGE = {
    "curve": "line",
    "end_a": {"x": 0.0, "y": 0.0, "z": 0.0},
    "end_b": {"x": 40.0, "y": 0.0, "z": 0.0},
    "midpoint": {"x": 20.0, "y": 0.0, "z": 0.0},
    "length_mm": 40.0,
}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    settings = DocumentsSettings(postgres_url=any_db_url)
    with TestClient(build_app(settings)) as test_client:
        yield test_client


class Sheet:
    """One drawing with one sheet and a front view, at its current version."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.part = self.call("POST", "/parts", {"name": "Bracket"})["id"]
        self.drawing = self.call("POST", "/drawings", {"name": "Bracket"})["id"]
        self.version = 0
        self.id = self.edit("POST", "/sheets", name="Sheet 1")["sheet"]["id"]
        self.front = self.view("front")["id"]

    def call(
        self, method: str, path: str, json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        response = self.client.request(
            method, f"/api/v1{path}", json=json, headers=_HEADERS
        )
        assert response.is_success, response.text
        body: dict[str, Any] = response.json()
        return body

    def edit(self, method: str, path: str, **body: Any) -> dict[str, Any]:
        got = self.call(
            method,
            f"/drawings/{self.drawing}{path}",
            {"expected_version": self.version, **body},
        )
        self.version = got["doc_version"]
        return got

    def refused(self, method: str, path: str, **body: Any) -> dict[str, Any]:
        response = self.client.request(
            method,
            f"/api/v1/drawings/{self.drawing}{path}",
            json={"expected_version": self.version, **body},
            headers=_HEADERS,
        )
        assert response.status_code == 422, response.text
        got: dict[str, Any] = response.json()
        return got

    def view(self, projection: str, **extra: Any) -> dict[str, Any]:
        got: dict[str, Any] = self.edit(
            "POST",
            f"/sheets/{self.id}/views",
            ref_document_id=self.part,
            ref_document_kind="part",
            projection=projection,
            position={"x_mm": 50.0, "y_mm": 50.0},
            **extra,
        )["view"]
        return got

    def section(self, plane: str) -> dict[str, Any]:
        return self.view(
            "section",
            section_params={"plane": {"kind": "datum_plane", "plane": plane}},
        )

    def patch(self, **body: Any) -> dict[str, Any]:
        got: dict[str, Any] = self.edit("PATCH", f"/sheets/{self.id}", **body)["sheet"]
        return got

    def tree(self) -> dict[str, Any]:
        got: dict[str, Any] = self.call("GET", f"/drawings/{self.drawing}")["sheets"][0]
        return got

    def letters(self) -> list[str]:
        return [
            v["section_params"]["label"]
            for v in self.tree()["views"]
            if v["projection"] == "section"
        ]


@pytest.fixture
def sheet(client: TestClient) -> Sheet:
    return Sheet(client)


def _length(**style: Any) -> dict[str, Any]:
    return {
        "type": "linear",
        "measurement": {"mode": "edge_length", "edge": _EDGE},
        **style,
    }


def test_an_old_sheet_reads_as_it_did(sheet: Sheet) -> None:
    """No new key appears on a sheet or a dimension that sets none of them."""
    sheet.edit("POST", f"/views/{sheet.front}/dimensions", dimension=_length())
    tree = sheet.tree()
    assert not {"revisions", "general_tolerance", "dimension_unit"} & set(tree["sheet"])
    assert not {"tolerance", "prefix", "suffix"} & set(
        tree["dimensions"][0]["dimension"]
    )


def test_release_fields_round_trip_and_clear(sheet: Sheet) -> None:
    rows = [
        {"revision": "A", "description": "First issue", "date": "2026-12-01"},
        {"revision": "B", "description": "Bore was 12", "by": "RM"},
    ]
    iso = {"type": "iso2768", "linear": "m", "geometric": "K"}
    got = sheet.patch(revisions=rows, general_tolerance=iso, dimension_unit="in")
    assert [r["revision"] for r in got["revisions"]] == ["A", "B"]
    assert got["general_tolerance"] == iso
    assert got["dimension_unit"] == "in"

    # Something else changes: all three stay.
    got = sheet.patch(name="Renamed")
    assert len(got["revisions"]) == 2
    assert got["general_tolerance"] == iso

    # Null clears the tolerance, an empty list the table.
    got = sheet.patch(general_tolerance=None, revisions=[])
    assert "general_tolerance" not in got
    assert "revisions" not in got
    assert got["dimension_unit"] == "in"


def test_an_empty_sheet_update_is_still_refused(sheet: Sheet) -> None:
    got = sheet.refused("PATCH", f"/sheets/{sheet.id}")
    assert got["error"]["code"] == "empty_sheet_update"


def test_a_dimension_is_edited_whole_and_undone_by_sending_the_old_one(
    sheet: Sheet,
) -> None:
    made = sheet.edit("POST", f"/views/{sheet.front}/dimensions", dimension=_length())
    before = made["dimension"]["dimension"]
    path = f"/dimensions/{made['dimension']['id']}"
    toleranced = {
        **before,
        "precision": 2,
        "prefix": "2X",
        "tolerance": {"type": "deviation", "upper": 0.1, "lower": -0.05},
    }
    got = sheet.edit("PATCH", path, dimension=toleranced)["dimension"]
    assert got["id"] == made["dimension"]["id"]
    assert got["dimension"]["tolerance"]["lower"] == -0.05
    assert got["dimension"]["prefix"] == "2X"

    assert sheet.edit("PATCH", path, dimension=before)["dimension"]["dimension"] == (
        before
    )


def test_a_dimension_edit_is_checked(sheet: Sheet) -> None:
    made = sheet.edit("POST", f"/views/{sheet.front}/dimensions", dimension=_length())
    path = f"/dimensions/{made['dimension']['id']}"
    other = {"type": "diameter", "edge": {**_EDGE, "curve": "circle"}}
    got = sheet.refused("PATCH", path, dimension=other)
    assert got["error"]["code"] == "dimension_type_change"

    backwards = {"type": "limits", "upper": -0.1, "lower": 0.1}
    sheet.refused("PATCH", path, dimension=_length(tolerance=backwards))

    stale = sheet.client.patch(
        f"/api/v1/drawings/{sheet.drawing}{path}",
        json={"expected_version": sheet.version - 1, "dimension": _length()},
        headers=_HEADERS,
    )
    assert stale.is_error
    assert sheet.tree()["dimensions"][0]["dimension"] == made["dimension"]["dimension"]


def test_sections_share_a_sheet_and_keep_their_letters(sheet: Sheet) -> None:
    for plane in ("XY", "YZ", "XZ"):
        sheet.section(plane)
    assert sheet.letters() == ["A", "B", "C"]

    first = next(v for v in sheet.tree()["views"] if v["projection"] == "section")
    deleted = sheet.client.delete(
        f"/api/v1/drawings/{sheet.drawing}/views/{first['id']}",
        params={"expected_version": sheet.version},
        headers=_HEADERS,
    )
    assert deleted.is_success, deleted.text
    sheet.version = deleted.json()["doc_version"]
    assert sheet.letters() == ["B", "C"]


def test_a_copy_carries_the_release_fields(sheet: Sheet) -> None:
    sheet.patch(
        revisions=[{"revision": "A", "description": "First issue"}],
        general_tolerance={"type": "text", "text": "AS CAST ±1"},
        dimension_unit="in",
        title_block={"title": "Bracket", "part_number": "LB-0042"},
    )
    sheet.section("XY")
    sheet.section("YZ")
    copy = sheet.call("POST", f"/drawings/{sheet.drawing}/duplicate", {})
    copied = sheet.call("GET", f"/drawings/{copy['id']}")["sheets"][0]
    original = sheet.tree()
    for key in ("revisions", "general_tolerance", "dimension_unit", "title_block"):
        assert copied["sheet"][key] == original["sheet"][key]
    assert len(copied["views"]) == 3
