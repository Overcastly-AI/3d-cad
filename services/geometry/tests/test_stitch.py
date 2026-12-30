"""RESEARCH §15d: a stitched tool gives the part the long way gives.

Every tree is built twice, with the short path and without it, and everything a
person or a reference can see is compared: statuses and errors, names, topology
counts, volume, area, validity, pick evidence and the mesh. The trees are every
golden, a bench tray with seeded edits, and near-misses made to fool it.
``LOFT_TOUCHED_ALL=1`` runs all of them; otherwise every ninth
small golden.
"""

import importlib.util
import json
import os
import random
import struct
from collections.abc import Callable, Iterator
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np
import pytest
from build123d import (
    Axis,
    Box,
    Circle,
    Cone,
    Cylinder,
    Ellipse,
    Face,
    Plane,
    Pos,
    Rectangle,
    Rot,
    Solid,
    Sphere,
    Spline,
    Torus,
    extrude,
    import_step,
    loft,
    make_face,
)
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.features.tree import TreeEvaluation
from geometry.kernel import extrude as extrude_module
from geometry.kernel import measure_shape
from geometry.kernel import stitch as stitch_module
from geometry.kernel.boolean_guard import guarded_boolean
from geometry.kernel.export import export_step_bytes
from geometry.kernel.fork import fork_shapes
from geometry.kernel.healing import body_is_valid
from geometry.kernel.local_boolean import Refused
from geometry.kernel.properties import volume_properties
from geometry.kernel.stitch import (
    Stitched,
    StitchedSolid,
    stitch,
    stitched_holds,
)
from geometry.kernel.touched import children_of
from geometry.rebuild_cache import PrefixCache
from loft_wire.features import EvaluateTreeRequest
from OCP.BRepAlgoAPI import BRepAlgoAPI_Fuse
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS

# OCP ships no type stubs.
# pyright: reportPrivateUsage=false
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

_HERE = Path(__file__).resolve().parent
_GOLDENS = sorted(_HERE.parent.glob("goldens*/*/model.json"))
_ALL = os.environ.get("LOFT_TOUCHED_ALL") == "1"
_REL = 1e-9


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, _HERE / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BIG = _load("_big_part_builders")


@pytest.fixture(autouse=True)
def fresh_cache() -> Iterator[None]:
    reset_rebuild_cache()
    yield
    reset_rebuild_cache()


@pytest.fixture
def stitched(monkeypatch: pytest.MonkeyPatch) -> list[bool]:
    """Every answer of the module, wherever it is asked."""
    asked: list[bool] = []
    real = stitch_module._stitch

    def noted(*args: Any) -> Any:
        try:
            found = real(*args)
        except Exception:
            asked.append(False)
            raise
        asked.append(True)
        return found

    monkeypatch.setattr(stitch_module, "_stitch", noted)
    return asked


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= max(1e-6, _REL * max(abs(a), abs(b)))


def _build(tree: dict[str, Any], monkeypatch: pytest.MonkeyPatch, *, on: bool) -> Any:
    monkeypatch.setenv("LOFT_STITCH", "1" if on else "0")
    return evaluate_tree(EvaluateTreeRequest.model_validate(tree))


def _assert_same(short: TreeEvaluation, full: TreeEvaluation) -> None:
    a, b = short.result, full.result
    for one, other in zip(a.features, b.features, strict=True):
        assert one.model_dump(mode="json") == other.model_dump(mode="json")
    assert a.last_good_feature_id == b.last_good_feature_id
    assert [x.model_dump(exclude={"mass_g"}) for x in a.bodies] == [
        x.model_dump(exclude={"mass_g"}) for x in b.bodies
    ]
    assert short.ref_outcomes == full.ref_outcomes
    assert (a.properties is None) == (b.properties is None)
    if a.properties is None or b.properties is None:
        return
    assert a.properties.topology == b.properties.topology
    assert _close(a.properties.volume, b.properties.volume)
    assert _close(a.properties.surface_area, b.properties.surface_area)
    box, other_box = a.properties.bounding_box, b.properties.bounding_box
    for end in ("min", "max"):
        ours, theirs = getattr(box, end), getattr(other_box, end)
        assert ours.model_dump() == pytest.approx(theirs.model_dump(), abs=1e-6)
    assert short.mesh is not None and full.mesh is not None
    assert short.glb is not None and full.glb is not None
    assert short.mesh.vertices == full.mesh.vertices
    assert short.mesh.triangles == full.mesh.triangles
    assert _besides_order(short.glb) == _besides_order(full.glb)
    ours, theirs = _points(short.glb), _points(full.glb)
    assert ours.shape == theirs.shape and np.allclose(ours, theirs, atol=1e-6)
    for body_id, body in short.bodies.items():
        assert body_is_valid(body) and body_is_valid(full.bodies[body_id])
        assert _named(short, body) == _named(full, full.bodies[body_id])


