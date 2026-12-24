"""ASM-HOLE-PATTERN-SEED: one bolt in every hole, whichever hole was clicked.

The hole a seed fills is read from the solved geometry, so for every seed
position and every clicked hole the bolts must fill exactly the plate's holes.
Seeds in no hole keep their offset, and nothing is ever dropped. Expected
positions come from the plates' own dimensions and a hand-written rotation
matrix, never from the pattern code. Plates are golden parts (a bolt circle, a
mirrored hole, a grid with skips) and fasteners are the shipped library's.
"""
# The OCP wheel ships no type stubs; the directives scope that to this file.
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false

from __future__ import annotations

import copy
import functools
import gzip
import json
import math
import tempfile
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from build123d import Solid, export_step
from geometry.assembly import count_patterns, evaluate_assembly
from geometry.assembly.export import export_assembly
from geometry.assembly.interference import check_interference
from geometry.drawings import evaluate_assembly_drawing_views
from geometry.harness import build_model_solid
from geometry.kernel.edges import enumerate_edges
from geometry.kernel.step_tree import StepTreeNode, read_step_tree
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    ExportAssemblyRequest,
    Placement,
    nested_occurrence_id,
)
from loft_wire.component_patterns import (
    HoleComponentPattern,
    pattern_copy_id,
    with_seed_hole,
)
from loft_wire.drawings import EvaluateAssemblyDrawingViewsRequest
from loft_wire.fasteners import FastenerSpec, seat_origin
from loft_wire.features import EvaluateTreeRequest
from OCP.ShapeUpgrade import ShapeUpgrade_ShapeDivideClosed

TESTS = Path(__file__).resolve().parent
GOLDENS = TESTS.parent / "goldens"

PLATE = uuid.UUID(int=0x91)
PLATE2 = uuid.UUID(int=0x92)
BOLT = uuid.UUID(int=0xB1)
WASHER = uuid.UUID(int=0xB2)
NUT = uuid.UUID(int=0xB3)
BOLT2 = uuid.UUID(int=0xB4)
DOWEL = uuid.UUID(int=0xB5)
CLIP = uuid.UUID(int=0xB6)
MIRROR = uuid.UUID(int=0xF2)
MODULE = uuid.UUID(int=0x51)
PATTERN = uuid.UUID(int=0xF1)
TOL = 1e-6

XY = tuple[float, float]


def _golden(name: str) -> list[dict[str, Any]]:
    model = json.loads((GOLDENS / name / "model.json").read_text("utf-8"))
    return model["features"]


def _library(kind: str, size: str = "m8") -> list[dict[str, Any]]:
    rows = json.loads(
        gzip.decompress(
            (TESTS / "fixtures" / "fastener_sizes.json.gz").read_bytes()
        ).decode("utf-8")
    )
    return next(
        row["request"]["features"]
        for row in rows
        if row["spec"]["kind"] == kind and row["spec"]["size"] == size
    )


def _plate(
    holes: Sequence[XY], width: float = 100.0, height: float = 60.0, t: float = 8.0
) -> list[dict[str, Any]]:
    """A width x height x t plate, corner at the origin, with r4.5 holes."""
    corners = [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)]
    entities: list[dict[str, Any]] = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(zip(corners, corners[1:] + corners[:1], strict=True))
    ]
    entities += [
        {"id": f"h{i}", "kind": "circle", "center": {"x": x, "y": y}, "radius": 4.5}
        for i, (x, y) in enumerate(holes)
    ]
    sketch = str(uuid.UUID(int=0xA1))
    return [
        {
            "id": sketch,
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": entities,
                    "constraints": [],
                },
            },
        },
        {
            "id": str(uuid.UUID(int=0xA2)),
            "feature": {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": sketch},
                    "distance_mm": t,
                    "operation": "add",
                    "direction": "normal",
                },
            },
        },
    ]


BRACKET_HOLES: tuple[XY, ...] = ((10, 10), (90, 10), (10, 50), (90, 50))
BRACKET = _plate(BRACKET_HOLES)


def _rim(x: float, y: float, z: float, r: float = 4.5) -> dict[str, Any]:
    return {
        "curve": "circle",
        "end_a": {"x": x + r, "y": y, "z": z},
        "end_b": {"x": x + r, "y": y, "z": z},
        "midpoint": {"x": x - r, "y": y, "z": z},
        "length_mm": 2 * math.pi * r,
    }


class Frame:
    """A placement as this suite computes it: axis-angle and a translation."""

    def __init__(
        self,
        at: Sequence[float] | np.ndarray = (0.0, 0.0, 0.0),
        axis: Sequence[float] | np.ndarray = (0.0, 0.0, 1.0),
        deg: float = 0.0,
    ) -> None:
        k = np.array(axis, dtype=float) / np.linalg.norm(axis)
        a = math.radians(deg)
        cross = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        self.r = np.eye(3) + math.sin(a) * cross + (1 - math.cos(a)) * cross @ cross
        self.t = np.array(at, dtype=float)
        self.q = [*(k * math.sin(a / 2)), math.cos(a / 2)]

    def point(self, p: Sequence[float] | np.ndarray) -> np.ndarray:
        return self.r @ np.array(p, dtype=float) + self.t

    def at(self, p: Sequence[float]) -> dict[str, Any]:
        """The placement of a part whose origin sits at local *p*."""
        t = self.point(p)
        return {
            "position": {"x": t[0], "y": t[1], "z": t[2]},
            "orientation": dict(zip("xyzw", self.q, strict=True)),
        }


FLAT = Frame()
TILTED = Frame((30.0, -20.0, 45.0), axis=(1.0, 2.0, 0.5), deg=37.0)


def _instance(
    instance_id: uuid.UUID,
    features: list[dict[str, Any]],
    placement: dict[str, Any],
    name: str,
    grounded: bool = True,
) -> dict[str, Any]:
    return {
        "instance_id": str(instance_id),
        "part_key": f"{name}@1",
        "name": f"{name} <1>",
        "features": features,
        "grounded": grounded,
        "placement": placement,
    }


def _pattern(
    seeds: Iterable[uuid.UUID],
    clicked: dict[str, Any],
    driver: uuid.UUID = PLATE,
    also_on: Iterable[uuid.UUID] = (),
) -> dict[str, Any]:
    return {
        "type": "hole",
        "seed_instance_ids": [str(s) for s in seeds],
        "seed_hole": {"instance_id": str(driver), "signature": clicked},
        "also_on": [str(a) for a in also_on],
    }


