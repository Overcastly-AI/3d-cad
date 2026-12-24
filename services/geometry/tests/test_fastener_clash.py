"""Clash tells a screw in its thread from a screw in the way (ASM-FASTENER-CLASH).

A 40 x 40 x 20 block with one hole drilled down from its top at the origin, and
the library's own fasteners (``fixtures/fastener_sizes.json.gz`` and the
goldens) placed in it. Every volume is worked out by hand: threads are
cosmetic, so an M6 screw in a tapped hole overlaps it by the tube between 6 mm
and the bore.
"""

import gzip
import json
import math
import uuid
from pathlib import Path
from typing import Any

import pytest
from geometry.assembly import check_interference, engagement
from geometry.kernel import thread_engagement
from geometry.kernel.types import BodyShape
from loft_wire.assemblies import (
    EvaluateAssemblyRequest,
    EvaluatedInstance,
    InterferenceResult,
    Placement,
    Quat,
)
from loft_wire.fasteners import (
    HEX_NUT,
    PLAIN_WASHER,
    THREADS,
    FastenerKind,
    FastenerSize,
    FastenerSpec,
    fastener_info,
    seat_origin,
    standard_lengths,
)
from loft_wire.features import EvaluatedFeatureInput, EvaluateTreeRequest
from loft_wire.geometry import Vec3
from loft_wire.joints import JointMate

TESTS = Path(__file__).resolve().parent
ROWS: list[dict[str, Any]] = json.loads(
    gzip.decompress((TESTS / "fixtures" / "fastener_sizes.json.gz").read_bytes())
)

BLOCK, SCREW, NUT = (uuid.UUID(int=n) for n in (1, 2, 3))
TOP = 20.0


def _tube(outer: float, inner: float, length: float) -> float:
    return math.pi / 4.0 * (outer**2 - inner**2) * length


def _sketch(entities: list[dict[str, Any]], offset: float | None) -> dict[str, Any]:
    plane: dict[str, Any] = {"kind": "datum_plane", "plane": "XY"}
    if offset is not None:
        plane = {"kind": "feature", "feature_id": str(uuid.UUID(int=90))}
    return {
        "type": "sketch",
        "version": 1,
        "params": {"plane": plane, "entities": entities, "constraints": []},
    }


def _circle(d: float, x: float = 0.0) -> dict[str, Any]:
    centre = {"x": x, "y": 0.0}
    return {"id": "c", "kind": "circle", "center": centre, "radius": d / 2}


def _extrude(sketch: int, distance: float, operation: str) -> dict[str, Any]:
    return {
        "type": "extrude",
        "version": 1,
        "params": {
            "profile": {"kind": "feature", "feature_id": str(uuid.UUID(int=sketch))},
            "distance_mm": distance,
            "operation": operation,
            "direction": "normal" if operation == "add" else "reverse",
        },
    }


