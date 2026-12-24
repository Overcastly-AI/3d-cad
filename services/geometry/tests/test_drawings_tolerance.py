"""The numbers a toleranced dimension prints (geometry.drawings.dim_label).

A shop makes the part to these, so every rule the module states is pinned: rounding,
inward conversion, limits, inches, and the ISO 286 table.
"""

from __future__ import annotations

import random
import re
from decimal import Decimal
from typing import get_args

import pytest
from geometry.drawings.dim_label import NumberFormat, dimension_label
from geometry.drawings.iso286 import fit_deviations
from geometry.drawings.release_blocks import general_tolerance_lines, mass_text, wrap
from loft_wire.drawing_dims import DimensionStyle, HoleCallout
from loft_wire.drawing_tolerance import (
    BasicTolerance,
    DecimalPlaceTolerance,
    DeviationTolerance,
    DimensionTolerance,
    FitClass,
    FitTolerance,
    Iso2768Tolerance,
    LimitsTolerance,
    ReferenceTolerance,
    SymmetricTolerance,
    TextTolerance,
)
from loft_wire.drawings import HoleCalloutDimensionParams, LinearDimensionParams
from pydantic import TypeAdapter, ValidationError

MM = NumberFormat()
IN = NumberFormat("in")


def text(
    value: float,
    tolerance: DimensionTolerance | None = None,
    fmt: NumberFormat = MM,
    precision: object = "auto",
    kind: str = "linear",
    unit: str = "mm",
    **style: str,
) -> str:
    dim = DimensionStyle.model_construct(
        precision=precision,
        tolerance=tolerance,
        prefix=style.get("prefix"),
        suffix=style.get("suffix"),
    )
    return dimension_label(kind, value, unit, dim, fmt).text


def fit_tol(fit: str, show: str) -> FitTolerance:
    return FitTolerance(fit=fit, show=show)  # type: ignore[arg-type]


def sym(value: float, unit: str = "mm") -> SymmetricTolerance:
    return SymmetricTolerance(plus_minus=value, unit=unit)  # type: ignore[arg-type]


def dev(upper: float, lower: float, unit: str = "mm") -> DeviationTolerance:
    return DeviationTolerance(upper=upper, lower=lower, unit=unit)  # type: ignore[arg-type]


def lim(upper: float, lower: float, unit: str = "mm") -> LimitsTolerance:
    return LimitsTolerance(upper=upper, lower=lower, unit=unit)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("value", "tolerance", "expected"),
    [
        (40.0, sym(0.1), "40 ±0.1"),
        # Both deviations with the same places (ISO 129-1), a zero as plain 0.
        (40.0, dev(0.1, -0.05), "40 +0.10/-0.05"),
        (40.0, dev(0.1, 0), "40 +0.1/0"),
        (40.0, dev(-0.02, -0.05), "40 -0.02/-0.05"),
        (40.0, lim(0.1, -0.05), "40.10/39.95"),
        (40.0, BasicTolerance(), "40"),
        (40.0, ReferenceTolerance(), "(40)"),
        # The measured size's own noise never moves a limit by a whole place.
        (39.9999999999, lim(0.1, -0.05), "40.10/39.95"),
        (40.0000000001, lim(0.1, -0.05), "40.10/39.95"),
        # Rounding the size may not eat the tolerance: 12.35 +0.01 would allow
        # 12.36, past the true 12.355.
        (12.345, dev(0.01, 0), "12.345 +0.01/0"),
        (12.345, sym(0.5), "12.345 ±0.5"),
        (12.5, sym(0.005), "12.5 ±0.005"),
    ],
)
def test_millimetres(
    value: float, tolerance: DimensionTolerance, expected: str
) -> None:
    assert text(value, tolerance) == expected


