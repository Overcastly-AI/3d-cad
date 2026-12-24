"""Changing a sheet after it is laid out: size, scale, a view's own scale, places and
alignment. Each is one sheet update, and none touches what a dimension measures."""

from __future__ import annotations

import asyncio
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import sqlalchemy as sa
from documents.main import DocumentsSettings, build_app
from fastapi.testclient import TestClient
from loft_wire.drawing_setup import note_reach
from loft_wire.parts import PRINCIPAL_HEADER
from py_kit.db import async_dsn
from sqlalchemy.ext.asyncio import create_async_engine

sys.path.insert(0, str(Path(__file__).parent))
from test_drawing_release import OWNER, Sheet

_HEADERS = {PRINCIPAL_HEADER: OWNER}
_CIRCLE = {
    "curve": "circle",
    "end_a": {"x": 5.0, "y": 0.0, "z": 0.0},
    "end_b": {"x": 5.0, "y": 0.0, "z": 0.0},
    "midpoint": {"x": -5.0, "y": 0.0, "z": 0.0},
    "length_mm": 31.41592653589793,
}


def _scale(n: int, d: int) -> dict[str, int]:
    return {"numerator": n, "denominator": d}


@pytest.fixture
def client(any_db_url: str) -> Iterator[TestClient]:
    settings = DocumentsSettings(postgres_url=any_db_url)
    with TestClient(build_app(settings)) as test_client:
        yield test_client


@pytest.fixture
def sheet(client: TestClient) -> Sheet:
    return Sheet(client)


def _views(sheet: Sheet) -> dict[str, dict[str, Any]]:
    return {v["projection"]: v for v in sheet.tree()["views"]}


def _dimension(sheet: Sheet, params: dict[str, Any]) -> dict[str, Any]:
    path = f"/views/{sheet.front}/dimensions"
    made: dict[str, Any] = sheet.edit("POST", path, dimension=params)["dimension"]
    return made


def test_a_new_sheet_has_the_scale_of_its_first_view(sheet: Sheet) -> None:
    content = sheet.tree()
    assert content["sheet"]["scale"] == _scale(1, 1)
    assert content["views"][0]["aligned"] is True


def test_the_views_follow_the_sheets_scale_except_one_with_its_own(
    sheet: Sheet,
) -> None:
    top, right = sheet.view("top"), sheet.view("right")
    version = sheet.version
    sheet.patch(views=[{"view_id": right["id"], "scale": _scale(1, 5)}])
    saved = sheet.patch(scale=_scale(1, 2))
    assert sheet.version == version + 2
    assert saved["scale"] == _scale(1, 2)
    views = _views(sheet)
    assert views["front"]["scale"] == views["top"]["scale"] == _scale(1, 2)
    assert views["right"]["scale"] == _scale(1, 5)
    assert top["id"] == views["top"]["id"]


def test_new_paper_keeps_the_arrangement_about_its_middle(sheet: Sheet) -> None:
    top = sheet.view("top")
    _dimension(
        sheet,
        {
            "type": "diameter",
            "edge": _CIRCLE,
            "placement": {"offset_mm": 0.0, "text_pos": {"x_mm": 100.0, "y_mm": 50.0}},
        },
    )
    sheet.patch(
        views=[
            {
                "view_id": top["id"],
                "auto_place": False,
                "position": {"x_mm": 80.0, "y_mm": 150.0},
            }
        ],
    )
    before = _views(sheet)
    sheet.patch(size="A3")
    after, content = _views(sheet), sheet.tree()
    # A4 to A3, landscape: 61.5 mm wider and 43.5 mm higher on every side.
    assert after["top"]["position"] == {"x_mm": 141.5, "y_mm": 193.5}
    assert after["front"]["position"] == before["front"]["position"]
    [dimension] = content["dimensions"]
    assert dimension["dimension"]["placement"]["text_pos"] == {
        "x_mm": 161.5,
        "y_mm": 93.5,
    }
    sheet.patch(size="A4")
    assert _views(sheet)["top"]["position"] == {"x_mm": 80.0, "y_mm": 150.0}


def test_a_view_never_leaves_the_paper_when_it_gets_smaller(sheet: Sheet) -> None:
    sheet.patch(size="A1")
    sheet.patch(
        views=[
            {
                "view_id": sheet.front,
                "auto_place": False,
                "position": {"x_mm": 800.0, "y_mm": 20.0},
            }
        ],
    )
    sheet.patch(size="A4", orientation="portrait")
    position = _views(sheet)["front"]["position"]
    assert position == {"x_mm": 200.0, "y_mm": 10.0}


