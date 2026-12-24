"""ISO 286 limit deviations for the common tolerance classes, sizes to 500 mm.

Built the way the standard builds them: a standard tolerance (IT grade) and a
fundamental deviation per size range. The numbers were transcribed from
ISO 286-1:1988 tables 1 to 3 (as republished in IS 919 Part 1:1993) and compared
entry by entry with an independent publication (RoyMech's ISO 286 tables); every
value here agrees in both. What could not be confirmed is left out: K6 and N7 up
to 3 mm (:data:`_UNCONFIRMED`), and JS7 and coarser, whose values the standard
itself leaves open ("may be rounded").
"""

from __future__ import annotations

from bisect import bisect_left
from typing import NamedTuple

from loft_wire.drawing_tolerance import FitClass

#: Upper bound (mm, inclusive) of each size range; the first starts above 0.
_TO = (
    3, 6, 10, 14, 18, 24, 30, 40, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225,
    250, 280, 315, 355, 400, 450, 500,
)  # fmt: skip

#: How many of the ranges above each of the 13 main size ranges spans.
_SPANS = (1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 2, 2, 2)


def _main(*values: float) -> tuple[float, ...]:
    """Spread one value per main size range over the 25 ranges."""
    return tuple(v for v, n in zip(values, _SPANS, strict=True) for _ in range(n))


#: Standard tolerances (µm), ISO 286-1 table 1.
_IT: dict[int, tuple[float, ...]] = {
    5: _main(4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27),
    6: _main(6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40),
    7: _main(10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63),
    8: _main(14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97),
    9: _main(25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155),
    10: _main(40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250),
    11: _main(60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400),
}

#: Upper deviation es (µm, as a distance below zero) of shafts c to h; the holes
#: C to H carry the same distance as their lower deviation EI above zero.
_BELOW: dict[str, tuple[float, ...]] = {
    "c": (
        60, 70, 80, 95, 95, 110, 110, 120, 130, 140, 150, 170, 180, 200, 210, 230,
        240, 260, 280, 300, 330, 360, 400, 440, 480,
    ),
    "d": _main(20, 30, 40, 50, 65, 80, 100, 120, 145, 170, 190, 210, 230),
    "e": _main(14, 20, 25, 32, 40, 50, 60, 72, 85, 100, 110, 125, 135),
    "f": _main(6, 10, 13, 16, 20, 25, 30, 36, 43, 50, 56, 62, 68),
    "g": _main(2, 4, 5, 6, 7, 9, 10, 12, 14, 15, 17, 18, 20),
    "h": _main(*([0] * 13)),
}  # fmt: skip

#: Lower deviation ei (µm) of shafts k (IT4 to IT7) to u; holes K to S mirror it.
_ABOVE: dict[str, tuple[float, ...]] = {
    "k": _main(0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5),
    "m": _main(2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23),
    "n": _main(4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40),
    "p": _main(6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68),
    "r": (
        10, 15, 19, 23, 23, 28, 28, 34, 34, 41, 43, 51, 54, 63, 65, 68, 77, 80, 84,
        94, 98, 108, 114, 126, 132,
    ),
    "s": (
        14, 19, 23, 28, 28, 35, 35, 43, 43, 53, 59, 71, 79, 92, 100, 108, 122, 130,
        140, 158, 170, 190, 208, 232, 252,
    ),
    "u": (
        18, 23, 28, 33, 33, 41, 48, 60, 70, 87, 102, 124, 144, 170, 190, 210, 236,
        258, 284, 315, 350, 390, 435, 490, 540,
    ),
}  # fmt: skip

#: Δ (µm), ISO 286-1 table 3: what a hole K to S of grade 6 or 7 sits higher than
#: the mirrored shaft.
_DELTA: dict[int, tuple[float, ...]] = {
    6: _main(0, 3, 3, 3, 4, 5, 6, 7, 7, 9, 9, 11, 13),
    7: _main(0, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23),
}


class LimitDeviations(NamedTuple):
    """Upper and lower deviation from the nominal size, in mm."""

    upper: float
    lower: float


#: A model size this close to a range edge (mm) is meant to be on it: a modelled Ø18
#: measures 18.0000000004.
_EDGE_NOISE = 0.001

#: Ignored at a range boundary (mm) by a PRINTED size: half the sixth decimal of an
#: inch, the finest a size is printed, so .393701 in is still "up to and including 10".
_SIZE_TOL = 1.3e-5


#: Entries without two agreeing sources: (class, index of the size range).
_UNCONFIRMED = {("K6", 0), ("N7", 0)}


def basic_size(size_mm: float) -> float:
    """The size a fit is chosen for: the model's, or the range edge it stands on."""
    edge = min(_TO, key=lambda to: abs(to - size_mm))
    return float(edge) if abs(edge - size_mm) <= _EDGE_NOISE else size_mm


def size_range(size_mm: float) -> int | None:
    """The index of the size range a printed size reads in; None off the table."""
    if not size_mm > _SIZE_TOL or size_mm > _TO[-1] + _SIZE_TOL:
        return None
    return bisect_left(_TO, size_mm - _SIZE_TOL)


def fit_deviations(fit: FitClass, size_mm: float) -> LimitDeviations | None:
    """The limit deviations of ``fit`` at ``size_mm``, or None off the table.

    ``size_mm`` is the basic size, which is the one PRINTED: the reader looks the
    class up by it."""
    i = size_range(size_mm)
    if i is None or (fit, i) in _UNCONFIRMED:
        return None
    letter = fit.rstrip("0123456789")
    grade = int(fit[len(letter) :])
    it = _IT[grade][i]
    hole = letter[0].isupper()
    key = letter.lower()
    if key == "js":
        upper, lower = it / 2, -it / 2
    elif key in _BELOW:
        d = _BELOW[key][i]
        upper, lower = (d + it, d) if hole else (-d, -d - it)
    elif not hole:
        ei = _ABOVE[key][i]
        upper, lower = ei + it, ei
    else:
        es = -_ABOVE[key][i]
        if grade in _DELTA:
            es += _DELTA[grade][i]
        elif key == "n" and i > 0:
            es = 0  # N9 above 3 mm
        upper, lower = es, es - it
    return LimitDeviations(upper / 1000, lower / 1000)