def _request(
    instances: list[dict[str, Any]],
    pattern: dict[str, Any] | None,
    mates: list[dict[str, Any]] | None = None,
) -> EvaluateAssemblyRequest:
    return EvaluateAssemblyRequest.model_validate(
        {
            "assembly_id": str(uuid.UUID(int=0xFA)),
            "version": 1,
            "instances": instances,
            "mates": mates or [],
            "patterns": []
            if pattern is None
            else [{"pattern_id": str(PATTERN), "order_index": 0, "pattern": pattern}],
        }
    )


def _origins(result: EvaluateAssemblyResult, seed: uuid.UUID) -> list[np.ndarray]:
    """Where the seed and its copies are."""
    rows = [
        row
        for row in result.instances
        if row.instance_id == seed
        or (row.pattern is not None and row.pattern.seed_instance_id == seed)
    ]
    return [_t(row.placement) for row in rows]


def _t(placement: Placement) -> np.ndarray:
    p = placement.position
    return np.array([p.x, p.y, p.z])


def _assert_filled(
    actual: list[np.ndarray], expected: Sequence[np.ndarray], tol: float = TOL
) -> None:
    """Exactly one part at each expected point."""
    assert len(actual) == len(expected)
    left = list(actual)
    for point in expected:
        nearest = min(range(len(left)), key=lambda i: np.linalg.norm(left[i] - point))
        assert np.linalg.norm(left[nearest] - point) <= tol, point
        left.pop(nearest)


def _warning(result: EvaluateAssemblyResult) -> tuple[str | None, str]:
    """The pattern's warning; its copies are placed all the same."""
    state = result.pattern_states[0]
    assert state.count is not None and state.error_code is None
    return state.warning_code, state.warning_message or ""


def _bracket(
    seat: XY,
    clicked: XY,
    frame: Frame = FLAT,
    holes: Sequence[XY] = BRACKET_HOLES,
    clicked_z: float = 8.0,
) -> EvaluateAssemblyRequest:
    return _request(
        [
            _instance(PLATE, _plate(holes), frame.at((0, 0, 0)), "Bracket"),
            _instance(BOLT, _library("hex_bolt"), frame.at((*seat, 8.0)), "Bolt"),
        ],
        _pattern([BOLT], _rim(*clicked, clicked_z)),
    )


# --- the defect, and every way of clicking -----------------------------------------


@pytest.mark.parametrize("seat", BRACKET_HOLES)
@pytest.mark.parametrize("clicked", BRACKET_HOLES)
def test_every_hole_gets_one_bolt_whichever_was_clicked(seat: XY, clicked: XY) -> None:
    result = evaluate_assembly(_bracket(seat, clicked))
    _assert_filled(_origins(result, BOLT), [np.array([*h, 8.0]) for h in BRACKET_HOLES])
    state = result.pattern_states[0]
    assert (state.count, state.error_code) == (4, None)
    # The seed's own hole is reported exactly when another was clicked.
    if seat == clicked:
        assert state.seed_hole is None
    else:
        assert state.seed_hole is not None
        rim = state.seed_hole.signature
        centre = ((rim.end_a.x + rim.midpoint.x) / 2, rim.midpoint.y, rim.midpoint.z)
        assert centre == pytest.approx((*seat, 8.0), abs=TOL)


def test_no_bolt_hits_the_plate_and_the_counts_agree() -> None:
    request = _bracket((90, 10), (90, 50))
    assert check_interference(request).clashes == []
    assert [c.count for c in count_patterns(request).counts] == [4]


@pytest.mark.parametrize(
    ("golden", "top", "holes"),
    [
        pytest.param(
            "pattern-cut-6hole-boltcircle-60x60x10",
            10.0,
            [
                (20 * math.cos(math.radians(a)), 20 * math.sin(math.radians(a)))
                for a in range(0, 360, 60)
            ],
            id="circular",
        ),
        pytest.param(
            "mirror-hole-feature-plate-40x40x20",
            20.0,
            [(10.0, 20.0), (30.0, 20.0)],
            id="mirrored",
        ),
        pytest.param(
            "pattern-grid-holes-4x3-skip-2-100x80x10",
            10.0,
            [
                (20.0 + 20 * i, 20.0 + 20 * j)
                for i in range(4)
                for j in range(3)
                if (i, j) not in ((1, 1), (3, 2))
            ],
            id="linear-grid",
        ),
    ],
)
@pytest.mark.parametrize("frame", [FLAT, TILTED], ids=["flat", "tilted"])
def test_feature_patterns_of_holes(
    golden: str, top: float, holes: list[XY], frame: Frame
) -> None:
    """The holes come from a real circular, mirror or linear feature; the bolt
    sits in the last and the first is clicked, and the other way round."""
    for seat, clicked in ((holes[-1], holes[0]), (holes[0], holes[-1])):
        plate = _instance(PLATE, _golden(golden), frame.at((0, 0, 0)), "Plate")
        # A cut sketched on the bottom face: OCCT may start the rim anywhere, so
        # the click is resolved from the body itself, by its centre.
        rim = _picked_rim(plate["features"], (*clicked, top))
        result = evaluate_assembly(
            _request(
                [
                    plate,
                    _instance(
                        BOLT, _library("hex_bolt"), frame.at((*seat, top)), "Bolt"
                    ),
                ],
                _pattern([BOLT], rim),
            )
        )
        _assert_filled(_origins(result, BOLT), [frame.point((*h, top)) for h in holes])


def _picked_rim(features: list[dict[str, Any]], centre: Sequence[float]) -> Any:
    """The overlay's signature of the circular edge centred at *centre*."""
    body = build_model_solid(
        EvaluateTreeRequest.model_validate(
            {"part_id": str(PLATE), "tree_version": 1, "features": features}
        )
    )
    for record in enumerate_edges(body):
        s = record.signature
        if s.curve != "circle":
            continue
        middle = [(getattr(s.end_a, a) + getattr(s.midpoint, a)) / 2 for a in "xyz"]
        if middle == pytest.approx(list(centre), abs=1e-6):
            return s.model_dump(mode="json")
    raise AssertionError(f"no rim at {centre}")


# --- several seeds, the far side, stacked plates --------------------------------------