def test_a_text_is_attached_to_its_feature(sheet: Sheet) -> None:
    dimension = _dimension(
        sheet,
        {
            "type": "diameter",
            "edge": _CIRCLE,
            "placement": {"offset_mm": 0.0, "text_pos": {"x_mm": 100.0, "y_mm": 50.0}},
        },
    )
    offset = {"x_mm": 12.0, "y_mm": -8.0}
    sheet.patch(
        size="A3",
        dimension_texts=[{"dimension_id": dimension["id"], "text_offset": offset}],
    )
    placement = sheet.tree()["dimensions"][0]["dimension"]["placement"]
    assert placement["text_offset"] == offset
    assert placement["text_pos"] is None


def test_alignment_is_broken_and_restored(sheet: Sheet) -> None:
    top = sheet.view("top")
    for aligned in (False, True):
        sheet.patch(views=[{"view_id": top["id"], "aligned": aligned}])
        assert _views(sheet)["top"]["aligned"] is aligned


@pytest.mark.parametrize("field", ["views", "dimension_texts"])
def test_a_stranger_on_the_sheet_is_refused_and_nothing_is_saved(
    client: TestClient, sheet: Sheet, field: str
) -> None:
    stranger = "99999999-9999-4999-8999-999999999999"
    edit = {
        "views": [{"view_id": stranger, "auto_place": True}],
        "dimension_texts": [
            {"dimension_id": stranger, "text_offset": {"x_mm": 0, "y_mm": 0}}
        ],
    }[field]
    response = client.patch(
        f"/api/v1/drawings/{sheet.drawing}/sheets/{sheet.id}",
        json={"expected_version": sheet.version, "size": "A2", field: edit},
        headers=_HEADERS,
    )
    assert response.status_code == 404
    assert sheet.tree()["sheet"]["size"] == "A4"


@pytest.mark.parametrize(
    ("part", "unit"), [("in", "in"), ("ft", "in"), ("mm", None), ("cm", None)]
)
def test_a_new_drawing_starts_in_the_parts_unit(
    client: TestClient, sheet: Sheet, part: str, unit: str | None
) -> None:
    made = sheet.call("POST", "/parts", {"name": "Plate", "length_unit": part})
    other = sheet.edit("POST", "/sheets", name="Sheet 2")["sheet"]["id"]
    sheet.edit(
        "POST",
        f"/sheets/{other}/views",
        ref_document_id=made["id"],
        ref_document_kind="part",
        projection="front",
        position={"x_mm": 50.0, "y_mm": 50.0},
    )
    tree = sheet.call("GET", f"/drawings/{sheet.drawing}")
    assert tree["sheets"][1]["sheet"].get("dimension_unit") == unit


def test_a_millimetre_sheet_of_an_inch_part_stays_in_millimetres(
    sheet: Sheet,
) -> None:
    made = sheet.call("POST", "/parts", {"name": "Plate", "length_unit": "in"})
    other = sheet.edit("POST", "/sheets", name="Sheet 2", dimension_unit="mm")
    sheet.edit(
        "POST",
        f"/sheets/{other['sheet']['id']}/views",
        ref_document_id=made["id"],
        ref_document_kind="part",
        projection="front",
        position={"x_mm": 50.0, "y_mm": 50.0},
    )
    tree = sheet.call("GET", f"/drawings/{sheet.drawing}")
    assert tree["sheets"][1]["sheet"]["dimension_unit"] == "mm"


def test_an_old_sheet_takes_its_scale_and_alignment_with_its_first_edit(
    client: TestClient, sheet: Sheet, any_db_url: str
) -> None:
    """A row from before 0035 reads as it was until its layout is edited; the edit then
    writes down what it is drawn with, and moves nothing."""
    sheet.view("top")

    async def age() -> None:
        engine = create_async_engine(async_dsn(any_db_url))
        async with engine.begin() as connection:
            await connection.execute(
                sa.text("UPDATE sheets SET scale_num = NULL, scale_den = NULL")
            )
            await connection.execute(sa.text("UPDATE views SET aligned = NULL"))
        await engine.dispose()

    asyncio.run(age())
    content = sheet.tree()
    assert "scale" not in content["sheet"]
    assert all("aligned" not in v for v in content["views"])
    sheet.patch(name="Renamed")
    assert "scale" not in sheet.tree()["sheet"]
    sheet.patch(scale=_scale(1, 2))
    views = _views(sheet)
    assert views["top"]["scale"] == views["front"]["scale"] == _scale(1, 2)
    assert views["top"]["aligned"] is True


