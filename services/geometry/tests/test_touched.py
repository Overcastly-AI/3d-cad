"""RESEARCH §15c: a pass over what a feature touched answers as the full one does.

Each pass that works on :class:`~geometry.kernel.touched.Touched` is run beside the
pass over everything, on every body every golden, the bench trays and a run of
seeded edits install. They must agree each time. A pass is worth its place only if
it also looked at less, so that is asserted too.
"""

import importlib.util
import json
import math
import os
import random
from collections.abc import Iterator, Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import (
    Axis,
    Box,
    Cylinder,
    Plane,
    Polygon,
    Pos,
    Solid,
    Wire,
    extrude,
)
from geometry.features import state as state_module
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.kernel import naming as naming_module
from geometry.kernel.healing import faces_are_valid, new_geometry_is_valid
from geometry.kernel.touched import Touched
from geometry.kernel.types import BodyShape
from loft_wire.features import EvaluateTreeRequest
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.gp import gp_Pnt, gp_Trsf, gp_Vec
from OCP.TopAbs import TopAbs_VERTEX, TopAbs_WIRE
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Iterator, TopoDS_Shape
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


# --- faces no operation makes: the short check refuses whatever the full one does --


def _wires(face: TopoDS_Shape) -> list[TopoDS_Shape]:
    walk = TopoDS_Iterator(face)
    found: list[TopoDS_Shape] = []
    while walk.More():
        found.append(walk.Value())
        walk.Next()
    return found


def _bounded(face: TopoDS_Shape, wires: Sequence[TopoDS_Shape]) -> TopoDS_Shape:
    made = TopoDS.Face_s(face.EmptyCopied())
    for wire in wires:
        BRep_Builder().Add(made, wire)
    return made


def _drawn(*points: tuple[float, float]) -> TopoDS_Shape:
    return Wire.make_polygon([(x, y, 2.5) for x, y in points]).wrapped


def _ring(x: float, y: float, r: float) -> TopoDS_Shape:
    return Wire.make_circle(r, Plane((x, y, 2.5))).wrapped.Reversed()


def _size(wire: TopoDS_Shape) -> float:
    box = Bnd_Box()
    BRepBndLib.Add_s(wire, box)
    return box.SquareExtent()


def _across(wire: TopoDS_Shape) -> float:
    return Wire(TopoDS.Wire_s(wire)).center().X


class Broken:
    """The top of a drilled plate, to be given other wires."""

    def __init__(self, plate: Solid, drilled: Solid) -> None:
        self.touched = Touched.between(drilled, [plate])
        self.top = _top(drilled)
        self.wires = sorted(_wires(self.top), key=_size)
        self.outline = self.wires.pop()

    def verdicts(self, wires: Sequence[TopoDS_Shape]) -> tuple[bool, bool]:
        face = _bounded(self.top, wires)
        short = self.touched.without_far_wires(face)
        return faces_are_valid([face]), faces_are_valid([short])


def _constructed() -> dict[str, tuple[Broken, list[TopoDS_Shape]]]:
    plate = _plate_with_holes(8)
    b = Broken(plate, _drilled(plate, 0.0))
    far = max(b.wires, key=_across)
    rest = [w for w in b.wires if w is not far]
    narrow = _drawn((-20, -10), (20, -10), (20, 10), (-20, 10))
    # An L-shaped hole with a round one in its notch, then the outline is gone.
    ell = [(-30, -8), (30, -8), (30, -4), (-26, -4), (-26, 8), (-30, 8)]
    slotted: Any = Box(100, 20, 5) - extrude(
        Plane.XY.offset(-5) * Polygon(*ell, align=None), 10
    )
    for x in (-10.0, 20.0, 40.0):
        slotted -= Pos(x, 3, 0) * Cylinder(2.0, 10.0)
    notched = Broken(slotted.solid(), _drilled(slotted.solid(), 5.0))
    return {
        "a hole that is there twice": (b, [b.outline, *b.wires, far]),
        "a hole the wrong way round": (b, [b.outline, *rest, far.Reversed()]),
        "a new outline with old holes outside": (b, [narrow, *b.wires]),
        "the same, the other way round": (b, [narrow.Reversed(), *b.wires]),
        "no outline": (b, b.wires),
        "a new hole across an old one": (b, [b.outline, *b.wires, _ring(-66, 0, 1)]),
        "a new hole inside an old one": (b, [b.outline, *b.wires, _ring(-70, 0, 1)]),
        "a new hole outside the outline": (
            b,
            [b.outline, *b.wires, _ring(300, 0, 1)],
        ),
        "an old hole for an outline, with one in its notch": (notched, notched.wires),
    }


@pytest.mark.parametrize("case", list(_constructed()))
def test_a_constructed_bad_face_is_refused(case: str) -> None:
    broken, wires = _constructed()[case]
    assert broken.verdicts([broken.outline, *broken.wires]) == (True, True)
    assert broken.verdicts(wires) == (False, False)


def test_randomly_broken_faces_get_the_full_verdict() -> None:
    rng = random.Random(20261230)
    refused = 0
    for _ in range(60):
        count = rng.randint(4, 9)
        plate = _plate_with_holes(count)
        reach = 10.0 * count - 3
        drilled = _drilled(plate, rng.uniform(-reach, reach), rng.choice([-7.5, 7.5]))
        broken = Broken(plate, drilled)
        for _ in range(10):
            wires = [broken.outline, *broken.wires]
            for _ in range(rng.choice([1, 1, 2])):
                at = rng.randrange(len(wires))
                match rng.randrange(5):
                    case 0:
                        wires.append(wires[at])
                    case 1:
                        wires[at] = wires[at].Reversed()
                    case 2:
                        wires.pop(at)
                    case 3:
                        move = gp_Trsf()
                        far = rng.choice([1e-6, 1e-3, 5e-3, 2.0, 9.0, 25.0])
                        turn = rng.uniform(0, 2 * math.pi)
                        move.SetTranslation(
                            gp_Vec(far * math.cos(turn), far * math.sin(turn), 0)
                        )
                        moved = BRepBuilderAPI_Transform(wires[at], move, True)
                        wires[at] = moved.Shape()
                    case _:
                        wires = [wire.Reversed() for wire in wires]
            full, short = broken.verdicts(wires)
            assert short == full
            refused += not full
    assert refused > 300