@pytest.mark.parametrize(
    ("value", "tolerance", "expected"),
    [
        (12.7, None, ".500"),
        (25.4, None, "1.000"),
        (0.0, None, ".000"),
        (12.7, sym(0.005, "in"), ".500 ±.005"),
        # As many places as the tolerance, zeros kept (ASME Y14.5).
        (12.7, sym(0.0005, "in"), ".5000 ±.0005"),
        (12.7, dev(0.01, 0, "in"), ".500 +.010/-.000"),
        (12.7, lim(0.002, -0.001, "in"), ".502/.499"),
        # Typed in mm, printed in inches: inward. 0.1 mm = .003937 in.
        (25.4, sym(0.1), "1.0000 ±.0039"),
        (25.4, dev(0.1, -0.05), "1.0000 +.0039/-.0019"),
        # 1.003937 down, .998031.. up.
        (25.4, lim(0.1, -0.05), "1.0039/.9981"),
    ],
)
def test_inches(
    value: float, tolerance: DimensionTolerance | None, expected: str
) -> None:
    assert text(value, tolerance, IN) == expected


def test_inch_tolerance_on_a_millimetre_sheet_rounds_inward() -> None:
    # .005 in = 0.127 mm exactly; .0001 in = 0.00254 mm.
    assert text(10, sym(0.005, "in")) == "10 ±0.127"
    assert text(10, dev(0.0001, 0, "in")) == "10 +0.0025/0"


@pytest.mark.parametrize("unit", ["mm", "in"])
@pytest.mark.parametrize("other", ["mm", "in"])
def test_printed_limits_never_exceed_the_true_ones(unit: str, other: str) -> None:
    """The safety property, over many sizes: the print only ever allows less."""
    per = {"mm": Decimal(1), "in": Decimal("25.4")}
    fmt = NumberFormat(unit)  # type: ignore[arg-type]
    for i in range(1, 400):
        size = i * 0.37
        for up, low in ((0.1, -0.05), (0.013, 0.0), (0.0, -0.021), (1.27, -0.003)):
            shown = text(size, lim(up, low, other), fmt)
            hi, lo = (Decimal(t) * per[unit] for t in shown.split("/"))
            exact = Decimal(repr(round(size, 5)))
            noise = Decimal("0.000026")  # the inch snap, 1e-6 in
            assert hi <= exact + Decimal(repr(up)) * per[other] + noise
            assert lo >= exact + Decimal(repr(low)) * per[other] - noise
            band = Decimal(repr(up)) * per[other] - Decimal(repr(low)) * per[other]
            assert Decimal("0.88") * band <= hi - lo


def test_limits_add_places_rather_than_collapse() -> None:
    assert text(10, lim(0.004, 0.001), precision=1) == "10.004/10.001"


def test_explicit_precision_is_printed_as_chosen() -> None:
    assert text(40, sym(0.1), precision=3) == "40.000 ±0.1"
    assert text(40.05, sym(0.05), precision=2) == "40.05 ±0.05"
    # ... unless it would move the size, and the band with it.
    assert text(40.05, sym(0.05), precision=1) == "40.05 ±0.05"
    assert text(12.345, sym(0.1), precision=1) == "12.345 ±0.1"
    assert text(12.345, None, precision=0) == "12"
    # A dimension stored before precision existed keeps its three places.
    assert text(12.345, None, precision=None) == "12.345"


def test_a_dimension_without_a_precision_gets_the_places_its_tolerance_needs() -> None:
    size = 0.3125 * 25.4
    assert text(size, sym(0.0005, "in"), IN, None, "diameter") == "Ø.3125 ±.0005"
    assert text(12.7, sym(0.005, "in"), IN, None) == ".500 ±.005"
    assert text(12.3456, sym(0.01), precision=None) == "12.3456 ±0.01"


def _read(shown: str, per: Decimal) -> tuple[Decimal, Decimal]:
    """The band a machinist reads: smallest and largest size, in mm (or degrees)."""
    shown = shown.replace("°", "").lstrip("Ø")
    fit = re.fullmatch(r"\S+ \w+ \(Ø?([^/]+)/Ø?(.+)\)", shown)
    if (fit is not None and fit[1][0] not in "+-0") or " " not in shown:
        high, low = (fit[1], fit[2]) if fit else shown.split("/")
        return Decimal(low) * per, Decimal(high) * per
    size, _, tail = shown.partition(" ")
    if fit is not None:
        up, low = fit[1], fit[2]
    elif tail.startswith("±"):
        up, low = tail[1:], f"-{tail[1:]}"
    else:
        up, low = tail.split("/")
    return (Decimal(size) + Decimal(low)) * per, (Decimal(size) + Decimal(up)) * per