@pytest.mark.parametrize("frame", [FLAT, TILTED], ids=["flat", "tilted"])
@pytest.mark.parametrize("clicked_z", [8.0, 0.0], ids=["top-rim", "bottom-rim"])
def test_bolt_washer_and_nut_together(frame: Frame, clicked_z: float) -> None:
    """Washer 1.6 thick on top, bolt on it, nut hanging under the plate."""
    seat = (10.0, 50.0)
    heights = {BOLT: 8.0 + 1.6, WASHER: 8.0, NUT: -6.8}
    kinds = {BOLT: "hex_bolt", WASHER: "plain_washer", NUT: "hex_nut"}
    request = _request(
        [_instance(PLATE, BRACKET, frame.at((0, 0, 0)), "Bracket")]
        + [
            _instance(i, _library(kinds[i]), frame.at((*seat, z)), kinds[i])
            for i, z in heights.items()
        ],
        _pattern([BOLT, WASHER, NUT], _rim(90, 10, clicked_z)),
    )
    result = evaluate_assembly(request)
    for seed, z in heights.items():
        _assert_filled(
            _origins(result, seed), [frame.point((*h, z)) for h in BRACKET_HOLES]
        )


def test_a_bolt_put_in_from_the_far_side() -> None:
    """Head under the plate, shank up: turned 180 degrees about X."""
    under = Frame((90.0, 10.0, 0.0), axis=(1, 0, 0), deg=180.0)
    request = _request(
        [
            _instance(PLATE, BRACKET, FLAT.at((0, 0, 0)), "Bracket"),
            _instance(BOLT, _library("hex_bolt"), under.at((0, 0, 0)), "Bolt"),
        ],
        _pattern([BOLT], _rim(10, 50, 8.0)),
    )
    result = evaluate_assembly(request)
    _assert_filled(_origins(result, BOLT), [np.array([*h, 0.0]) for h in BRACKET_HOLES])


@pytest.mark.parametrize("seated_on", [PLATE, PLATE2], ids=["lower", "upper"])
@pytest.mark.parametrize("clicked_on", [PLATE, PLATE2], ids=["click-low", "click-up"])
def test_two_plates_on_one_axis(seated_on: uuid.UUID, clicked_on: uuid.UUID) -> None:
    """Two instances of the bracket stacked 40 apart, both driving: the bolt is
    on both plates' axes and belongs to the one it is seated on, so the eight
    bolts fill both plates and none hangs above or below."""
    z = {PLATE: 0.0, PLATE2: 40.0}
    plates = [_instance(p, BRACKET, FLAT.at((0, 0, z[p])), "Bracket") for p in z]
    other = PLATE2 if clicked_on == PLATE else PLATE
    request = _request(
        [
            *plates,
            _instance(
                BOLT, _library("hex_bolt"), FLAT.at((90, 50, z[seated_on] + 8)), "Bolt"
            ),
        ],
        _pattern([BOLT], _rim(10, 10, 8.0), clicked_on, [other]),
    )
    _assert_filled(
        _origins(evaluate_assembly(request), BOLT),
        [np.array([*h, z[p] + 8.0]) for p in z for h in BRACKET_HOLES],
    )


def test_a_second_plate_turned_and_the_click_on_it() -> None:
    """The click lands on the other driving plate, which is tilted."""
    turned = Frame((0.0, 200.0, 30.0), axis=(0.0, 1.0, 1.0), deg=70.0)
    request = _request(
        [
            _instance(PLATE, BRACKET, FLAT.at((0, 0, 0)), "Bracket"),
            _instance(PLATE2, BRACKET, turned.at((0, 0, 0)), "Bracket"),
            _instance(BOLT, _library("hex_bolt"), FLAT.at((10, 50, 8)), "Bolt"),
        ],
        _pattern([BOLT], _rim(90, 50, 8.0), PLATE2, [PLATE]),
    )
    _assert_filled(
        _origins(evaluate_assembly(request), BOLT),
        [f.point((*h, 8.0)) for f in (FLAT, turned) for h in BRACKET_HOLES],
    )


# --- jointed seeds, sub-assemblies -------------------------------------------------


def _joint(hole: dict[str, Any], plate: uuid.UUID, bolt: uuid.UUID) -> dict[str, Any]:
    spec = FastenerSpec(kind="hex_bolt", size="m8", length_mm=30.0)
    return {
        "mate_id": str(uuid.UUID(int=0xE1)),
        "order_index": 0,
        "mate": {
            "type": "joint",
            "motion": "rigid",
            "a": {
                "instance_id": str(plate),
                "kind": "circle_centre",
                "signature": hole,
            },
            "b": seat_origin(spec, bolt).model_dump(mode="json"),
            "offset_mm": 0.0,
            "angle_deg": 0.0,
        },
    }


def _jointed(holes: Sequence[XY], seat: XY, clicked: XY) -> EvaluateAssemblyRequest:
    """The bolt starts far away; its joint puts it in the hole."""
    return _request(
        [
            _instance(PLATE, _plate(holes), TILTED.at((0, 0, 0)), "Bracket"),
            _instance(
                BOLT, _library("hex_bolt"), FLAT.at((300, 0, 0)), "Bolt", grounded=False
            ),
        ],
        _pattern([BOLT], _rim(*clicked, 8.0)),
        [_joint(_rim(*seat, 8.0), PLATE, BOLT)],
    )


def test_a_jointed_seed_uses_its_solved_place_not_its_stored_one() -> None:
    result = evaluate_assembly(_jointed(BRACKET_HOLES, (90, 10), (90, 50)))
    assert result.status == "well_constrained"
    _assert_filled(
        _origins(result, BOLT),
        [TILTED.point((*h, 8.0)) for h in BRACKET_HOLES],
        tol=1e-5,
    )


def test_the_plate_and_bolt_inside_a_sub_assembly() -> None:
    """The pattern in the sub-assembly, which is placed tilted."""
    child = _bracket((90, 10), (10, 50)).model_dump(mode="json")
    top = uuid.UUID(int=0x51)
    parent = _instance(top, [], TILTED.at((0, 0, 0)), "Module")
    parent["sub_assembly"] = child
    result = evaluate_assembly(_request([parent], None))
    bolts = [_t(row.placement) for row in result.instances if row.path[1:] != [PLATE]]
    _assert_filled(bolts, [TILTED.point((*h, 8.0)) for h in BRACKET_HOLES])