def test_a_copy_keeps_the_scales_and_the_alignment(sheet: Sheet) -> None:
    top, right = sheet.view("top"), sheet.view("right")
    sheet.patch(
        scale=_scale(1, 2),
        views=[
            {"view_id": right["id"], "scale": _scale(1, 5)},
            {"view_id": top["id"], "aligned": False},
        ],
    )
    copy = sheet.call("POST", f"/drawings/{sheet.drawing}/duplicate", {})
    [content] = sheet.call("GET", f"/drawings/{copy['id']}")["sheets"]

    def setup(tree: dict[str, Any]) -> list[Any]:
        views = [(v["projection"], v["scale"], v["aligned"]) for v in tree["views"]]
        return [tree["sheet"]["scale"], *views]

    assert setup(content) == setup(sheet.tree())
    assert ("right", _scale(1, 5), True) in setup(content)
    assert ("top", _scale(1, 2), False) in setup(content)


def test_a_note_goes_with_the_paper_and_comes_back(sheet: Sheet) -> None:
    sheet.patch(size="A3")
    for x, y in ((330.0, 230.0), (200.0, 100.0)):
        note = {
            "type": "note",
            "text": "HEAT TREAT 58-62 HRC",
            "position": {"x_mm": x, "y_mm": y},
        }
        sheet.edit("POST", f"/sheets/{sheet.id}/annotations", annotation=note)

    def notes() -> list[dict[str, Any]]:
        return [a["annotation"] for a in sheet.tree()["annotations"]]

    before = notes()
    sheet.patch(size="A4")
    held, moved = notes()
    # The whole text stays inside A4's border.
    end = held["position"]["x_mm"] + note_reach("HEAT TREAT 58-62 HRC")[2]
    assert end == pytest.approx(287.0)
    assert held["position"]["y_mm"] == 186.5
    assert moved["position"] == {"x_mm": 138.5, "y_mm": 56.5}
    assert "home" not in moved
    # By way of a smaller sheet still, and the same size again.
    sheet.patch(orientation="portrait")
    sheet.patch(orientation="portrait")
    sheet.patch(orientation="landscape")
    sheet.patch(size="A3")
    assert notes() == before


def test_a_fixed_text_held_at_the_border_comes_back(sheet: Sheet) -> None:
    sheet.patch(size="A3")
    at = {"x_mm": 400.0, "y_mm": 150.0}
    placement = {"offset_mm": 0.0, "text_pos": at}
    _dimension(sheet, {"type": "diameter", "edge": _CIRCLE, "placement": placement})
    sheet.patch(size="A4")

    def stored() -> dict[str, Any]:
        found: dict[str, Any] = sheet.tree()["dimensions"][0]["dimension"]["placement"]
        return found

    assert stored()["text_pos"] == {"x_mm": 287.0, "y_mm": 106.5}
    sheet.patch(size="A3")
    assert stored()["text_pos"] == at and "text_home" not in stored()


def test_a_sheet_emptied_of_its_views_is_not_relabelled(
    client: TestClient, sheet: Sheet
) -> None:
    """Millimetres it printed, millimetres it stays, whatever part comes next."""
    assert "dimension_unit" not in sheet.tree()["sheet"]
    deleted = client.delete(
        f"/api/v1/drawings/{sheet.drawing}/views/{sheet.front}",
        params={"expected_version": sheet.version},
        headers=_HEADERS,
    )
    assert deleted.is_success, deleted.text
    sheet.version = deleted.json()["doc_version"]
    made = sheet.call("POST", "/parts", {"name": "Plate", "length_unit": "in"})
    sheet.edit(
        "POST",
        f"/sheets/{sheet.id}/views",
        ref_document_id=made["id"],
        ref_document_kind="part",
        projection="front",
        position={"x_mm": 50.0, "y_mm": 50.0},
    )
    assert sheet.tree()["sheet"]["dimension_unit"] == "mm"