def _block(
    bore: float | None,
    *,
    thread: tuple[float, float] | None = None,
    depth: float = 20.0,
    pilot: float | None = None,
) -> list[EvaluatedFeatureInput]:
    """The block, its hole a Hole feature when it is tapped (*thread* is its
    nominal and pitch) and a plain cut otherwise; *pilot* goes on through."""
    corners = [(-20.0, -20.0), (20.0, -20.0), (20.0, 20.0), (-20.0, 20.0)]
    square = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": dict(zip("xy", corners[i], strict=True)),
            "end": dict(zip("xy", corners[(i + 1) % 4], strict=True)),
        }
        for i in range(4)
    ]
    rows: list[tuple[int, dict[str, Any]]] = [
        (11, _sketch(square, None)),
        (12, _extrude(11, TOP, "add")),
    ]
    top_plane = {
        "type": "datum",
        "version": 1,
        "params": {"kind": "offset", "base": "XY", "offset_mm": TOP},
    }
    rows.append((90, top_plane))
    if bore is not None and thread is None:
        rows += [(13, _sketch([_circle(bore)], TOP)), (14, _extrude(13, depth, "cut"))]
    if bore is not None and thread is not None:
        face = {
            "kind": "subshape",
            "subshape_type": "face",
            "feature_id": str(uuid.UUID(int=12)),
            "selector": {
                "selector_version": 1,
                "signature": {
                    "subshape_type": "face",
                    "surface": "plane",
                    "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
                    "centroid": {"x": 0.0, "y": 0.0, "z": TOP},
                    "area_mm2": 1600.0,
                },
            },
        }
        hole = {
            "type": "hole",
            "version": 1,
            "params": {
                "face": face,
                "position": {"x": 0.0, "y": 0.0, "z": TOP},
                "diameter_mm": bore,
                "depth": {"kind": "blind", "depth_mm": depth}
                if depth < TOP
                else {"kind": "through_all"},
                "thread": {
                    "standard": "iso_metric",
                    "nominal_diameter_mm": thread[0],
                    "pitch_mm": thread[1],
                },
            },
        }
        rows.append((14, hole))
    if pilot is not None:
        rows += [(15, _sketch([_circle(pilot)], TOP)), (16, _extrude(15, TOP, "cut"))]
    return [
        EvaluatedFeatureInput.model_validate(
            {"id": str(uuid.UUID(int=n)), "feature": feature}
        )
        for n, feature in rows
    ]


def _fastener(
    spec: FastenerSpec, instance_id: uuid.UUID, placement: Placement
) -> EvaluatedInstance:
    """A library fastener. Its shank is one sketch or extrude number, so a
    length the fixture does not hold is the fixture's screw made longer."""
    row = next(
        r
        for r in ROWS
        if (r["spec"]["kind"], r["spec"]["size"]) == (spec.kind, spec.size)
    )
    text = json.dumps(row["request"]["features"])
    if spec.length_mm is not None:
        shortest = row["spec"]["length_mm"]
        text = text.replace(f'"y": {-shortest}', f'"y": {-spec.length_mm}')
        text = text.replace(
            f'"distance_mm": {shortest}', f'"distance_mm": {spec.length_mm}'
        )
    features = [EvaluatedFeatureInput.model_validate(f) for f in json.loads(text)]
    return EvaluatedInstance(
        instance_id=instance_id,
        part_key=f"{spec.kind}-{spec.size}-{spec.length_mm}@tip",
        features=features,
        placement=placement,
        grounded=True,
        fastener=fastener_info(spec),
    )


def _at(x: float = 0.0, z: float = TOP) -> Placement:
    return Placement(position=Vec3(x=x, y=0.0, z=z))


def _cap(size: str = "m6", length: float = 12.0) -> FastenerSpec:
    return FastenerSpec.model_validate(
        {"kind": "socket_head_cap_screw", "size": size, "length_mm": length}
    )


def _check(
    block: list[EvaluatedFeatureInput] | None, *fasteners: EvaluatedInstance
) -> InterferenceResult:
    plate = (
        []
        if block is None
        else [
            EvaluatedInstance(
                instance_id=BLOCK, part_key="block@tip", features=block, grounded=True
            )
        ]
    )
    return check_interference(
        EvaluateAssemblyRequest(
            assembly_id=uuid.UUID(int=9), version=1, instances=[*plate, *fasteners]
        )
    )


@pytest.mark.parametrize(
    ("bore", "thread"),
    [
        (5.0, (6.0, 1.0)),  # tapped M6 by the Hole feature
        (5.4, (6.0, 1.0)),  # its callout holds at any bore the feature allows
        (5.0, None),  # drawn at tap size, no callout
        (4.917, None),  # the ends of the 6H range
        (5.153, None),
    ],
)
def test_a_screw_in_its_own_thread_is_an_engagement(
    bore: float, thread: tuple[float, float] | None
) -> None:
    result = _check(_block(bore, thread=thread), _fastener(_cap(), SCREW, _at()))
    assert result.clashes == []
    (pair,) = result.engagements
    assert (pair.instance_a, pair.instance_b) == (BLOCK, SCREW)
    assert pair.overlap_volume_mm3 == pytest.approx(_tube(6.0, bore, 12.0), rel=1e-9)