def test_a_bolt_over_a_plate_inside_a_sub_assembly() -> None:
    """The driving plate is a nested part; the seed is a sub-assembly of a bolt
    and its washer."""
    module, stack = uuid.UUID(int=0x51), uuid.UUID(int=0x52)
    plate = _instance(module, [], TILTED.at((0, 0, 0)), "Module")
    plate["sub_assembly"] = _request(
        [_instance(PLATE, BRACKET, FLAT.at((0, 0, 0)), "Bracket")], None
    ).model_dump(mode="json")
    screw = _instance(stack, [], TILTED.at((10, 10, 8)), "Screw and washer")
    screw["sub_assembly"] = _request(
        [
            _instance(WASHER, _library("plain_washer"), FLAT.at((0, 0, 0)), "Washer"),
            _instance(BOLT, _library("hex_bolt"), FLAT.at((0, 0, 1.6)), "Bolt"),
        ],
        None,
    ).model_dump(mode="json")
    result = evaluate_assembly(
        _request(
            [plate, screw],
            _pattern(
                [stack], _rim(90, 50, 8.0), driver=nested_occurrence_id(module, PLATE)
            ),
        )
    )
    for part, z in ((WASHER, 8.0), (BOLT, 9.6)):
        _assert_filled(
            [_t(r.placement) for r in result.instances if r.path[1:] == [part]],
            [TILTED.point((*h, z)) for h in BRACKET_HOLES],
        )


# --- the plate edited afterwards ------------------------------------------------------


def test_holes_added_later_get_a_bolt() -> None:
    holes = (*BRACKET_HOLES, (50.0, 10.0), (50.0, 50.0))
    result = evaluate_assembly(_bracket((90, 10), (90, 50), holes=holes))
    _assert_filled(_origins(result, BOLT), [np.array([*h, 8.0]) for h in holes])


def test_the_clicked_hole_removed_later() -> None:
    """The gateway stores the seed's own hole, so removing the clicked one only
    removes its bolt."""
    clicked = _bracket((90, 10), (90, 50))
    own = evaluate_assembly(clicked).pattern_states[0].seed_hole
    assert own is not None
    stored = clicked.patterns[0].pattern
    assert isinstance(stored, HoleComponentPattern)
    pattern = with_seed_hole(stored, own).model_dump(mode="json")
    left = BRACKET_HOLES[:3]
    edited = _bracket((90, 10), (90, 50), holes=left).model_dump(mode="json")
    edited["patterns"][0]["pattern"] = pattern
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(edited))
    _assert_filled(_origins(result, BOLT), [np.array([*h, 8.0]) for h in left])


def test_the_seeds_hole_moved_with_its_joint() -> None:
    """The bolt's hole moves 6 mm; its joint follows, and so do the copies."""
    holes = ((10.0, 10.0), (84.0, 10.0), (10.0, 50.0), (90.0, 50.0))
    result = evaluate_assembly(_jointed(holes, (84, 10), (90, 50)))
    _assert_filled(
        _origins(result, BOLT), [TILTED.point((*h, 8.0)) for h in holes], tol=1e-5
    )


def test_a_hole_moved_out_from_under_a_fixed_bolt_is_flagged() -> None:
    """The stored hole moved 20 mm; the copies keep the bolt's new offset."""
    holes = ((10.0, 10.0), (70.0, 10.0), (10.0, 50.0), (90.0, 50.0))
    result = evaluate_assembly(_bracket((90, 10), (70, 10), holes=holes))
    code, message = _warning(result)
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Bolt <1> is not in any of these holes")
    _assert_filled(
        _origins(result, BOLT), [np.array([x + 20.0, y, 8.0]) for x, y in holes]
    )


# --- seeds beside their holes --------------------------------------------------


def test_a_seed_in_no_hole_keeps_its_offset_and_is_named() -> None:
    """The bolt stands (-40, -20) from the clicked hole, and so does each copy
    from its own."""
    result = evaluate_assembly(_bracket((50, 30), (90, 50)))
    code, message = _warning(result)
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Bolt <1> is not in any of these holes")
    _assert_filled(
        _origins(result, BOLT),
        [np.array([x - 40.0, y - 20.0, 8.0]) for x, y in BRACKET_HOLES],
    )


def test_a_bolt_lying_across_the_hole_is_not_in_it() -> None:
    lying = Frame((10.0, 10.0, 8.0), axis=(0, 1, 0), deg=90.0)
    model = _bracket((10, 10), (10, 10)).model_dump(mode="json")
    model["instances"][1]["placement"] = lying.at((0, 0, 0))
    code, _ = _warning(evaluate_assembly(EvaluateAssemblyRequest.model_validate(model)))
    assert code == "pattern_seed_not_in_hole"


@pytest.mark.parametrize("z", [8.0 + 40.0, -40.0], ids=["above", "below"])
def test_a_bolt_far_along_the_axis_is_not_in_the_hole(z: float) -> None:
    model = _bracket((10, 10), (10, 10)).model_dump(mode="json")
    model["instances"][1]["placement"] = FLAT.at((10, 10, z))
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    assert _warning(result)[0] == "pattern_seed_not_in_hole"
    _assert_filled(_origins(result, BOLT), [np.array([*h, z]) for h in BRACKET_HOLES])


def _bolt_and_washer(washer_at: XY) -> dict[str, Any]:
    return _request(
        [
            _instance(PLATE, BRACKET, FLAT.at((0, 0, 0)), "Bracket"),
            _instance(BOLT, _library("hex_bolt"), FLAT.at((90, 10, 8)), "Bolt"),
            _instance(
                WASHER, _library("plain_washer"), FLAT.at((*washer_at, 8)), "Washer"
            ),
        ],
        _pattern([BOLT, WASHER], _rim(90, 50, 8.0)),
    ).model_dump(mode="json")


@pytest.mark.parametrize("clicked", [(90, 10), (90, 50)], ids=["own", "other"])
def test_a_seed_beside_the_bolt_rides_along(clicked: XY) -> None:
    """No mate between them: the washer keeps its (-40, 20) from the bolt."""
    model = _bolt_and_washer((50.0, 30.0))
    model["patterns"][0]["pattern"]["seed_hole"]["signature"] = _rim(*clicked, 8.0)
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    assert _warning(result)[0] is None
    _assert_filled(_origins(result, BOLT), [np.array([*h, 8.0]) for h in BRACKET_HOLES])
    _assert_filled(
        _origins(result, WASHER),
        [np.array([x - 40.0, y + 20.0, 8.0]) for x, y in BRACKET_HOLES],
    )


