"""A dimension's printed text: size, tolerance, prefix and suffix.

THE rounding rule of a Loft drawing, in one place (a shop makes the part to these
numbers):

1. The size is the model's own, rounded half-up to its decimal places. "auto" is
   2 places in millimetres with the zeros dropped and 3 in inches with the zeros
   kept; a toleranced size gets as many places as its tolerance, and more when
   rounding would eat into the tolerance (:data:`_MAX_LOSS`). A precision the user
   chose is printed as chosen, unless a tolerance hangs on the size (rule 3).
2. A tolerance prints exactly as typed. Converted to the sheet's other unit (or
   taken from the ISO 286 table on an inch sheet) it is rounded INWARD.
3. THE BAND READ OFF THE SHEET NEVER REACHES OUTSIDE THE BAND ON THE MODEL. A size
   with a tolerance as typed gets as many places as it takes to print it exactly
   (:data:`_EXACT`), whatever precision was chosen: 40.05 ±0.05 at one place would
   read 40.0 ±0.05. With a converted tolerance the rounded size is allowed for in
   the deviations. Limits are the model size plus the exact deviations, the upper
   rounded down and the lower up.
4. A fit belongs to its basic size AS PRINTED (ISO 286): the size range, and with it
   the deviations and the limits, are looked up by the number on the sheet. The size
   gets more places until it reads in the model's own size range (Ø18 is .70866 in:
   .7087 is over 18 mm), and when rounding moves it by a real part of the band.

Inches follow ASME Y14.5 (no zero before the point, a tolerance with the same number
of places as its size); millimetres follow ISO 129-1.
"""

from __future__ import annotations

import math
import re
from decimal import ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, Decimal
from itertools import pairwise
from typing import Literal, NamedTuple

from loft_wire.drawing_dims import DimensionStyle, HoleCallout
from loft_wire.drawing_tolerance import (
    DeviationTolerance,
    DrawingUnit,
    FitTolerance,
    LimitsTolerance,
    SymmetricTolerance,
    ToleranceUnit,
)
from loft_wire.drawings import ComposedDimLine, ComposedDimText, ComposedTextRun

from geometry.drawings.iso286 import basic_size, fit_deviations, size_range
from geometry.drawings.layout import _TXT, Vec2  # pyright: ignore[reportPrivateUsage]

#: Height of stacked deviations relative to the size (ISO 129-1, ASME Y14.5 both
#: allow smaller deviations; SolidWorks' default scale is close to this).
_STACK_MM = 2.5
#: Advance per character, in text heights (the sheet's monospaced face).
_ADVANCE = 0.62
#: Pitch of two stacked lines, in text heights.
_LEADING = 1.12

_MM_PER_IN = Decimal("25.4")
#: The kernel's measuring noise, removed before a limit is rounded inward: without
#: it 12.7000000001 would push a lower limit up by a whole last place.
_SNAP_MM = Decimal("0.00001")
_SNAP_IN = Decimal("0.000001")
_SNAP_DEG = Decimal("0.000001")
#: The most of a tolerance band that rounding may use up before a place is added.
_MAX_LOSS = Decimal("0.05")
#: How far a printed size may be from the model's under a tolerance as typed: the
#: snap above (and for an angle, half its fourth place).
_EXACT = {
    "mm": Decimal("0.000026"),
    "in": Decimal("0.000001"),
    "deg": Decimal("0.00005"),
}
_MAX_PLACES = 6
#: Default places: (sizes, converted tolerances) per unit.
_AUTO_PLACES: dict[str, tuple[int, int]] = {"mm": (2, 3), "in": (3, 4), "deg": (1, 2)}

#: Printed instead of deviations when a size is off the ISO 286 table.
NO_TABLE_VALUE = "(NO TABLE VALUE)"


class DimLabel(NamedTuple):
    """A dimension's text: the plain reading, and its runs when it is not one line."""

    text: str
    runs: tuple[ComposedTextRun, ...] = ()
    #: The characters a basic dimension boxes (its size, not its "2X").
    boxed: tuple[int, int] | None = None
    #: The decimals printed when the tolerance needs more than were chosen.
    raised_places: int | None = None

    def at(self, x: float, y: float, angle: float) -> ComposedDimText:
        return ComposedDimText(
            x=x,
            y=y,
            angle=angle,
            value=self.text,
            runs=list(self.runs),
            raised_places=self.raised_places,
        )

    @property
    def half(self) -> Vec2:
        return text_half_extent(self.text, self.runs)

    @property
    def lift(self) -> float:
        """Distance from the dimension line to the text's centre. Stacked text keeps
        its halo off the line, so the line stays whole under it."""
        return self.half.y + 0.3 if self.runs else _TXT * 0.5 + 0.6