def _besides_order(glb: bytes) -> tuple[Any, ...]:
    """All a GLB holds but the order of its faces and the last digit of a number.
    Both change the text's length: the order moves the offsets into the points, which
    are longer or shorter numbers for it, and the text is filled up to four bytes."""
    size = struct.unpack_from("<I", glb, 12)[0]
    data = json.loads(glb[20 : 20 + size])
    accessors: list[str] = []
    for held in data.pop("accessors"):
        del held["byteOffset"]
        for end in ("min", "max"):
            if end in held:
                held[end] = [round(v, 12) + 0.0 for v in held[end]]
        accessors.append(json.dumps(held, sort_keys=True))
    meshes = len(data["meshes"]), sum(len(m["primitives"]) for m in data.pop("meshes"))
    rest = json.dumps(data, sort_keys=True)
    return len(glb) - size, sorted(accessors), meshes, rest


def _points(glb: bytes) -> Any:
    """Every mesh point's coordinates, each axis in order: the same whatever order
    the faces were written in."""
    size = struct.unpack_from("<I", glb, 12)[0]
    data, blob = json.loads(glb[20 : 20 + size]), glb[20 + size + 8 :]
    found: list[Any] = []
    for mesh in data["meshes"]:
        for part in mesh["primitives"]:
            held = data["accessors"][part["attributes"]["POSITION"]]
            view = data["bufferViews"][held["bufferView"]]
            start = view.get("byteOffset", 0) + held.get("byteOffset", 0)
            step = view.get("byteStride", 12) // 4
            raw = np.frombuffer(blob, "<f4", (held["count"] - 1) * step + 3, start)
            found.append(np.stack([raw[k::step][: held["count"]] for k in range(3)], 1))
    return np.sort(np.concatenate(found), axis=0)


def _named(built: TreeEvaluation, body: Any) -> list[tuple[Any, ...]]:
    """Each face's name with where the face is, in no order."""
    names = built.face_names(body)
    faces = body.faces()
    return sorted(
        (str(name), face.geom_type.name, *(round(v, 5) + 0.0 for v in face.center()))
        for name, face in zip(names, faces, strict=True)
    )


def _both_ways(tree: dict[str, Any], monkeypatch: pytest.MonkeyPatch) -> TreeEvaluation:
    reset_rebuild_cache()
    full = _build(tree, monkeypatch, on=False)
    reset_rebuild_cache()
    short = _build(tree, monkeypatch, on=True)
    _assert_same(short, full)
    return short


def _trees(model: Path) -> list[dict[str, Any]]:
    data = json.loads(model.read_text(encoding="utf-8"))
    trees = [data] if "features" in data else data.get("parts", [])
    return [t for t in (tree.get("tree", tree) for tree in trees) if "features" in t]