def test_seeds_in_different_holes_start_from_one_and_say_so() -> None:
    """Bolt in (90, 10), washer in (10, 50), neither in the clicked hole."""
    result = evaluate_assembly(
        EvaluateAssemblyRequest.model_validate(_bolt_and_washer((10.0, 50.0)))
    )
    code, message = _warning(result)
    assert code == "pattern_seed_in_several_holes"
    assert "Bolt <1> and Washer <1>" in message
    assert result.pattern_states[0].count == 4


def test_a_strap_over_two_holes_takes_the_clicked_one() -> None:
    """A strap with two holes sits in two of the four at once. Clicking either
    says which one it counts from; clicking a third is placed with a warning."""
    strap = _plate(((10, 10), (90, 10)), height=20.0, t=3.0)

    def run(clicked: XY) -> EvaluateAssemblyResult:
        return evaluate_assembly(
            _request(
                [
                    _instance(PLATE, BRACKET, FLAT.at((0, 0, 0)), "Bracket"),
                    _instance(BOLT, strap, FLAT.at((0, 0, 8)), "Strap"),
                ],
                _pattern([BOLT], _rim(*clicked, 8.0)),
            )
        )

    _assert_filled(
        _origins(run((90, 10)), BOLT),
        [np.array([x - 90.0, y - 10.0, 8.0]) for x, y in BRACKET_HOLES],
    )
    code, message = _warning(run((10, 50)))
    assert code == "pattern_seed_in_several_holes"
    assert "Pick the hole to start from" in message


def test_a_hand_placed_bolt_keeps_its_slack() -> None:
    """Dropped in 0.3 mm off the axis: still in its hole, and every copy has
    the same 0.3."""
    result = evaluate_assembly(_bracket((90.3, 10), (10, 50)))
    _assert_filled(
        _origins(result, BOLT), [np.array([x + 0.3, y, 8.0]) for x, y in BRACKET_HOLES]
    )


def test_a_square_key_counts_by_its_centre() -> None:
    """No round face at all: a 5 x 5 key centred on the hole's axis."""
    key = copy.deepcopy(_plate((), width=5.0, height=5.0, t=20.0))
    model = _bracket((90, 10), (10, 50)).model_dump(mode="json")
    model["instances"][1]["features"] = key
    model["instances"][1]["part_key"] = "key@1"
    model["instances"][1]["placement"] = FLAT.at((87.5, 7.5, 0))
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    _assert_filled(
        _origins(result, BOLT),
        [np.array([x - 2.5, y - 2.5, 0.0]) for x, y in BRACKET_HOLES],
    )


def test_a_countersunk_rim_can_be_clicked() -> None:
    """Countersunk holes are where flat-head screws go: the cone's rim on the
    top face is a hole too."""
    features = _golden("hole-countersink-d18-90deg-r5-40x25x10")
    hole = next(f for f in features if f["feature"]["type"] == "hole")
    at = hole["feature"]["params"]["position"]
    rim = _picked_rim(features, (at["x"], at["y"], at["z"]))
    assert rim["length_mm"] == pytest.approx(18 * math.pi)
    second = FLAT.at((100, 0, 0))
    request = _request(
        [
            _instance(PLATE, features, FLAT.at((0, 0, 0)), "Plate"),
            _instance(PLATE2, features, second, "Plate"),
            _instance(
                BOLT, _library("hex_bolt"), FLAT.at((at["x"], at["y"], at["z"])), "Bolt"
            ),
        ],
        _pattern([BOLT], rim, PLATE2, [PLATE]),
    )
    _assert_filled(
        _origins(evaluate_assembly(request), BOLT),
        [np.array([at["x"] + dx, at["y"], at["z"]]) for dx in (0.0, 100.0)],
    )


# --- patterns that were right stay right ----------------------------------------


def _bracket_at(instance: uuid.UUID, z: float, frame: Frame = FLAT) -> dict[str, Any]:
    return _instance(instance, BRACKET, frame.at((0, 0, z)), "Bracket")


# --- the two regressions ---------------------------------------------------------


@pytest.mark.parametrize("rim_z", [0.0, 8.0], ids=["bottom-rim", "top-rim"])
@pytest.mark.parametrize("dz", [-20.0, 8.0, 20.0, 38.0])
def test_stacked_plates_start_from_the_stored_hole(dz: float, rim_z: float) -> None:
    """The bolt's head is on the first bracket at z = 8 and its hole is stored:
    the second bracket's bolts are dz away, whichever rim was picked."""
    result = evaluate_assembly(
        _request(
            [
                _bracket_at(PLATE, 0.0),
                _bracket_at(PLATE2, dz),
                _instance(BOLT, _library("hex_bolt"), FLAT.at((90, 10, 8)), "Bolt"),
            ],
            _pattern([BOLT], _rim(90, 10, rim_z), PLATE, [PLATE2]),
        )
    )
    _assert_filled(
        _origins(result, BOLT),
        [np.array([*h, z]) for z in (8.0, 8.0 + dz) for h in BRACKET_HOLES],
    )


@pytest.mark.parametrize("dz", [40.0, -40.0], ids=["above", "below"])
def test_the_stored_hole_in_line_on_another_plate_stands(dz: float) -> None:
    """The bolt is in the first bracket, the stored hole is the one in line with
    it on the second: the bolt's height over THAT one is what every copy has."""
    result = evaluate_assembly(
        _request(
            [
                _bracket_at(PLATE, 0.0),
                _bracket_at(PLATE2, dz),
                _instance(BOLT, _library("hex_bolt"), FLAT.at((90, 10, 8)), "Bolt"),
            ],
            _pattern([BOLT], _rim(90, 10, 8.0), PLATE2, [PLATE]),
        )
    )
    code, message = _warning(result)
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Bolt <1> is in line with the picked hole")
    assert result.pattern_states[0].seed_hole is None
    _assert_filled(
        _origins(result, BOLT),
        [np.array([*h, z]) for z in (8.0, 8.0 - dz) for h in BRACKET_HOLES],
    )


