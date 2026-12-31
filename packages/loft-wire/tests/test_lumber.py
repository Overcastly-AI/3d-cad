"""Lumber profiles and building materials (LUMBER-MATERIALS).

Every number here is pinned by hand from its source, never read back from the
table under test: actual sizes from DOC PS 20-20, wood densities re-derived
from the AWC NDS specific gravity with the Wood Handbook ch. 4 relations, and
the rest from the published unit weight in lb/ft^3.
"""

from typing import get_args

import pytest
from loft_wire.lumber import (
    LUMBER_PROFILES,
    LUMBER_PROFILES_BY_KEY,
    MM_PER_INCH,
    LumberProfileKey,
    lumber_profile,
)
from loft_wire.materials import (
    MATERIALS,
    MATERIALS_BY_KEY,
    MaterialAssignment,
    density_kg_m3,
    mass_g,
)
from loft_wire.plugins import ChoiceOption

#: key -> (nominal name, actual thickness in, actual width in), PS 20-20:
#: boards 1 -> 3/4, 5/4 -> 1 (trim), decking 5/4 -> 1, dimension 2 -> 1-1/2, 3 -> 2-1/2,
#: 4 -> 3-1/2, 6 -> 5-1/2, 8 -> 7-1/4, 10 -> 9-1/4, 12 -> 11-1/4 (dry);
#: timbers 6 -> 5-1/2, 8 -> 7-1/2, 10 -> 9-1/2, 12 -> 11-1/2 (green, S4S).
EXPECTED_PROFILES: dict[str, tuple[str, float, float]] = {
    "us_1x2": ("1x2", 0.75, 1.5),
    "us_1x4": ("1x4", 0.75, 3.5),
    "us_1x6": ("1x6", 0.75, 5.5),
    "us_1x8": ("1x8", 0.75, 7.25),
    "us_1x10": ("1x10", 0.75, 9.25),
    "us_1x12": ("1x12", 0.75, 11.25),
    "us_5_4x4": ("5/4x4", 1.0, 3.5),
    "us_5_4x6": ("5/4x6", 1.0, 5.5),
    "us_2x2": ("2x2", 1.5, 1.5),
    "us_2x3": ("2x3", 1.5, 2.5),
    "us_2x4": ("2x4", 1.5, 3.5),
    "us_2x6": ("2x6", 1.5, 5.5),
    "us_2x8": ("2x8", 1.5, 7.25),
    "us_2x10": ("2x10", 1.5, 9.25),
    "us_2x12": ("2x12", 1.5, 11.25),
    "us_4x4": ("4x4", 3.5, 3.5),
    "us_4x6": ("4x6", 3.5, 5.5),
    "us_6x6": ("6x6", 5.5, 5.5),
    "us_6x8": ("6x8", 5.5, 7.5),
    "us_8x8": ("8x8", 7.5, 7.5),
    "us_8x10": ("8x10", 7.5, 9.5),
    "us_8x12": ("8x12", 7.5, 11.5),
    "us_10x10": ("10x10", 9.5, 9.5),
    "us_10x12": ("10x12", 9.5, 11.5),
    "us_12x12": ("12x12", 11.5, 11.5),
}

#: Every library density (kg/m^3), pinned. The first seven predate lumber and
#: must never move: a stored part's mass would change under it.
EXPECTED_DENSITIES: dict[str, float] = {
    "steel_1018": 7870.0,
    "stainless_304": 8000.0,
    "aluminium_6061": 2700.0,
    "brass_c360": 8500.0,
    "abs": 1040.0,
    "pla": 1240.0,
    "nylon_6": 1140.0,
    "spf_lumber": 450.0,
    "dfl_lumber": 532.0,
    "southern_pine_pt": 582.0,
    "white_oak": 759.0,
    "lvl": 673.0,
    "glulam_dfl": 561.0,
    "osb": 641.0,
    "plywood": 577.0,
    "steel_a992": 7850.0,
    "concrete": 2400.0,
    "pvc": 1400.0,
    "glass": 2500.0,
    "steel_a615": 7850.0,
    "steel_f1554": 7850.0,
    "gypsum": 846.0,
    "melamine": 721.0,
    "xps_foam": 23.2,
    "fibre_cement": 1200.0,
    "western_red_cedar": 388.0,
    "asphalt_shingle": 1300.0,
    "polypropylene": 905.0,
    "aluminium_3105": 2720.0,
    "steel_fastener": 7850.0,
    # MATERIALS-MECHANICAL.
    "aluminium_2024": 2780.0,
    "aluminium_5052": 2680.0,
    "aluminium_7075": 2810.0,
    "aluminium_a356": 2680.0,
    "steel_1045": 7870.0,
    "steel_a36": 7850.0,
    "steel_4130": 7850.0,
    "steel_4140": 7850.0,
    "stainless_303": 8030.0,
    "stainless_316": 8000.0,
    "stainless_17_4": 7810.0,
    "tool_steel_a2": 7860.0,
    "tool_steel_d2": 7700.0,
    "tool_steel_o1": 7830.0,
    "tool_steel_h13": 7800.0,
    "iron_gray": 7150.0,
    "iron_ductile": 7100.0,
    "bronze_c932": 8910.0,
    "bronze_c954": 7450.0,
    "bronze_c510": 8860.0,
    "copper_c110": 8910.0,
    "titanium_grade_2": 4510.0,
    "titanium_6al_4v": 4430.0,
    "zinc_zamak_3": 6600.0,
    "magnesium_az31b": 1770.0,
    "acetal": 1425.0,
    "polycarbonate": 1200.0,
    "acrylic": 1190.0,
    "peek": 1300.0,
    "ptfe": 2200.0,
    "hdpe": 947.0,
    "uhmw_pe": 930.0,
    "petg": 1270.0,
    "tpu": 1190.0,
    "rubber_neoprene": 1230.0,
}

