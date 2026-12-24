"""What a user types on a drawing prints the same in the SVG, the PDF and the DXF:
other scripts, control characters, and text that a DXF reader takes for codes."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from geometry.drawings import serialize_dxf, serialize_pdf, serialize_svg
from geometry.drawings.compose import place_sheet
from geometry.drawings.evaluate import evaluate_drawing_views
from geometry.drawings.sheet_text import dxf_text, pdf_font, plain_text
from loft_wire.drawing_tolerance import printable
from loft_wire.drawings import ComposeDrawingRequest, ComposedSheet

_REQUEST = Path(__file__).parent / "compose_release_goldens" / "request.json"

NAMES = {
    "author": "Łukasz Żółć",
    "checked_by": "Ελένη Δέλτα",
    "approved_by": "Дмитрий Щукин",
    "company": "Nguyễn Cơ Khí",
}


def _sheet(change: Callable[[dict[str, Any]], None]) -> ComposedSheet:
    raw = json.loads(_REQUEST.read_text("utf-8"))
    change(raw["layout"])
    request = ComposeDrawingRequest.model_validate(raw)
    return place_sheet(
        evaluate_drawing_views(request),
        request.dimensions,
        request.layout,
        request.annotations,
    )


def test_other_scripts_print_in_every_format(
    dxf_texts: Callable[..., list[str]],
) -> None:
    sheet = _sheet(lambda layout: layout["title_block"].update(NAMES))
    svg, dxf = serialize_svg(sheet), dxf_texts(serialize_dxf(sheet))
    pdf = serialize_pdf(sheet)
    assert pdf == serialize_pdf(sheet)
    for name in NAMES.values():
        assert name in svg
        assert name in dxf
        assert pdf_font(name) != "Courier"
    # Both embedded fonts are in the file, subset, and Courier still carries the rest.
    fonts = set(re.findall(rb"/BaseFont /(?:[A-Z]{6}\+)?([\w-]+)", pdf))
    assert {b"DejaVuSansMono", b"JetBrainsMono-Regular", b"Courier"} <= fonts


def test_a_sheet_courier_can_carry_embeds_nothing() -> None:
    assert b"FontFile2" not in serialize_pdf(_sheet(lambda layout: None))
    assert pdf_font("Ø10 ±0.1 Müller €") == "Courier"


def test_control_characters_never_reach_the_sheet(
    dxf_texts: Callable[..., list[str]],
) -> None:
    def spoil(layout: dict[str, Any]) -> None:
        layout["title_block"]["notes"] = "Deburr\nall\x07 edges\u200b"
        layout["title_block"]["author"] = "Ann\x00 Lee\u202e"

    sheet = _sheet(spoil)
    svg, pdf = serialize_svg(sheet), serialize_pdf(sheet)
    texts = [t.text for b in sheet.blocks for t in b.texts]
    assert "Ann Lee" in texts and "Deburr all edges" in texts
    assert "Ann Lee" in dxf_texts(serialize_dxf(sheet))
    assert b"(Ann Lee) Tj" in pdf
    assert not re.search("[\x00-\x08\x0b-\x1f\x7f\u200b\u202e]", svg)


@pytest.mark.parametrize(
    "typed",
    [
        "%%c10",
        "50%%d",
        "100%",
        "%%%",
        "%%%%p",
        "%%u UNDERLINE",
        "A^JB",
        "\\U+0041",
        "\\M+182A0",
        "C:\\UNITS",
    ],
)
def test_dxf_codes_in_user_text_read_back_as_typed(
    typed: str, dxf_texts: Callable[..., list[str]]
) -> None:
    from ezdxf.lldxf.encoding import decode_dxf_unicode
    from ezdxf.tools.text import plain_text as shown_by_cad

    typed_apart = re.sub("%(?=%)", "% ", typed)
    assert shown_by_cad(decode_dxf_unicode(dxf_text(typed))) == typed_apart
    sheet = _sheet(lambda layout: layout["title_block"].update(author=typed))
    assert typed_apart in [shown_by_cad(t) for t in dxf_texts(serialize_dxf(sheet))]


def test_plain_text_composes_accents() -> None:
    assert plain_text("Rene\u0301") == "René"
    assert plain_text("a\tb") == "a b"


@pytest.mark.parametrize("text", [*NAMES.values(), "Қазақ", "2X", "±0.1"])
def test_affixes_and_revisions_take_what_the_fonts_carry(text: str) -> None:
    assert printable(text) == text


@pytest.mark.parametrize("text", ["部品", "⌀", "a\nb", "a\x07"])
def test_affixes_and_revisions_refuse_the_rest(text: str) -> None:
    with pytest.raises(ValueError):
        printable(text)
