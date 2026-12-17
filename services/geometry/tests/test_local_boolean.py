"""The local boolean builds the whole-body boolean's solid (PERF-REBUILD-LOCAL).

:mod:`geometry.kernel.local_boolean` cuts or fuses a tool by putting only the
faces near it through OCCT's General Fuse and keeping every other face as it
is. It is only worth having if it is the SAME solid the whole-body boolean
builds, so every gate here compares the two on one body and one tool: the
merged result's volume, area, centroid and exact topology counts, BRepCheck
validity, and, for a cut, the pocket against OCCT's own ``common``. Where the
case is not the plain one the module must refuse (``None``), and the caller's
whole-body path then runs unchanged.

A seeded sweep of tools around a pocketed, holed and bossed plate (coplanar
caps, through and blind bores, tools across edges and corners) holds the
equality beyond the hand-picked cases.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import random

import pytest
from build123d import Compound, Location, Plane, Solid
from geometry.kernel.local_boolean import (
    LocalOperation,
    local_boolean,
    merged_solids,
)
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps

#: Same faces, same surfaces: the two volumes differ only by summation order.
_REL = 1e-9


def _solid(shape: Solid | Compound) -> Solid:
    assert isinstance(shape, Solid)
    return shape


def _box(x: float, y: float, z: float, at: tuple[float, float, float]) -> Solid:
    return Solid.make_box(x, y, z).moved(Location(at))


def _cyl(r: float, h: float, origin: tuple[float, float, float], down: bool) -> Solid:
    z_dir = (0.0, 0.0, -1.0) if down else (0.0, 0.0, 1.0)
    return Solid.make_cylinder(r, h, Plane(origin=origin, z_dir=z_dir))


def _plate() -> Solid:
    """120 x 80 x 10 plate (top at z = 10) with a pocket, two holes and a boss,
    so the top face carries inner wires as a real part's does."""
    body = _box(120, 80, 10, (-60, -40, 0))
    body = _solid(body.cut(_box(10, 8, 3, (-40, -20, 7))))
    body = _solid(body.cut(_cyl(2, 40, (20, 10, 30), down=True)))
    body = _solid(body.cut(_cyl(1.5, 24, (30, -10, 30), down=True)))
    body = _solid(body.fuse(_cyl(4, 6, (-20, 20, 10), down=False)))
    return body


def _props(solid: Solid) -> tuple[float, float, tuple[float, float, float]]:
    volume = GProp_GProps()
    BRepGProp.VolumeProperties_s(solid.wrapped, volume)
    area = GProp_GProps()
    BRepGProp.SurfaceProperties_s(solid.wrapped, area)
    c = volume.CentreOfMass()
    return volume.Mass(), area.Mass(), (c.X(), c.Y(), c.Z())


def _counts(solid: Solid) -> tuple[int, int, int]:
    return len(solid.faces()), len(solid.edges()), len(solid.vertices())


def _assert_same_as_whole_body(body: Solid, tool: Solid, op: LocalOperation) -> None:
    local = local_boolean(body, tool, op)
    assert local is not None, "the plain case must run locally"
    solids = merged_solids(local)
    whole = _solid(body.cut(tool) if op == "cut" else body.fuse(tool))
    assert len(solids) == 1 == len(whole.solids())
    mine = solids[0]
    assert BRepCheck_Analyzer(mine.wrapped).IsValid()
    assert _counts(mine) == _counts(whole)
    (v1, a1, c1), (v2, a2, c2) = _props(mine), _props(whole)
    assert v1 == pytest.approx(v2, rel=_REL)
    assert a1 == pytest.approx(a2, rel=_REL)
    assert c1 == pytest.approx(c2, abs=1e-9)
    if op == "cut":
        assert local.pocket is not None
        common = body.intersect(tool)
        assert common is not None
        expected = sum(_props(piece)[0] for piece in common.solids())
        assert _props(Solid(local.pocket))[0] == pytest.approx(expected, rel=_REL)
    else:
        assert local.pocket is None


@pytest.mark.parametrize(
    ("name", "tool", "op"),
    [
        ("through bore", _cyl(2.5, 60, (0, 0, 30), down=True), "cut"),
        ("blind bore", _cyl(1.5, 24, (-5, 5, 30), down=True), "cut"),
        # A pocket whose cap lies ON the top face (same-domain faces).
        ("coplanar pocket", _box(9, 8, 3, (5, -30, 7)), "cut"),
        # A boss whose base lies ON the top face, the other way round.
        ("coplanar boss", _cyl(3.5, 6, (40, 20, 10), down=False), "fuse"),
        ("boss on a boss", _cyl(2, 10, (-20, 20, 12), down=False), "fuse"),
        ("bore round an existing hole", _cyl(3.5, 60, (21, 10, 30), down=True), "cut"),
        ("bore across an existing hole", _cyl(2, 60, (22, 11, 30), down=True), "cut"),
        ("notch across an edge", _box(10, 10, 4, (55, -5, 8)), "cut"),
        ("notch across a corner", _box(10, 10, 20, (55, 35, -5)), "cut"),
        ("pocket wall to pocket wall", _box(4, 8, 3, (-32, -20, 7)), "cut"),
    ],
)
def test_the_local_boolean_is_the_whole_body_boolean(
    name: str, tool: Solid, op: LocalOperation
) -> None:
    del name
    _assert_same_as_whole_body(_plate(), tool, op)


