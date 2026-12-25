"""A name carried over to a copy of a part (DUPLICATE-NESTED-UUIDS)."""

import json
import uuid

from loft_wire.features import EvaluatedFeatureInput, FeatureResponse
from loft_wire.loft_file import LoftTree
from loft_wire.topo_names import has_id_digest, rename_topo_name

OLD = [str(uuid.UUID(int=n)) for n in (1, 2)]
#: Sorts the other way round, so the two names of every edge do too.
NEW = [str(uuid.UUID(int=n)) for n in (9, 8)]
MAPPING = dict(zip(OLD, NEW, strict=True))
DIGEST = "0123456789abcdef0123456789abcdef"


def _edge(ids: list[str]) -> str:
    a, b = ids
    return json.dumps(sorted([f"{a}:end", f"{b}:side:e1"]), separators=(",", ":"))


def _names(ids: list[str]) -> list[str]:
    a, b = ids
    fillet = f"{b}:fillet:{_edge(ids)}"
    return [
        f"{a}:end",
        # A shell's offset of the box's bottom: the reported part.
        f"{b}:offset:{a}:start",
        _edge(ids),
        fillet,
        # An edge of that fillet: a pair inside a pair.
        json.dumps(sorted([fillet, f"{a}:start"]), separators=(",", ":")),
        f"{b}:i2:{a}:chamfer:{_edge(ids)}/{DIGEST}",
        f"{b}:#{DIGEST}",
        f"{a}:~{DIGEST}",
    ]


def test_every_id_in_a_name_follows_the_copy() -> None:
    assert [rename_topo_name(name, MAPPING) for name in _names(OLD)] == _names(NEW)


def test_an_id_that_is_not_copied_is_never_touched() -> None:
    other = [str(uuid.UUID(int=n)) for n in (5, 6)]
    for name in (*_names(other), "odd [name", '["x",1]', "", f"[{other[0]}"):
        assert rename_topo_name(name, MAPPING) == name
    mixed = [OLD[0], other[1]]
    assert [rename_topo_name(n, MAPPING) for n in _names(mixed)] == _names(
        [NEW[0], other[1]]
    )


def test_what_counts_as_a_digest_of_ids() -> None:
    assert [has_id_digest(name) for name in _names(OLD)] == [
        *[False] * 5,
        True,
        True,
        False,
    ]


def test_a_part_that_is_not_a_copy_sends_what_it_did() -> None:
    """So its rebuild-cache keys and its files' bytes do not move."""
    assert EvaluatedFeatureInput.model_fields["naming_id"].exclude_if is not None
    assert FeatureResponse.model_fields["naming_ids"].exclude_if is not None
    tree = LoftTree.model_validate({"name": "Plate", "features": []})
    assert "naming_ids" not in tree.model_dump(mode="json")
