"""ASM-HOLE-PATTERN-SEED: one bolt in every hole, whichever hole was clicked.

The seed's hole is read from the solved geometry, so for every seed position
and every clicked hole the bolts must fill exactly the plate's holes. Expected
positions come from the plates' own dimensions and a hand-written rotation
matrix, never from the pattern code. Plates are golden parts (a bolt circle, a
mirrored hole, a grid with skips) and fasteners are the shipped library's.
"""

from __future__ import annotations

import copy
import gzip
import json
import math
import uuid
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from geometry.assembly import count_patterns, evaluate_assembly
from geometry.assembly.interference import check_interference
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluateAssemblyResult,
    Placement,
    nested_occurrence_id,
)
from loft_wire.component_patterns import HoleComponentPattern, with_seed_hole
from loft_wire.fasteners import FastenerSpec, seat_origin

TESTS = Path(__file__).resolve().parent
GOLDENS = TESTS.parent / "goldens"

PLATE = uuid.UUID(int=0x91)
PLATE2 = uuid.UUID(int=0x92)
BOLT = uuid.UUID(int=0xB1)
WASHER = uuid.UUID(int=0xB2)
NUT = uuid.UUID(int=0xB3)
BOLT2 = uuid.UUID(int=0xB4)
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
        at: Sequence[float] = (0.0, 0.0, 0.0),
        axis: Sequence[float] = (0.0, 0.0, 1.0),
        deg: float = 0.0,
    ) -> None:
        k = np.array(axis, dtype=float) / np.linalg.norm(axis)
        a = math.radians(deg)
        cross = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        self.r = np.eye(3) + math.sin(a) * cross + (1 - math.cos(a)) * cross @ cross
        self.t = np.array(at, dtype=float)
        self.q = [*(k * math.sin(a / 2)), math.cos(a / 2)]

    def point(self, p: Sequence[float]) -> np.ndarray:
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


def _error(result: EvaluateAssemblyResult) -> tuple[str | None, str]:
    state = result.pattern_states[0]
    assert state.count is None
    assert all(row.pattern is None for row in result.instances)
    return state.error_code, state.error_message or ""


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
    from geometry.harness import build_model_solid
    from geometry.kernel.edges import enumerate_edges
    from loft_wire.features import EvaluateTreeRequest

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
    holes = ((10.0, 10.0), (70.0, 10.0), (10.0, 50.0), (90.0, 50.0))
    code, message = _error(evaluate_assembly(_bracket((90, 10), (90, 50), holes=holes)))
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Bolt <1> is not in any of these holes")


# --- refusals ------------------------------------------------------------------------


def test_a_seed_in_no_hole_is_refused_by_name() -> None:
    code, message = _error(evaluate_assembly(_bracket((50, 30), (90, 50))))
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Bolt <1> is not in any of these holes")


def test_a_bolt_lying_across_the_hole_is_not_in_it() -> None:
    lying = Frame((10.0, 10.0, 8.0), axis=(0, 1, 0), deg=90.0)
    model = _bracket((10, 10), (10, 10)).model_dump(mode="json")
    model["instances"][1]["placement"] = lying.at((0, 0, 0))
    code, _ = _error(evaluate_assembly(EvaluateAssemblyRequest.model_validate(model)))
    assert code == "pattern_seed_not_in_hole"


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


def test_one_stray_seed_is_named_unless_a_mate_carries_it() -> None:
    model = _bolt_and_washer((50.0, 30.0))
    code, message = _error(
        evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    )
    assert code == "pattern_seed_not_in_hole"
    assert message.startswith("Washer <1> is not in any of these holes")
    # Locked to the bolt, it is a part of the set and keeps its place beside it.
    model["mates"] = [
        {
            "mate_id": str(uuid.UUID(int=0xE2)),
            "order_index": 0,
            "mate": {
                "type": "lock",
                "a_instance_id": str(BOLT),
                "b_instance_id": str(WASHER),
            },
        }
    ]
    result = evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    _assert_filled(
        _origins(result, WASHER),
        [np.array([x - 40.0, y + 20.0, 8.0]) for x, y in BRACKET_HOLES],
    )


def test_seeds_in_different_holes_are_refused() -> None:
    model = _bolt_and_washer((10.0, 50.0))
    code, message = _error(
        evaluate_assembly(EvaluateAssemblyRequest.model_validate(model))
    )
    assert code == "pattern_seeds_in_different_holes"
    assert "Bolt <1> and Washer <1>" in message


def test_a_strap_over_two_holes_takes_the_clicked_one() -> None:
    """A strap with two holes sits in two of the four at once. Clicking either
    says which one it counts from; clicking a third does not."""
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
    code, message = _error(run((10, 50)))
    assert code == "pattern_seed_in_several_holes"
    assert "Pick one of the holes it is in" in message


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
