"""The place of a component started on a face, and where that stands."""

import itertools
import math
import uuid

import pytest
from loft_wire.assemblies import MateFaceRef
from loft_wire.component_hold import (
    ComponentHold,
    ComponentStart,
    same_hold,
    standing,
    start_place,
)
from loft_wire.geometry import Vec3
from loft_wire.placement import IDENTITY_PLACEMENT, Placement, Quat
from loft_wire.signatures import PlanarFaceSignature
from pydantic import ValidationError

V = tuple[float, float, float]


def _face(n: V) -> PlanarFaceSignature:
    return PlanarFaceSignature(
        surface="plane",
        normal=Vec3(x=n[0], y=n[1], z=n[2]),
        centroid=Vec3(x=1.0, y=2.0, z=3.0),
        area_mm2=10.0,
    )


def _turn(q: Quat, v: V) -> V:
    """*v* turned by *q*, by its matrix."""
    x, y, z, w = q.x, q.y, q.z, q.w
    rows = (
        (1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)),
        (2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)),
        (2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)),
    )
    a, b, c = (sum(r * p for r, p in zip(row, v, strict=True)) for row in rows)
    return a, b, c


@pytest.mark.parametrize(
    ("normal", "x", "y"),
    [
        ((0, 0, 1), (1, 0, 0), (0, 1, 0)),
        ((0, 0, -1), (1, 0, 0), (0, -1, 0)),
        ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
        ((-1, 0, 0), (0, -1, 0), (0, 0, 1)),
        ((0, 1, 0), (-1, 0, 0), (0, 0, 1)),
        ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
    ],
)
def test_the_sketch_stands_upright_on_each_side_of_a_box(normal: V, x: V, y: V) -> None:
    place = start_place(_face(normal))
    assert place.position == Vec3(x=1.0, y=2.0, z=3.0)
    assert _turn(place.orientation, (1, 0, 0)) == pytest.approx(x, abs=1e-12)
    assert _turn(place.orientation, (0, 1, 0)) == pytest.approx(y, abs=1e-12)


def test_z_is_straight_out_of_any_face() -> None:
    steps = (-1.0, -0.3, -0.01, 0.0, 0.01, 0.3, 1.0)
    for n in itertools.product(steps, steps, steps):
        length = math.hypot(*n)
        if length == 0:
            continue
        q = start_place(_face(n)).orientation
        assert math.hypot(q.x, q.y, q.z, q.w) == pytest.approx(1.0, abs=1e-12)
        out = tuple(c / length for c in n)
        assert _turn(q, (0, 0, 1)) == pytest.approx(out, abs=1e-12)


def test_standing_composes_the_two_places() -> None:
    half = math.sqrt(0.5)
    host = Placement(
        position=Vec3(x=100.0, y=0.0, z=0.0),
        orientation=Quat(x=0.0, y=0.0, z=half, w=half),
    )
    place = start_place(_face((1, 0, 0)))
    stands = standing(host, place)
    at = stands.position
    assert (at.x, at.y, at.z) == pytest.approx((98.0, 1.0, 3.0))
    # The host is turned a quarter, so its +X face looks along +Y.
    assert _turn(stands.orientation, (0, 0, 1)) == pytest.approx((0, 1, 0), abs=1e-12)
    assert standing(IDENTITY_PLACEMENT, place) == place


def test_two_holds_are_the_same_wherever_the_component_was_last() -> None:
    face = MateFaceRef(instance_id=uuid.UUID(int=1), signature=_face((1, 0, 0)))
    hold = ComponentHold(
        face=face, host_part_id=uuid.UUID(int=2), place=IDENTITY_PLACEMENT
    )
    moved = hold.model_copy(update={"place": start_place(_face((1, 0, 0)))})
    assert same_hold(hold, moved)
    assert not same_hold(hold, hold.model_copy(update={"gap_mm": 1.0}))


@pytest.mark.parametrize(
    ("normal", "turn", "x"),
    [((0, 0, 0), 1.0, 0.0), ((0, 0, 1), 0.0, 0.0), ((0, 0, 1), 1.0, math.inf)],
)
def test_a_start_without_a_direction_or_a_place_is_refused(
    normal: V, turn: float, x: float
) -> None:
    with pytest.raises(ValidationError):
        ComponentStart(
            face=MateFaceRef(instance_id=uuid.UUID(int=1), signature=_face(normal)),
            host_placement=Placement(
                position=Vec3(x=x, y=0.0, z=0.0),
                orientation=Quat(x=0.0, y=0.0, z=0.0, w=turn),
            ),
        )
