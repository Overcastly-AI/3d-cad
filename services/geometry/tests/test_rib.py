"""Rib and Web (RIB-WEB): what the two goldens cannot say.

``rib-gusset-round-root-bracket-60x40x50-t4`` and
``web-3-lines-drafted-round-floor-tray-100x60x30-t1.5`` run the parametrized
gates (closed-form mass properties, topology, determinism, STEP round trip).
This file adds, each against a number derived by hand or a solid built another
way:

* every option on parts whose rib is a prism: side, fixed depth, flip, chains,
  corners, crossings, branches, arcs;
* skew lines in a drafted, rounded cavity against ``cavity & strip``, which
  never asks where a wall is;
* that the way a line is drawn changes nothing;
* the refusals: a rib is never built partly or into the next compartment;
* the features after it: pattern, mirror, rule fillet, suppress, a cached
  prefix, and names that survive an edit.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false

import copy
import importlib.util
import math
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import Face, Plane, Rectangle, Solid, Vector, Wire
from geometry.features import evaluate_tree
from geometry.features.tree import reset_rebuild_cache
from geometry.kernel import measure_shape
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from loft_wire.features import EvaluateTreeRequest
from loft_wire.sketch import Point2D, SketchLine


def _builder() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "_pipe_builder_rib", Path(__file__).with_name("_pipe_builder.py")
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


pb = _builder()
line, arc, fid = pb.line, pb.arc, pb.fid
TOL = 1e-7

#: The tray: 100 x 60 x 30, 2 mm walls and floor, open at the top. Its cavity
#: is x 2..98, y 2..58, z 2..30.
TRAY = 100 * 60 * 30 - 96 * 56 * 28.0
#: The bracket: base 40 x 20 x 5 and wall 5 x 20 x 35 on it.
BRACKET = 40 * 20 * 5 + 5 * 20 * 35.0


def _ref(n: int) -> dict[str, str]:
    return {"kind": "feature", "feature_id": fid(n)}


def _rect(eid: str, x0: float, y0: float, x1: float, y1: float) -> list[Any]:
    p = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [line(f"{eid}{i}", p[i], p[(i + 1) % 4]) for i in range(4)]


def _extrude(n: int, sketch: int, distance: float, **params: Any) -> Any:
    base = {
        "profile": _ref(sketch),
        "distance_mm": distance,
        "operation": "add",
        "direction": "normal",
    }
    return pb.feature(n, {"type": "extrude", "version": 1, "params": base | params})


def _plane(n: int, base: str, offset: float) -> Any:
    params = {"kind": "offset", "base": base, "offset_mm": offset, "flip": False}
    return pb.feature(n, {"type": "datum", "version": 1, "params": params})


def _sketch_on(n: int, datum: int, entities: list[Any]) -> Any:
    made = pb.sketch(n, entities)
    made["feature"]["params"]["plane"] = _ref(datum)
    return made


def _rib(n: int, sketch: int, **params: Any) -> Any:
    base = {"profile": _ref(sketch), "thickness_mm": 2.0}
    return pb.feature(n, {"type": "rib", "version": 1, "params": base | params})


def _tray(window: list[Any] | None = None, *more: Any) -> list[Any]:
    """Features 1-4: the outside, then the cavity cut from a plane at z = 2."""
    features = [
        pb.sketch(1, _rect("o", 0, 0, 100, 60)),
        _extrude(2, 1, 30.0),
        _plane(3, "XY", 2.0),
        _sketch_on(4, 3, _rect("i", 2, 2, 98, 58)),
        _extrude(5, 4, 40.0, operation="cut"),
    ]
    if window is not None:
        features += [
            pb.sketch(6, window, plane="YZ"),
            _extrude(7, 6, 200.0, operation="cut", extent="symmetric"),
        ]
    return [*features, *more]


def _web(entities: list[Any], z: float = 20.0, **params: Any) -> list[Any]:
    """The tray plus a web at height *z* (features 20, 21, 22)."""
    return [*_tray(), *_web_features(entities, z, **params)]


def _web_features(entities: list[Any], z: float = 20.0, **params: Any) -> list[Any]:
    return [
        _plane(20, "XY", z),
        _sketch_on(21, 20, entities),
        _rib(22, 21, **({"direction": "normal"} | params)),
    ]


def _bracket(entities: list[Any], **params: Any) -> list[Any]:
    """An L bracket about the XZ plane with a rib sketched on that plane."""
    corners = [(0, 0), (40, 0), (40, 5), (5, 5), (5, 40), (0, 40)]
    outline = [line(f"p{i}", corners[i], corners[(i + 1) % 6]) for i in range(6)]
    return [
        pb.sketch(1, outline, plane="XZ"),
        _extrude(2, 1, 20.0, extent="symmetric"),
        pb.sketch(3, entities, plane="XZ"),
        _rib(4, 3, **params),
    ]


def _evaluate(features: list[Any]):
    return evaluate_tree(EvaluateTreeRequest.model_validate(pb.request(features)))


def _volume(features: list[Any]) -> float:
    evaluation = _evaluate(features)
    for result in evaluation.result.features:
        assert result.status == "ok", result.error
    assert evaluation.body is not None
    assert len(evaluation.body.solids()) == 1
    return measure_shape(evaluation.body).volume


def _error(features: list[Any]) -> str:
    """The last feature's error code, with the body before it untouched."""
    evaluation = _evaluate(features)
    *before, last = evaluation.result.features
    assert all(result.status == "ok" for result in before)
    assert last.error is not None and evaluation.body is not None
    without = _evaluate(features[:-1]).body
    assert without is not None
    assert evaluation.body.volume == pytest.approx(without.volume, abs=1e-9)
    return last.error.code