KG_M3_PER_PCF = 16.018463373960138  # 0.45359237 kg / 0.3048^3 m^3


def _rel(a: float, b: float) -> float:
    return abs(a - b) / abs(b)


def test_every_profile_actual_size_is_pinned() -> None:
    assert [p.key for p in LUMBER_PROFILES] == list(EXPECTED_PROFILES)
    assert set(get_args(LumberProfileKey)) == set(EXPECTED_PROFILES)
    for key, (name, thickness_in, width_in) in EXPECTED_PROFILES.items():
        profile = LUMBER_PROFILES_BY_KEY[key]  # type: ignore[index]
        assert profile.name == name
        assert profile.thickness_in == thickness_in
        assert profile.width_in == width_in
        assert profile.thickness_mm == pytest.approx(thickness_in * 25.4, rel=1e-12)
        assert profile.width_mm == pytest.approx(width_in * 25.4, rel=1e-12)
        assert profile.source.startswith("DOC PS 20-20")


def test_buildings_md_sizes() -> None:
    """The sizes docs/reference-parts/buildings.md builds B1 and B2 from."""
    assert lumber_profile("us_2x10").thickness_mm == pytest.approx(38.1)
    assert lumber_profile("us_2x10").width_mm == pytest.approx(234.95)
    assert lumber_profile("us_6x6").width_in == 5.5
    assert lumber_profile("us_5_4x6").thickness_in == 1.0


def test_profile_keys_are_plugin_choice_values() -> None:
    """A plugin offers profiles as a choice input; the key must be a valid
    option value (``InputName``)."""
    for profile in LUMBER_PROFILES:
        ChoiceOption(value=profile.key, label=profile.name)


def test_every_density_is_pinned_and_sourced() -> None:
    assert {m.key: m.density_kg_m3 for m in MATERIALS} == EXPECTED_DENSITIES
    assert all(m.source for m in MATERIALS)


@pytest.mark.parametrize(
    ("key", "g_oven_dry"),
    [
        ("spf_lumber", 0.42),
        ("dfl_lumber", 0.50),
        ("southern_pine_pt", 0.55),
        ("white_oak", 0.73),
        ("western_red_cedar", 0.36),
    ],
)
def test_wood_density_follows_from_nds_specific_gravity(
    key: str, g_oven_dry: float
) -> None:
    """NDS 2018 Table 12.3.3A G (oven-dry) -> density at 12 % MC, Wood Handbook ch. 4:
    G_b = G_0/(1 + 0.265 G_0); G_12 = G_b/(1 - 0.265 a G_b), a = (30-12)/30;
    rho = 1000 G_12 (1.12). Rounded to 3 significant figures like the rest."""
    g_basic = g_oven_dry / (1 + 0.265 * g_oven_dry)
    a = (30 - 12) / 30
    g_12 = g_basic / (1 - 0.265 * a * g_basic)
    rho = 1000 * g_12 * 1.12
    assert MATERIALS_BY_KEY[key].density_kg_m3 == float(f"{rho:.3g}")  # type: ignore[index]


@pytest.mark.parametrize(
    ("key", "pcf"),
    [
        ("lvl", 42),
        ("glulam_dfl", 35),
        ("osb", 40),
        ("plywood", 36),
        ("steel_a992", 490),
        ("steel_a615", 490),
        ("steel_f1554", 490),
        ("concrete", 150),
        ("melamine", 45),
        ("xps_foam", 1.45),
        ("fibre_cement", 75),
        ("asphalt_shingle", 81),
    ],
)
def test_unit_weight_densities(key: str, pcf: float) -> None:
    rho = pcf * KG_M3_PER_PCF
    assert MATERIALS_BY_KEY[key].density_kg_m3 == float(f"{rho:.3g}")  # type: ignore[index]


def test_2x10_x_12ft_spf_mass_matches_the_hand_calculation() -> None:
    """Hand calculation, 2x10 x 12 ft SPF:

    section  1.5 in x 9.25 in = 13.875 in^2
    length   12 ft = 144 in
    volume   13.875 x 144 = 1998 in^3
             1998 x 25.4^3 (16 387.064 mm^3/in^3) = 32 741 353.872 mm^3
    density  SPF 450 kg/m^3 = 450e-9 kg/mm^3 = 450e-6 g/mm^3
    mass     32 741 353.872 x 450e-6 = 14 733.609 g  (14.73 kg, 32.48 lb)
    """
    hand_mass_g = 14_733.609
    profile = lumber_profile("us_2x10")
    length_mm = 144 * MM_PER_INCH
    volume_mm3 = profile.thickness_mm * profile.width_mm * length_mm
    assert volume_mm3 == pytest.approx(32_741_353.872, rel=1e-12)

    mass = mass_g(volume_mm3, density_kg_m3("spf_lumber"))

    assert mass is not None
    assert _rel(mass, hand_mass_g) < 1e-4


def test_lumber_materials_are_assignable() -> None:
    assignment = MaterialAssignment.model_validate(
        {"default_material": "southern_pine_pt"}
    )
    assert assignment.default_material == "southern_pine_pt"
