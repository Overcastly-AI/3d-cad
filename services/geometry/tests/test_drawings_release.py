"""A releasable sheet (docs/reference-parts/benchmark-2026-12b.md, gaps 8 and 9):
tolerances, the full title block, revisions and two sections, printed alike in SVG,
PDF and DXF."""

from __future__ import annotations

import io
import json
from itertools import pairwise
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from ezdxf.filemanagement import read as read_dxf
from geometry.drawings import evaluate_drawing_views, place_sheet, serialize_svg
from geometry.drawings.compose import serialize_dxf, serialize_pdf
from loft_wire.drawings import ComposeDrawingRequest, ComposedSheet

_GOLDEN = Path(__file__).resolve().parent / "compose_release_goldens"
#: A character's advance in text heights, as the layout measures it.
_ADVANCE = 0.62


def _raw() -> dict[str, Any]:
    raw: dict[str, Any] = json.loads((_GOLDEN / "request.json").read_text("utf-8"))
    return raw


def _compose(raw: dict[str, Any]) -> ComposedSheet:
    request = ComposeDrawingRequest.model_validate(raw)
    return place_sheet(
        evaluate_drawing_views(request),
        request.dimensions,
        request.layout,
        request.annotations,
    )


def _values(sheet: ComposedSheet) -> list[str]:
    return [
        d.text.value  # type: ignore[union-attr]
        for v in sheet.views
        for d in v.dimensions
    ]


def _cell(sheet: ComposedSheet, key: str) -> str:
    return next(c.value for b in sheet.blocks for c in b.cells if c.key == key)


def test_the_sheet_matches_its_golden_in_every_format() -> None:
    # The golden files were written when the sheet still printed British
    # spelling; those two words are put back and everything else is exact.
    printed = _compose(_raw()).model_dump_json()
    for american, as_written in (
        ("DIMENSIONS ARE IN MILLIMETERS", "DIMENSIONS ARE IN MILLIMETRES"),
        ("Aluminum 6061", "Aluminium 6061"),
    ):
        assert american in printed
        printed = printed.replace(american, as_written)
    sheet = ComposedSheet.model_validate_json(printed)
    assert serialize_svg(sheet) == (_GOLDEN / "sheet.svg").read_text("utf-8")
    assert serialize_pdf(sheet) == (_GOLDEN / "sheet.pdf").read_bytes()
    assert serialize_dxf(sheet) == (_GOLDEN / "sheet.dxf").read_bytes()


def test_the_sheet_states_every_tolerance() -> None:
    sheet = _compose(_raw())
    assert _values(sheet) == [
        "40 ±0.1",
        "10.05/9.90",
        "2X Ø10 H7 (+0.015/0)",
        "(40)",
        "25 +0.10/-0.05 TYP",
        "10",
    ]
    assert sheet.layout_issues == []


def _drawn_texts(sheet: ComposedSheet) -> list[str]:
    """Every piece of text a dimension or block puts on the sheet."""
    texts = [t.text for b in sheet.blocks for t in b.texts]
    for view in sheet.views:
        for dim in view.dimensions:
            text = dim.text
            runs = [r.text for r in text.runs]  # type: ignore[union-attr]
            texts += runs or [text.value]  # type: ignore[union-attr]
    return texts


@pytest.mark.parametrize("unit", ["mm", "in"])
def test_svg_pdf_and_dxf_print_the_same_text(unit: str) -> None:
    raw = _raw()
    raw["layout"]["dimension_unit"] = unit
    sheet = _compose(raw)
    texts = _drawn_texts(sheet)
    assert len(texts) > 50

    svg = serialize_svg(sheet)
    dxf = read_dxf(io.StringIO(serialize_dxf(sheet).decode("cp1252")))
    in_dxf = [e.dxf.text for e in dxf.modelspace().query("TEXT")]
    pdf = serialize_pdf(sheet).decode("latin-1")
    for text in texts:
        assert f">{text}</text>" in svg, text
        assert text in in_dxf, text
        escaped = text.replace("(", "\\(").replace(")", "\\)")
        octal = "".join(c if ord(c) < 128 else f"\\{ord(c):03o}" for c in escaped)
        assert f"({octal}) Tj" in pdf, text


def test_dxf_text_keeps_to_its_cell() -> None:
    """A DXF height is a capital's height, so the same number of mm sets wider text
    than the SVG's em: the width factor has to bring it back inside the rules."""
    sheet = _compose(_raw())
    dxf = read_dxf(io.StringIO(serialize_dxf(sheet).decode("cp1252")))
    drawn = {
        (round(e.dxf.insert.x, 2), e.dxf.text): e.dxf.height * e.dxf.width
        for e in dxf.modelspace().query("TEXT")
    }
    for block in sheet.blocks:
        for text in block.texts:
            advance = drawn[round(text.x, 2), text.text] * 1.05
            assert advance <= text.size_mm * _ADVANCE


