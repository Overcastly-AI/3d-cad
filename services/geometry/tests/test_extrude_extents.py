# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportMissingTypeStubs=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportOptionalMemberAccess=false
"""EXTRUDE-EXTENTS: Through All, Through All - Both, To Next and To Face.

Three goldens run the parametrized gates (mass properties, topology,
determinism, STEP round trip):
``extrude-cut-through-all-both-cross-hole-r3-40x25x10``,
``extrude-cut-to-next-near-wall-square-tube-20x20-t4-l60`` and
``extrude-to-face-datum-angle-30deg-post-r5``. This file adds what a golden
cannot say, each against a number derived outside the code under test: the
goldens against independent build123d builds, a Through All cut that stays
through when the part grows, To Face on a picked face and an origin plane in
either direction, To Next on an add, the two new refusals, and the wire rules
(cut-only extents, the to_face pairing, and stored rows dumping unchanged).
"""

import copy
import json
import math
import uuid
from pathlib import Path
from typing import Any

import pytest
from build123d import (
    Box,
    Cylinder,
    Keep,
    Location,
    Plane,
    Rectangle,
    Solid,
    Sphere,
    Vector,
)
from geometry.features import evaluate_tree
from geometry.harness import load_model_request
from geometry.kernel import measure_shape
from geometry.kernel.extrude_until import UntilSolid, to_next, to_plane
from loft_wire.features import EvaluateTreeRequest, ExtrudeParamsV1
from pydantic import ValidationError

GOLDENS = Path(__file__).resolve().parent.parent / "goldens"
CROSS = GOLDENS / "extrude-cut-through-all-both-cross-hole-r3-40x25x10"
TUBE = GOLDENS / "extrude-cut-to-next-near-wall-square-tube-20x20-t4-l60"
TILTED = GOLDENS / "extrude-to-face-datum-angle-30deg-post-r5"
TOL = 1e-9

PART = "00000000-0000-0000-0000-00000000e000"
BLOCK_SKETCH = "00000000-0000-0000-0000-00000000e001"
BLOCK = "00000000-0000-0000-0000-00000000e002"
DATUM = "00000000-0000-0000-0000-00000000e003"
SKETCH = "00000000-0000-0000-0000-00000000e004"
EXTRUDE = "00000000-0000-0000-0000-00000000e005"


def _golden(path: Path) -> tuple[EvaluateTreeRequest, dict[str, Any]]:
    request = load_model_request((path / "model.json").read_text(encoding="utf-8"))
    assert isinstance(request, EvaluateTreeRequest)
    expected = json.loads((path / "expected.json").read_text(encoding="utf-8"))
    return request, expected


def _check_twin(path: Path, twin: Solid, tolerance: float) -> None:
    request, expected = _golden(path)
    evaluation = evaluate_tree(request)
    assert all(r.status == "ok" for r in evaluation.result.features)
    assert evaluation.body is not None
    mine, theirs = measure_shape(evaluation.body), measure_shape(twin)
    hand = expected["properties"]
    assert theirs.volume == pytest.approx(hand["volume"], abs=tolerance)
    assert theirs.surface_area == pytest.approx(hand["surface_area"], abs=tolerance)
    for axis in ("x", "y", "z"):
        assert getattr(theirs.centroid, axis) == pytest.approx(
            hand["centroid"][axis], abs=tolerance
        )
    assert mine.volume == pytest.approx(theirs.volume, abs=tolerance)
    assert float(evaluation.body.cut(twin).volume) <= tolerance
    assert float(twin.cut(evaluation.body).volume) <= tolerance


def test_cross_hole_golden_matches_an_independent_build() -> None:
    block = Box(40, 25, 10).moved(Location((20, 12.5, 5)))
    bore = Cylinder(3, 25).moved(Location((20, 12.5, 5), (90, 0, 0)))
    _check_twin(CROSS, block.cut(bore).solids()[0], TOL)


def test_tube_golden_matches_an_independent_build() -> None:
    tube = (
        Box(20, 20, 60)
        .moved(Location((0, 0, 30)))
        .cut(Box(12, 12, 60).moved(Location((0, 0, 30))))
    )
    bore = Cylinder(3, 4).moved(Location((8, 0, 30), (0, 90, 0)))
    _check_twin(TUBE, tube.cut(bore).solids()[0], TOL)