# --- Rib ----------------------------------------------------------------------------

SLOPE = [line("e1", (5, 30), (30, 5))]


@pytest.mark.parametrize(
    ("entities", "params", "expected"),
    [
        (SLOPE, {}, 25 * 25 / 2 * 2),
        # Drawn short of both walls: the ends run on along the line.
        ([line("e1", (10, 25), (20, 15))], {}, 625.0),
        # The toe on the very edge of the base.
        ([line("e1", (5, 40), (40, 5))], {}, 35 * 35.0),
        (SLOPE, {"side": "one_side"}, 625.0),
        (SLOPE, {"side": "other_side", "thickness_mm": 3.0}, 937.5),
        # A chain: a flat step, then the slope.
        (
            [line("e1", (5, 30), (15, 30)), line("e2", (15, 30), (30, 5))],
            {},
            2 * (10 * 25 + 15 * 25 / 2),
        ),
        # A concave quarter circle, tangent to both walls.
        ([arc("e1", (30, 30), (5, 30), (30, 5))], {}, 2 * 625 * (1 - math.pi / 4)),
        # A 3 mm deep strut: the strip between the slope and its copy 3 mm in.
        (
            SLOPE,
            {"extent": "distance", "distance_mm": 3.0},
            625.0 - (25 - 3 * math.sqrt(2)) ** 2,
        ),
        # Deeper than the corner: the same rib as To Next.
        (SLOPE, {"extent": "distance", "distance_mm": 50.0}, 625.0),
    ],
)
def test_a_rib_in_a_bracket(
    entities: list[Any], params: dict[str, Any], expected: float
) -> None:
    assert _volume(_bracket(entities, **params)) == pytest.approx(
        BRACKET + expected, abs=TOL
    )


def test_one_side_is_the_sketch_normals_side() -> None:
    """XZ's normal is -y, so the whole 2 mm lies at y -2..0."""
    evaluation = _evaluate(_bracket(SLOPE, side="one_side"))
    assert evaluation.body is not None
    assert evaluation.body.volume * evaluation.body.center().Y == pytest.approx(
        -625.0, abs=1e-6
    )


# --- Web ----------------------------------------------------------------------------

ACROSS = line("e1", (30, 10), (30, 50))
ALONG = line("e2", (10, 30), (80, 30))