def test_the_band_read_off_the_sheet_stays_inside_the_band_on_the_model() -> None:
    """Random sizes, tolerances, units and decimals. Nothing a machinist may make by
    the sheet is outside what the user allowed on the model."""
    rng = random.Random(286)
    per = {"mm": Decimal(1), "in": Decimal("25.4"), "deg": Decimal(1)}
    noise = {"mm": Decimal("0.000032"), "deg": Decimal("0.000051")}
    for _ in range(20_000):
        kind = rng.choice(["mm", "mm", "mm", "deg"])
        typed = "deg" if kind == "deg" else rng.choice(["mm", "in"])
        fmt = rng.choice([MM, IN, NumberFormat("mm", fixed_places=True)])
        size = round(rng.uniform(0.2, 300), rng.randint(0, 6))
        if kind == "mm" and rng.random() < 0.4:
            size = round(rng.uniform(0.01, 12), rng.randint(0, 5)) * 25.4
        up = round(10 ** rng.uniform(-3.5, 0), rng.randint(3, 5)) or 0.001
        low = rng.choice([0.0, -up, round(-up / 3, 5), round(up / 3, 5)])
        tol = rng.choice([sym(up, typed), dev(up, low, typed), lim(up, low, typed)])
        precision = rng.choice([None, "auto", 0, 1, 2, 3, 4])
        shown = text(size, tol, fmt, precision, unit=kind)
        smallest, largest = _read(shown, per["deg" if kind == "deg" else fmt.unit])
        if isinstance(tol, SymmetricTolerance):
            low = -up
        exact, k = Decimal(repr(size)), per[typed]
        case = f"{size} {tol} {fmt} {precision}: {shown}"
        assert smallest <= largest, case
        assert smallest >= exact + Decimal(repr(low)) * k - noise[kind], case
        assert largest <= exact + Decimal(repr(up)) * k + noise[kind], case


def test_a_general_tolerance_by_places_keeps_the_zeros() -> None:
    """25 and 25.00 fall under different rows of the title block."""
    assert text(25, None, NumberFormat("mm", fixed_places=True)) == "25.00"
    assert text(25, None) == "25"


def test_angles() -> None:
    assert text(45, sym(0.5, "deg"), kind="angular", unit="deg") == "45° ±0.5°"
    assert text(45, sym(0.5, "deg"), IN, kind="angular", unit="deg") == "45° ±0.5°"
    assert text(45, lim(0.5, -0.25, "deg"), kind="angular", unit="deg") == (
        "45.50°/44.75°"
    )


def test_prefix_and_suffix() -> None:
    assert text(8, sym(0.1), kind="diameter", prefix="2X", suffix="TYP") == (
        "2X Ø8 ±0.1 TYP"
    )


def test_the_size_follows_the_model() -> None:
    """The tolerance is stored, never the limits: a resized part prints new ones."""
    tol = lim(0.1, -0.1)
    assert text(40, tol) == "40.10/39.90"
    assert text(55, tol) == "55.10/54.90"
    fit = FitTolerance(fit="H7", show="deviations")
    assert text(10, fit, kind="diameter") == "Ø10 H7 (+0.015/0)"
    assert text(12, fit, kind="diameter") == "Ø12 H7 (+0.018/0)"