def basic_box(label: DimLabel, text: ComposedDimText) -> list[ComposedDimLine]:
    """The box round a basic dimension's size, turned with its text."""
    if label.boxed is None:
        return []
    start, end = label.boxed
    n = len(label.text)
    pitch = _TXT * _ADVANCE
    left, right = (start - n / 2) * pitch - 0.7, (end - n / 2) * pitch + 0.7
    half_h = _TXT / 2 + 0.8
    a = math.radians(text.angle)

    def turned(dx: float, dy: float) -> tuple[float, float]:
        return (
            text.x + dx * math.cos(a) - dy * math.sin(a),
            text.y + dx * math.sin(a) + dy * math.cos(a),
        )

    corners = [
        turned(left, -half_h),
        turned(right, -half_h),
        turned(right, half_h),
        turned(left, half_h),
    ]
    return [
        ComposedDimLine(x1=p[0], y1=p[1], x2=q[0], y2=q[1], role="box")
        for p, q in pairwise([*corners, corners[0]])
    ]


def text_half_extent(
    text: str, runs: tuple[ComposedTextRun, ...] | list[ComposedTextRun] = ()
) -> Vec2:
    """Half-extents (mm) of the paper halo behind a dimension's text."""
    if not runs:
        return Vec2((len(text) * _TXT * 0.62 + 1.8) / 2, (_TXT + 1.4) / 2)
    return Vec2(
        max(abs(r.dx) + len(r.text) * r.size_mm * _ADVANCE / 2 for r in runs) + 0.9,
        max(abs(r.dy) + r.size_mm / 2 for r in runs) + 0.7,
    )


# --- numbers ---------------------------------------------------------------------


def _text(value: Decimal, unit: str) -> str:
    """A quantized number; no ``-0``, and no zero before an inch's point."""
    if value == 0:
        value = abs(value)
    text = f"{value:f}"
    if unit == "in":
        text = text.replace("0.", ".", 1) if text.lstrip("-").startswith("0.") else text
    return text


def _round(value: Decimal, places: int, rounding: str) -> Decimal:
    return value.quantize(Decimal(1).scaleb(-places), rounding)


def _strip(text: str) -> str:
    return text.rstrip("0").rstrip(".") if "." in text else text


def _convert(value: Decimal, frm: str, to: str) -> Decimal:
    if frm == to:
        return value
    return value / _MM_PER_IN if to == "in" else value * _MM_PER_IN


def _size(value: float, unit: str) -> Decimal:
    """The model size in the printed unit, exact but for the kernel's noise."""
    exact = Decimal(value)
    if unit == "deg":
        return exact.quantize(_SNAP_DEG, ROUND_HALF_UP)
    snapped = exact.quantize(_SNAP_MM, ROUND_HALF_UP)
    if unit == "mm":
        return snapped
    return (snapped / _MM_PER_IN).quantize(_SNAP_IN, ROUND_HALF_UP)


def _places_of(value: Decimal) -> int:
    exponent = value.normalize().as_tuple().exponent
    return max(0, -exponent) if isinstance(exponent, int) else 0


class _Band(NamedTuple):
    """A tolerance's two deviations in the printed unit."""

    upper: Decimal
    lower: Decimal
    #: Places the deviations are printed with.
    places: int
    #: The size the exact deviations are taken from.
    size: Decimal
    exact_upper: Decimal
    exact_lower: Decimal


class _Deviations(NamedTuple):
    """A tolerance's two deviations as typed, or from the ISO 286 table."""

    upper: Decimal
    lower: Decimal
    unit: ToleranceUnit


def _deviations(style: DimensionStyle, basic_mm: Decimal) -> _Deviations | None:
    """The deviations of a dimension's tolerance; None when it has no numbers."""
    tol = style.tolerance
    if isinstance(tol, FitTolerance):
        dev = fit_deviations(tol.fit, float(basic_mm))
        if dev is None:
            return None
        upper, lower, unit = dev.upper, dev.lower, "mm"
    elif isinstance(tol, SymmetricTolerance):
        upper, lower, unit = tol.plus_minus, -tol.plus_minus, tol.unit
    elif isinstance(tol, DeviationTolerance | LimitsTolerance):
        upper, lower, unit = tol.upper, tol.lower, tol.unit
    else:
        return None
    return _Deviations(Decimal(repr(upper)), Decimal(repr(lower)), unit)