def test_to_face_golden_matches_an_independent_build() -> None:
    normal = Vector(0, -math.sin(math.radians(30)), math.cos(math.radians(30)))
    cutter = Plane(origin=(0, 0, 20), x_dir=(1, 0, 0), z_dir=normal)
    post = Cylinder(5, 40).moved(Location((0, 0, 20)))
    twin = post.split(cutter, keep=Keep.BOTTOM).solids()[0]
    # The twin is a Cylinder primitive: GProp is off by -2.8e-7 mm^3 on it
    # (expected.json), inside the golden's 1e-6.
    _check_twin(TILTED, twin, 1e-6)


# --- Trees for the behaviour tests ---------------------------------------------------


def _line(eid: str, a: tuple[float, float], b: tuple[float, float]) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "line",
        "start": {"x": a[0], "y": a[1]},
        "end": {"x": b[0], "y": b[1]},
    }


def _rect(
    prefix: str, x0: float, y0: float, x1: float, y1: float
) -> list[dict[str, Any]]:
    c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [_line(f"{prefix}{i + 1}", c[i], c[(i + 1) % 4]) for i in range(4)]


def _circle(eid: str, x: float, y: float, r: float) -> dict[str, Any]:
    return {"id": eid, "kind": "circle", "center": {"x": x, "y": y}, "radius": r}


def _sketch(id_: str, plane: dict[str, Any], entities: list[Any]) -> dict[str, Any]:
    return {
        "id": id_,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {"plane": plane, "entities": entities, "constraints": []},
        },
    }


def _origin(name: str) -> dict[str, Any]:
    return {"kind": "datum_plane", "plane": name}


def _ref(id_: str) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": id_}


def _extrude(
    id_: str, profile: str, distance: float, op: str = "add", **extra: Any
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "profile": _ref(profile),
        "distance_mm": distance,
        "operation": op,
    }
    params.update(extra)
    return {"id": id_, "feature": {"type": "extrude", "version": 1, "params": params}}


def _datum(id_: str, base: str, offset: float) -> dict[str, Any]:
    return {
        "id": id_,
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"base": base, "offset_mm": offset, "flip": False},
        },
    }


def _block(height: float = 10.0) -> list[dict[str, Any]]:
    """A 40 x 25 block, x in [0, 40], y in [0, 25], z in [0, height]."""
    return [
        _sketch(BLOCK_SKETCH, _origin("XY"), _rect("b", 0, 0, 40, 25)),
        _extrude(BLOCK, BLOCK_SKETCH, height),
    ]


def _evaluate(features: list[dict[str, Any]]):
    request = EvaluateTreeRequest.model_validate(
        {"part_id": PART, "tree_version": 1, "features": features}
    )
    return evaluate_tree(request)


def _volume(features: list[dict[str, Any]]) -> float:
    evaluation = _evaluate(features)
    statuses = [(r.status, r.error) for r in evaluation.result.features]
    assert all(r.status == "ok" for r in evaluation.result.features), statuses
    assert evaluation.result.properties is not None
    return evaluation.result.properties.volume


def _error(features: list[dict[str, Any]]) -> str:
    evaluation = _evaluate(features)
    error = evaluation.result.features[-1].error
    assert error is not None, "the last feature should fail"
    return error.code


# --- Through All ---------------------------------------------------------------------


def _top_cut(extent: str, height: float = 10.0) -> list[dict[str, Any]]:
    """A circle r4 at (20, 12.5) on a datum at z = 5, cut downward."""
    return [
        *_block(height),
        _datum(DATUM, "XY", 5.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, "cut", extent=extent, direction="reverse"),
    ]


def test_through_all_runs_from_the_sketch_plane_one_way() -> None:
    # Down from z = 5: removes z in [0, 5] only.
    assert _volume(_top_cut("through_all")) == pytest.approx(
        10000 - math.pi * 16 * 5, abs=TOL
    )
    # Both ways: the whole height.
    assert _volume(_top_cut("through_all_both")) == pytest.approx(
        10000 - math.pi * 16 * 10, abs=TOL
    )


def test_through_all_stays_through_when_the_part_grows() -> None:
    """The depth is measured from the bodies at every rebuild: a block 10x
    taller is still cut right through, with the row unchanged."""
    assert _volume(_top_cut("through_all_both", height=100.0)) == pytest.approx(
        100000 - math.pi * 16 * 100, abs=1e-8
    )


def test_through_all_away_from_the_material_removes_nothing() -> None:
    features = [
        *_block(),
        _datum(DATUM, "XY", 10.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, "cut", extent="through_all"),
    ]
    assert _error(features) == "cut_removed_nothing"