@pytest.mark.parametrize(
    ("entities", "z", "params", "area"),
    [
        ([ACROSS], 20.0, {}, 56 * 2.0),
        # Flush with the rim.
        ([ACROSS], 30.0, {}, 56 * 2.0),
        ([ACROSS, ALONG], 20.0, {}, 56 * 2 + 96 * 2 - 4.0),
        # A line that stops short of another ties into it, not past it.
        ([ACROSS, line("e2", (35, 30), (80, 30))], 20.0, {}, 56 * 2 + 67 * 2.0),
        # A tee drawn end-on-line does not cross it either.
        ([ACROSS, line("e2", (30, 30), (80, 30))], 20.0, {}, 56 * 2 + 67 * 2.0),
        # A corner is mitred: x 29..31 to y 31, y 29..31 from x 31.
        (
            [line("e1", (30, 10), (30, 30)), line("e2", (30, 30), (80, 30))],
            20.0,
            {},
            2 * 29 + 2 * 67.0,
        ),
        # One side is the +y side of a line taken left to right.
        (
            [line("e1", (30, 10), (30, 30)), line("e2", (30, 30), (80, 30))],
            20.0,
            {"side": "one_side"},
            2 * 30 + 2 * 68.0,
        ),
        (
            [line("e1", (30, 10), (30, 30)), line("e2", (30, 30), (80, 30))],
            20.0,
            {"side": "other_side"},
            2 * 26 + 2 * 68.0,
        ),
        # Four arms from one point.
        (
            [
                line("e1", (30, 30), (30, 50)),
                line("e2", (30, 30), (30, 10)),
                line("e3", (30, 30), (20, 30)),
                line("e4", (30, 30), (80, 30)),
            ],
            20.0,
            {},
            56 * 2 + 96 * 2 - 4.0,
        ),
    ],
)
def test_a_web_in_a_tray(
    entities: list[Any], z: float, params: dict[str, Any], area: float
) -> None:
    assert _volume(_web(entities, z, **params)) == pytest.approx(
        TRAY + area * (z - 2), abs=TOL
    )


def test_a_fixed_depth_web_hangs_between_the_walls() -> None:
    features = _web([ACROSS, ALONG], extent="distance", distance_mm=5.0)
    assert _volume(features) == pytest.approx(TRAY + 5 * 300, abs=TOL)


def test_a_flipped_web_grows_along_the_normal_to_a_roof() -> None:
    """Sketched on the floor of an upside-down tray: the same web."""
    features = [
        pb.sketch(1, _rect("o", 0, 0, 100, 60)),
        _extrude(2, 1, 30.0),
        pb.sketch(4, _rect("i", 2, 2, 98, 58)),
        _extrude(5, 4, 28.0, operation="cut"),
        *_web_features([ACROSS], 10.0, flip=True),
    ]
    assert _volume(features) == pytest.approx(TRAY + 56 * 2 * 18, abs=TOL)


def test_an_arc_web_keeps_its_thickness() -> None:
    """A half ring of radius 20, 2 thick, on two 8 mm legs to the wall."""
    ring = arc("e1", (50, 10), (70, 10), (30, 10))
    area = math.pi / 2 * (21**2 - 19**2) + 2 * 2 * 8
    assert _volume(_web([ring])) == pytest.approx(TRAY + area * 18, abs=1e-6)


def test_a_web_stops_at_a_boss_taller_than_it() -> None:
    boss = [
        _sketch_on(
            6,
            3,
            [{"id": "c", "kind": "circle", "center": {"x": 50, "y": 30}, "radius": 4}],
        ),
        _extrude(7, 6, 26.0),
    ]
    web = _web_features([line("e1", (20, 30), (30, 30))])
    # From x = 2 to the boss: 48 mm less the circle's bulge over y -1..1.
    bulge = math.sqrt(15) + 16 * math.asin(0.25)
    expected = TRAY + math.pi * 16 * 26 + 18 * (2 * 48 - bulge)
    assert _volume(_tray(None, *boss, *web)) == pytest.approx(expected, abs=1e-6)


def _cavity(w: float, d: float, h: float, deg: float, r: float) -> Solid:
    """A pocket opening *deg* all round, its corners and foot rounded."""
    k = h * math.tan(math.radians(deg))
    low, high = (
        Plane.XY * Rectangle(w, d),
        Plane((0, 0, h)) * Rectangle(w + 2 * k, d + 2 * k),
    )
    made = Solid.make_loft([low.wires()[0], high.wires()[0]], ruled=True)
    made = made.fillet(6, [e for e in made.edges() if abs(e.tangent_at(0.5).Z) > 0.5])
    foot = [e for e in made.edges() if max((e @ 0).Z, (e @ 1).Z) < 1e-6]
    return made.fillet(r, foot).solids()[0]