# --- fits ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("fit", "size", "upper", "lower"),
    [
        # ISO 286-2 values, including the hole classes with a Δ.
        ("H7", 10, 0.015, 0),
        ("H7", 10.001, 0.018, 0),
        ("H7", 3, 0.010, 0),
        ("H7", 500, 0.063, 0),
        ("g6", 25, -0.007, -0.020),
        ("f7", 40, -0.025, -0.050),
        ("h6", 6, 0, -0.008),
        ("k6", 50, 0.018, 0.002),
        ("p6", 30, 0.035, 0.022),
        ("s6", 70, 0.078, 0.059),
        ("c11", 45, -0.130, -0.290),
        ("js6", 25, 0.0065, -0.0065),
        ("K7", 25, 0.006, -0.015),
        ("K7", 450, 0.018, -0.045),
        ("N7", 25, -0.007, -0.028),
        ("N9", 25, 0, -0.052),
        ("P7", 25, -0.014, -0.035),
        ("P9", 25, -0.022, -0.074),
        ("S7", 25, -0.027, -0.048),
        ("M7", 25, 0, -0.021),
        ("M7", 3, -0.002, -0.012),
    ],
)
def test_iso_286_values(fit: FitClass, size: float, upper: float, lower: float) -> None:
    got = fit_deviations(fit, size)
    assert got is not None
    assert got == pytest.approx((upper, lower), abs=1e-9)


def test_iso_286_table_is_well_formed() -> None:
    for fit in get_args(FitClass):
        for size in (1, 3, 5, 10, 17, 30, 50, 64, 99, 150, 199, 260, 330, 450, 500):
            got = fit_deviations(fit, size)
            if (fit, size) in {("K6", 1), ("K6", 3), ("N7", 1), ("N7", 3)}:
                assert got is None  # unconfirmed, so not offered
                continue
            assert got is not None
            assert got.upper > got.lower


@pytest.mark.parametrize("size", [0, -1, 500.01, 800])
def test_a_fit_off_the_table_says_so(size: float) -> None:
    assert fit_deviations("H7", size) is None


def test_fit_text() -> None:
    assert text(10, FitTolerance(fit="H7"), kind="diameter") == "Ø10 H7"
    assert text(10, FitTolerance(fit="H7", show="limits"), kind="diameter") == (
        "Ø10 H7 (Ø10.015/Ø10.000)"
    )
    off = FitTolerance(fit="H7", show="deviations")
    assert text(600, off, kind="diameter") == "Ø600 H7 (NO TABLE VALUE)"
    # 15 µm = .000590 in: printed inward, never .0006.
    g6 = FitTolerance(fit="g6", show="deviations")
    assert text(25.4, g6, IN) == "1.00000 g6 (-.00028/-.00078)"


@pytest.mark.parametrize(
    ("inches", "precision", "expected"),
    [
        (0.393701, "auto", "Ø10 H7 (+0.015/0)"),
        (1.968504, "auto", "Ø50 H7 (+0.025/0)"),
        (19.68504, "auto", "Ø500 H7 (+0.063/0)"),
        (0.7087, 2, "Ø18.00 H7 (+0.018/0)"),
    ],
)
def test_a_fit_belongs_to_the_size_as_printed(
    inches: float, precision: object, expected: str
) -> None:
    fit = FitTolerance(fit="H7", show="deviations")
    assert text(inches * 25.4, fit, MM, precision, "diameter") == expected


#: Every size at which the table changes (mm).
_EDGES = (
    *(3, 6, 10, 14, 18, 24, 30, 40, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225),
    *(250, 280, 315, 355, 400, 450, 500),
)