def test_through_all_cuts_every_region() -> None:
    entities = [_circle("a", 10, 12.5, 3), _circle("b", 30, 12.5, 3)]
    features = [
        *_block(),
        _sketch(SKETCH, _origin("XY"), entities),
        _extrude(EXTRUDE, SKETCH, 1.0, "cut", extent="through_all"),
    ]
    assert _volume(features) == pytest.approx(10000 - 2 * math.pi * 9 * 10, abs=TOL)


def test_through_all_on_the_tube_cuts_both_walls_where_to_next_cuts_one() -> None:
    request, _ = _golden(TUBE)
    data = request.model_dump(mode="json")
    data["features"][-1]["feature"]["params"]["extent"] = "through_all"
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(data))
    assert evaluation.result.properties is not None
    assert evaluation.result.properties.volume == pytest.approx(
        15360 - 72 * math.pi, abs=TOL
    )


# --- To Face -------------------------------------------------------------------------


def _top_face() -> dict[str, Any]:
    """The block's top face, by its stable-reference signature."""
    return {
        "kind": "subshape",
        "feature_id": BLOCK,
        "subshape_type": "face",
        "selector": {
            "selector_version": 1,
            "signature": {
                "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
                "centroid": {"x": 20.0, "y": 12.5, "z": 10.0},
                "area_mm2": 1000.0,
            },
        },
    }