@pytest.mark.parametrize("angle", [0.0, 23.0, 90.0, 137.0])
@pytest.mark.parametrize("direction", ["parallel", "normal"])
def test_skew_ribs_in_a_drafted_round_pocket(angle: float, direction: Any) -> None:
    """To Next equals the pocket cut down to an endless strip: a solid that
    never asks where a wall, a round or the floor is."""
    pocket = _cavity(100, 60, 30, 1.5, 4)
    block = Solid.make_box(120, 80, 33, Plane((-60, -40, -3)))
    body = (block - pocket).solids()[0]
    turn = math.radians(angle)
    along = Vector(math.cos(turn), math.sin(turn), 0)
    at = Vector(7, -5, 0)
    if direction == "normal":
        plane = Plane((0, 0, 18.5))
        a, b = at - along * 6, at + along * 9
        ends = ((a.X, a.Y), (b.X, b.Y))
    else:
        plane = Plane(at, x_dir=along, z_dir=along.cross(Vector(0, 0, 1)))
        ends = ((-6.0, 18.5), (9.0, 18.5))
    drawn = SketchLine(
        id="e1",
        kind="line",
        start=Point2D(x=ends[0][0], y=ends[0][1]),
        end=Point2D(x=ends[1][0], y=ends[1][1]),
    )
    spec = RibSpec(direction, 1.2, "symmetric", None, False)
    tool = build_rib(plane, [drawn], spec, body)
    across = along.cross(Vector(0, 0, 1)) * 0.6
    strip = Solid.extrude(
        Face(
            Wire.make_polygon(
                [
                    at + along * (sx * 200) + across * sy + Vector(0, 0, -1)
                    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
                ]
            )
        ),
        Vector(0, 0, 19.5),
    )
    common = pocket & strip
    assert common is not None
    expected = measure_shape(common.solids()[0]).volume
    added = sum(measure_shape(s).volume for s in tool.solids)
    assert added == pytest.approx(expected, rel=1e-8)
    joined = measure_shape(join_rib(body, tool.solids, body.volume).shape).volume
    assert joined == pytest.approx(measure_shape(body).volume + expected, rel=1e-8)


# --- drawn direction ----------------------------------------------------------------


def _reversed(entity: dict[str, Any]) -> dict[str, Any]:
    return {**entity, "start": entity["end"], "end": entity["start"]}


@pytest.mark.parametrize(
    "features",
    [
        _bracket(SLOPE, side="one_side"),
        _web([ACROSS, ALONG], side="one_side"),
    ],
)
def test_the_way_a_line_is_drawn_changes_nothing(features: list[Any]) -> None:
    turned = copy.deepcopy(features)
    params = turned[-2]["feature"]["params"]
    params["entities"] = [_reversed(e) for e in params["entities"]]
    one, other = _evaluate(features).body, _evaluate(turned).body
    assert one is not None and other is not None
    a, b = measure_shape(one), measure_shape(other)
    assert a.topology == b.topology
    assert a.volume == pytest.approx(b.volume, rel=1e-12)
    for axis in ("x", "y", "z"):
        assert getattr(a.centroid, axis) == pytest.approx(
            getattr(b.centroid, axis), abs=1e-9
        )