@pytest.mark.parametrize("fmt", [MM, IN, NumberFormat("mm", fixed_places=True)])
@pytest.mark.parametrize("precision", [None, "auto", 0, 1, 2, 3, 4])
def test_a_fit_agrees_with_its_printed_size_at_every_range_edge(
    fmt: NumberFormat, precision: object
) -> None:
    """Look the printed size up in the table, as the reader does: the printed
    deviations and limits are that entry's, on both sides of every edge."""
    per = Decimal("25.4") if fmt.unit == "in" else Decimal(1)
    sizes = [
        round(edge / 25.4 + step * 10**-places, places) * 25.4
        for edge in _EDGES
        for places in (3, 4, 5, 6)
        for step in (-1, 0, 1)
    ]
    sizes += [edge + step for edge in _EDGES for step in (-0.001, 0.0, 0.001)]
    for size in sizes:
        for name in ("H7", "K6", "S7", "D10", "g6", "c11", "s6", "u6"):
            shown, limits = (
                text(
                    size, FitTolerance(fit=name, show=show), fmt, precision, "diameter"
                )
                for show in ("deviations", "limits")
            )
            basic = Decimal(shown.split(" ")[0].lstrip("Ø")) * per
            table = fit_deviations(name, float(basic))
            if table is None:
                assert "NO TABLE VALUE" in shown and "NO TABLE VALUE" in limits
                assert basic > 500 or (name == "K6" and basic <= Decimal("3.00002"))
                continue
            low = basic + Decimal(repr(table.lower))
            high = basic + Decimal(repr(table.upper))
            for printed in (shown, limits):
                smallest, largest = _read(printed, per)
                loss = (high - low) - (largest - smallest)
                assert smallest >= low and largest <= high, (size, printed)
                assert loss <= (high - low) * Decimal("0.11"), (size, printed)
            if fmt.unit == "mm":
                assert _read(shown, per) == (low, high), (size, shown)
            # The size is still the model's: within a tenth of the band.
            # Within 1 µm of an edge it is the edge.
            assert abs(basic - Decimal(size)) <= (high - low) / 10 + Decimal("0.00101")


@pytest.mark.parametrize(
    ("size", "expected"),
    [
        (18, "Ø.70866 H7 (+.00070/-.00000)"),
        (315, "Ø12.401575 H7 (+.002000/-.000000)"),
    ],
)
def test_an_inch_size_never_reads_in_the_next_range(size: int, expected: str) -> None:
    fit = FitTolerance(fit="H7", show="deviations")
    assert text(size, fit, IN, kind="diameter") == expected


@pytest.mark.parametrize("fmt", [MM, IN])
@pytest.mark.parametrize("name", get_args(FitClass))
def test_a_size_on_a_range_edge_prints_in_the_range_below(
    fmt: NumberFormat, name: FitClass
) -> None:
    """An edge belongs to the range below it. The kernel's noise changes neither the
    range nor the places, and a size truly past the edge reads in the next one."""
    per = Decimal("25.4") if fmt.unit == "in" else Decimal(1)
    for edge, above in zip(_EDGES, (*_EDGES[1:], None), strict=True):
        for precision in ("auto", 0, 2, 4):
            shown = {
                text(
                    edge + noise,
                    FitTolerance(fit=name, show="deviations"),
                    fmt,
                    precision,
                    "diameter",
                )
                for noise in (0, 1e-9, -1e-9, 4e-4, -4e-4, 9e-4, -9e-4)
            }
            assert len(shown) == 1, (edge, shown)
            [printed] = shown
            basic = Decimal(printed.split(" ")[0].lstrip("Ø")) * per
            assert basic <= edge + Decimal("0.000013")
            assert fit_deviations(name, float(basic)) == fit_deviations(name, edge)
            if fmt.unit == "mm" and precision == "auto":
                assert printed.startswith(f"Ø{edge} {name} ")
            past = text(
                edge + 0.002,
                FitTolerance(fit=name, show="deviations"),
                fmt,
                precision,
                "diameter",
            )
            over = float(Decimal(past.split(" ")[0].lstrip("Ø")) * per)
            assert over > edge + 0.000013
            if above is None:
                assert "NO TABLE VALUE" in past
            else:
                assert fit_deviations(name, over) == fit_deviations(name, above)


def test_hole_callout_tolerates_the_diameter_only() -> None:
    dim = DimensionStyle.model_construct(
        precision="auto",
        tolerance=FitTolerance(fit="H7", show="deviations"),
        prefix=None,
        suffix="TYP",
    )
    hole = HoleCallout(count=4, diameter_mm=9, thru=False, depth_mm=12)
    label = dimension_label("hole_callout", 9, "mm", dim, MM, hole=hole)
    assert label.text == "4X Ø9 H7 (+0.015/0) x 12 DEEP TYP"
    assert [r.text for r in label.runs] == [
        "4X Ø9 H7 (",
        "+0.015",
        "0",
        ") x 12 DEEP TYP",
    ]


