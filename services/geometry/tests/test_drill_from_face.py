"""A hole starts at its face and goes only into the material (RESEARCH §15h), and a
copy of a cut fits the body it lands in. Every volume here is worked out by hand.

The tool once started a body diagonal ABOVE the face and cut whatever stood there: a
blind hole on the inside of a U's leg went through the other leg as well, and a copy
under a shelf drilled the shelf. Every feature reported ``ok``.
"""

import importlib.util
import math
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import Plane, Pos, Rot, Solid
from geometry.kernel.hole import (
    bore_hole,
    bore_hole_measured,
    cut_counterbore,
    cut_countersink,
)
from geometry.kernel.tool_ends import ToolEnds, ends_along, fit_copies
from geometry.kernel.types import BodyShape


def _module(name: str) -> ModuleType:
    path = Path(__file__).with_name(f"{name}.py")
    spec = importlib.util.spec_from_file_location(f"_drill_{name}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_T = _module("test_pattern_scope")
_M = _module("test_mirror_features")
_F = _T._fid

R = 3.0
BORE = math.pi * R * R
REL = 1e-9


def _box(low: tuple[float, float, float], high: tuple[float, float, float]) -> Solid:
    x, y, z = (b - a for a, b in zip(low, high, strict=True))
    return Solid.make_box(x, y, z, Plane(low))


def _one(shape: Any) -> Solid:
    (only,) = shape.solids()
    return only


def _removed(before: BodyShape, after: BodyShape) -> float:
    assert after.is_valid
    return float(before.volume - after.volume)


U = ((0, 0, 0), (60, 40, 50)), ((10, -1, 10), (50, 41, 60))


def _u() -> Solid:
    """A U: a floor and two legs, each 10 thick, 40 apart."""
    return _one(_box(*U[0]) - _box(*U[1]))


#: The inside of the left leg, looking across the gap at the right one.
INSIDE = Plane((10, 20, 30), x_dir=(0, 1, 0), z_dir=(1, 0, 0))


@pytest.mark.parametrize("depth", [None, 5.0])
def test_a_hole_inside_a_u_leaves_the_other_leg(depth: float | None) -> None:
    leg = 10.0 if depth is None else depth
    at = (10.0, 20.0, 30.0)
    drilled = bore_hole(
        _u(), INSIDE, at, 2 * R, through_all=depth is None, depth_mm=depth
    )
    assert _removed(_u(), drilled) == pytest.approx(BORE * leg, rel=REL)


def test_through_all_from_outside_still_goes_through_both_legs() -> None:
    outside = Plane((0, 20, 30), x_dir=(0, 1, 0), z_dir=(-1, 0, 0))
    drilled = bore_hole(
        _u(), outside, (0, 20, 30), 2 * R, through_all=True, depth_mm=None
    )
    assert _removed(_u(), drilled) == pytest.approx(BORE * 20.0, rel=REL)


def test_a_counterbore_and_a_countersink_leave_the_other_leg() -> None:
    at = (10.0, 20.0, 30.0)
    bored = bore_hole(_u(), INSIDE, at, 2 * R, through_all=True, depth_mm=None)
    counterbored = cut_counterbore(
        bored,
        INSIDE,
        at,
        bore_diameter_mm=2 * R,
        cbore_diameter_mm=10.0,
        cbore_depth_mm=2.0,
    )
    assert _removed(bored, counterbored) == pytest.approx(
        math.pi * (25 - 9) * 2.0, rel=REL
    )
    countersunk = cut_countersink(
        bored,
        INSIDE,
        at,
        bore_diameter_mm=2 * R,
        csink_diameter_mm=10.0,
        csink_angle_deg=90.0,
    )
    # A frustum from 5 to 3 over 2 deep, less the bore already there.
    assert _removed(bored, countersunk) == pytest.approx(
        math.pi * 2.0 / 3.0 * (25 + 15 + 9) - BORE * 2.0, rel=REL
    )


PLATE = _box((-30, -30, 0), (30, 30, 10))
TOP = Plane((0, 0, 10))


@pytest.mark.parametrize("wall_x", [-1.0, 0.0, 1.0, 3.0])
def test_a_wall_over_the_mouth_is_not_nicked(wall_x: float) -> None:
    """The mouth lies partly under a wall (or its edge touches it): only the plate
    is drilled, and the wall keeps its volume to the last digit."""
    body = _one(PLATE + _box((wall_x, -30, 10), (wall_x + 5, 30, 40)))
    drilled = bore_hole(body, TOP, (0, 0, 10), 2 * R, through_all=True, depth_mm=None)
    assert _removed(body, drilled) == pytest.approx(BORE * 10.0, rel=REL)


@pytest.mark.parametrize("x", [0.0, -1.0, -3.0, -4.0, -4.01])
def test_beside_a_round_that_rises_from_the_face(x: float) -> None:
    """The rim crosses, touches (-4) or clears the line where an inside round
    leaves the face."""
    body = _one(PLATE + _box((1, -30, 10), (6, 30, 40)))
    corner = [
        e
        for e in body.edges()
        if abs(e.center().Z - 10) < 1e-9 and abs(e.center().X - 1) < 1e-9
    ]
    rounded = body.fillet(2.0, corner)
    drilled = bore_hole(
        rounded, TOP, (x, 0, 10), 2 * R, through_all=True, depth_mm=None
    )
    assert _removed(rounded, drilled) == pytest.approx(BORE * 10.0, rel=REL)


def test_a_face_that_falls_away_near_its_edge() -> None:
    """A slope takes the last 3 mm: a hole that ends where it starts is whole, one
    over it takes less, and neither leaves a skin."""
    rim = [
        e
        for e in PLATE.edges()
        if abs(e.center().Z - 10) < 1e-9 and abs(e.center().X - 30) < 1e-9
    ]
    body = PLATE.chamfer(3.0, None, rim)
    whole = bore_hole(body, TOP, (24, 0, 10), 2 * R, through_all=True, depth_mm=None)
    assert _removed(body, whole) == pytest.approx(BORE * 10.0, rel=REL)
    over = bore_hole(body, TOP, (27, 0, 10), 2 * R, through_all=True, depth_mm=None)
    # Half the circle lies over the slope: it misses the integral of x over it.
    assert _removed(body, over) == pytest.approx(
        BORE * 10.0 - 2.0 / 3.0 * R**3, rel=REL
    )
    # A plug down the middle of the bore meets nothing.
    plug = Solid.make_cylinder(2.9, 30.0, Plane((27, 0, -5)))
    assert _one(over - plug).volume == pytest.approx(over.volume, rel=REL)


def test_at_the_edge_and_far_from_the_origin() -> None:
    half = bore_hole(PLATE, TOP, (30, 0, 10), 2 * R, through_all=True, depth_mm=None)
    assert _removed(PLATE, half) == pytest.approx(BORE * 5.0, rel=REL)
    where = Pos(4000, -2500, 900) * Rot(20, 35, 50)
    body = PLATE.moved(where)
    face = Plane(where * Pos(0, 0, 10))
    at = (face.origin.X, face.origin.Y, face.origin.Z)
    drilled = bore_hole_measured(
        body, face, at, 2 * R, through_all=False, depth_mm=4.0
    ).shape
    assert _removed(body, drilled) == pytest.approx(BORE * 4.0, rel=1e-8)
    assert len(drilled.faces()) == 8


# --- Copies ----------------------------------------------------------------------


def _hole(blind: float | None) -> dict[str, Any]:
    made = _T.hole(_F(3), _T.top_face(_F(2), (30, 15, 5), 1800), (8, 15, 5), 2 * R)
    if blind is not None:
        made["feature"]["params"]["depth"] = {"kind": "blind", "depth_mm": blind}
    return made


def _copy(how: str, scope: bool, before: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A second hole at x = 33, by a pattern or a mirror."""
    pick = [_F(3)] if scope else None
    if how == "pattern":
        return [*before, _T.linear_pattern(_F(20), (1, 0, 0), 25.0, 2, pick)]
    middle = _T.datum_offset(_F(19), "YZ", 20.5)
    plane = {"kind": "feature", "feature_id": str(_F(19))}
    return [*before, middle, _M.mirror(_F(20), plane, pick)]


def _volume(features: list[dict[str, Any]]) -> float:
    return _T.Measured(features, "tree").volume


@pytest.mark.parametrize("how", ["pattern", "mirror"])
@pytest.mark.parametrize("blind", [None, 3.0])
@pytest.mark.parametrize("height", [40.0, 90.0])
def test_a_copy_under_a_shelf_leaves_the_shelf(
    how: str, blind: float | None, height: float
) -> None:
    """A 60 x 30 x 5 plate with a hole, then a post and a shelf 10 thick over the
    place the copy lands."""
    over = {"kind": "feature", "feature_id": str(_F(6))}
    tree = [
        _T.rect_sketch(_F(1), 0, 0, 60, 30),
        _T.extrude(_F(2), _F(1), 5.0),
        _hole(blind),
        _T.rect_sketch(_F(4), 56, 0, 60, 30),
        _T.extrude(_F(5), _F(4), height + 10),
        _T.datum_offset(_F(6), "XY", height),
        _T.rect_sketch(_F(7), 25, 0, 60, 30, over),
        _T.extrude(_F(8), _F(7), 10.0),
    ]
    plain = 1800 * 5 + 120 * (height + 5) + 31 * 30 * 10
    deep = 5.0 if blind is None else blind
    assert _volume(tree) == pytest.approx(plain - BORE * deep, rel=REL)
    assert _volume(_copy(how, True, tree)) == pytest.approx(
        plain - 2 * BORE * deep, rel=REL
    )


def _grown(cut: dict[str, Any], *sketch: dict[str, Any]) -> list[dict[str, Any]]:
    """The plate with *cut*, then a block 200 deep under the copy's place: far past
    the end of any tool made for the plate."""
    down = {"kind": "feature", "feature_id": str(_F(6))}
    return [
        _T.rect_sketch(_F(1), 0, 0, 60, 30),
        _T.extrude(_F(2), _F(1), 5.0),
        *sketch,
        cut,
        _T.datum_offset(_F(6), "XY", -200.0),
        _T.rect_sketch(_F(7), 25, 0, 60, 30, down),
        _T.extrude(_F(8), _F(7), 200.0),
    ]


@pytest.mark.parametrize("how", ["pattern", "mirror"])
@pytest.mark.parametrize("cut", ["hole", "extrude", "both ways"])
def test_a_through_all_copy_goes_through_a_body_that_has_grown(
    how: str, cut: str
) -> None:
    """As a hole drilled there now would: 205 deep, not as deep as the tool was."""
    if cut == "hole":
        tree = _grown(_hole(None))
    else:
        sketch = _T.rect_sketch(_F(9), 5, 12, 11, 18)
        made = _T.extrude(_F(3), _F(9), 1.0, "cut")
        made["feature"]["params"]["extent"] = (
            "through_all_both" if cut == "both ways" else "through_all"
        )
        tree = _grown(made, sketch)
        if cut == "extrude":
            # The sketch lies under the plate and cuts up: turn the growth over.
            tree[-3] = _T.datum_offset(_F(6), "XY", 5.0)
    area = BORE if cut == "hole" else 36.0
    plain = 1800 * 5 + 35 * 30 * 200
    assert _volume(tree) == pytest.approx(plain - area * 5, rel=REL)
    copied = _volume(_copy(how, True, tree))
    assert copied == pytest.approx(plain - area * 5 - area * 205, rel=REL)
    # A pattern of that pattern repeats the longer copy too.
    if how == "pattern":
        again = [*_copy(how, True, tree)]
        again.append(_T.linear_pattern(_F(21), (0, 1, 0), 8.0, 2, [_F(20)]))
        assert _volume(again) == pytest.approx(plain - 2 * area * 210, rel=REL)


def test_a_blind_copy_keeps_its_depth_in_a_body_that_has_grown() -> None:
    plain = 1800 * 5 + 35 * 30 * 200
    assert _volume(_copy("pattern", True, _grown(_hole(3.0)))) == pytest.approx(
        plain - 2 * BORE * 3, rel=REL
    )


@pytest.mark.parametrize("up", [1e-6, 1e-4, 9e-3])
@pytest.mark.parametrize("lean", [0.0, 1e-5])
def test_a_copy_a_hair_under_its_face_is_not_left_closed(
    up: float, lean: float
) -> None:
    """A typed direction puts the copy *up* too low: a skin that thin would cover the
    hole, and nothing downstream would say so."""
    tool = Solid.make_cylinder(R, 4.0, Plane((0, 0, 10 - up), z_dir=(lean, 0, -1)))
    ends = ends_along(tool, Plane((0, 0, 0)).z_dir * -1, mouth=True, ahead=False)
    (fit,) = fit_copies([tool], [ends], PLATE)
    drilled = _one(PLATE - fit)
    assert len(drilled.faces()) == 8
    assert _removed(PLATE, drilled) == pytest.approx(BORE * 4.0, rel=1e-4)


def test_a_copy_well_under_a_face_or_on_it_is_left_alone() -> None:
    for z in (10.0, 9.98, 5.0, 10.005):
        tool = Solid.make_cylinder(R, 4.0, Plane((0, 0, z), z_dir=(0, 0, -1)))
        ends = ends_along(tool, Plane((0, 0, 0)).z_dir * -1, mouth=True, ahead=False)
        (fit,) = fit_copies([tool], [ends], PLATE)
        assert fit is tool


def test_a_longer_copy_keeps_the_order_of_its_faces() -> None:
    """Names and :class:`ToolEnds` go by that order."""
    into = Plane((0, 0, 0)).z_dir * -1
    tools = [
        Solid.make_cylinder(R, 4.0, Plane((0, 0, 10), z_dir=(0, 0, -1))),
        _box((-2, -3, 6), (4, 5, 10)),
    ]
    for tool in tools:
        ends = ends_along(tool, into, mouth=False, ahead=True)
        assert ends == ToolEnds(None, ends.outside)
        (fit,) = fit_copies([tool], [ends], PLATE)
        assert fit.is_valid
        assert fit.volume > 2 * tool.volume
        kinds = [
            (f.geom_type, tuple(round(c, 9) for c in f.normal_at()))
            for f in tool.faces()
        ]
        assert kinds == [
            (f.geom_type, tuple(round(c, 9) for c in f.normal_at()))
            for f in fit.faces()
        ]
        assert pytest.approx(10.0) == fit.bounding_box().max.Z
        assert fit.bounding_box().min.Z < -0.5
