"""A component shows a copy of the part a reference was picked on (or, after an undo,
the part again where the copy was picked): every reference finds the same face.

The assembly goldens are the cases. Each of their parts in turn is swapped, wherever it
is placed, for a copy with ids of its own, and nothing that names its faces is touched:
the assembly must solve exactly as before. So it must after an edit that moves what was
picked. Without the request's ``part_copies`` the same swap goes wrong where only the
name finds what was picked, so a pass is not the names being ignored.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from geometry.assembly import evaluate_assembly
from loft_wire.assemblies import EvaluateAssemblyRequest, EvaluateAssemblyResult
from loft_wire.part_copies import CopySource, PartCopy, PartFamily, renamed

_GOLDENS = Path(__file__).resolve().parent.parent / "goldens-assembly"
#: Each with whether its references go wrong when the names are not read: where a joint
#: is picked on something no other face or edge looks like, its shape finds it anyway.
_CASES = (
    ("assembly-nested-hinge-pair", False),  # joints to parts inside a sub-assembly
    ("assembly-slider", False),
    ("assembly-ball-planar", False),
    ("assembly-bolted-stack-on-holes", False),  # a pattern on a part's holes
    ("assembly-hinge-pin-moved-holes-w100-to-80", True),
    ("assembly-in-context-rail-plate", True),  # a sketch that follows another part
)
COPY = uuid.UUID(int=0xC0B1)


def _new(old: str) -> str:
    return str(uuid.uuid5(COPY, old))


def _levels(request: dict[str, Any]) -> Iterator[dict[str, Any]]:
    yield request
    for inst in request["instances"]:
        if inst.get("sub_assembly"):
            yield from _levels(inst["sub_assembly"])


def _model(case: str) -> dict[str, Any]:
    """The golden, every part key the ``<part id>@tip`` documents sends."""
    text = (_GOLDENS / case / "model.json").read_text("utf-8")
    model = EvaluateAssemblyRequest.model_validate_json(text).model_dump(mode="json")
    for level in _levels(model):
        for inst in level["instances"]:
            if not inst.get("sub_assembly"):
                key = str(inst["part_key"]).split("@", 1)[0]
                try:
                    part_id = uuid.UUID(key)
                except ValueError:
                    part_id = uuid.uuid5(COPY, f"part {key}")
                inst["part_key"] = f"{part_id}@tip"
    return model


def _parts(model: dict[str, Any]) -> list[str]:
    return sorted(
        {
            inst["part_key"].split("@")[0]
            for level in _levels(model)
            for inst in level["instances"]
            if not inst.get("sub_assembly")
        }
    )


def _swapped(model: dict[str, Any], part: str) -> tuple[dict[str, Any], PartCopy]:
    """*model* with a copy of *part* wherever it is placed; the references stay."""
    out = json.loads(json.dumps(model))
    ids: dict[str, str] = {}
    copy_id = _new(part)
    for level in _levels(out):
        for inst in level["instances"]:
            if inst["part_key"] != f"{part}@tip":
                continue
            ids = {row["id"]: _new(row["id"]) for row in inst["features"]}
            inst["part_key"] = f"{copy_id}@tip"
            inst["features"] = [
                {**renamed(row, ids), "naming_id": row["id"]}
                for row in inst["features"]
            ]
    source = CopySource(part_id=uuid.UUID(part), ids=ids)
    return out, PartCopy(part_id=uuid.UUID(copy_id), sources=[source])


def _with(model: dict[str, Any], copy: PartCopy) -> dict[str, Any]:
    """Every level that places parts knows the copy, as documents sends it."""
    out = json.loads(json.dumps(model))
    for level in _levels(out):
        level["part_copies"] = [copy.model_dump(mode="json")]
    return out


def _edited(model: dict[str, Any], part: str) -> dict[str, Any]:
    """*model* after an edit of *part*: everything sketched in it, 7 mm further."""
    out = json.loads(json.dumps(model))
    for level in _levels(out):
        for inst in level["instances"]:
            if inst["part_key"] != f"{part}@tip":
                continue
            for row in inst["features"]:
                if row["feature"]["type"] != "sketch":
                    continue
                for entity in row["feature"]["params"]["entities"]:
                    for at in ("start", "end", "center", "mid"):
                        if isinstance(entity.get(at), dict):
                            entity[at]["x"] += 7.0
    return out


def _evaluate(model: dict[str, Any]) -> EvaluateAssemblyResult:
    return evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))


def _solution(result: EvaluateAssemblyResult) -> dict[str, Any]:
    """What a user would see: every pose, joint, count, link and mass property."""
    dumped = result.model_dump(mode="json")
    for inst in dumped["instances"]:
        inst.pop("part_key", None)
        inst.pop("mesh_id", None)
        inst.pop("mesh_glb_url", None)
    text = json.dumps(dumped, sort_keys=True)
    # The copy's own name for itself (the part a link's sketch is in).
    return json.loads(text)


def _lost(result: EvaluateAssemblyResult) -> bool:
    return bool(
        result.mate_errors
        or any(status.state == "error" for status in result.in_context)
        or any(state.count is None for state in result.pattern_states)
    )


def _as_original(solution: dict[str, Any], copy: PartCopy) -> dict[str, Any]:
    """*solution* with the copy's ids given as the original's."""
    (source,) = copy.sources
    back = {own: theirs for theirs, own in source.ids.items()}
    text = json.dumps(solution, sort_keys=True)
    for own, theirs in (back | {str(copy.part_id): str(source.part_id)}).items():
        text = text.replace(own, theirs)
    return json.loads(text)


@pytest.mark.parametrize(("case", "by_name"), _CASES)
def test_references_follow_onto_a_copy_and_back(case: str, by_name: bool) -> None:
    model = _model(case)
    assert not _lost(_evaluate(model))
    needed = 0
    for part in _parts(model):
        for shown in (model, _edited(model, part)):
            before = _evaluate(shown)
            swapped, copy = _swapped(shown, part)
            after = _solution(_evaluate(_with(swapped, copy)))
            assert _as_original(after, copy) == _solution(before), part
            without = _solution(_evaluate(swapped))
            needed += _as_original(without, copy) != _solution(before)

            # The undo: the original is shown again, and what names it was picked on
            # the copy meanwhile.
            named = renamed(shown, copy.sources[0].ids | {part: str(copy.part_id)})
            for level, was in zip(_levels(named), _levels(shown), strict=True):
                for inst, old in zip(level["instances"], was["instances"], strict=True):
                    inst["part_key"] = old["part_key"]
                    if old["part_key"] == f"{part}@tip":
                        inst["features"] = old["features"]
            undone = _evaluate(_with(named, copy))
            assert _lost(undone) == _lost(before), part
            assert [i.placement for i in undone.instances] == [
                i.placement for i in before.instances
            ]
    assert (needed > 0) == by_name  # the control


def test_ids_reach_through_copies_of_copies() -> None:
    """P was copied to X and Y, and X (saved out) to Z: any of them reads any other."""
    p, x, y, z, other = (uuid.UUID(int=n) for n in range(1, 6))
    family = PartFamily(
        [
            PartCopy(part_id=x, sources=[CopySource(part_id=p, ids={"p1": "x1"})]),
            PartCopy(
                part_id=y, sources=[CopySource(part_id=p, ids={"p1": "y1", "p2": "y2"})]
            ),
            PartCopy(
                part_id=z,
                sources=[
                    CopySource(part_id=x, ids={"x1": "z1", "x9": "z9"}),
                    CopySource(part_id=p, ids={"p1": "z1"}),
                ],
            ),
        ]
    )
    assert family.ids_of(z) == {"x1": "z1", "x9": "z9", "p1": "z1", "y1": "z1"}
    assert family.ids_of(p) == {"x1": "p1", "y1": "p1", "y2": "p2", "z1": "p1"}
    assert family.related(z, y) and family.related(y, x)
    assert family.ids_of(other) == {} and not family.related(z, other)
    assert not PartFamily([])