def _band(size: Decimal, printed: Decimal, dev: _Deviations, unit: str) -> _Band:
    """The deviations to print beside ``printed``: as typed, or converted, measured
    from the size as it is printed, and rounded inward."""
    if dev.unit == unit:
        places = max(_places_of(dev.upper), _places_of(dev.lower))
        return _Band(dev.upper, dev.lower, places, size, dev.upper, dev.lower)
    exact_up = _convert(dev.upper, dev.unit, unit)
    exact_low = _convert(dev.lower, dev.unit, unit)
    band = exact_up - exact_low
    # The snap of the size is not a shift: it must not turn a 0 into +.0001.
    shift = size - printed
    if abs(shift) <= _EXACT[unit]:
        shift = Decimal(0)
    places = _AUTO_PLACES[unit][1]
    while True:
        up = _round(exact_up + shift, places, ROUND_FLOOR)
        low = _round(exact_low + shift, places, ROUND_CEILING)
        if places >= _MAX_PLACES or band - (up - low) <= 2 * _MAX_LOSS * band:
            return _Band(up, low, places, size, exact_up, exact_low)
        places += 1


class _Printed(NamedTuple):
    """A size ready to print, with its tolerance."""

    size: Decimal
    places: int
    band: _Band | None


def _toleranced_size(value: float, style: DimensionStyle, unit: str) -> _Printed:
    """The size's places and its band, by rules 1 to 4."""
    tol, precision = style.tolerance, style.precision
    fit = isinstance(tol, FitTolerance)
    if fit:
        value = basic_size(value)
    size = _size(value, unit)
    # Not snapped to the inch's sixth place, to tell how far a rounded size is off.
    model = _convert(_size(value, "mm"), "mm", unit) if unit == "in" else size
    chosen = isinstance(precision, int)
    places = precision if isinstance(precision, int) else _least_places(style, unit)
    in_range = size_range(float(_size(value, "mm")))
    while True:
        printed = _round(size, places, ROUND_HALF_UP)
        basic_mm = _convert(printed, unit, "mm")
        if fit and places < _MAX_PLACES and size_range(float(basic_mm)) != in_range:
            places += 1
            continue
        dev = _deviations(style, basic_mm)
        if dev is None:
            return _Printed(printed, places, None)
        band = _band(printed if fit else model, printed, dev, unit)
        width = band.exact_upper - band.exact_lower
        if fit:
            allowed = 2 * _MAX_LOSS * width
        elif isinstance(tol, LimitsTolerance):
            # The size itself is not printed, only its limits.
            allowed = size if chosen else _MAX_LOSS * width
        else:
            allowed = _EXACT[unit] if dev.unit == unit else _MAX_LOSS * width
        short = not chosen and places < band.places
        if places >= _MAX_PLACES or not (short or abs(printed - model) > allowed):
            return _Printed(printed, places, band)
        places += 1


def _least_places(style: DimensionStyle, unit: str) -> int:
    """The places a size has before a tolerance asks for more. Null is a dimension
    stored before precision existed."""
    if style.precision == "auto":
        return _AUTO_PLACES[unit][0]
    return 1 if unit == "deg" else 3


def _deviation_text(value: Decimal, places: int, unit: str, *, upper: bool) -> str:
    """``+0.1`` / ``-0.05``; zero is ``0`` in mm and ``+.000`` / ``-.000`` in inches."""
    if value == 0:
        if unit != "in":
            return "0"
        return ("+" if upper else "-") + _text(
            _round(value, places, ROUND_HALF_UP), unit
        )
    text = _text(_round(value, places, ROUND_HALF_UP), unit)
    return text if value < 0 else f"+{text}"


def limit_texts(band: _Band, places: int, unit: str) -> tuple[str, str]:
    """The upper and lower limit, rounded inward (rule 3)."""
    upper, lower = band.size + band.exact_upper, band.size + band.exact_lower
    while True:
        up = _round(upper, places, ROUND_FLOOR)
        low = _round(lower, places, ROUND_CEILING)
        loss = (upper - lower) - (up - low)
        if places >= _MAX_PLACES or loss <= 2 * _MAX_LOSS * (upper - lower):
            return _text(up, unit), _text(low, unit)
        places += 1


class NumberFormat(NamedTuple):
    """How a sheet prints its numbers."""

    unit: DrawingUnit = "mm"
    #: The general tolerance goes by decimal places, so the places of a size mean
    #: something and its zeros are never dropped.
    fixed_places: bool = False


