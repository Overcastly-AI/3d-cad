"""A person's own materials: the density as typed, and the copy a document holds."""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from loft_wire.custom_materials import (
    CustomMaterial,
    CustomMaterialFields,
    UserMaterialCreate,
    custom_key,
    density_of,
)
from loft_wire.looks import LOOK_KEYS
from loft_wire.materials import (
    MaterialAssignment,
    density_kg_m3,
    mass_g,
    material_of,
    with_member_materials,
)
from pydantic import ValidationError

BAR = uuid.UUID("6f3f6b64-0000-4000-8000-0000000044aa")
BODY = uuid.UUID("6f3f6b64-0000-4000-8000-0000000044bb")


def bar(text: str = "0.101", unit: Any = "lb/in3", **other: Any) -> CustomMaterial:
    return CustomMaterial(
        id=BAR,
        name=other.pop("name", "Bar stock"),
        density_text=text,
        density_unit=unit,
        density_kg_m3=other.pop("density_kg_m3", density_of(text, unit)),
        look="aluminum_machined",
        **other,
    )


@pytest.mark.parametrize(
    ("text", "unit", "kg_m3"),
    [
        ("2810", "kg/m3", 2810.0),
        ("2.81", "g/cm3", 2810.0),
        (".5", "g/cm3", 500.0),
        # 0.101 lb = 45.812829 g in 16.387064 cm3, by hand.
        ("0.1010", "lb/in3", 2795.6703757),
    ],
)
def test_a_typed_density_is_kept_as_typed(text: str, unit: Any, kg_m3: float) -> None:
    made = CustomMaterial.model_validate_json(bar(text, unit).model_dump_json())
    assert (made.density_text, made.density_unit) == (text, unit)
    assert made.density_kg_m3 == pytest.approx(kg_m3, rel=1e-9)


@pytest.mark.parametrize(
    "text", ["", "0", "0.000", "-1", "1e3", "2,81", "abc", "nan", "26", "٢"]
)
def test_a_density_that_is_none_is_refused(text: str) -> None:
    with pytest.raises(ValidationError):
        CustomMaterialFields(
            name="Bar", density_text=text, density_unit="g/cm3", look="rubber"
        )


def test_a_copy_weighs_what_it_shows() -> None:
    with pytest.raises(ValidationError, match="density_kg_m3"):
        bar(density_kg_m3=7850.0)


def test_a_part_names_only_what_it_holds() -> None:
    key = custom_key(BAR)
    with pytest.raises(ValidationError, match="not among the custom"):
        MaterialAssignment(default_material=key)
    with pytest.raises(ValidationError, match="same id"):
        MaterialAssignment(default_material=key, custom=[bar(), bar("0.2")])
    made = MaterialAssignment(default_material=key, custom=[bar()])
    assert material_of(made, key) == bar()
    # 100 x 50 x 10 mm is 50 cm3; at 2.7956703757 g/cm3 that is 139.78352 g.
    assert mass_g(50_000, density_kg_m3(key, made)) == pytest.approx(139.78351879)
    assert density_kg_m3("steel_1018", made) == 7870.0


def test_a_part_without_one_is_stored_as_before() -> None:
    plain = MaterialAssignment(default_material="steel_1018")
    assert plain.model_dump(mode="json") == {
        "default_material": "steel_1018",
        "bodies": [],
    }
    assert MaterialAssignment(custom=[bar()]).in_use() == MaterialAssignment()


def test_an_add_ons_members_keep_the_parts_copies() -> None:
    made = MaterialAssignment(default_material=custom_key(BAR), custom=[bar()])
    sent = with_member_materials(made, {BODY: "spf_lumber"})
    assert sent is not None and sent.custom == [bar()]


@pytest.mark.parametrize("char", ["\u202e", "\u2066", "\u2028", "\x85", "\n"])
@pytest.mark.parametrize("field", ["name", "source_text"])
def test_text_that_misleads_is_refused(field: str, char: str) -> None:
    with pytest.raises(ValidationError, match="one line of text"):
        bar(**{field: f"Bar{char}stock"})


def test_a_look_that_is_chosen_is_in_the_library() -> None:
    library = Path(__file__).parents[2] / "design" / "src" / "looks.json"
    assert json.loads(library.read_text())["looks"].keys() == LOOK_KEYS
    typed = {"name": "Bar", "density_text": "1", "density_unit": "g/cm3"}
    assert UserMaterialCreate(**typed, look="steel_machined")  # pyright: ignore[reportArgumentType]
    with pytest.raises(ValidationError, match="no look"):
        UserMaterialCreate(**typed, look="moon_dust")  # pyright: ignore[reportArgumentType]
