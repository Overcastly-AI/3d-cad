"""APPEARANCE wire: one finish and colour per body and per face, colours in one
spelling, and face names that follow a copy."""

import json
import uuid

import pytest
from loft_wire.appearances import (
    MAX_BODY_APPEARANCES,
    BodyAppearance,
)
from loft_wire.assemblies import ExportAssemblyRequest
from loft_wire.body_names import MAX_BODY_NAMES
from loft_wire.face_appearances import remap_face_appearances
from loft_wire.features import ExportTreeRequest
from loft_wire.loft_file import LoftTree
from loft_wire.parts import PartResponse, PartUpdate
from pydantic import ValidationError

A = uuid.UUID(int=1)
B = uuid.UUID(int=2)


def test_a_colour_has_one_spelling() -> None:
    look = BodyAppearance(base_feature_id=A, finish="custom", color=" #1F6FEB ")
    assert look.color == "#1f6feb"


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
    assert "face_appearances" not in tree.model_dump(mode="json")
    assert request_fields["face_appearances"].exclude_if is not None
    assert ExportAssemblyRequest.model_fields["part_appearances"].exclude_if is not None


SPOT = "0123456789abcdef0123456789abcdef"


def _face(name: str | None, spot: str = SPOT) -> dict[str, object]:
    return {"topo_name": name, "spot": spot, "finish": "steel", "color": "#6e7680"}


def test_a_face_takes_one_colour() -> None:
    with pytest.raises(ValidationError):
        PartUpdate.model_validate(
            {"expected_tree_version": 0, "face_appearances": [_face("a:end")] * 2}
        )
    # Two faces without a name are two faces when their spots differ.
    PartUpdate.model_validate(
        {
            "expected_tree_version": 0,
            "face_appearances": [_face(None), _face(None, SPOT[::-1])],
        }
    )


def test_a_copy_renames_every_id_in_a_face_name() -> None:
    old = [str(uuid.UUID(int=n)) for n in (1, 2)]
    new = [str(uuid.UUID(int=n)) for n in (9, 8)]
    mapping = dict(zip(old, new, strict=True))
    pair = json.dumps([f"{old[0]}:end", f"{old[1]}:side:e1"], separators=(",", ":"))
    moved = remap_face_appearances(
        [_face(f"{old[1]}:fillet:{pair}"), _face(f"~{SPOT}")], mapping
    )
    assert moved is not None
    # The edge name inside is sorted again, as the kernel writes it.
    swapped = json.dumps([f"{new[1]}:side:e1", f"{new[0]}:end"], separators=(",", ":"))
    assert moved[0]["topo_name"] == f"{new[1]}:fillet:{swapped}"
    assert moved[1]["topo_name"] == f"~{SPOT}"
    # A name that hashes the old ids is dropped; one spot is one face.
    hashed = [_face(f"{old[0]}:end/{SPOT}"), _face(f"{old[0]}:#{SPOT}")]
    assert remap_face_appearances(hashed, mapping) == [_face(None)]
    assert remap_face_appearances(hashed, {}) == hashed
    assert remap_face_appearances(None, mapping) is None