#: Millimetres, zeros dropped: every sheet that states nothing else.
MM_FORMAT = NumberFormat()


def size_text(value: float, unit: str, style: DimensionStyle, fmt: NumberFormat) -> str:
    """A size (mm or degrees) without a tolerance, as printed."""
    out = "deg" if unit == "deg" else fmt.unit
    size = _size(value, out) if out == "in" else Decimal(value)
    precision = style.precision
    places = precision if isinstance(precision, int) else _least_places(style, out)
    return _size_as_printed(_round(size, places, ROUND_HALF_UP), out, style, fmt)


def _size_as_printed(
    size: Decimal, unit: str, style: DimensionStyle, fmt: NumberFormat
) -> str:
    text = _text(size, unit)
    if style.precision == "auto" and unit != "in" and not fmt.fixed_places:
        text = _strip(text)
    return text


# --- the text and its runs -------------------------------------------------------


class _Stack(NamedTuple):
    """Two numbers one above the other."""

    upper: str
    lower: str
    size_mm: float

    @property
    def flat(self) -> str:
        return f"{self.upper}/{self.lower}"


def _assemble(parts: list[str | _Stack]) -> DimLabel:
    """The plain reading, plus placed runs when a part is stacked."""
    flat = ""
    for part in parts:
        flat += part if isinstance(part, str) else part.flat
    if not any(isinstance(p, _Stack) for p in parts):
        return DimLabel(flat)
    widths = [
        len(p) * _TXT * _ADVANCE
        if isinstance(p, str)
        else max(len(p.upper), len(p.lower)) * p.size_mm * _ADVANCE
        for p in parts
    ]
    x = -sum(widths) / 2
    runs: list[ComposedTextRun] = []
    for part, width in zip(parts, widths, strict=True):
        if isinstance(part, str):
            # Set solid: outer spaces are room, not ink, and SVG would drop them.
            text = part.strip()
            if text:
                lead = len(part) - len(part.lstrip())
                centre = x + (lead + len(text) / 2) * _TXT * _ADVANCE
                runs.append(ComposedTextRun(dx=centre, dy=0.0, size_mm=_TXT, text=text))
        else:
            dy = part.size_mm * _LEADING / 2
            for text, sign in ((part.upper, -1), (part.lower, 1)):
                # Left-aligned, so the signs stand over one another.
                centre = x + len(text) * part.size_mm * _ADVANCE / 2
                runs.append(
                    ComposedTextRun(
                        dx=centre, dy=sign * dy, size_mm=part.size_mm, text=text
                    )
                )
        x += width
    return DimLabel(flat, tuple(runs))


def _toleranced(
    value: float, unit: str, style: DimensionStyle, fmt: NumberFormat, before: str
) -> list[str | _Stack]:
    """One size with its tolerance, ``before`` being its Ø or R."""
    out = "deg" if unit == "deg" else fmt.unit
    mark = "°" if unit == "deg" else ""
    tol = style.tolerance
    if tol is None or tol.type in ("basic", "reference"):
        size = f"{before}{size_text(value, unit, style, fmt)}{mark}"
        return [f"({size})" if tol is not None and tol.type == "reference" else size]
    printed, places, band = _toleranced_size(value, style, out)
    size = f"{before}{_size_as_printed(printed, out, style, fmt)}{mark}"

    if band is not None and out == "in" and places > band.places:
        band = band._replace(places=places)  # ASME: as many places as the size

    def deviations(b: _Band) -> _Stack:
        return _Stack(
            _deviation_text(b.upper, b.places, out, upper=True) + mark,
            _deviation_text(b.lower, b.places, out, upper=False) + mark,
            _STACK_MM,
        )

    def limits(b: _Band, size_mm: float) -> _Stack:
        # A chosen precision is honoured, but never at the tolerance's expense.
        at = max(places, b.places)
        upper, lower = limit_texts(b, at, out)
        return _Stack(f"{before}{upper}{mark}", f"{before}{lower}{mark}", size_mm)

    if isinstance(tol, FitTolerance):
        head = f"{size} {tol.fit}"
        if tol.show == "class":
            return [head]
        if band is None:
            return [f"{head} {NO_TABLE_VALUE}"]
        stack = (
            deviations(band) if tol.show == "deviations" else limits(band, _STACK_MM)
        )
        return [f"{head} (", stack, ")"]
    assert band is not None  # every other tolerance has numbers
    if isinstance(tol, SymmetricTolerance):
        # Converted, the two sides can differ by the rounding of the size.
        pm = _text(
            _round(min(band.upper, -band.lower), band.places, ROUND_HALF_UP), out
        )
        return [f"{size} ±{pm}{mark}"]
    if isinstance(tol, LimitsTolerance):
        return [limits(band, _TXT)]
    return [f"{size} ", deviations(band)]