def test_spacers_between_stacked_trays_stay_on_their_own_tray() -> None:
    """Three 8 mm trays at 16.4 pitch; the 6.8 spacer stands on a 1.6 washer that
    is no seed, so it misses the lowest tray, whose hole is stored, and touches
    the one above. Spacers at 9.6, 26 and 42.4, none under the lowest tray."""
    middle, top = PLATE2, uuid.UUID(int=0x93)
    trays = {PLATE: 0.0, middle: 16.4, top: 32.8}
    result = evaluate_assembly(
        _request(
            [
                *(_bracket_at(tray, z) for tray, z in trays.items()),
                _instance(NUT, _library("hex_nut"), FLAT.at((90, 10, 9.6)), "Spacer"),
            ],
            _pattern([NUT], _rim(90, 10, 8.0), PLATE, [middle, top]),
        )
    )
    _assert_filled(
        _origins(result, NUT),
        [np.array([*h, z]) for z in (9.6, 26.0, 42.4) for h in BRACKET_HOLES],
    )
    assert _warning(result)[0] == "pattern_seed_not_in_hole"


def test_seeds_in_different_columns_of_two_plates_are_flagged() -> None:
    result = evaluate_assembly(
        _request(
            [
                _bracket_at(PLATE, 0.0),
                _bracket_at(PLATE2, 200.0),
                _instance(BOLT, _library("hex_bolt"), FLAT.at((90, 10, 8)), "Bolt"),
                _instance(BOLT2, _library("hex_bolt"), FLAT.at((10, 10, 208)), "Bolt"),
            ],
            _pattern([BOLT, BOLT2], _rim(10, 50, 8.0), PLATE, [PLATE2]),
        )
    )
    assert _warning(result)[0] == "pattern_seed_in_several_holes"


def _columns(result: EvaluateAssemblyResult) -> list[tuple[float, float]]:
    at = _origins(result, BOLT)
    return sorted((round(float(p[0]), 6), round(float(p[1]), 6)) for p in at)


def test_a_bolt_through_both_plates_may_start_from_either() -> None:
    """Brackets at 0..8 and 8..16, the head on top at 16, a hole of its own
    column stored on one or the other: both are the bolt's, so neither is
    overridden. Both runs fill the same four columns twice, and say so."""
    seen: list[list[tuple[float, float]]] = []
    for clicked, other in ((PLATE, PLATE2), (PLATE2, PLATE)):
        result = evaluate_assembly(
            _request(
                [
                    _bracket_at(PLATE, 0.0),
                    _bracket_at(PLATE2, 8.0),
                    _instance(
                        BOLT, _library("hex_bolt"), FLAT.at((90, 10, 16)), "Bolt"
                    ),
                ],
                _pattern([BOLT], _rim(90, 10, 8.0), clicked, [other]),
            )
        )
        state = result.pattern_states[0]
        assert (state.count, state.seed_hole) == (8, None)
        assert state.warning_message == (
            "Each hole gets two bolts, because both plates are ticked. Tick one "
            "plate to get one."
        )
        seen.append(_columns(result))
    assert (
        seen[0]
        == seen[1]
        == sorted(2 * [(float(x), float(y)) for x, y in BRACKET_HOLES])
    )


@pytest.mark.parametrize(
    ("key", "tree", "local"),
    [
        (DOWEL, _library("hex_bolt"), (78.0, 10.0, 8.0)),
        (CLIP, _plate((), width=10, height=10, t=5), (70.0, 5.0, 8.0)),
    ],
    ids=["dowel", "square-clip"],
)
@pytest.mark.parametrize("frame", [FLAT, TILTED], ids=["flat", "tilted"])
def test_a_part_beside_the_bolt_is_copied_with_it(
    key: uuid.UUID, tree: list[dict[str, Any]], local: Any, frame: Frame
) -> None:
    result = evaluate_assembly(
        _request(
            [
                _bracket_at(PLATE, 0.0, frame),
                _instance(BOLT, _library("hex_bolt"), frame.at((90, 10, 8)), "Bolt"),
                _instance(key, tree, frame.at(local), "Beside"),
            ],
            _pattern([BOLT, key], _rim(90, 10, 8.0)),
        )
    )
    dx, dy = local[0] - 90, local[1] - 10
    _assert_filled(
        _origins(result, key),
        [frame.point((x + dx, y + dy, 8.0)) for x, y in BRACKET_HOLES],
    )
    assert result.pattern_states[0].warning_code is None


@pytest.mark.parametrize("stored", [(90, 10), (10, 50)], ids=["own", "other"])
def test_a_square_nut_a_little_off_centre_is_in_its_hole(stored: XY) -> None:
    result = evaluate_assembly(
        _request(
            [
                _bracket_at(PLATE, 0.0),
                _instance(
                    NUT, _plate((), 8, 8, 5), FLAT.at((86.2, 6.0, 8.0)), "Square nut"
                ),
            ],
            _pattern([NUT], _rim(*stored, 8.0)),
        )
    )
    assert result.pattern_states[0].warning_code is None
    _assert_filled(
        _origins(result, NUT),
        [np.array([x - 3.8, y - 4.0, 8.0]) for x, y in BRACKET_HOLES],
    )


# --- a spread of random patterns ------------------------------------------------
#
# One or two plates (a shipped golden, a sketched bracket, and the same bracket
# imported from STEP, whole and with its bores split in half as some CAD systems
# write them), flat or tilted, side by side or stacked at any gap; either rim;
# seeds that fill a hole (bolt from either side, washer, nut, square nut a little
# off centre) with others beside them (dowel, square clip), or all of them beside
# it; now and then the whole thing in a tilted sub-assembly, or mirrored. Where
# every copy belongs comes from the plates' hole positions and this file's own
# rotation matrices, never from the pattern code.

Features = list[dict[str, Any]]


def _solid(features: Features) -> Any:
    return build_model_solid(
        EvaluateTreeRequest.model_validate(
            {"part_id": str(PLATE), "tree_version": 1, "features": features}
        )
    )


def imported(features: Features, split: bool) -> Features:
    """*features* as an imported STEP body, its bores halved when *split*."""
    body = _solid(features)
    if split:
        divide = ShapeUpgrade_ShapeDivideClosed(body.wrapped)
        divide.SetNbSplitPoints(1)
        divide.Perform()
        body = Solid(divide.Result())
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "plate.step"
        export_step(body, path)
        text = path.read_text("utf-8")
    params = {"kind": "inline", "format": "step", "data": text}
    return [
        {
            "id": str(uuid.UUID(int=0xA9)),
            "feature": {"type": "import", "version": 1, "params": params},
        }
    ]


