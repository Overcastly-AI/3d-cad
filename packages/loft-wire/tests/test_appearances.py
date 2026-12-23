"""APPEARANCE wire: one finish and colour per body, colours in one spelling,
and the per-solid list a STEP export colours its solids by."""

import uuid

import pytest
from loft_wire.appearances import (
    MAX_BODY_APPEARANCES,
    BodyAppearance,
    hex_rgb,
    solid_colors,
)
from loft_wire.body_names import MAX_BODY_NAMES
from loft_wire.features import ExportTreeRequest
from loft_wire.loft_file import LoftTree
from loft_wire.parts import PartResponse, PartUpdate
from pydantic import ValidationError

A = uuid.UUID(int=1)
B = uuid.UUID(int=2)


def test_a_colour_has_one_spelling() -> None:
    look = BodyAppearance(base_feature_id=A, finish="custom", color=" #1F6FEB ")
    assert look.color == "#1f6feb"
    assert hex_rgb(look.color) == pytest.approx((0x1F / 255, 0x6F / 255, 0xEB / 255))


@pytest.mark.parametrize("color", ["red", "#fff", "#12345g", "1f6feb", "#1f6feb00"])
def test_a_colour_that_is_not_rrggbb_is_refused(color: str) -> None:
    with pytest.raises(ValidationError):
        BodyAppearance(base_feature_id=A, finish="custom", color=color)


def test_an_unknown_finish_is_refused() -> None:
    with pytest.raises(ValidationError):
        BodyAppearance.model_validate(
            {"base_feature_id": str(A), "finish": "gold", "color": "#ffd700"}
        )


def test_one_appearance_per_body_and_a_bound() -> None:
    assert MAX_BODY_APPEARANCES == MAX_BODY_NAMES
    look = {"base_feature_id": str(A), "finish": "steel", "color": "#8a9099"}
    with pytest.raises(ValidationError, match="duplicate appearance"):
        PartUpdate.model_validate(
            {"expected_tree_version": 0, "appearances": [look] * 2}
        )
    PartUpdate.model_validate({"expected_tree_version": 0, "appearances": []})


def test_each_lump_of_a_body_takes_its_colour() -> None:
    looks = [BodyAppearance(base_feature_id=B, finish="rubber", color="#222222")]
    assert solid_colors([(A, 1), (B, 2)], looks) == [None, "#222222", "#222222"]
    assert solid_colors([(A, 1)], looks) is None


def test_a_stored_null_reads_as_no_appearance() -> None:
    fields = PartResponse.model_fields
    assert "appearances" in fields
    assert fields["appearances"].default_factory is not None


def test_empty_appearances_leave_the_stored_bytes_alone() -> None:
    """An export request and a ``.loft`` tree without appearances dump exactly
    as before, so stored digests do not move."""
    tree = LoftTree.model_validate({"name": "Plate", "features": []})
    assert "appearances" not in tree.model_dump(mode="json")
    request_fields = ExportTreeRequest.model_fields
    assert request_fields["appearances"].exclude_if is not None