def _hole_tail(hole: HoleCallout, style: DimensionStyle, fmt: NumberFormat) -> str:
    """What follows a hole callout's diameter: THRU or depth, then the recess."""

    def number(value: float, unit: str = "mm") -> str:
        return size_text(value, unit, style, fmt)

    if hole.thru or hole.depth_mm is None:
        text = " THRU"
    else:
        text = f" x {number(hole.depth_mm)} DEEP"
    if hole.cbore_diameter_mm is not None and hole.cbore_depth_mm is not None:
        text += (
            f", CBORE Ø{number(hole.cbore_diameter_mm)}"
            f" x {number(hole.cbore_depth_mm)} DEEP"
        )
    if hole.csink_diameter_mm is not None and hole.csink_angle_deg is not None:
        text += (
            f", CSK Ø{number(hole.csink_diameter_mm)}"
            f" x {number(hole.csink_angle_deg, 'deg')}°"
        )
    return text


_BEFORE = {"diameter": "Ø", "radius": "R"}


def dimension_label(
    dim_type: str,
    value: float,
    unit: str | None,
    style: DimensionStyle,
    fmt: NumberFormat,
    *,
    hole: HoleCallout | None = None,
    foreshortened: bool = False,
) -> DimLabel:
    """The whole text of one measured dimension."""
    of = "deg" if unit == "deg" else "mm"
    parts: list[str | _Stack] = ["~"] if foreshortened else []
    if style.prefix:
        parts.append(f"{style.prefix} ")
    box_from = len("".join(p for p in parts if isinstance(p, str)))
    box_len = 0
    if hole is not None:
        # Callouts are newer than precision: unset means the drafting default.
        if style.precision is None:
            style = style.model_copy(update={"precision": "auto"})
        if hole.count > 1:
            parts.append(f"{hole.count}X ")
            box_from += len(f"{hole.count}X ")
        size = _toleranced(hole.diameter_mm, "mm", style, fmt, "Ø")
        parts += size
        parts.append(_hole_tail(hole, style, fmt))
    else:
        size = _toleranced(value, of, style, fmt, _BEFORE.get(dim_type, ""))
        parts += size
    if style.tolerance is not None and style.tolerance.type == "basic":
        box_len = sum(len(p) for p in size if isinstance(p, str))
    if style.suffix:
        parts.append(f" {style.suffix}")
    merged: list[str | _Stack] = []
    for part in parts:
        if isinstance(part, str) and merged and isinstance(merged[-1], str):
            merged[-1] += part
        else:
            merged.append(part)
    label = _assemble(merged)._replace(raised_places=_raised_places(size, style))
    return label._replace(boxed=(box_from, box_from + box_len)) if box_len else label


def _raised_places(size: list[str | _Stack], style: DimensionStyle) -> int | None:
    """The decimals the size was printed with, when more than the user chose."""
    if style.tolerance is None or not isinstance(style.precision, int):
        return None
    first = size[0] if isinstance(size[0], str) else size[0].upper
    number = re.search(r"\d*\.(\d+)|\d+", first)
    places = len(number[1] or "") if number is not None else 0
    return places if places > style.precision else None


def format_dimension_label(
    dim_type: str,
    value: float,
    unit: str | None,
    precision: int | Literal["auto"] | None = None,
) -> str:
    """The plain text of an untoleranced dimension in millimetres."""
    style = DimensionStyle(precision=precision)
    return dimension_label(dim_type, value, unit, style, MM_FORMAT).text


def format_hole_callout(
    hole: HoleCallout, precision: int | Literal["auto"] | None = None
) -> str:
    """A hole callout's text: ``4X Ø9 THRU`` / ``Ø6.6 x 10 DEEP``, then a Hole
    feature's recess: ``, CBORE Ø11 x 6.4 DEEP`` / ``, CSK Ø12 x 90°`` (the
    ASME words, on one line).

    The depth is written ``x 10 DEEP`` rather than with the ASME depth glyph, which
    neither the PDF base-14 font nor a cp1252 DXF can carry.
    """
    style = DimensionStyle(precision=precision)
    return dimension_label(
        "hole_callout", hole.diameter_mm, "mm", style, MM_FORMAT, hole=hole
    ).text