# --- refusals -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("features", "code"),
    [
        (_web(_rect("e", 20, 20, 40, 40)), "rib_line_closed"),
        (_web([line("e1", (30, 10), (30, 70))]), "rib_ends_open"),
        # Above the rim: the ends pass over the walls.
        (_web([ACROSS], 35.0), "rib_ends_open"),
        (_web([ACROSS], 1.0), "rib_no_room"),
        (_web([line("e1", (120, 10), (120, 50))]), "rib_misses_body"),
        (_bracket([line("e1", (10, 25), (20, 25))]), "rib_ends_open"),
        (_bracket(SLOPE, flip=True), "rib_ends_open"),
        # It doubles back under itself.
        (
            _bracket(
                [
                    line("e1", (5, 30), (20, 30)),
                    line("e2", (20, 30), (20, 10)),
                    line("e3", (20, 10), (8, 10)),
                ]
            ),
            "rib_line_unsupported",
        ),
        # Three lines at one point do not bound one rib in their own plane.
        (
            _bracket(
                [*SLOPE, line("e2", (30, 5), (35, 20)), line("e3", (30, 5), (38, 9))]
            ),
            "rib_line_unsupported",
        ),
        (
            _web(
                [
                    line("e1", (30, 30), (30, 50)),
                    line("e2", (30, 30), (20, 10)),
                    line("e3", (30, 30), (40, 10)),
                ],
                side="one_side",
            ),
            "rib_line_unsupported",
        ),
        (
            _web(
                [
                    {
                        "id": "e1",
                        "kind": "spline",
                        "points": [
                            {"x": 20, "y": 20},
                            {"x": 30, "y": 25},
                            {"x": 40, "y": 20},
                        ],
                    }
                ]
            ),
            "rib_line_unsupported",
        ),
    ],
)
def test_a_rib_that_cannot_close_is_refused(features: list[Any], code: str) -> None:
    assert _error(features) == code


def test_a_rib_with_no_body_says_so() -> None:
    evaluation = _evaluate([pb.sketch(1, [ACROSS]), _rib(2, 1)])
    error = evaluation.result.features[-1].error
    assert error is not None and error.code == "no_prior_body"


def test_a_rib_does_not_leave_through_a_window() -> None:
    """A slot in both end walls at the web's line: refused, not poured out."""
    window = _rect("w", 25, 5, 35, 15)
    web = _web_features([line("e2", (20, 30), (60, 30))])
    assert _error(_tray(window, *web)) == "rib_opening"


@pytest.mark.parametrize("end", [40.0, 60.0])
def test_a_rib_does_not_pass_a_window_into_the_next_compartment(end: float) -> None:
    """A divider at x 60..62 with a slot in it: the web must not reappear
    beyond it, where nobody drew a line."""
    divider = [_sketch_on(6, 3, _rect("d", 60, 1, 62, 59)), _extrude(7, 6, 28.0)]
    slot = [
        _plane(8, "YZ", 55.0),
        _sketch_on(9, 8, _rect("s", 25, 5, 35, 15)),
        _extrude(10, 9, 20.0, operation="cut"),
    ]
    web = _web_features([line("e2", (20, 30), (end, 30))])
    assert _error(_tray(None, *divider, *slot, *web)) == "rib_opening"


# --- the features around it -----------------------------------------------------------


def _scope(*features: int) -> dict[str, Any]:
    return {"kind": "features", "features": [_ref(n) for n in features]}


def test_a_pattern_repeats_the_rib() -> None:
    pattern = {
        "pattern": {
            "kind": "linear",
            "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
            "spacing_mm": 15.0,
            "count": 4,
        },
        "scope": _scope(22),
    }
    features = [
        *_web([ACROSS]),
        pb.feature(23, {"type": "pattern", "version": 1, "params": pattern}),
    ]
    assert _volume(features) == pytest.approx(TRAY + 4 * 56 * 2 * 18, abs=TOL)


def test_a_mirror_repeats_the_rib() -> None:
    mirror = {"plane": _ref(23), "scope": _scope(22)}
    features = [
        *_web([ACROSS]),
        _plane(23, "YZ", 50.0),
        pb.feature(24, {"type": "mirror", "version": 1, "params": mirror}),
    ]
    assert _volume(features) == pytest.approx(TRAY + 2 * 56 * 2 * 18, abs=TOL)


def _rule_fillet(n: int, a: int, b: int, radius: float) -> Any:
    edges = {
        "kind": "between",
        "a": {"features": [_ref(a)]},
        "b": {"features": [_ref(b)]},
        "convexity": "concave",
    }
    params = {"radius_mm": radius, "edges": edges}
    return pb.feature(n, {"type": "fillet", "version": 1, "params": params})


