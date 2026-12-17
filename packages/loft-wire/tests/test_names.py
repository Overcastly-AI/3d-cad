"""loft_wire.names — the one rule for the characters a name may hold."""

import uuid
from typing import Any

import pytest
from loft_wire.assemblies import AssemblyCreate
from loft_wire.body_names import BodyName, member_body_name
from loft_wire.cut_list_csv import cut_list_filename
from loft_wire.drawings import DrawingCreate
from loft_wire.export_names import DocumentName
from loft_wire.features import FeatureUpdate
from loft_wire.loft_file import LoftTree
from loft_wire.names import UNNAMED, clean_name, has_unsafe_name_chars
from loft_wire.parts import PartCreate, PartUpdate
from loft_wire.yard_order import yard_order_filename
from pydantic import TypeAdapter, ValidationError

#: One of each class the rule names.
UNSAFE = {
    "NUL": "\x00",
    "tab": "\t",
    "newline": "\n",
    "escape": "\x1b",
    "DEL": "\x7f",
    "C1 NEL": "\x85",
    "C1 CSI": "\x9b",
    "RLO": "\u202e",
    "LRI": "\u2066",
    "RLM": "\u200f",
    "ALM": "\u061c",
    "LINE SEPARATOR": "\u2028",
    "PARAGRAPH SEPARATOR": "\u2029",
}

#: Kept: a name is free text, and these are text.
SAFE = ["Bracket <1>", "Ø25 bore", "ZWJ 👩\u200d🔧", "soft\u00adhyphen", "日本語"]


def _models(name: str) -> list[Any]:
    """Every model a user sets one of the four name types through."""
    return [
        lambda: PartCreate(name=name),
        lambda: PartUpdate(name=name, expected_tree_version=0),
        lambda: FeatureUpdate(name=name, expected_tree_version=0),
        lambda: AssemblyCreate(name=name),
        lambda: DrawingCreate(name=name),
    ]


@pytest.mark.parametrize("label", sorted(UNSAFE))
def test_every_name_type_refuses_the_unsafe_classes(label: str) -> None:
    name = f"a{UNSAFE[label]}b"
    assert has_unsafe_name_chars(name)
    for build in _models(name):
        with pytest.raises(ValidationError, match="may not hold"):
            build()


@pytest.mark.parametrize("name", SAFE)
def test_ordinary_text_is_kept(name: str) -> None:
    assert not has_unsafe_name_chars(name)
    assert clean_name(name) == name
    for build in _models(name):
        build()


def test_clean_name_replaces_each_with_a_space() -> None:
    assert clean_name("a\tb\u202ec\x85") == "a b c "
    assert clean_name("\x07\u2028") == UNNAMED


def test_stored_names_are_cleaned_where_they_are_read() -> None:
    """An export's document name and a ``.loft`` tree carry stored names."""
    assert TypeAdapter(DocumentName).validate_python("Deck\u202e\n") == "Deck"
    tree = LoftTree.model_validate(
        {
            "name": "Deck\x07",
            "features": [
                {
                    "id": str(uuid.uuid4()),
                    "name": "Back\tdeck",
                    "type": "sketch",
                    "param_version": 1,
                    "params": {},
                }
            ],
        }
    )
    assert tree.name == "Deck"
    assert tree.features[0].name == "Back deck"


def test_body_names_clean_the_stored_feature_name_and_refuse_a_new_one() -> None:
    name = member_body_name("Back\tdeck\u202e", "Joist", 0, 2)
    assert name == "Back deck  · Joist 1"
    BodyName(base_feature_id=uuid.uuid4(), name=name)
    with pytest.raises(ValidationError):
        BodyName(base_feature_id=uuid.uuid4(), name="Joist\u2028 1")


@pytest.mark.parametrize("build", [cut_list_filename, yard_order_filename])
def test_filenames_strip_the_same_characters(build: Any) -> None:
    filename = build("B1\x00 deck\u202e\x85\u2028")
    assert not has_unsafe_name_chars(filename)
    assert filename.startswith("B1 deck ")