@functools.cache
def rims(kind: str) -> dict[tuple[float, float, float], dict[str, Any]]:
    """The picked signature of each circular rim of a plate, by its centre."""
    out: dict[tuple[float, float, float], dict[str, Any]] = {}
    for record in enumerate_edges(_solid(PLATES[kind]()[0])):
        s = record.signature
        if s.curve != "circle":
            continue
        a, b, m = (np.array([p.x, p.y, p.z]) for p in (s.end_a, s.end_b, s.midpoint))
        middle = (a + b) / 2 if np.linalg.norm(a - b) > 1e-6 else (a + m) / 2
        x, y, z = (round(float(v), 4) + 0.0 for v in middle)
        out.setdefault((x, y, z), s.model_dump(mode="json"))
    return out


_CIRCLE = tuple(
    (20 * math.cos(math.radians(a)), 20 * math.sin(math.radians(a)))
    for a in range(0, 360, 60)
)

#: Plate features, thickness, hole centres and hole radius.
PLATES: dict[str, Any] = {
    "bracket": lambda: (BRACKET, 8.0, BRACKET_HOLES),
    "imported": functools.cache(
        lambda: (imported(BRACKET, split=False), 8.0, BRACKET_HOLES)
    ),
    "split": functools.cache(
        lambda: (imported(BRACKET, split=True), 8.0, BRACKET_HOLES)
    ),
    "circle": lambda: (_golden("pattern-cut-6hole-boltcircle-60x60x10"), 10.0, _CIRCLE),
}


@dataclass(frozen=True)
class Case:
    name: str
    model: dict[str, Any]
    #: Right position of every seed and copy, by seed instance.
    expected: dict[uuid.UUID, list[np.ndarray]]
    #: The same model with the hole the seeds fill as the stored one, when they
    #: fill another (the only case an older evaluation got wrong).
    corrected: dict[str, Any] | None
    #: No seed is in a hole: placed as stored, with a warning.
    unseated: bool
    #: Wrapped in a sub-assembly placed here.
    outer: Frame | None


def random_case(seed: int) -> Case:
    rng = np.random.default_rng(seed)
    kind = ("bracket", "imported", "split", "circle")[seed % 4]
    features, thick, holes = PLATES[kind]()

    def frame() -> Frame:
        axis = rng.normal(size=3)
        deg = float(rng.uniform(0, 180))
        return Frame(rng.uniform(-50, 50, 3), axis=axis, deg=deg)

    first = FLAT if rng.random() < 0.3 else frame()
    frames = [first]
    layout = ("one", "stacked", "apart")[int(rng.integers(3))]
    if layout == "stacked":
        gap = float(rng.choice([0.0, 0.5, 2.0, 12.0, 32.0, rng.uniform(0, 60)]))
        side = 1 if rng.random() < 0.5 else -1
        second = Frame()
        second.r, second.q = first.r, first.q
        second.t = first.point((0, 0, side * (thick + gap)))
        frames.append(second)
    elif layout == "apart":
        second = frame()
        second.t = second.t + np.array([0.0, 0.0, 400.0])
        frames.append(second)

    # The seeds live in the first plate's coordinates, about its hole `seat`.
    seat = int(rng.integers(len(holes)))
    sx, sy = holes[seat]
    # The nearest neighbour hole is 20 away: 11 to 12 is beside, never in one.
    turn = rng.uniform(0, 2 * math.pi)
    beside = (11.5 * math.cos(turn), 11.5 * math.sin(turn))
    if kind == "circle":
        # Outwards, clear of the neighbours on the ring.
        beside = (sx / 20 * 11.5, sy / 20 * 11.5)
    under = bool(rng.random() < 0.25)
    off = rng.uniform(-0.3, 0.3, 2) if rng.random() < 0.4 else (0.0, 0.0)
    unseated = bool(rng.random() < 0.2)
    bolt, nut = _library("hex_bolt", "m6"), _library("hex_nut", "m6")
    face = 0.0 if under else thick
    seeds: dict[uuid.UUID, tuple[Features, XY, float]] = {}
    if not unseated:
        main = int(rng.integers(4))
        if main == 0:
            seeds[BOLT] = (bolt, (off[0], off[1]), face)
        elif main == 1:
            seeds[BOLT] = (bolt, (off[0], off[1]), thick + 1.6)
            seeds[WASHER] = (_library("plain_washer", "m6"), (0.0, 0.0), thick)
            under = False
        elif main == 2:
            seeds[NUT] = (nut, (off[0], off[1]), thick)
            under = False
        else:
            square = _plate((), width=10, height=10, t=5)
            seeds[NUT] = (square, (off[0] - 5, off[1] - 5), thick)
            under = False
    if unseated or rng.random() < 0.35:
        seeds[DOWEL] = (bolt, beside, thick)
    if (unseated and rng.random() < 0.5) or rng.random() < 0.3:
        clip = _plate((), width=4, height=4, t=5)
        seeds[CLIP] = (clip, (beside[0] - 2, beside[1] - 2), thick + 20.0)

    # Which hole is stored: the seeds' own, or (one in three) another.
    other = not unseated and rng.random() < 1 / 3
    stored_hole = seat
    if other:
        stored_hole = int((seat + rng.integers(1, len(holes))) % len(holes))
    rim_z = thick if rng.random() < 0.5 else 0.0
    ids = [PLATE, PLATE2][: len(frames)]

    flip = Frame(axis=(1, 0, 0), deg=180.0)

    def placed(local: tuple[float, float, float], turned: bool) -> dict[str, Any]:
        pose = first.at(local)
        if turned:
            x, y, z, w = first.q
            # first.q * (1, 0, 0, 0): a half turn about the plate's own X.
            pose["orientation"] = {"x": w, "y": z, "z": -y, "w": -x}
        return pose

    assert flip.q[0] == 1.0
    plates = [
        _instance(i, features, f.at((0, 0, 0)), kind)
        for i, f in zip(ids, frames, strict=True)
    ]
    parts = [
        _instance(
            key,
            tree,
            placed((sx + dx, sy + dy, z), under and key == BOLT),
            f"{key.hex[-2:]}-{len(tree)}",
        )
        for key, (tree, (dx, dy), z) in seeds.items()
    ]

    def model(hole: int) -> dict[str, Any]:
        cx, cy = (round(v, 4) + 0.0 for v in holes[hole])
        rim = rims(kind)[(cx, cy, rim_z)]
        pattern = _pattern(list(seeds), rim, PLATE, ids[1:])
        built = _request([*plates, *parts], pattern).model_dump(mode="json")
        if mirrored:
            built["mirrors"] = [
                {
                    "mirror_id": str(MIRROR),
                    "order_index": 0,
                    "mirror": {
                        "seed_instance_ids": [str(PLATE), str(next(iter(seeds)))],
                        "plane": {
                            "kind": "origin_plane",
                            "plane": "yz",
                            "offset_mm": 300.0,
                        },
                        "opposite_hand_instance_ids": [str(PLATE)],
                    },
                }
            ]
        if outer is None:
            return built
        top = _instance(MODULE, [], outer.at((0, 0, 0)), "Module")
        top["sub_assembly"] = built
        return _request([top], None).model_dump(mode="json")

    mirrored = bool(rng.random() < 0.2)
    outer = frame() if rng.random() < 0.2 else None

    expected: dict[uuid.UUID, list[np.ndarray]] = {}
    for key, (_tree, (dx, dy), z) in seeds.items():
        # Offsets are kept from the start hole: the seat, except unseated.
        points = [f.point((x + dx, y + dy, z)) for f in frames for x, y in holes]
        expected[key] = [p if outer is None else outer.point(p) for p in points]
    return Case(
        name=f"{seed}-{kind}-{layout}-{'+'.join(k.hex[-2:] for k in seeds)}",
        model=model(stored_hole),
        expected=expected,
        corrected=model(seat) if other else None,
        unseated=unseated,
        outer=outer,
    )