@pytest.mark.parametrize(
    ("block", "spec", "at", "volume"),
    [
        # No hole: the whole shank.
        (_block(None), _cap(), _at(), _tube(6, 0, 12)),
        # A clearance hole too small, and a hole too large to cut a thread in.
        (_block(5.8), _cap(), _at(), _tube(6, 5.8, 12)),
        (_block(4.5), _cap(), _at(), _tube(6, 4.5, 12)),
        # Another size's ISO 273 clearance hole, though in the 6H range: M8's in
        # M10's, M4's in M5's and M3's in M4's.
        (_block(8.4), _cap("m10", 16.0), _at(), _tube(10, 8.4, 16)),
        (_block(4.3), _cap("m5"), _at(), _tube(5, 4.3, 12)),
        (_block(3.4), _cap("m4"), _at(), _tube(4, 3.4, 12)),
        # Tapped for something else: M6 fine, M10 fine at a bore that would
        # suit M10 coarse, and an M5 hole an M6 is forced in.
        (_block(5.25, thread=(6, 0.75)), _cap(), _at(), _tube(6, 5.25, 12)),
        (
            _block(8.66, thread=(10, 1.25)),
            _cap("m10", 16.0),
            _at(),
            _tube(10, 8.66, 16),
        ),
        (_block(4.2, thread=(5, 0.8)), _cap(), _at(), _tube(6, 4.2, 12)),
        # Tapped too shallow: the tip is in solid metal for 4 mm.
        (
            _block(5.0, thread=(6, 1), depth=8.0),
            _cap(),
            _at(),
            _tube(6, 5, 8) + _tube(6, 0, 4),
        ),
        # Tapped 8 deep over a smaller pilot the screw is too long for.
        (
            _block(5.0, thread=(6, 1), depth=8.0, pilot=4.0),
            _cap(),
            _at(),
            _tube(6, 5, 8) + _tube(6, 4, 4),
        ),
        # The head driven 1 mm into the face.
        (
            _block(5.0, thread=(6, 1)),
            _cap(),
            _at(z=TOP - 1.0),
            _tube(6, 5, 12) + _tube(10, 6, 1) + _tube(6, 5, 1),
        ),
        # Threaded over its last 24 mm: the first 11 of an M6 x 35 are plain.
        (_block(5.0, thread=(6, 1)), _cap(length=35.0), _at(), _tube(6, 5, 20)),
    ],
    ids=[
        "no-hole",
        "tight-clearance",
        "undersize",
        "m8-clearance",
        "m4-clearance",
        "m3-clearance",
        "fine-thread",
        "fine-thread-at-coarse-bore",
        "m5-thread",
        "too-shallow",
        "pilot-too-small",
        "head-in-face",
        "plain-shank",
    ],
)
def test_a_real_clash_with_a_fastener_stays_a_clash(
    block: list[EvaluatedFeatureInput],
    spec: FastenerSpec,
    at: Placement,
    volume: float,
) -> None:
    result = _check(block, _fastener(spec, SCREW, at))
    assert result.engagements == []
    (pair,) = result.clashes
    assert not pair.unresolved
    assert pair.overlap_volume_mm3 == pytest.approx(volume, rel=1e-6)


@pytest.mark.parametrize("off", [0.02, 0.4])
def test_a_screw_off_its_holes_axis_is_a_clash(off: float) -> None:
    result = _check(_block(5.0, thread=(6, 1)), _fastener(_cap(), SCREW, _at(x=off)))
    assert (len(result.clashes), result.engagements) == (1, [])


def test_a_screw_in_a_clearance_hole_is_neither() -> None:
    result = _check(_block(6.6), _fastener(_cap(), SCREW, _at()))
    assert (result.clashes, result.engagements) == ([], [])


def _bolted(nut: str, z: float = -10.0) -> InterferenceResult:
    """An M6 x 12 cap screw standing in the air with a nut *z* below its seat."""
    return _check(
        None,
        _fastener(_cap(), SCREW, _at(z=0.0)),
        _fastener(
            FastenerSpec.model_validate({"kind": "hex_nut", "size": nut}),
            NUT,
            _at(z=z),
        ),
    )