def _post_to(target: dict[str, Any], direction: str = "normal") -> list[dict[str, Any]]:
    """A post r4 sketched at z = 30 and extruded To Face."""
    return [
        *_block(),
        _datum(DATUM, "XY", 30.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(
            EXTRUDE, SKETCH, 1.0, extent="to_face", to_face=target, direction=direction
        ),
    ]


@pytest.mark.parametrize("direction", ["normal", "reverse"])
def test_to_face_on_a_picked_face_goes_toward_it_whichever_direction(
    direction: str,
) -> None:
    """The face lies below the sketch: the post runs down to it (Fusion's To
    Object), so `direction` changes nothing, and Join fuses it to the block."""
    evaluation = _evaluate(_post_to(_top_face(), direction))
    assert [r.status for r in evaluation.result.features] == ["ok"] * 5
    assert evaluation.result.properties is not None
    assert evaluation.result.properties.volume == pytest.approx(
        10000 + math.pi * 16 * 20, abs=TOL
    )
    assert len(evaluation.result.bodies) == 1


def test_to_face_square_to_the_extrusion_is_a_plain_prism() -> None:
    """To an origin plane (XY, z = 0): the same solid as a blind 30, with the
    blind extrude's faces."""
    to_face = _evaluate(_post_to(_origin("XY")))
    blind = _evaluate(
        [
            *_block(),
            _datum(DATUM, "XY", 30.0),
            _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
            _extrude(EXTRUDE, SKETCH, 30.0, direction="reverse"),
        ]
    )
    assert to_face.result.properties == blind.result.properties


def test_to_face_follows_its_datum() -> None:
    """Moving the target datum moves the end: the post, a New Body above the
    block, runs up from z = 30 to the datum at z = 50, then at z = 40."""
    features = _post_to(_ref("00000000-0000-0000-0000-00000000e009"))
    features[-1]["feature"]["params"]["merge"] = False
    features.insert(2, _datum("00000000-0000-0000-0000-00000000e009", "XY", 50.0))
    assert _volume(features) == pytest.approx(10000 + math.pi * 16 * 20, abs=TOL)
    moved = copy.deepcopy(features)
    moved[2]["feature"]["params"]["offset_mm"] = 40.0
    assert _volume(moved) == pytest.approx(10000 + math.pi * 16 * 10, abs=TOL)


def test_to_face_crossing_the_profile_is_unreachable() -> None:
    # XZ (y = 0) is parallel to the extrusion along Z.
    assert _error(_post_to(_origin("XZ"))) == "extent_face_unreachable"
    # A tilted plane through the profile: the YZ plane turned, through x = 20.
    features = _post_to(_origin("YZ"))
    features[-2]["feature"]["params"]["entities"] = [_circle("c", 0, 12.5, 4)]
    assert _error(features) == "extent_face_unreachable"


def test_to_face_unresolved_face_is_subshape_unresolved() -> None:
    face = _top_face()
    face["selector"]["signature"]["area_mm2"] = 999.0
    face["selector"]["signature"]["centroid"]["z"] = 77.0
    assert _error(_post_to(face)) == "subshape_unresolved"


# --- To Next -------------------------------------------------------------------------


def test_to_next_add_stops_at_the_first_body_it_reaches() -> None:
    """A second block above the first, z in [40, 50]; a post from the first
    block's top (z = 10) To Next stops on the upper block's underside."""
    upper = "00000000-0000-0000-0000-00000000e00a"
    upper_sketch = "00000000-0000-0000-0000-00000000e00b"
    upper_datum = "00000000-0000-0000-0000-00000000e00c"
    features = [
        *_block(),
        _datum(upper_datum, "XY", 40.0),
        _sketch(upper_sketch, _ref(upper_datum), _rect("u", 0, 0, 40, 25)),
        _extrude(upper, upper_sketch, 10.0, merge=False),
        _datum(DATUM, "XY", 10.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, extent="to_next", merge=False),
    ]
    assert _volume(features) == pytest.approx(20000 + math.pi * 16 * 30, abs=TOL)


def test_to_next_with_nothing_ahead_is_extent_no_next() -> None:
    features = [
        *_block(),
        _datum(DATUM, "XY", 10.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, extent="to_next"),
    ]
    assert _error(features) == "extent_no_next"
    # No body at all.
    alone = [
        _sketch(SKETCH, _origin("XY"), [_circle("c", 0, 0, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, extent="to_next"),
    ]
    assert _error(alone) == "extent_no_next"


def test_to_next_with_part_of_the_profile_off_the_body_is_extent_no_next() -> None:
    features = [
        *_block(),
        _datum(DATUM, "XY", 20.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 40, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, extent="to_next", direction="reverse"),
    ]
    assert _error(features) == "extent_no_next"


def test_extents_rebuild_deterministically() -> None:
    for path in (CROSS, TUBE, TILTED):
        request, _ = _golden(path)
        first = evaluate_tree(request)
        second = evaluate_tree(EvaluateTreeRequest.model_validate(request.model_dump()))
        assert first.result.properties == second.result.properties


# --- The wire ------------------------------------------------------------------------


def _params(**extra: Any) -> dict[str, Any]:
    params: dict[str, Any] = {
        "profile": _ref(SKETCH),
        "distance_mm": 5.0,
        "operation": "cut",
    }
    params.update(extra)
    return params


def test_a_stored_row_dumps_unchanged() -> None:
    stored = _params()
    assert ExtrudeParamsV1.model_validate(stored).model_dump(mode="json") == {
        **stored,
        "direction": "normal",
        "merge": True,
    }
    dumped = ExtrudeParamsV1.model_validate(_params()).model_dump(mode="json")
    assert "extent" not in dumped
    assert "to_face" not in dumped


@pytest.mark.parametrize("extent", ["through_all", "through_all_both"])
def test_through_all_is_cut_only(extent: str) -> None:
    ExtrudeParamsV1.model_validate(_params(extent=extent))
    with pytest.raises(ValidationError, match="cut only"):
        ExtrudeParamsV1.model_validate(_params(extent=extent, operation="add"))


def test_to_face_and_its_target_come_together() -> None:
    with pytest.raises(ValidationError, match="to_face is required"):
        ExtrudeParamsV1.model_validate(_params(extent="to_face"))
    with pytest.raises(ValidationError, match="to_face is required"):
        ExtrudeParamsV1.model_validate(_params(to_face=_origin("XY")))
    params = ExtrudeParamsV1.model_validate(
        _params(extent="to_face", to_face=_origin("XY"))
    )
    assert params.model_dump(mode="json")["to_face"] == _origin("XY")


def test_the_legacy_twist_takes_one_side_only() -> None:
    with pytest.raises(ValidationError, match="legacy twist"):
        ExtrudeParamsV1.model_validate(_params(extent="to_next", twist_angle_deg=30.0))


def test_a_to_face_datum_is_a_feature_dependency() -> None:
    from loft_wire.features import ExtrudeFeature, feature_references

    feature = ExtrudeFeature.model_validate(
        {
            "type": "extrude",
            "version": 1,
            "params": _params(extent="to_face", to_face=_ref(DATUM)),
        }
    )
    slots = {(r.slot, r.ref.feature_id) for r in feature_references(feature)}
    assert ("to_face", uuid.UUID(DATUM)) in slots


def test_to_next_add_ends_on_a_curved_face() -> None:
    """A post up To Next under a horizontal bar r15 (axis y = 12.5, z = 40,
    along X) ends on the bar's round underside: the same solid as a plain
    build123d post with the bar cut away below it."""
    bar = "00000000-0000-0000-0000-00000000e00a"
    bar_sketch = "00000000-0000-0000-0000-00000000e00b"
    features = [
        *_block(),
        _sketch(bar_sketch, _origin("YZ"), [_circle("bar", 12.5, 40, 15)]),
        _extrude(bar, bar_sketch, 40.0, merge=False),
        _datum(DATUM, "XY", 10.0),
        _sketch(SKETCH, _ref(DATUM), [_circle("c", 20, 12.5, 4)]),
        _extrude(EXTRUDE, SKETCH, 1.0, extent="to_next", merge=False),
    ]
    evaluation = _evaluate(features)
    assert all(r.status == "ok" for r in evaluation.result.features)
    post = evaluation.bodies[uuid.UUID(EXTRUDE)]
    big = Cylinder(15, 40).moved(Location((20, 12.5, 40), (0, 90, 0)))
    long_post = Cylinder(4, 30).moved(Location((20, 12.5, 25)))
    twin = min(long_post.cut(big).solids(), key=lambda s: s.center().Z)
    # V = integral over the r4 disc of (30 - sqrt(15^2 - v^2)), v = y - 12.5,
    # by a 1e5-step midpoint rule in the disc's angle (converged to 1e-12).
    # build123d's default volume rule is off by 5e-3 on these trimmed
    # cylinders, the precise one by 1e-7, hence _precise_volume.
    analytic = 760.7452417509545
    assert _precise_volume(post) == pytest.approx(analytic, abs=1e-6)
    assert _precise_volume(twin) == pytest.approx(analytic, abs=1e-5)
    assert _precise_volume(post.cut(twin)) <= 1e-5
    assert _precise_volume(twin.cut(post)) <= 1e-5


def _precise_volume(shape: Any) -> float:
    """OCCT's volume integral to a 1e-9 relative error (the default rule is
    coarser on faces bounded by intersection curves)."""
    from OCP.BRepGProp import BRepGProp
    from OCP.GProp import GProp_GProps

    props = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape.wrapped, props, 1e-9)
    return float(props.Mass())


@pytest.mark.parametrize("angle_deg", [30.0, 40.0])
def test_to_next_reaches_a_plane_rising_toward_the_profile_corner(
    angle_deg: float,
) -> None:
    """A 100 x 100 profile To Next up to a face tilted about the DIAGONAL: the
    face is highest over the corner (50, 50), where no ray sample sits. The
    prism must reach it there too: one tilted top, z max 100 + 50 sqrt 2 tan a,
    volume 1e6 (linear height over a centred square), exactly as To Face on
    the same plane. Sized from the sampled hits it stopped short (a flat cap
    patch: 7 faces, z max 140.687 at 30 degrees)."""
    t = math.radians(angle_deg)
    rise = Vector(1, 1, 0).normalized()
    down = Vector(-rise.X * math.sin(t), -rise.Y * math.sin(t), -math.cos(t))
    end = Plane(origin=(0, 0, 100), z_dir=down)
    slab = Box(2000, 2000, 2000).moved(Location((0, 0, 1000)))
    slab = slab.split(end, keep=Keep.BOTTOM).solids()[0]
    slab = slab.cut(Box(3000, 3000, 10).moved(Location((0, 0, -4)))).solids()[0]
    face = Rectangle(100, 100).faces()[0]
    expected_top = 100 + 50 * math.sqrt(2) * math.tan(t)
    for result in (
        to_next(face, Plane.XY, False, [slab], leaving=False),
        to_plane(face, Plane.XY, end),
    ):
        assert isinstance(result, UntilSolid)
        solid = result.solid
        assert len(solid.faces()) == 6
        assert pytest.approx(expected_top, abs=1e-6) == solid.bounding_box().max.Z
        assert _precise_volume(solid) == pytest.approx(1e6, abs=1e-3)


def test_to_next_reaches_a_curved_face_rising_toward_the_profile_corner() -> None:
    """A 10 x 10 profile To Next up to the underside of a sphere r7.1 centred
    at z = 20: the underside is highest over the corners (r = 5 sqrt 2), past
    every ray sample by ~1.9 mm, more than the old margin. The result is the
    box z 0..20 with the sphere taken away, which the sphere's equator at z =
    20 (r 7.1 > 7.07) leaves as one solid."""
    sphere = Sphere(7.1).moved(Location((0, 0, 20)))
    face = Rectangle(10, 10).faces()[0]
    result = to_next(face, Plane.XY, False, [sphere], leaving=False)
    assert isinstance(result, UntilSolid)
    twin = Box(10, 10, 20).moved(Location((0, 0, 10))).cut(sphere).solids()
    assert len(twin) == 1
    assert _precise_volume(result.solid) == pytest.approx(
        _precise_volume(twin[0]), abs=1e-6
    )
    assert _precise_volume(result.solid.cut(twin[0])) <= 1e-6