@pytest.mark.parametrize(
    "model",
    _GOLDENS if _ALL else [m for m in _GOLDENS if m.stat().st_size < 30_000][::9],
    ids=lambda model: model.parent.name,
)
def test_a_golden_is_the_same_both_ways(
    model: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    for tree in _trees(model):
        _both_ways(tree, monkeypatch)


def _edited(tree: dict[str, Any], rng: random.Random) -> dict[str, Any]:
    edited = json.loads(json.dumps(tree))
    for item in rng.sample(edited["features"][3:], 4):
        params = item["feature"]["params"]
        for key in ("diameter_mm", "depth_mm", "distance_mm", "radius_mm"):
            if isinstance(params.get(key), int | float):
                params[key] = round(params[key] * rng.uniform(0.5, 3.0), 3)
        at = params.get("position")
        if isinstance(at, dict):
            at["x"] = round(at["x"] + rng.uniform(-6, 6), 3)
            at["y"] = round(at["y"] + rng.uniform(-6, 6), 3)
    rng.choice(edited["features"][3:])["feature"]["suppressed"] = True
    return edited


def test_a_big_part_and_seeded_edits_are_the_same_both_ways(
    stitched: list[bool], monkeypatch: pytest.MonkeyPatch
) -> None:
    rng = random.Random(20261230)
    tree = BIG.housing_tree(60)
    _both_ways(tree, monkeypatch)
    assert sum(stitched) > 15
    for _ in range(60 if _ALL else 8):
        _both_ways(_edited(tree, rng), monkeypatch)


def test_an_edit_gives_the_bytes_of_a_cold_build(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    rng = random.Random(7)
    tree = BIG.housing_tree(60)
    for _ in range(12 if _ALL else 3):
        edited = _edited(tree, rng)
        reset_rebuild_cache()
        _build(tree, monkeypatch, on=True)
        warm = _build(edited, monkeypatch, on=True)
        reset_rebuild_cache()
        cold = _build(edited, monkeypatch, on=True)
        assert warm.result == cold.result
        assert warm.glb == cold.glb
        if warm.body is not None and cold.body is not None:
            assert export_step_bytes(warm.body) == export_step_bytes(cold.body)


def test_a_big_stitched_part_survives_step(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    built = _build(BIG.housing_tree(200 if _ALL else 60), monkeypatch, on=True)
    assert built.body is not None and built.result.properties is not None
    path = tmp_path / "part.step"
    path.write_bytes(export_step_bytes(built.body))
    back = measure_shape(import_step(path))
    was = built.result.properties
    assert back.topology == was.topology
    assert _close(back.volume, was.volume)
    assert _close(back.surface_area, was.surface_area)


# --- one tool on one body ----------------------------------------------------------


def _plate() -> Solid:
    """60 x 60 x 10, top at z = 5: a pocket, a blind hole and a boss on top."""
    body: Any = Box(60, 60, 10)
    body -= Pos(0, 0, 3.5) * Box(9, 8, 3)
    body -= Pos(12, 0, 5) * Cylinder(2, 6)
    body += Pos(-12, 0, 7) * Cylinder(3, 4)
    return body.solid()


_PLAIN: dict[str, tuple[Callable[[], Any], str]] = {
    "a pocket": (lambda: Pos(20, 20, 4) * Box(6, 5, 2), "cut"),
    "a blind hole": (lambda: Pos(20, 20, 5) * Cylinder(2, 6), "cut"),
    "a turned pocket": (lambda: Pos(20, 20, 4) * Rot(0, 0, 30) * Box(6, 5, 2), "cut"),
    "a boss": (lambda: Pos(20, 20, 6) * Cylinder(3, 2), "fuse"),
    "a boss that reaches in": (lambda: Pos(20, 20, 6) * Cylinder(3, 6), "fuse"),
    "a hole in the pocket's floor": (lambda: Pos(0, 0, 2) * Cylinder(1, 4), "cut"),
    "a post on the pocket's floor": (lambda: Pos(0, 0, 3) * Cylinder(1, 2), "fuse"),
    "a pocket from below": (lambda: Pos(0, 15, -4) * Box(4, 4, 2), "cut"),
    "a pocket in the side": (lambda: Pos(29, 0, 0) * Box(2, 6, 4), "cut"),
    "right through": (lambda: Pos(20, 20, 0) * Cylinder(2, 30), "cut"),
    "as deep as the wall": (lambda: Pos(20, 20, 0) * Cylinder(2, 10), "cut"),
    "a slanted hole right through": (
        lambda: Pos(18, 18, 0) * Rot(0, 20, 0) * Cylinder(2, 40),
        "cut",
    ),
    "through the pocket's floor": (lambda: Pos(0, 0, 0) * Cylinder(1, 30), "cut"),
    "through, two microns inside the outline": (
        lambda: Pos(27.998, 20, 0) * Cylinder(2, 30),
        "cut",
    ),
    "a hole just short of the far side": (
        lambda: Pos(20, 20, 0.01) * Cylinder(2, 9.98),
        "cut",
    ),
}

_NEAR_MISSES: dict[str, tuple[Callable[[], Any], str]] = {
    "a ring cut": (lambda: Pos(0, 18, 4) * (Cylinder(5, 4) - Cylinder(3, 4)), "cut"),
    "a ring boss": (lambda: Pos(0, 18, 6) * (Cylinder(5, 4) - Cylinder(3, 4)), "fuse"),
    "a hole on an edge": (lambda: Pos(30, 10, 4) * Cylinder(2, 6), "cut"),
    "a hole on a corner": (lambda: Pos(30, 30, 4) * Cylinder(2, 6), "cut"),
    "touching an edge": (lambda: Pos(25, -10, 4) * Box(10, 4, 2), "cut"),
    "half a micron from an edge": (
        lambda: Pos(24.9995, -10, 4) * Box(10, 4, 2),
        "cut",
    ),
    "half a micron past an edge": (
        lambda: Pos(25.0005, -10, 4) * Box(10, 4, 2),
        "cut",
    ),
    "half a micron short of the wall": (
        lambda: Pos(20, 20, 0.0005) * Cylinder(2, 9.9999),
        "cut",
    ),
    "a post right through": (lambda: Pos(20, 20, 0) * Cylinder(2, 30), "fuse"),
    "through, touching the outline from inside": (
        lambda: Pos(28, 20, 0) * Cylinder(2, 30),
        "cut",
    ),
    "through, half a micron inside the outline": (
        lambda: Pos(27.9995, 20, 0) * Cylinder(2, 30),
        "cut",
    ),
    "through the pocket's wall": (lambda: Pos(5, 0, 4) * Cylinder(1, 4), "cut"),
    "touching the pocket's wall": (lambda: Pos(6.5, 0, 4) * Box(4, 4, 2), "cut"),
    "over the whole pocket": (lambda: Pos(0, 0, 4) * Box(12, 12, 2), "cut"),
    "exactly over the pocket": (lambda: Pos(0, 0, 2.5) * Box(9, 8, 5), "cut"),
    "into the pocket from the side": (lambda: Pos(17, 0, 3) * Box(30, 2, 2), "cut"),
    "touching the boss": (lambda: Pos(-7, 0, 6) * Cylinder(2, 2), "fuse"),
    "a top level with the boss, meeting it": (
        lambda: Pos(-8, 0, 7) * Box(6, 4, 4),
        "fuse",
    ),
    "the pocket filled flush": (lambda: Pos(0, 0, 3.5) * Box(9, 8, 3), "fuse"),
    "the whole face taken off": (lambda: Pos(0, 0, 4) * Box(80, 80, 2), "cut"),
    "lying in the face": (
        lambda: Pos(0, -18, 5) * Rot(0, 90, 0) * Cylinder(2, 8),
        "cut",
    ),
}


def _against_the_long_way(
    body: Solid, tool: Solid, operation: Any, volume: float | None = None
) -> Stitched | None:
    long: Any = body - tool if operation == "cut" else body + tool
    done = stitch(body, tool, operation, volume)
    if done is None:
        return None
    whole = long.solid()
    assert stitched_holds(done.body) and done.body.since is None
    assert _close(volume_properties(done.body).volume, volume_properties(whole).volume)
    assert _close(done.body.area, whole.area)
    for part in ("faces", "edges", "vertices", "wires"):
        assert len(getattr(done.body, part)()) == len(getattr(whole, part)())
    assert body_is_valid(done.body)
    return done


@pytest.mark.parametrize("case", list(_PLAIN))
def test_the_plain_case_is_stitched(case: str) -> None:
    make, operation = _PLAIN[case]
    assert _against_the_long_way(_plate(), make().solid(), operation) is not None


@pytest.mark.parametrize("case", list(_NEAR_MISSES))
def test_a_near_miss_goes_the_long_way(case: str) -> None:
    make, operation = _NEAR_MISSES[case]
    assert operation == "cut" or operation == "fuse"
    assert stitch(_plate(), make().solid(), operation) is None


def test_two_tools_that_meet_go_the_long_way() -> None:
    first = stitch(_plate(), (Pos(20, 20, 4) * Box(6, 6, 2)).solid(), "cut")
    assert first is not None
    for x, meets in ((26.0, True), (24.0, True), (27.0, False)):
        second = (Pos(x, 20, 4) * Box(6 if x < 27 else 3, 4, 2)).solid()
        assert (stitch(first.body, second, "cut") is None) == meets


def test_random_tools_give_what_the_long_way_gives() -> None:
    rng = random.Random(20261231)
    body, done = _plate(), 0
    for _ in range(1500 if _ALL else 150):
        across = rng.choice([0.5, 1.0, 2.5, 4.0])
        deep = rng.choice([1.0, 3.0, 5.0, 10.0, 12.0])
        where = Pos(
            rng.choice([rng.uniform(-31, 31), rng.randint(-30, 30)]),
            rng.choice([rng.uniform(-31, 31), rng.randint(-30, 30)]),
            rng.choice([5.0, 5.0 - deep / 2, 5.0 + deep / 2, 2.0, -5.0]),
        ) * Rot(0, rng.choice([0, 0, 0, 20]), rng.choice([0, 0, 45, 17]))
        solid: Any = rng.choice(
            [Cylinder(across, deep), Box(2 * across, 3 * across, deep)]
        )
        tool = (where * solid).solid()
        done += (
            _against_the_long_way(body, tool, rng.choice(["cut", "fuse"])) is not None
        )
    assert done > (300 if _ALL else 30)


def test_a_face_with_a_wire_twice_or_the_wrong_way_round_is_not_stitched() -> None:
    body = _plate()
    top = max(body.faces(), key=lambda face: len(face.inner_wires())).wrapped
    assert top is not None
    wires = children_of(top)
    assert stitch_module._wires_are_sound(top)
    for bad in (
        [*wires, wires[1]],
        [wires[0], wires[1].Reversed(), *wires[2:]],
        [wire.Reversed() for wire in wires],
        wires[1:],
    ):
        assert not stitch_module._wires_are_sound(stitch_module._with_wires(top, bad))


def test_a_body_with_faces_left_to_merge_goes_the_long_way() -> None:
    left, right = Box(20, 20, 10), Pos(20, 0, 0) * Box(20, 20, 10)
    unmerged = Solid(_fused_raw(left.solid(), right.solid()))
    assert len(unmerged.faces()) > 6
    tool = (Pos(3, 3, 4) * Cylinder(1, 4)).solid()
    assert stitch(unmerged, tool, "cut") is None


def _fused_raw(a: Solid, b: Solid) -> Any:
    fuse = BRepAlgoAPI_Fuse(a.wrapped, b.wrapped)
    fuse.Build()
    return TopoDS.Solid_s(TopExp_Explorer(fuse.Shape(), TopAbs_SOLID).Current())


# --- a stitched body that is wrong -------------------------------------------------


@pytest.mark.parametrize("wrong", ["volume", "shape"])
def test_a_wrong_stitched_body_is_never_published(
    wrong: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    tree = BIG.housing_tree(30)
    full = _build(tree, monkeypatch, on=False)
    real, calls = stitch_module._stitch, 0

    def broken(body: Solid, tool: Solid, operation: Any) -> Any:
        nonlocal calls
        shape, change = real(body, tool, operation)
        calls += 1
        if calls % 4 == 0:
            if wrong == "volume":
                change = Solid.extrude(change.faces().sort_by(Axis.Z)[0], (0, 0, 0.1))
            else:
                shape = body.wrapped
        return shape, change

    monkeypatch.setattr(stitch_module, "_stitch", broken)
    said: list[str] = []

    def error(event: str, **_: object) -> None:
        said.append(event)

    monkeypatch.setattr(stitch_module._logger, "error", error)
    reset_rebuild_cache()
    for _ in range(2):  # nothing wrong was kept for the second
        _assert_same(_build(tree, monkeypatch, on=True), full)
    assert said and set(said) == {"stitched_volume_wrong"}


def test_a_fork_keeps_what_is_known_of_a_stitched_body() -> None:
    done = stitch(_plate(), (Pos(20, 20, 4) * Box(6, 5, 2)).solid(), "cut")
    assert done is not None and done.body.since is not None
    twin = fork_shapes([done.body]).shapes[0]
    assert isinstance(twin, StitchedSolid) and twin.since is None


# --- tools that go through -----------------------------------------------------------


def _awkward() -> Solid:
    """80 x 60 x 12, top at z = 6. Below: a round groove at x = -25, a step at
    x = 20, a pocket, and a hole from side to side at y = 15."""
    body: Any = Box(80, 60, 12)
    body -= Pos(-25, 0, -8) * Rot(90, 0, 0) * Cylinder(5, 80)
    body -= Pos(35, 0, -5) * Box(30, 80, 4)
    body -= Pos(0, -15, -5) * Box(12, 10, 3)
    body -= Pos(0, 15, 0) * Rot(0, 90, 0) * Cylinder(2, 100)
    body -= Pos(5, 0, 0) * Cylinder(3, 40)
    return body.solid()


_EXITS: dict[str, tuple[Callable[[], Any], bool]] = {
    "clear of everything": (lambda: Pos(-10, 0, 0) * Cylinder(2, 40), True),
    "out through the step": (lambda: Pos(30, -10, 0) * Cylinder(2, 40), True),
    "out into the pocket below": (lambda: Pos(0, -15, 0) * Cylinder(2, 40), True),
    "between two things below": (lambda: Pos(-15, 0, 0) * Cylinder(2, 40), True),
    "a square hole": (lambda: Pos(-10, 0, 0) * Box(4, 3, 40), True),
    "out through the round groove": (lambda: Pos(-25, 0, 0) * Cylinder(2, 40), False),
    "out on the groove's edge": (lambda: Pos(-20.5, 0, 0) * Cylinder(2, 40), False),
    "out on the step's edge": (lambda: Pos(20, -10, 0) * Cylinder(2, 40), False),
    "out touching the step's edge": (lambda: Pos(18, -10, 0) * Cylinder(2, 40), False),
    "out half a micron off that edge": (
        lambda: Pos(17.9995, -10, 0) * Cylinder(2, 40),
        False,
    ),
    "across the hole from side to side": (
        lambda: Pos(-10, 15, 0) * Cylinder(1, 40),
        False,
    ),
    "wider than the hole it crosses": (
        lambda: Pos(-10, 15, 0) * Cylinder(3, 40),
        False,
    ),
    "beside the hole, touching": (lambda: Pos(-10, 18, 0) * Cylinder(1, 40), False),
    "beside the hole, half a micron off": (
        lambda: Pos(-10, 18.0005, 0) * Cylinder(1, 40),
        False,
    ),
    "over a hole that is there": (lambda: Pos(5, 0, 0) * Cylinder(4, 40), False),
    "the same hole again": (lambda: Pos(5, 0, 0) * Cylinder(3, 40), False),
    "overlapping a hole that is there": (
        lambda: Pos(8, 0, 0) * Cylinder(2, 40),
        False,
    ),
    "partly in the pocket below": (lambda: Pos(6, -15, 0) * Cylinder(2, 40), False),
}


@pytest.mark.parametrize("case", list(_EXITS))
def test_a_hole_goes_through_by_the_short_path_only_when_clear(case: str) -> None:
    make, plain = _EXITS[case]
    tool = make().solid()
    assert (_against_the_long_way(_awkward(), tool, "cut") is not None) == plain


def test_random_through_tools_give_what_the_long_way_gives() -> None:
    rng = random.Random(20261232)
    body, done, tried = _awkward(), 0, 0
    for _ in range(2000 if _ALL else 150):
        x, y = rng.uniform(-41, 41), rng.uniform(-31, 31)
        if rng.random() < 0.3:
            x, y = float(round(x)), float(round(y))
        r = rng.choice([0.5, 1.0, 2.0, 3.5])
        shape: Any = rng.choice([Cylinder(r, 60), Box(2 * r, 3 * r, 60)])
        tilt = rng.choice([0, 0, 0, 10, 35])
        tool = (Pos(x, y, 0) * Rot(tilt, 0, rng.choice([0, 0, 30])) * shape).solid()
        try:
            found = _against_the_long_way(body, tool, "cut")
        except ValueError:  # the whole cut leaves two solids or none
            assert stitch(body, tool, "cut") is None
            continue
        tried += 1
        done += found is not None
    assert done > (500 if _ALL else 30) and tried > done


def test_holes_one_after_another_give_what_the_long_way_gives() -> None:
    """Each random hole goes into what the ones before it left."""
    rng = random.Random(20261233)
    done = 0
    for _ in range(25 if _ALL else 3):
        body, volume = _awkward(), None
        for _ in range(12):
            deep = rng.choice([4.0, 9.0, 12.0, 60.0])
            tool = (
                Pos(rng.uniform(-38, 38), rng.uniform(-28, 28), 6)
                * Cylinder(rng.choice([1.0, 2.0, 3.0]), deep if deep > 12 else 2 * deep)
            ).solid()
            found = _against_the_long_way(body, tool, "cut", volume)
            volume = None if found is None else found.volume
            if found is not None:
                body, done = found.body, done + 1
            else:
                cut: Any = body - tool
                if len(cut.solids()) == 1:
                    body = cut.solid()
    assert done > (80 if _ALL else 8)


def _with_holes(tree: dict[str, Any], rng: random.Random) -> dict[str, Any]:
    """*tree* with random through holes after its features, some on each other."""
    more = json.loads(json.dumps(tree))
    pattern = next(
        item
        for item in more["features"]
        if item["feature"]["params"].get("depth", {}) == {"kind": "through_all"}
    )
    x = y = 0.0
    for n in range(6):
        if n % 3:
            x, y = x + rng.uniform(-5, 5), y + rng.uniform(-5, 5)
        else:
            x, y = rng.uniform(-178, 178), rng.uniform(-118, 118)
        hole = json.loads(json.dumps(pattern))
        hole["id"] = BIG._uid(9000 + n)
        params = hole["feature"]["params"]
        params["position"].update(x=round(x, 3), y=round(y, 3))
        params["diameter_mm"] = rng.choice([2.0, 4.0, 6.5])
        more["features"].append(hole)
    return more


def test_a_part_with_random_through_holes_is_the_same_both_ways(
    stitched: list[bool], monkeypatch: pytest.MonkeyPatch
) -> None:
    rng = random.Random(20261234)
    tree = BIG.housing_tree(40)
    for _ in range(40 if _ALL else 5):
        _both_ways(_with_holes(tree, rng), monkeypatch)
    assert sum(stitched) > 40


def test_a_hole_through_two_bodies_is_the_same_both_ways(
    stitched: list[bool], monkeypatch: pytest.MonkeyPatch
) -> None:
    two = _load("test_hole_owner_body")
    for y in (10.0, 12.0, 17.0, 16.9995, 18.5):
        a, features_a = two._iid("a2"), two._box("a", 0, 0, merge=None)
        b, features_b = two._iid("b2"), two._box("b", 30, 0, merge=False)
        hole = two._hole(b, (1, 0, 0), (50, 10, 10), scope=[a])
        hole["feature"]["params"]["position"]["y"] = y
        tree = two._tree([*features_a, *features_b, hole])
        built = _both_ways(tree.model_dump(mode="json"), monkeypatch)
        assert len(built.bodies) == 2
    assert sum(stitched) == 4  # both bodies, for the first two


# --- what the review found ---------------------------------------------------------


def _spline_prism(x: float, y: float, z: float, tall: float) -> Any:
    line = Spline((-4, 0), (0, 3), (4, 1), (2, -3), (-2, -2), periodic=True)
    drawn = Pos(x, y, z) * make_face(Plane.XY * line)
    return extrude(drawn, tall)


@pytest.mark.parametrize("operation", ["cut", "fuse"])
@pytest.mark.parametrize(
    "make",
    [
        lambda: _spline_prism(20, 20, 3, 4),
        lambda: Pos(20, 20, 5) * Sphere(3),
        lambda: Pos(20, 20, 5) * Torus(4, 1),
        lambda: loft([Pos(20, 20, 3) * Circle(2), Pos(20, 20, 7) * Rectangle(5, 4)]),
    ],
    ids=["spline outline", "ball", "torus", "loft"],
)
def test_only_simple_tools_are_stitched(
    make: Callable[[], Any], operation: Any
) -> None:
    assert stitch(_plate(), make().solid(), operation) is None


def test_a_cone_and_an_oval_rim_are_stitched() -> None:
    cone, slanted = Cone(2, 4, 4), Rot(0, 15, 0) * Cylinder(2, 6)
    for shape in (cone, slanted):
        tool: Any = Pos(20, 20, 4) * shape
        assert _against_the_long_way(_plate(), tool.solid(), "cut") is not None


def test_odd_outlines_on_the_body_raise_no_alarm() -> None:
    """The body may have any face: only the tool is held to simple ones."""
    body: Any = Pos(0, 0, 5) * Box(80, 60, 10)
    body -= _spline_prism(-15, 0, 6, 10)
    body -= Pos(15, -5, 10) * Sphere(4)
    body -= extrude(Pos(-15, -20, 7) * Ellipse(5, 3), 10)
    part: Any = body.solid()
    done: Stitched | None = None
    for x, y, deep in ((0, 15, 6), (0, -15, 40), (-20, 12, 3), (25, 8, 40), (5, 5, 8)):
        tool = (Pos(x, y, 10) * Cylinder(1.5, deep)).solid()
        done = _against_the_long_way(part, tool, "cut", done and done.volume)
        assert done is not None
        part = done.body


def _forced(monkeypatch: pytest.MonkeyPatch, wrong_at: float) -> dict[str, int]:
    """Every stitch at x = *wrong_at* gives a wrong body. Counts the long cuts."""
    real, long = stitch_module._stitch, guarded_boolean
    seen = {"stitched": 0, "long": 0}

    def broken(body: Solid, tool: Solid, operation: Any) -> Any:
        shape, change = real(body, tool, operation)
        seen["stitched"] += 1
        wrong = abs(tool.center().X - wrong_at) < 1e-6
        return (body.wrapped if wrong else shape), change

    def counted(*args: Any, **kwargs: Any) -> Any:
        seen["long"] += 1
        return long(*args, **kwargs)

    monkeypatch.setattr(stitch_module, "_stitch", broken)
    monkeypatch.setattr(extrude_module, "guarded_boolean", counted)
    return seen


def _hole_at(tree: dict[str, Any], index: int) -> float:
    return float(tree["features"][index]["feature"]["params"]["position"]["x"])


def test_after_an_alarm_the_next_request_comes_from_the_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tree = BIG.housing_tree(40)
    holes = [
        i for i, f in enumerate(tree["features"]) if f["feature"]["type"] == "hole"
    ]
    bad = next(i for i in holes if i > 16)
    full = _build(tree, monkeypatch, on=False)
    names = _named(full, next(iter(full.bodies.values())))
    result = full.result
    del full
    reset_rebuild_cache()
    seen = _forced(monkeypatch, _hole_at(tree, bad))

    first = _build(tree, monkeypatch, on=True)
    assert first.result == result and seen["stitched"] and seen["long"]
    glb = first.glb
    del first
    # The same request: no feature is built at all.
    seen.update(stitched=0, long=0)
    again = _build(tree, monkeypatch, on=True)
    assert seen == {"stitched": 0, "long": 0}
    assert again.glb == glb and again.result == result
    assert _named(again, next(iter(again.bodies.values()))) == names
    del again
    # An edit after the bad hole stays on the long way, from its own checkpoint, and
    # gives what a cold build of that tree gives.
    late = json.loads(json.dumps(tree))
    late["features"][holes[-1]]["feature"]["params"]["diameter_mm"] *= 0.9
    warm = _build(late, monkeypatch, on=True)
    assert seen["stitched"] == 0 and 0 < seen["long"] < 15
    # An edit that takes the bad hole out stitches again.
    away = json.loads(json.dumps(tree))
    away["features"][bad]["feature"]["suppressed"] = True
    seen.update(stitched=0, long=0)
    healed = _build(away, monkeypatch, on=True)
    assert seen["stitched"] > 0
    for edited, built in ((late, warm), (away, healed)):
        reset_rebuild_cache()
        cold = _build(edited, monkeypatch, on=True)
        assert cold.glb == built.glb and cold.result == built.result


def test_what_is_remembered_is_the_prefix_that_raised_the_alarm() -> None:
    cache = PrefixCache[Any](4)
    keys = ["a", "b", "c"]
    assert cache.lineage(keys) == (keys, False)
    cache.remember_long_way("b")
    assert cache.lineage(keys) == (["a/long", "b/long", "c/long"], True)
    assert cache.lineage(["a", "x"]) == (["a", "x"], False)
    # Found only when published: nothing is known of a longer tree.
    cache.remember_long_way("p", published=True)
    assert cache.lineage(["a", "p"])[1] and not cache.lineage(["a", "p", "q"])[1]
    cache.remember_long_way("p")
    cache.remember_long_way("p", published=True)
    assert cache.lineage(["a", "p", "q"])[1]
    cache.file_under(["a", "b"], ["a", "n"])  # the same part with its picks named
    assert cache.lineage(["a", "n", "o"])[1]
    cache.clear()
    assert cache.lineage(keys) == (keys, False)


# Clearance: the one thing between these and a wrong body no later check can see.


def _tunnelled() -> Solid:
    """60 x 60 x 20, top at z = 10, with a flat-walled tunnel along y under the top:
    x from -5 to 5, z from -4 to 2. And a step down to z = 4 beyond x = 20."""
    body: Any = Box(60, 60, 20)
    body -= Pos(0, 0, -1) * Box(10, 80, 6)
    body -= Pos(30, 0, 7) * Box(20, 80, 6)
    return body.solid()


_CLEARED: dict[str, Callable[[], Any]] = {
    "into the tunnel and on through its floor": lambda: Pos(0, 0, 2) * Box(4, 4, 16),
    "half across the tunnel's wall": lambda: Pos(5, 0, 5) * Box(4, 4, 10),
    "across the tunnel's edge, round": lambda: Pos(5, 0, 5) * Cylinder(2, 10),
    "into the step's floor": lambda: Pos(18, 0, 6) * Box(8, 4, 8),
    "touching the tunnel's wall": lambda: Pos(7, 0, 5) * Box(4, 4, 10),
    "half a micron from the tunnel's wall": lambda: Pos(7.0005, 0, 5) * Box(4, 4, 10),
    "a floor half a micron over the tunnel": (
        lambda: Pos(0, 0, 6.0005) * Box(4, 4, 7.9999)
    ),
}


@pytest.mark.parametrize("case", list(_CLEARED))
def test_the_clearance_is_what_refuses_it(
    case: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    body, tool = _tunnelled(), _CLEARED[case]().solid()
    said: list[str] = []
    told = Refused.__init__

    def heard(self: Any, *args: Any) -> None:
        said.extend(map(str, args))
        told(self, *args)

    monkeypatch.setattr(Refused, "__init__", heard)
    assert stitch(body, tool, "cut") is None
    assert said[-1] in {
        "the tool meets an edge of the face",
        "the tool opens too many faces",
        "not one mouth in the face",  # a face too near, that it does not reach
    }


def test_without_the_clearance_a_wrong_body_passes_every_other_check(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Why the distances may never be skipped: this body has the tunnel's air cut
    out of it once more, and nothing later notices."""
    body = _tunnelled()
    tool = (Pos(0, 0, 2) * Box(4, 4, 16)).solid()
    real = stitch_module._apart

    def only_the_top(a: Any, b: Any) -> float:
        near = real(a, b)
        return near if Face(b).bounding_box().min.Z > 9.9 else 1.0

    monkeypatch.setattr(stitch_module, "_apart", only_the_top)
    wrong = stitch(body, tool, "cut")
    assert wrong is not None
    assert body_is_valid(wrong.body) and stitched_holds(wrong.body)
    right: Any = body - tool
    assert right.volume - wrong.volume == pytest.approx(4 * 4 * 6)