@pytest.mark.parametrize("seed", range(48))
def test_random_patterns_land_where_they_should(seed: int) -> None:
    case = random_case(seed)
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(case.model))
    for key, expected in case.expected.items():
        copies = (pattern_copy_id(PATTERN, key, i) for i in range(1, len(expected)))
        own = {key, *copies}
        got = [
            _t(row.placement)
            for row in result.instances
            if (row.instance_id if case.outer is None else row.path[1]) in own
        ]
        _assert_filled(got, expected, tol=1e-5)
    if case.outer is None:
        state = result.pattern_states[0]
        assert state.error_code is None
        assert (state.seed_hole is not None) == (case.corrected is not None)
        # A bolt may also run through both plates of a stack, and says so.
        fine = {None, "pattern_several_per_hole"} if "stacked" in case.name else {None}
        want = {"pattern_seed_not_in_hole"} if case.unseated else fine
        assert state.warning_code in want
    if case.corrected is not None:
        right = evaluate_assembly(
            EvaluateAssemblyRequest.model_validate(case.corrected)
        )
        assert result.instances == right.instances


# --- the file and the sheet ----------------------------------------------------------


def _patterned() -> dict[str, Any]:
    """A tilted bracket and a flat one, the first bolted with a clip beside the
    bolt, the pattern made by clicking another hole."""
    clip = _plate((), width=10, height=10, t=5)
    return _request(
        [
            _bracket_at(PLATE, 0.0, TILTED),
            _instance(PLATE2, BRACKET, FLAT.at((0, 0, 200)), "Bracket"),
            _instance(BOLT, _library("hex_bolt"), TILTED.at((90, 10, 9.6)), "Bolt"),
            _instance(
                WASHER, _library("plain_washer"), TILTED.at((90, 10, 8)), "Washer"
            ),
            _instance(CLIP, clip, TILTED.at((70, 5, 8)), "Clip"),
        ],
        _pattern([BOLT, WASHER, CLIP], _rim(10, 50, 0.0), PLATE, [PLATE2]),
    ).model_dump(mode="json")


def _by_hand() -> dict[str, Any]:
    """The same assembly with no pattern: every part placed from the plates'
    own dimensions."""
    model = _patterned()
    model["patterns"] = []
    offsets = {BOLT: (0.0, 0.0, 9.6), WASHER: (0.0, 0.0, 8.0), CLIP: (-20.0, -5.0, 8.0)}
    seeds = {i["instance_id"]: i for i in model["instances"]}
    upper = Frame((0.0, 0.0, 200.0))
    n = 0x1000
    for frame in (TILTED, upper):
        for x, y in BRACKET_HOLES:
            if frame is TILTED and (x, y) == (90, 10):
                continue  # the seeds themselves
            for key, (dx, dy, z) in offsets.items():
                n += 1
                model["instances"].append(
                    {
                        **seeds[str(key)],
                        "instance_id": str(uuid.UUID(int=n)),
                        "placement": frame.at((x + dx, y + dy, z)),
                    }
                )
    return model


def _boxes(node: StepTreeNode) -> list[tuple[float, ...]]:
    own = (
        [tuple(v for corner in node.bounding_box for v in corner)]
        if node.bounding_box is not None
        else []
    )
    return own + [box for child in node.children for box in _boxes(child)]


def test_the_step_file_holds_every_copy_where_it_belongs() -> None:
    def boxes(model: dict[str, Any]) -> np.ndarray:
        data = export_assembly(
            ExportAssemblyRequest.model_validate(
                {**model, "format": "step", "name": "Bolted"}
            )
        )
        return np.array(sorted(_boxes(read_step_tree(data))))

    got, want = boxes(_patterned()), boxes(_by_hand())
    assert got.shape == want.shape == (2 + 3 * 8, 6)
    np.testing.assert_allclose(got, want, atol=1e-5)


def test_the_drawing_shows_every_copy_where_it_belongs() -> None:
    def sheet(model: dict[str, Any]) -> list[tuple[float, ...]]:
        result = evaluate_assembly_drawing_views(
            EvaluateAssemblyDrawingViewsRequest.model_validate(
                {
                    "assembly": model,
                    "views": ["top"],
                    "scale": {"numerator": 1, "denominator": 1},
                }
            )
        )
        (view,) = result.views
        assert view.error is None
        return sorted(
            (round(p.x_mm, 3) + 0.0, round(p.y_mm, 3) + 0.0, float(e.visible))
            for e in view.edges
            for p in (e.start, e.midpoint, e.end)
        )

    got, want = sheet(_patterned()), sheet(_by_hand())
    assert len(want) > 100
    assert got == want