def test_a_rule_fillet_rounds_the_ribs_feet() -> None:
    """Rib x base: the two 25 mm feet of a bracket rib on a second extrude."""
    features = [
        pb.sketch(1, _rect("b", 0, 0, 40, 20)),
        _extrude(2, 1, 5.0),
        _plane(3, "XY", 5.0),
        _sketch_on(4, 3, _rect("w", 0, 0, 5, 20)),
        _extrude(5, 4, 35.0),
        _plane(6, "XZ", -10.0),
        _sketch_on(7, 6, SLOPE),
        _rib(8, 7),
    ]
    bare = _volume(features)
    assert bare == pytest.approx(BRACKET + 625.0, abs=TOL)
    evaluation = _evaluate([*features, _rule_fillet(9, 8, 2, 0.5)])
    last = evaluation.result.features[-1]
    assert last.status == "ok" and last.warning is None
    assert evaluation.body is not None
    # Two roots of about 25 mm: within the ends' run-out of two plain prisms.
    added = evaluation.body.volume - bare
    assert added == pytest.approx(50 * 0.25 * (1 - math.pi / 4), rel=0.05)


def test_suppressing_the_rib_gives_the_body_back() -> None:
    features = _web([ACROSS])
    features[-1]["feature"]["suppressed"] = True
    evaluation = _evaluate(features)
    assert evaluation.result.features[-1].status == "suppressed"
    assert evaluation.body is not None
    assert evaluation.body.volume == pytest.approx(TRAY, abs=TOL)


def test_a_rib_follows_the_wall_it_was_grown_to() -> None:
    """Depth 60 -> 70: the web's far end moves with the wall and every face
    keeps its name."""
    before = _web([ACROSS])
    after = copy.deepcopy(before)
    after[0]["feature"]["params"]["entities"] = _rect("o", 0, 0, 100, 70)
    after[3]["feature"]["params"]["entities"] = _rect("i", 2, 2, 98, 68)
    assert _volume(after) == pytest.approx(
        100 * 70 * 30 - 96 * 66 * 28 + 66 * 2 * 18, abs=TOL
    )
    names = [sorted(map(str, _evaluate(f).face_names())) for f in (before, after)]
    assert names[0] == names[1]
    ours = {n for n in names[0] if n.startswith(fid(22))}
    assert ours == {f"{fid(22)}:{role}" for role in ("top", "left:e1", "right:e1")}


def test_a_fillet_and_a_sketch_on_the_rib_survive_an_edit() -> None:
    """A round on the web's feet and a boss sketched on the web's top face, on a
    tray that then grows from 60 to 70 deep, the web with it."""

    def tree(depth: float) -> list[Any]:
        features = _web([ACROSS])
        features[0]["feature"]["params"]["entities"] = _rect("o", 0, 0, 100, depth)
        features[3]["feature"]["params"]["entities"] = _rect("i", 2, 2, 98, depth - 2)
        return features

    # What a click on the web's top sends, at depth 60: 2 x 56 at z = 20.
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": 30.0, "y": 30.0, "z": 20.0},
        "area_mm2": 112.0,
    }
    face = {
        "kind": "subshape",
        "feature_id": fid(22),
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }
    datum = {"kind": "on_face", "face": face}
    after = [
        _rule_fillet(23, 22, 5, 1.0),
        pb.feature(24, {"type": "datum", "version": 1, "params": datum}),
        # 1 x 1 about the face's own origin, its middle.
        _sketch_on(25, 24, _rect("b", -0.5, -0.5, 0.5, 0.5)),
        _extrude(26, 25, 3.0),
    ]
    for depth in (60.0, 70.0):
        bare = _volume(tree(depth))
        filleted = _volume([*tree(depth), after[0]])
        # Two feet along the floor and four up the walls, of 1 mm radius. They
        # meet in four corners, each within a 1 mm cube.
        roots = (2 * (depth - 6) + 4 * 17) * (1 - math.pi / 4)
        assert roots < filleted - bare < roots + 4
        assert _volume([*tree(depth), *after]) == pytest.approx(filleted + 3, abs=1e-6)


def test_a_resumed_rebuild_is_the_cold_one() -> None:
    features = _web([ACROSS, ALONG])
    reset_rebuild_cache()
    _evaluate(features[:-1])
    warm = _evaluate(features)
    seen = (measure_shape(warm.body), warm.face_names()) if warm.body else None
    reset_rebuild_cache()
    cold = _evaluate(features)
    assert cold.body is not None
    assert seen == (measure_shape(cold.body), cold.face_names())