def test_blocks_hold_their_text_and_nothing_overlaps() -> None:
    raw = _raw()
    long = "Supercalifragilisticexpialidocious-housing with a very long name " * 2
    raw["layout"]["title_block"].update(
        {key: long[:120] for key in ("title", "description", "part_number", "company")}
    )
    raw["layout"]["title_block"]["checked_by"] = "Bartholomew Featherstonehaugh III"
    raw["layout"]["revisions"][0]["description"] = long[:200]
    sheet = _compose(raw)
    for block in sheet.blocks:
        assert block.x >= 0 and block.y >= 0
        assert block.x + block.width <= sheet.width_mm
        assert block.y + block.height <= sheet.height_mm
        for i, cell in enumerate(block.cells):
            inside = [
                t
                for t in block.texts
                if cell.x <= t.x < cell.x + cell.width
                and cell.y < t.y <= cell.y + cell.height
            ]
            for t in inside:
                right = t.x + len(t.text) * t.size_mm * _ADVANCE
                assert right <= cell.x + cell.width + 1e-6, t.text
            rows = sorted((t.y, t.size_mm) for t in inside)
            for (y1, _), (y2, size) in pairwise(rows):
                assert y2 - y1 >= size * 0.8
            for other in block.cells[i + 1 :]:
                apart = (
                    cell.x + cell.width <= other.x + 1e-6
                    or other.x + other.width <= cell.x + 1e-6
                    or cell.y + cell.height <= other.y + 1e-6
                    or other.y + other.height <= cell.y + 1e-6
                )
                assert apart, (cell.key, other.key)
        # Every word is there, wrapped or not.
        if block.kind == "title_block":
            words = "".join(t.text for t in block.texts).replace(" ", "")
            assert long[:120].replace(" ", "") in words


@pytest.mark.parametrize("size", ["A4", "A3", "A2", "ANSI_A", "ANSI_B", "ANSI_C"])
@pytest.mark.parametrize("orientation", ["landscape", "portrait"])
def test_blocks_follow_the_sheet_size(size: str, orientation: str) -> None:
    raw = _raw()
    raw["layout"].update(size=size, orientation=orientation)
    sheet = _compose(raw)
    title, revisions = sheet.blocks
    assert title.x + title.width == pytest.approx(sheet.width_mm - 10)
    assert title.y + title.height == pytest.approx(sheet.height_mm - 10)
    assert title.x >= 10
    assert revisions.x + revisions.width == pytest.approx(sheet.width_mm - 10)
    assert revisions.y == pytest.approx(10)
    assert _cell(sheet, "size") == size.replace("_", " ")


def test_the_title_block_reads_the_part_unless_overridden() -> None:
    raw = _raw()
    sheet = _compose(raw)
    assert _cell(sheet, "material") == "Aluminum 6061"
    # 40 x 25 x 10 less two Ø10 bores, at 2.70 g/cm3.
    assert _cell(sheet, "mass") == "22.8 g"
    assert _cell(sheet, "revision") == "B"
    assert _cell(sheet, "sheet") == "1 OF 2"
    raw["layout"]["title_block"].update(material="EN AW-6082-T6", mass="23 g")
    sheet = _compose(raw)
    assert _cell(sheet, "material") == "EN AW-6082-T6"
    assert _cell(sheet, "mass") == "23 g"
    # A part with no material says nothing rather than guess.
    del raw["part_materials"]
    raw["layout"]["title_block"].update(material="", mass="")
    sheet = _compose(raw)
    assert _cell(sheet, "material") == ""
    assert _cell(sheet, "mass") == ""


def test_no_tolerance_is_ever_invented() -> None:
    raw = _raw()
    del raw["layout"]["general_tolerance"]
    for entry in raw["dimensions"]:
        entry["dimension"].pop("tolerance", None)
    sheet = _compose(raw)
    svg = serialize_svg(sheet)
    assert "ISO 2768" not in svg
    assert "±" not in svg
    assert "UNLESS OTHERWISE" not in svg


def test_an_edited_part_prints_its_new_sizes() -> None:
    """Resize the plate from 40 to 55 mm: sizes, limits and mass follow it."""
    raw = _raw()
    text = json.dumps(raw["features"]).replace("40.0", "55.0")
    raw["features"] = json.loads(text)
    raw["dimensions"] = [
        d for d in raw["dimensions"] if d["view"] == "front" or d["view"] == "right"
    ]
    refs = json.dumps(raw["dimensions"]).replace("40.0", "55.0")
    refs = refs.replace('"x": 20.0', '"x": 27.5')
    raw["dimensions"] = json.loads(refs)
    raw["dimensions"][0]["dimension"]["tolerance"] = {
        "type": "limits",
        "upper": 0.1,
        "lower": -0.05,
    }
    sheet = _compose(raw)
    assert _values(sheet)[0] == "55.10/54.95"
    assert _cell(sheet, "mass") != "22.8 g"


