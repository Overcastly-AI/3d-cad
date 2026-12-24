"""The user's own words on the sheet, made safe for every output.

A title, a name or a note can hold anything a keyboard or a paste can produce. One
rule for each output:

* :func:`plain_text` drops control and invisible characters and composes accents
  ("e" plus an accent is one "é"), for the screen, SVG, PDF and DXF alike;
* :func:`pdf_font` keeps base-14 Courier for what it can carry and embeds a font of
  the same pitch for the rest (Latin Extended, Greek, Cyrillic, Vietnamese);
* :func:`dxf_text` writes a "%%c" or "^J" the user typed so that a CAD system shows
  those characters rather than a diameter sign or a line break.
"""

from __future__ import annotations

import re
import unicodedata
from functools import cache
from pathlib import Path
from typing import cast

from pydantic import BaseModel
from reportlab.pdfbase.pdfmetrics import (
    registerFont,  # pyright: ignore[reportUnknownVariableType]
)
from reportlab.pdfbase.ttfonts import TTFont

#: PDF base-14 font: deterministic, not embedded.
COURIER = "Courier"

#: Embedded for text Courier cannot carry: the first that has every character. Both
#: are 0.6 em wide like Courier, so laid-out text keeps its width.
_EMBEDDED = ("DejaVuSansMono", "JetBrainsMono-Regular")
_FONTS = Path(__file__).parent / "fonts"

_NONCHARACTERS = re.compile("[\ufffe\uffff]")
_DXF_ESCAPE = re.compile(r"\\(?=[UM]\+)")
#: Two percent signs start a code (%%c, %%d, %%p, %%u, %%065 ...).
_PERCENT_CODE = re.compile("%(?=%)")
#: A caret with something after it: ^J is a line break.
_CARET_CODE = re.compile(r"\^(?=.)")


def plain_text(text: str) -> str:
    """``text`` as one line without control or invisible characters."""
    if text.isascii() and text.isprintable():
        return text
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"\s", " ", text)
    return "".join(
        c
        for c in _NONCHARACTERS.sub("", text)
        if unicodedata.category(c) not in ("Cc", "Cf", "Cs")
    )


def plain_model[M: BaseModel](model: M) -> M:
    """A copy of ``model`` with every string in it made plain."""

    def clean(value: object) -> object:
        if isinstance(value, str):
            return plain_text(value)
        if isinstance(value, BaseModel):
            return plain_model(value)
        if isinstance(value, list):
            return [clean(v) for v in cast(list[object], value)]
        return value

    changed = {
        name: new
        for name, old in model
        if (new := clean(old)) != old and name in type(model).model_fields
    }
    return model.model_copy(update=changed) if changed else model


@cache
def _embedded(name: str) -> TTFont:
    font = TTFont(name, str(_FONTS / f"{name}.ttf"))
    registerFont(font)
    return font


def pdf_font(text: str) -> str:
    """The PDF font that carries ``text``: Courier wherever it can."""
    try:
        text.encode("cp1252")
        return COURIER
    except UnicodeEncodeError:
        pass
    for name in _EMBEDDED:
        known = _embedded(name).face.charToGlyph
        if all(ord(c) in known for c in text):
            return name
    return _EMBEDDED[0]


def dxf_text(text: str) -> str:
    """``text`` for a DXF TEXT entity, which reads ``%%c``, ``^J`` and ``\\U+0041`` as
    codes: written so that the reader shows the characters themselves.

    Two percent signs are set apart with a space. The format's own escape (``%%%``)
    is not known to every reader, and one that misses it would show a Ø."""
    text = _PERCENT_CODE.sub("% ", plain_text(text))
    text = _DXF_ESCAPE.sub(r"\\U+005C", _CARET_CODE.sub("^ ", text))
    # The escape has four digits: nothing past them can be written.
    return "".join(c if ord(c) <= 0xFFFF else "?" for c in text)