def test_a_basic_size_is_boxed_without_its_prefix() -> None:
    dim = DimensionStyle.model_construct(
        precision="auto", tolerance=BasicTolerance(), prefix="2X", suffix="TYP"
    )
    label = dimension_label("diameter", 8, "mm", dim, MM)
    assert label.boxed is not None
    assert label.text[slice(*label.boxed)] == "Ø8"


# --- the wire refuses what cannot be printed or meant ----------------------------

_EDGE = {
    "curve": "line",
    "end_a": {"x": 0, "y": 0, "z": 0},
    "end_b": {"x": 1, "y": 0, "z": 0},
    "midpoint": {"x": 0.5, "y": 0, "z": 0},
    "length_mm": 1,
}


@pytest.mark.parametrize(
    "tolerance",
    [
        {"type": "symmetric", "plus_minus": 0},
        {"type": "symmetric", "plus_minus": -0.1},
        {"type": "deviation", "upper": -0.1, "lower": 0.1},
        {"type": "limits", "upper": 0.1, "lower": 0.1},
        {"type": "fit", "fit": "JS7"},
        {"type": "fit", "fit": "Z99"},
    ],
)
def test_impossible_tolerances_are_refused(tolerance: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        TypeAdapter(DimensionTolerance).validate_python(tolerance)


def test_a_tolerance_must_suit_its_dimension() -> None:
    linear = {"measurement": {"mode": "edge_length", "edge": _EDGE}}
    with pytest.raises(ValidationError, match="degrees"):
        LinearDimensionParams.model_validate(
            {
                **linear,
                "tolerance": {"type": "symmetric", "plus_minus": 1, "unit": "deg"},
            }
        )
    with pytest.raises(ValidationError, match="cannot be printed"):
        LinearDimensionParams.model_validate({**linear, "suffix": "⌀"})
    assert "tolerance" not in LinearDimensionParams.model_validate(linear).model_dump()
    circle = {**_EDGE, "curve": "circle"}
    HoleCalloutDimensionParams.model_validate(
        {"edge": circle, "tolerance": {"type": "fit", "fit": "H7"}}
    )


# --- the title block's words -----------------------------------------------------


def test_general_tolerance_words() -> None:
    assert general_tolerance_lines(None, "mm") == ()
    iso = Iso2768Tolerance(linear="m", geometric="K")
    assert general_tolerance_lines(iso, "mm") == ("ISO 2768-mK",)
    inch = DecimalPlaceTolerance.model_validate(
        {
            "rows": [
                {"places": 3, "plus_minus": 0.005},
                {"places": 2, "plus_minus": 0.01},
            ],
            "angle_deg": 0.5,
        }
    )
    assert general_tolerance_lines(inch, "in") == (
        ".XX ±.01",
        f".{3 * 'X'} ±.005",
        "ANGLES ±0.5°",
    )
    # Stated in another unit than the sheet's: said, never converted.
    assert general_tolerance_lines(inch, "mm")[0] == ".XX ±.01 IN"
    assert general_tolerance_lines(TextTolerance(text="AS CAST ±1"), "mm") == (
        "AS CAST ±1",
    )


def test_mass_words() -> None:
    assert mass_text(None, "mm") == ""
    assert mass_text(245.4, "mm") == "245 g"
    assert mass_text(1234.5, "mm") == "1.23 kg"
    assert mass_text(453.59237, "in") == "1.00 lb"


def test_wrapped_text_always_fits() -> None:
    words = "A bracket with averyveryveryverylongunbrokenpartnumber-0001 inside"
    for width in (4.0, 11.0, 30.0):
        lines = wrap(words, width, 2.6)
        assert all(len(ln) * 2.6 * 0.62 <= width + 2.6 for ln in lines)
        assert "".join(lines).replace(" ", "") == words.replace(" ", "")