def test_a_nut_on_its_screw_is_an_engagement_and_a_wrong_nut_is_not() -> None:
    right = _bolted("m6")
    assert right.clashes == []
    assert right.engagements[0].overlap_volume_mm3 == pytest.approx(
        _tube(6.0, 4.917, 5.2), rel=1e-9
    )
    wrong = _bolted("m5")
    assert (len(wrong.clashes), wrong.engagements) == (1, [])


def test_a_nut_run_up_into_the_head_is_a_clash() -> None:
    assert len(_bolted("m6", z=-4.2).clashes) == 1  # 1 mm into the head


def _spec(kind: FastenerKind, size: FastenerSize) -> FastenerSpec:
    lengths = standard_lengths(kind, size)
    return FastenerSpec(kind=kind, size=size, length_mm=lengths[0] if lengths else None)


@pytest.mark.parametrize("washer", PLAIN_WASHER)
@pytest.mark.parametrize("size", THREADS)
@pytest.mark.parametrize("kind", ["socket_head_cap_screw", "hex_bolt"])
def test_a_screw_too_big_for_a_washer_is_a_clash(
    kind: FastenerKind, size: FastenerSize, washer: FastenerSize
) -> None:
    """Every size in every washer, a millimetre under the head: some washers'
    bores (8.4, 4.3) are in a bigger thread's 6H range."""
    result = _check(
        None,
        _fastener(_spec(kind, size), SCREW, _at(z=0.0)),
        _fastener(_spec("plain_washer", washer), NUT, _at(z=-4.0)),
    )
    dims, d = PLAIN_WASHER[washer], THREADS[size].d
    metal = _tube(min(d, dims.d2), dims.d1, dims.h)
    assert result.engagements == []
    assert [pair.overlap_volume_mm3 for pair in result.clashes] == (
        [pytest.approx(metal, rel=1e-6)] if d > dims.d1 else []
    )


@pytest.mark.parametrize("washer", PLAIN_WASHER)
@pytest.mark.parametrize("nut", THREADS)
def test_a_nut_sunk_in_a_washer_is_a_clash(
    nut: FastenerSize, washer: FastenerSize
) -> None:
    result = _check(
        None,
        _fastener(_spec("hex_nut", nut), SCREW, _at(z=0.0)),
        _fastener(_spec("plain_washer", washer), NUT, _at(z=0.2)),
    )
    assert result.engagements == []
    # Clear only if the nut drops through the washer, or the washer into the nut.
    across_corners = HEX_NUT[nut].s / math.cos(math.pi / 6)
    dims = PLAIN_WASHER[washer]
    clear = dims.d1 > across_corners or dims.d2 < THREADS[nut].minor_min
    assert len(result.clashes) == (0 if clear else 1)


def test_a_hole_tapped_at_a_clearance_size_is_still_tapped() -> None:
    result = _check(
        _block(8.4, thread=(10, 1.5)), _fastener(_cap("m10", 16.0), SCREW, _at())
    )
    assert (result.clashes, len(result.engagements)) == ([], 1)


@pytest.mark.parametrize("rod", [6.0, 5.9])
def test_a_nut_on_a_rod_that_is_no_library_screw_is_a_clash(rod: float) -> None:
    """A dowel and a threaded rod modelled by hand look the same (BACKLOG)."""
    pin = [
        EvaluatedFeatureInput.model_validate(
            {"id": str(uuid.UUID(int=n)), "feature": feature}
        )
        for n, feature in (
            (11, _sketch([_circle(rod)], None)),
            (12, _extrude(11, TOP, "add")),
        )
    ]
    result = _check(pin, _fastener(_spec("hex_nut", "m6"), NUT, _at(z=8.0)))
    assert (len(result.clashes), result.engagements) == (1, [])


