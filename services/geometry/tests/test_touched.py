"""RESEARCH §15c: a pass over what a feature touched answers as the full one does.

Each pass that works on :class:`~geometry.kernel.touched.Touched` is run beside the
pass over everything, on every body every golden, the bench trays and a run of
seeded edits install. They must agree each time. A pass is worth its place only if
it also looked at less, so that is asserted too.
"""

import importlib.util
import json
import os
import random
from collections.abc import Iterator, Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import Axis, Box, Cylinder, Pos, Solid
from geometry.features import state as state_module
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.kernel import naming as naming_module
from geometry.kernel.healing import faces_are_valid, new_geometry_is_valid
from geometry.kernel.touched import Touched
from geometry.kernel.types import BodyShape
from loft_wire.features import EvaluateTreeRequest
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.gp import gp_Pnt
from OCP.TopAbs import TopAbs_VERTEX, TopAbs_WIRE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_IndexedMapOfShape

# OCP ships no type stubs.
# pyright: reportPrivateUsage=false
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

_HERE = Path(__file__).resolve().parent
_GOLDENS = sorted(_HERE.parent.glob("goldens*/*/model.json"))
#: Every ninth golden, or all of them (9 minutes) after a change to a pass.
_ALL = os.environ.get("LOFT_TOUCHED_ALL") == "1"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, _HERE / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BIG = _load("_big_part_builders")


def _count(shape: TopoDS_Shape, kind: Any) -> int:
    found = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(shape, kind, found)
    return found.Extent()


class Beside:
    """Every admission, with the whole made faces checked beside the small ones."""

    def __init__(self) -> None:
        self.named = self.kept = 0
        self.asked = self.refused = self.wires = self.looked_at = 0

    def check(self, shape: BodyShape, previous: Sequence[BodyShape]) -> bool:
        verdict = new_geometry_is_valid(shape, previous)
        if shape.wrapped is None or not previous:
            return verdict
        touched = Touched.between(shape, previous)
        if touched.made and 2 * len(touched.made) < touched.faces:
            assert verdict == faces_are_valid(touched.made)
            self.wires += sum(_count(f, TopAbs_WIRE) for f in touched.made)
            self.looked_at += sum(
                _count(touched.without_far_wires(f), TopAbs_WIRE) for f in touched.made
            )
        self.asked += 1
        self.refused += not verdict
        return verdict

    def carry(self, body: BodyShape, sources: Any, *rest: Any) -> Any:
        """The names carried as they were, beside every name worked out again."""
        short = _CARRY(body, sources, *rest)
        with pytest.MonkeyPatch.context() as patch:
            patch.setattr(naming_module.BodyNames, "_as_held", _never)
            again = [
                naming_module.BodyNames(s._entries, s.copies) for s in sources
            ]  # nothing noted yet
            full = _CARRY(body, again, *rest)
        assert len(short._entries) == len(full._entries)
        before = {id(entry) for source in sources for entry in source._entries}
        for a, b in zip(short._entries, full._entries, strict=True):
            assert a.face.IsEqual(b.face)
            assert (a.name, a.base, a.aliases, a.past) == (
                b.name,
                b.base,
                b.aliases,
                b.past,
            )
            assert a.key == b.key and a.geom == b.geom
            self.kept += id(a) in before
        self.named += len(short._entries)
        return short


_CARRY = naming_module._carry


def _never(*_: object) -> None:
    """No entry is carried as it was: every rule runs."""


@pytest.fixture
def beside(monkeypatch: pytest.MonkeyPatch) -> Iterator[Beside]:
    both = Beside()
    monkeypatch.setattr(state_module, "new_geometry_is_valid", both.check)
    monkeypatch.setattr(naming_module, "_carry", both.carry)
    reset_rebuild_cache()
    yield both
    reset_rebuild_cache()


def test_every_golden_gets_the_full_verdict(beside: Beside) -> None:
    for model in _GOLDENS[:: 1 if _ALL else 9]:
        data = json.loads(model.read_text(encoding="utf-8"))
        trees = [data] if "features" in data else data.get("parts", [])
        for tree in trees:
            tree = tree.get("tree", tree)
            if "features" in tree:
                evaluate_tree(EvaluateTreeRequest.model_validate(tree))
    assert beside.asked > (300 if _ALL else 20)


def test_a_big_part_and_seeded_edits_get_the_full_verdict(beside: Beside) -> None:
    rng = random.Random(20261226)
    tree = BIG.housing_tree(60)
    evaluate_tree(EvaluateTreeRequest.model_validate(tree))
    assert beside.looked_at * 2 < beside.wires
    assert beside.kept * 2 > beside.named
    for _ in range(12):
        edited = json.loads(json.dumps(tree))
        for item in rng.sample(edited["features"][3:], 3):
            params = item["feature"]["params"]
            for key in ("diameter_mm", "depth_mm", "distance_mm", "radius_mm"):
                if isinstance(params.get(key), int | float):
                    params[key] = round(params[key] * rng.uniform(0.6, 1.8), 3)
        rng.choice(edited["features"][3:])["feature"]["suppressed"] = True
        evaluate_tree(EvaluateTreeRequest.model_validate(edited))
    assert beside.asked > 200


def _plate_with_holes(count: int) -> Solid:
    plate: Any = Box(20.0 * count, 20.0, 5.0)
    for i in range(count):
        plate -= Pos(20.0 * i - 10.0 * (count - 1), 0, 0) * Cylinder(4.0, 10.0)
    return plate.solid()


def _drilled(plate: Solid, x: float, y: float = 7.5, r: float = 1.0) -> Solid:
    cut: Any = plate - Pos(x, y, 0) * Cylinder(r, 10.0)
    return cut.solid()


def _top(body: Solid) -> TopoDS_Shape:
    face = body.faces().sort_by(Axis.Z)[-1].wrapped
    assert face is not None
    return face


def test_the_big_face_keeps_the_outer_wire_the_new_hole_and_what_is_near() -> None:
    plate = _plate_with_holes(8)
    # Off the first hole's shoulder: clear of the hole, but their boxes meet.
    drilled = _drilled(plate, -70.0 + 4.0, 4.0, r=1.5)
    touched = Touched.between(drilled, [plate])
    assert _count(_top(drilled), TopAbs_WIRE) == 10
    small = touched.without_far_wires(_top(drilled))
    assert _count(small, TopAbs_WIRE) == 3


def test_a_new_hole_that_is_broken_is_refused_among_far_ones() -> None:
    plate = _plate_with_holes(8)
    drilled = _drilled(plate, 0.0)
    assert new_geometry_is_valid(drilled, [plate])
    before = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(plate.wrapped, TopAbs_VERTEX, before)
    after = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(drilled.wrapped, TopAbs_VERTEX, after)
    fresh = next(
        after.FindKey(i)
        for i in range(1, after.Extent() + 1)
        if not before.Contains(after.FindKey(i))
    )
    vertex = TopoDS.Vertex_s(fresh)
    at = BRep_Tool.Pnt_s(vertex)
    BRep_Builder().UpdateVertex(vertex, gp_Pnt(at.X() + 1.0, at.Y(), at.Z()), 1e-7)
    assert not faces_are_valid(Touched.between(drilled, [plate]).made)
    assert not new_geometry_is_valid(drilled, [plate])