def test_an_inch_sheet_prints_inches() -> None:
    raw = _raw()
    raw["layout"]["dimension_unit"] = "in"
    raw["layout"]["general_tolerance"] = {
        "type": "decimal_places",
        "rows": [{"places": 2, "plus_minus": 0.01}, {"places": 3, "plus_minus": 0.005}],
        "angle_deg": 0.5,
    }
    sheet = _compose(raw)
    values = _values(sheet)
    # 40 mm = 1.5748 in; ±0.1 mm = ±.0039 in, inward.
    assert values[0] == "1.5748 ±.0039"
    assert values[3] == "(1.575)"
    assert _cell(sheet, "mass") == "0.0502 lb"
    svg = serialize_svg(sheet)
    assert "DIMENSIONS ARE IN INCHES" in svg
    assert f".{3 * 'X'} ±.005" in svg


def test_two_sections_are_two_views_and_keep_apart() -> None:
    sheet = _compose(_raw())
    sections = [v for v in sheet.views if v.projection == "section"]
    assert [v.label for v in sections] == ["SECTION A-A", "SECTION B-B"]
    assert len({v.view_id for v in sections}) == 2
    assert sections[0].anchor != sections[1].anchor
    assert len(sections[0].edges) != len(sections[1].edges)
    top = next(v for v in sheet.views if v.projection == "top")
    assert [ln.label for ln in top.section_lines] == ["A", "B"]


def test_sections_stay_on_a_paper_that_is_full() -> None:
    """With no clear spot left a section lands over another view, which the sheet
    reports, and never off the paper, where nobody could see or drag it."""
    raw = _raw()
    raw["layout"].update(size="A4")
    at = next(i for i, v in enumerate(raw["views"]) if v == "section")
    placement = next(
        v for v in raw["layout"]["views"] if v.get("view_id") == raw["view_ids"][at]
    )
    for n in range(4):
        extra = str(UUID(int=0xF00 + n))
        raw["section_params"][str(len(raw["views"]))] = {
            **raw["section_params"][str(at)],
            "label": "WXYZ"[n],
        }
        raw["views"].append("section")
        raw["view_ids"].append(extra)
        raw["layout"]["views"].append({**placement, "view_id": extra})
    sheet = _compose(raw)
    sections = [v for v in sheet.views if v.projection == "section"]
    assert len(sections) == 6
    for view in sections:
        for line in view.hatch.lines if view.hatch else []:
            assert 0 <= min(line.x1, line.x2) <= max(line.x1, line.x2) <= 297
            assert 0 <= min(line.y1, line.y2) <= max(line.y1, line.y2) <= 210
    assert any("OVERLAP" in issue.message for issue in sheet.layout_issues)


def test_a_section_keeps_its_letter_when_another_goes() -> None:
    raw = _raw()
    for rows in (raw["views"], raw["view_ids"], raw["layout"]["views"]):
        del rows[3]
    raw["section_params"] = {"3": raw["section_params"]["4"]}
    sheet = _compose(raw)
    assert [v.label for v in sheet.views if v.projection == "section"] == [
        "SECTION B-B"
    ]


def test_a_moved_section_moves_alone() -> None:
    raw = _raw()
    before = _compose(raw)
    raw["layout"]["views"][4].update(
        position={"x_mm": 330.0, "y_mm": 60.0}, auto_place=False
    )
    after = _compose(raw)
    moved = UUID(raw["view_ids"][4])
    for old, new in zip(before.views, after.views, strict=True):
        if new.view_id == moved:
            assert (new.anchor.x_mm, new.anchor.y_mm) != (
                old.anchor.x_mm,
                old.anchor.y_mm,
            )


def test_a_repeated_view_id_is_refused() -> None:
    raw = _raw()
    raw["layout"]["views"][4]["view_id"] = raw["layout"]["views"][3]["view_id"]
    with pytest.raises(ValueError, match="repeats a projection"):
        _compose(raw)


def test_the_title_block_follows_the_parts_own_copy_until_it_is_typed() -> None:
    """Nothing on a sheet keeps an older material but what was typed there."""
    raw = _raw()

    def own(name: str, text: str) -> dict[str, Any]:
        held = {
            "id": str(UUID(int=44)),
            "name": name,
            "density_text": text,
            "density_unit": "g/cm3",
            "density_kg_m3": float(text) * 1000,
            "look": "aluminum_machined",
        }
        return {"default_material": f"custom:{UUID(int=44)}", "custom": [held]}

    # 8 429.2 mm3 of it: 40 x 25 x 10 less two bores of 10 mm.
    for name, text, mass in (("Bar", "2.7", "22.8 g"), ("Bar 2", "5.4", "45.5 g")):
        raw["part_materials"] = own(name, text)
        sheet = _compose(raw)
        assert (_cell(sheet, "material"), _cell(sheet, "mass")) == (name, mass)
    raw["layout"]["title_block"].update(material="Bar", mass="22.8 g")
    sheet = _compose(raw)
    assert (_cell(sheet, "material"), _cell(sheet, "mass")) == ("Bar", "22.8 g")