@pytest.mark.parametrize(
    ("name", "tool", "op"),
    [
        # Removes nothing: the caller's own "removed nothing" check answers.
        ("cut in free space", _cyl(2, 5, (0, 0, 40), down=False), "cut"),
        # A disjoint add is a second lump: the whole-body boolean reports it.
        ("disjoint fuse", _cyl(2, 5, (0, 0, 40), down=False), "fuse"),
        # A closed void: a second shell, not a hole in the one shell.
        ("internal void", _box(2, 2, 2, (0, 0, 4)), "cut"),
        # Severs the plate into two lumps.
        ("severing cut", _box(2, 100, 30, (0, -50, -10)), "cut"),
        # Touches the plate along a face only: two lumps after a fuse.
        ("face contact only", _box(5, 5, 5, (-5, -5, 10)), "cut"),
        # The tool's box covers the whole body: nothing to save.
        ("covers the body", _box(200, 200, 4, (-100, -100, 8)), "cut"),
    ],
)
def test_anything_but_the_plain_case_is_refused(
    name: str, tool: Solid, op: LocalOperation
) -> None:
    del name
    assert local_boolean(_plate(), tool, op) is None


def test_a_bore_through_two_ribs_measures_both_pieces() -> None:
    """``body ∩ tool`` in two pieces: one result, a two-piece pocket."""
    channel = _solid(
        _box(60, 200, 20, (-30, -100, 0)).cut(_box(40, 210, 30, (-20, -105, 5)))
    )
    channel = _solid(channel.cut(_cyl(1, 30, (25, 50, 25), down=True)))  # a hole
    bore = Solid.make_cylinder(2, 100, Plane(origin=(-50, 0, 12), z_dir=(1, 0, 0)))
    _assert_same_as_whole_body(channel, bore, "cut")


def test_a_body_with_a_void_is_refused() -> None:
    body = _solid(_plate().cut(_box(2, 2, 2, (0, 0, 4))))
    assert len(body.shells()) == 2
    assert local_boolean(body, _cyl(2, 60, (30, 30, 30), down=True), "cut") is None


def test_a_seeded_sweep_matches_the_whole_body_boolean() -> None:
    """Tools of every size and position around the plate: wherever the local
    boolean answers, it is the whole-body solid; it answers for most."""
    rng = random.Random(20261217)
    body = _plate()
    answered = 0
    for _ in range(40):
        op: LocalOperation = rng.choice(["cut", "fuse"])
        x, y = rng.uniform(-62, 62), rng.uniform(-42, 42)
        if rng.random() < 0.5:
            r = rng.uniform(0.5, 6)
            z0 = rng.choice([10.0, 7.0, 13.0, 30.0])
            tool = _cyl(r, rng.uniform(1, 40), (x, y, z0), down=z0 > 10)
        else:
            w, d = rng.uniform(1, 15), rng.uniform(1, 15)
            z0 = rng.choice([10.0, 7.0, 4.0, -2.0])
            tool = _box(w, d, rng.uniform(1, 8), (x - w / 2, y - d / 2, z0))
        local = local_boolean(body, tool, op)
        if local is None:
            continue
        answered += 1
        whole = _solid(body.cut(tool) if op == "cut" else body.fuse(tool))
        assert len(whole.solids()) == 1, "a local answer is always one lump"
        mine = merged_solids(local)[0]
        assert BRepCheck_Analyzer(mine.wrapped).IsValid()
        assert _counts(mine) == _counts(whole)
        assert _props(mine)[0] == pytest.approx(_props(whole)[0], rel=_REL)
    assert answered >= 20


def test_it_is_deterministic() -> None:
    tool = _cyl(2.5, 60, (0, 0, 30), down=True)
    first, second = (local_boolean(_plate(), tool, "cut") for _ in range(2))
    assert first is not None and second is not None
    a, b = merged_solids(first)[0], merged_solids(second)[0]
    assert _counts(a) == _counts(b)
    assert [tuple(f.center()) for f in a.faces()] == [
        tuple(f.center()) for f in b.faces()
    ]
