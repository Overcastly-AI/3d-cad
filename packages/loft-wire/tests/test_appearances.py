"""APPEARANCE wire: one finish and colour per body and per face, colours in one
spelling, and face names that follow a copy."""

import hashlib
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


def _face(name: str, body: str = str(A), **digests: str) -> dict[str, object]:
    more = {"digests": digests} if digests else {}
    look = {"finish": "steel", "color": "#6e7680"}
    return {"base_feature_id": body, "topo_name": name, **more, **look}


def test_a_face_takes_one_colour() -> None:
    with pytest.raises(ValidationError):
        PartUpdate.model_validate(
            {"expected_tree_version": 0, "face_appearances": [_face("a:end")] * 2}
        )
    PartUpdate.model_validate(
        {
            "expected_tree_version": 0,
            # A cut through two bodies names a face of each alike.
            "face_appearances": [
                _face("a:end"),
                _face("a:start"),
                _face("a:end", str(B)),
            ],
        }
    )


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:32]


def _names(ids: list[str]) -> tuple[str, dict[str, str]]:
    """A name of every kind in one, as the kernel spells it for features *ids*:
    a piece, named by its neighbours, of a fillet whose label was shortened."""
    a, b = ids
    edge = json.dumps(sorted([f"{a}:end", f"{b}:side:e1"]), separators=(",", ":"))
    label = f"fillet:{edge}"
    around = json.dumps(sorted([f"{a}:#{_digest(label)}", f"{b}:end"]))
    name = f"{b}:i2:{a}:chamfer:{edge}/{_digest(around)}"
    return name, {_digest(label): label, _digest(around): around}


def test_a_copy_renames_every_id_in_a_face_name() -> None:
    old = [str(uuid.UUID(int=n)) for n in (1, 2)]
    # Sorts the other way round, so every pair and list does too.
    new = [str(uuid.UUID(int=n)) for n in (9, 8)]
    mapping = dict(zip(old, new, strict=True))
    (name, digests), (renamed, theirs) = _names(old), _names(new)
    mark = "0123456789abcdef0123456789abcdef"
    stored = [_face(name, **digests), _face(f"{old[1]}:~{mark}")]
    assert remap_face_appearances(stored, mapping) == [
        _face(renamed, new[0], **theirs),
        # A mark is of places only, which a copy keeps.
        _face(f"{new[1]}:~{mark}", new[0]),
    ]
    # A digest that is not known, or not of its text, is not renamed by guess.
    for wrong in ({}, dict.fromkeys(digests, "other")):
        unknown = [_face(name, **wrong)]
        assert remap_face_appearances(unknown, mapping) == unknown
    assert remap_face_appearances(stored, {}) == stored
    assert remap_face_appearances(None, mapping) is None


def test_a_look_and_a_turn_are_left_out_while_unset() -> None:
    """So a part stored before looks existed keeps its bytes, and a look this
    Loft does not have still opens (it is drawn by its finish and color)."""
    plain = {"base_feature_id": str(A), "finish": "steel", "color": "#6e7680"}
    assert BodyAppearance.model_validate(plain).model_dump(mode="json") == plain
    own = {
        **plain,
        "look": "a_look_from_later",
        "turned": True,
        "material_look": True,
    }
    assert BodyAppearance.model_validate(own).model_dump(mode="json") == own
    with pytest.raises(ValidationError):
        BodyAppearance.model_validate({**plain, "look": "Not a key"})


def test_a_look_goes_through_a_loft_tree() -> None:
    body = {"base_feature_id": str(A), "finish": "custom", "color": "#1f6feb"}
    look = {**body, "look": "aluminum_anodized", "turned": True}
    face = {**_face("a:end"), "look": "steel_polished"}
    tree = LoftTree.model_validate(
        {
            "name": "Plate",
            "features": [],
            "appearances": [look],
            "face_appearances": [face],
        }
    )
    dumped = tree.model_dump(mode="json")
    assert dumped["appearances"] == [look]
    assert dumped["face_appearances"] == [face]