def test_an_overlap_the_second_boolean_does_not_find_is_a_clash(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The probe measured an overlap, so an empty answer here is a fault."""

    def nothing(*_: object, **__: object) -> None:
        return None

    real = thread_engagement.is_thread_engagement

    def blind(threaded: BodyShape, other: BodyShape, *rest: Any) -> bool:
        monkeypatch.setattr(type(threaded), "intersect", nothing)
        try:
            return real(threaded, other, *rest)
        finally:
            monkeypatch.undo()

    monkeypatch.setattr(engagement, "is_thread_engagement", blind)
    result = _check(_block(5.0, thread=(6, 1)), _fastener(_cap(), SCREW, _at()))
    assert (len(result.clashes), result.engagements) == (1, [])


def test_a_jointed_screw_seats_head_up_and_engages_at_any_angle() -> None:
    """The whole path of an insert: a tilted block, the hole's rim, the seat."""
    half = math.radians(35.0) / 2.0
    tilt = Placement(
        position=Vec3(x=7.0, y=-3.0, z=11.0),
        orientation=Quat(x=math.sin(half), y=0.0, z=0.0, w=math.cos(half)),
    )
    block = EvaluatedInstance(
        instance_id=BLOCK,
        part_key="block@tip",
        features=_block(5.0, thread=(6, 1)),
        placement=tilt,
        grounded=True,
    )
    spec = _cap()
    screw = _fastener(spec, SCREW, _at(x=50.0)).model_copy(update={"grounded": False})
    seam = Vec3(x=2.5, y=0.0, z=TOP)
    rim = {
        "instance_id": str(BLOCK),
        "kind": "circle_centre",
        "signature": {
            "curve": "circle",
            "end_a": seam.model_dump(),
            "end_b": seam.model_dump(),
            "midpoint": {"x": -2.5, "y": 0.0, "z": TOP},
            "length_mm": 5.0 * math.pi,
        },
    }
    joint = JointMate.model_validate(
        {
            "motion": "rigid",
            "a": rim,
            "b": seat_origin(spec, SCREW).model_dump(mode="json"),
        }
    )
    result = check_interference(
        EvaluateAssemblyRequest.model_validate(
            {
                "assembly_id": str(uuid.UUID(int=9)),
                "version": 1,
                "instances": [block, screw],
                "mates": [
                    {
                        "mate_id": str(uuid.UUID(int=8)),
                        "order_index": 0,
                        "mate": joint.model_dump(mode="json"),
                    }
                ],
            }
        )
    )
    assert (result.status, result.mate_errors) == ("well_constrained", [])
    assert result.clashes == []
    # Head up: had it gone in head first, the head would fill the block.
    assert result.engagements[0].overlap_volume_mm3 == pytest.approx(
        _tube(6.0, 5.0, 12.0), rel=1e-6
    )


def test_a_nested_screw_is_still_a_fastener() -> None:
    inner = EvaluateAssemblyRequest(
        assembly_id=uuid.UUID(int=7),
        version=1,
        instances=[_fastener(_cap(), SCREW, _at())],
    )
    sub = EvaluatedInstance(
        instance_id=uuid.UUID(int=5),
        part_key="sub@tip",
        features=[],
        grounded=True,
        sub_assembly=inner,
    )
    result = _check(_block(5.0, thread=(6, 1)), sub)
    assert (result.clashes, len(result.engagements)) == ([], 1)


def test_without_the_fastener_field_every_overlap_is_a_clash() -> None:
    """A hand-modelled screw says nothing about its thread (BACKLOG)."""
    screw = _fastener(_cap(), SCREW, _at()).model_copy(update={"fastener": None})
    result = _check(_block(5.0, thread=(6, 1)), screw)
    assert (len(result.clashes), result.engagements) == (1, [])


def test_the_block_builds() -> None:
    from geometry.harness import build_model_solid

    solid = build_model_solid(
        EvaluateTreeRequest(
            part_id=BLOCK,
            tree_version=1,
            features=_block(5.0, thread=(6, 1), depth=8.0, pilot=4.0),
            linear_deflection=0.1,
        )
    )
    assert solid.volume == pytest.approx(
        32000.0 - _tube(5, 0, 8) - _tube(4, 0, 12), rel=1e-9
    )
