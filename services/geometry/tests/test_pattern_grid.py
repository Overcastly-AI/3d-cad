"""PATTERN-GRID — two directions, extent, flip, symmetric, skip, picked axes.

docs/RESEARCH.md §30, from the December 2026 benchmark (top-15 item 7 and the
shaft's note 8). Every assertion is on the resulting GEOMETRY (volume and
material probed at instance positions), never on a feature's own status.

Goldens: ``pattern-grid-holes-4x3-skip-2-100x80x10``,
``pattern-grid-bosses-flip-extent-symmetric-100x60x10`` and
``pattern-circular-axis-cylinder-face-270-60x60x10``.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false

import math
import uuid
from typing import Any

import pytest
from build123d import Box, Pos
from geometry.features import evaluate_tree
from geometry.kernel import measure_shape
from loft_wire.features import EvaluateTreeRequest

PLANAR_TOL = 1e-9
CURVED_TOL = 1e-8
PART_ID = uuid.UUID("00000000-0000-0000-0000-00000000c0df")
XY: dict[str, Any] = {"kind": "datum_plane", "plane": "XY"}


def _fid(n: int) -> str:
    return str(uuid.UUID(f"00000000-0000-0000-0000-{n:012d}"))


def rect(
    fid: str, x0: float, y0: float, x1: float, y1: float, plane: Any = None
) -> dict[str, Any]:
    c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    entities = [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "start": {"x": c[i][0], "y": c[i][1]},
            "end": {"x": c[(i + 1) % 4][0], "y": c[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    return _sketch(fid, entities, plane)


def circle(
    fid: str, cx: float, cy: float, r: float, plane: Any = None
) -> dict[str, Any]:
    entity = {"id": "c1", "kind": "circle", "center": {"x": cx, "y": cy}, "radius": r}
    return _sketch(fid, [entity], plane)


def _sketch(fid: str, entities: list[Any], plane: Any) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {"plane": plane or XY, "entities": entities, "constraints": []},
        },
    }


def extrude(fid: str, profile: str, distance: float, op: str = "add") -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": profile},
                "distance_mm": distance,
                "operation": op,
                "direction": "normal",
            },
        },
    }


def datum(fid: str, offset: float) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"base": "XY", "offset_mm": offset, "flip": False},
        },
    }


def on(fid: str) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": fid}


def pattern(fid: str, geometry: dict[str, Any], selection: list[str]) -> dict[str, Any]:
    return {
        "id": fid,
        "feature": {
            "type": "pattern",
            "version": 1,
            "params": {
                "pattern": geometry,
                "scope": {"kind": "features", "features": [on(f) for f in selection]},
            },
        },
    }


def vec(x: float, y: float, z: float) -> dict[str, float]:
    return {"x": x, "y": y, "z": z}


class Built:
    """The body a tree built, probed by geometry only."""

    def __init__(self, features: list[dict[str, Any]]) -> None:
        request = EvaluateTreeRequest.model_validate(
            {"part_id": str(PART_ID), "tree_version": 1, "features": features}
        )
        self.evaluation = evaluate_tree(request)
        self.errors = [
            (str(r.feature_id), r.error.code)
            for r in self.evaluation.result.features
            if r.error is not None
        ]

    @property
    def ok(self) -> "Built":
        assert not self.errors, self.errors
        return self

    @property
    def volume(self) -> float:
        props = self.evaluation.result.properties
        assert props is not None
        return props.volume

    def material_at(self, x: float, y: float, z: float, size: float = 1.0) -> float:
        body = self.evaluation.body
        assert body is not None
        probe = Pos(x, y, z) * Box(size, size, size)
        common: Any = body.intersect(probe)  # None for an empty intersection
        if common is None:
            return 0.0
        return sum(measure_shape(solid).volume for solid in common.solids())


# --- a 100 x 80 x 10 plate and one r4 through hole at (20, 20) --------------------

S_PLATE, F_PLATE, S_HOLE, F_HOLE, F_PAT = (_fid(n) for n in range(1, 6))
PLATE = [rect(S_PLATE, 0, 0, 100, 80), extrude(F_PLATE, S_PLATE, 10.0)]
HOLE = [circle(S_HOLE, 20, 20, 4), extrude(F_HOLE, S_HOLE, 10.0, "cut")]
BORE = math.pi * 16 * 10


def _row(**extra: Any) -> dict[str, Any]:
    return {
        "kind": "linear",
        "direction": vec(1, 0, 0),
        "spacing_mm": 20.0,
        "count": 4,
        **extra,
    }


def _holes_at(built: Built, centres: list[tuple[float, float]]) -> None:
    for x, y in centres:
        assert built.material_at(x, y, 5) == pytest.approx(0, abs=PLANAR_TOL), (x, y)


def _material_at(built: Built, centres: list[tuple[float, float]]) -> None:
    for x, y in centres:
        assert built.material_at(x, y, 5) == pytest.approx(1, abs=PLANAR_TOL), (x, y)


def test_a_second_direction_makes_a_grid() -> None:
    second = {"direction": vec(0, 1, 0), "spacing_mm": 20.0, "count": 3}
    built = Built(
        [*PLATE, *HOLE, pattern(F_PAT, _row(direction_2=second), [F_HOLE])]
    ).ok
    assert built.volume == pytest.approx(80000 - 12 * BORE, abs=CURVED_TOL)
    _holes_at(built, [(x, y) for x in (20, 40, 60, 80) for y in (20, 40, 60)])


def test_extent_spreads_the_count_over_the_distance() -> None:
    built = Built(
        [
            *PLATE,
            *HOLE,
            pattern(F_PAT, _row(distance_type="extent", spacing_mm=60.0), [F_HOLE]),
        ]
    ).ok
    _holes_at(built, [(20, 20), (40, 20), (60, 20), (80, 20)])
    assert built.volume == pytest.approx(80000 - 4 * BORE, abs=CURVED_TOL)


def test_flip_reverses_the_direction() -> None:
    built = Built(
        [
            *PLATE,
            *HOLE,
            pattern(F_PAT, _row(direction=vec(-1, 0, 0), flip=True), [F_HOLE]),
        ]
    ).ok
    _holes_at(built, [(40, 20), (80, 20)])


def test_symmetric_places_count_minus_one_each_side() -> None:
    hole = [circle(S_HOLE, 50, 40, 4), extrude(F_HOLE, S_HOLE, 10.0, "cut")]
    built = Built(
        [*PLATE, *hole, pattern(F_PAT, _row(count=3, symmetric=True), [F_HOLE])]
    ).ok
    assert built.volume == pytest.approx(80000 - 5 * BORE, abs=CURVED_TOL)
    _holes_at(built, [(10, 40), (30, 40), (50, 40), (70, 40), (90, 40)])


def test_skipped_instances_are_left_out() -> None:
    second = {"direction": vec(0, 1, 0), "spacing_mm": 20.0, "count": 3}
    built = Built(
        [
            *PLATE,
            *HOLE,
            pattern(
                F_PAT,
                _row(direction_2=second, skip=[{"i": 1, "j": 1}, {"i": 3, "j": 2}]),
                [F_HOLE],
            ),
        ]
    ).ok
    assert built.volume == pytest.approx(80000 - 10 * BORE, abs=CURVED_TOL)
    _material_at(built, [(40, 40), (80, 60)])
    _holes_at(built, [(60, 40), (20, 60)])


def test_a_skip_past_the_count_is_ignored() -> None:
    built = Built([*PLATE, *HOLE, pattern(F_PAT, _row(skip=[{"i": 9}]), [F_HOLE])]).ok
    assert built.volume == pytest.approx(80000 - 4 * BORE, abs=CURVED_TOL)


def test_parallel_directions_are_refused() -> None:
    second = {"direction": vec(-2, 0, 0), "spacing_mm": 20.0, "count": 2}
    built = Built([*PLATE, *HOLE, pattern(F_PAT, _row(direction_2=second), [F_HOLE])])
    assert built.errors == [(F_PAT, "pattern_bad_direction")]


def test_a_bad_second_spacing_is_pattern_bad_spacing() -> None:
    second = {"direction": vec(0, 1, 0), "spacing_mm": 0.0, "count": 2}
    built = Built([*PLATE, *HOLE, pattern(F_PAT, _row(direction_2=second), [F_HOLE])])
    assert built.errors == [(F_PAT, "pattern_bad_spacing")]


def test_a_body_scope_grid_repeats_the_body() -> None:
    """The legacy ``body`` reading takes the grid too: a 10 mm cube, 2 x 2 at a
    10 mm pitch, fuses into one 20 x 20 x 10 slab."""
    s, f, p = _fid(91), _fid(92), _fid(93)
    second = {"direction": vec(0, 1, 0), "spacing_mm": 10.0, "count": 2}
    tree = [
        rect(s, 0, 0, 10, 10),
        extrude(f, s, 10.0),
        {
            "id": p,
            "feature": {
                "type": "pattern",
                "version": 1,
                "params": {
                    "pattern": {
                        "kind": "linear",
                        "direction": vec(1, 0, 0),
                        "spacing_mm": 10.0,
                        "count": 2,
                        "direction_2": second,
                    },
                    "scope": {"kind": "body"},
                },
            },
        },
    ]
    built = Built(tree).ok
    assert built.volume == pytest.approx(4000, abs=PLANAR_TOL)


def test_a_grid_rebuilds_byte_identically() -> None:
    second = {"direction": vec(0, 1, 0), "spacing_mm": 20.0, "count": 3}
    tree = [
        *PLATE,
        *HOLE,
        pattern(F_PAT, _row(direction_2=second, skip=[{"i": 2, "j": 1}]), [F_HOLE]),
    ]
    first, again = Built(tree).ok, Built(tree).ok
    assert first.evaluation.glb == again.evaluation.glb


# --- circular pattern axes (shaft note 8) -----------------------------------------

S_SQ, F_SQ, D_TOP, S_BOSS, F_BOSS, S_H, F_H, F_RING = (_fid(n) for n in range(11, 19))
#: A 60 x 60 x 10 plate with an r10 x 10 boss on top at (30, 30) and an r3 hole at
#: (30, 48): the axis of interest is the boss's, nowhere near the world origin.
SHAFT_PLATE = [
    rect(S_SQ, 0, 0, 60, 60),
    extrude(F_SQ, S_SQ, 10.0),
    datum(D_TOP, 10.0),
    circle(S_BOSS, 30, 30, 10, on(D_TOP)),
    extrude(F_BOSS, S_BOSS, 10.0),
    circle(S_H, 30, 48, 3),
    extrude(F_H, S_H, 10.0, "cut"),
]
SMALL_BORE = math.pi * 9 * 10
SHAFT_VOLUME = 36000 + math.pi * 100 * 10

#: The seed at (30, 48) turned +90 and +180 degrees about the boss's +Z axis.
CCW = [(30.0, 48.0), (12.0, 30.0), (30.0, 12.0)]


def _ring(
    axis_ref: dict[str, Any] | None, direction: dict[str, float]
) -> dict[str, Any]:
    geometry: dict[str, Any] = {
        "kind": "circular",
        # Deliberately the WORLD origin: a picked axis must replace it.
        "axis_point": vec(0, 0, 0),
        "axis_direction": direction,
        "angle_deg": 270.0,
        "count": 3,
    }
    if axis_ref is not None:
        geometry["axis_ref"] = axis_ref
    return pattern(F_RING, geometry, [F_H])


CYLINDER: dict[str, Any] = {
    "kind": "cylinder_face",
    "anchor": on(F_BOSS),
    "signature": {
        "axis_origin": vec(30, 30, 10),
        "axis_dir": vec(0, 0, 1),
        "radius_mm": 10.0,
        "centroid": vec(30, 30, 15),
    },
}


def _edge(curve: str, a: Any, b: Any, mid: Any, length: float) -> dict[str, Any]:
    return {
        "kind": "subshape",
        "feature_id": F_BOSS,
        "subshape_type": "edge",
        "selector": {
            "selector_version": 1,
            "signature": {
                "curve": curve,
                "end_a": a,
                "end_b": b,
                "midpoint": mid,
                "length_mm": length,
            },
        },
    }


#: The boss's top rim, a full circle (its seam point, and the point opposite).
TOP_RIM = _edge(
    "circle", vec(40, 30, 20), vec(40, 30, 20), vec(20, 30, 20), 20 * math.pi
)


def test_a_cylindrical_face_axis_replaces_the_typed_axis() -> None:
    built = Built([*SHAFT_PLATE, _ring(CYLINDER, vec(0, 0, 1))]).ok
    assert built.volume == pytest.approx(SHAFT_VOLUME - 3 * SMALL_BORE, abs=CURVED_TOL)
    _holes_at(built, CCW)
    _material_at(built, [(48.0, 30.0)])


def test_the_stored_direction_sets_the_sense_of_a_picked_axis() -> None:
    built = Built([*SHAFT_PLATE, _ring(CYLINDER, vec(0, 0, -1))]).ok
    _holes_at(built, [(30.0, 48.0), (48.0, 30.0), (30.0, 12.0)])
    _material_at(built, [(12.0, 30.0)])


def test_flip_reverses_a_picked_axis() -> None:
    ring = _ring(CYLINDER, vec(0, 0, 1))
    ring["feature"]["params"]["pattern"]["flip"] = True
    built = Built([*SHAFT_PLATE, ring]).ok
    _holes_at(built, [(48.0, 30.0)])


def test_a_circular_edge_gives_the_same_axis_as_its_face() -> None:
    face = Built([*SHAFT_PLATE, _ring(CYLINDER, vec(0, 0, 1))]).ok
    rim = Built([*SHAFT_PLATE, _ring(TOP_RIM, vec(0, 0, 1))]).ok
    assert rim.volume == pytest.approx(face.volume, abs=CURVED_TOL)
    _holes_at(rim, CCW)


def test_a_straight_edge_is_its_own_axis() -> None:
    """A vertical plate edge at (60, 60) as the axis: the r3 hole at (30, 48)
    turned +90 degrees about it lands at (72, 30), off the plate, so the cut
    cannot reach the body — an honest refusal, never a silent fallback."""
    edge = _edge("line", vec(60, 60, 0), vec(60, 60, 10), vec(60, 60, 5), 10.0)
    built = Built([*SHAFT_PLATE, _ring(edge, vec(0, 0, 1))])
    assert built.errors == [(F_RING, "pattern_feature_unreachable")]


def test_an_origin_axis_pick_is_the_world_axis() -> None:
    """``origin_axis`` Z through the world origin: the hole turned about it leaves
    the plate, exactly as the typed world axis does."""
    built = Built(
        [*SHAFT_PLATE, _ring({"kind": "origin_axis", "axis": "Z"}, vec(0, 0, 1))]
    )
    assert built.errors == [(F_RING, "pattern_feature_unreachable")]


def test_a_moved_cylinder_is_subshape_unresolved() -> None:
    moved = dict(CYLINDER)
    moved["signature"] = {**CYLINDER["signature"], "axis_origin": vec(31, 30, 10)}
    built = Built([*SHAFT_PLATE, _ring(moved, vec(0, 0, 1))])
    assert built.errors == [(F_RING, "subshape_unresolved")]


def test_a_cylinder_pick_survives_a_radius_edit() -> None:
    """The pick is the axis line: a bigger boss keeps it."""
    tree = [dict(f) for f in SHAFT_PLATE]
    tree[3] = circle(S_BOSS, 30, 30, 12, on(D_TOP))
    built = Built([*tree, _ring(CYLINDER, vec(0, 0, 1))]).ok
    _holes_at(built, CCW)
