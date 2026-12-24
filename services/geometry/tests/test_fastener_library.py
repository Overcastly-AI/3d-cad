"""Every size of the fastener library, against closed forms (FASTENER-LIBRARY).

``fixtures/fastener_sizes.json.gz`` holds the ``loft.fastener`` 1.0.0 expansion
of each type in each size, and five goldens hold one of each type
(``packages/loft-plugins/tests/test_fastener.py`` pins all of them to the
plugin; geometry never imports plugins). Volume, area and centroid are derived
here by hand from the dimension table alone, never recorded from the kernel.
"""

import gzip
import json
import math
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from build123d import Solid
from geometry.assembly.joint_origins import resolve_joint_origin
from geometry.harness import build_model_solid
from loft_wire.fasteners import (
    COUNTERSUNK,
    HEX_BOLT,
    HEX_NUT,
    PLAIN_WASHER,
    SOCKET_HEAD,
    STANDARDS,
    THREADS,
    FastenerKind,
    FastenerSpec,
    designation,
    height_above_seat,
    seat_origin,
)
from loft_wire.features import EvaluateTreeRequest
from pydantic import ValidationError

TESTS = Path(__file__).resolve().parent
GOLDENS = TESTS.parent / "goldens"
ROWS: list[dict[str, Any]] = json.loads(
    gzip.decompress((TESTS / "fixtures" / "fastener_sizes.json.gz").read_bytes())
)
SPECS = [FastenerSpec.model_validate(row["spec"]) for row in ROWS]

GOLDEN_SPECS = {
    "fastener-iso4762-m6x20": FastenerSpec(
        kind="socket_head_cap_screw", size="m6", length_mm=20.0
    ),
    "fastener-iso10642-m6x20": FastenerSpec(
        kind="countersunk_screw", size="m6", length_mm=20.0
    ),
    "fastener-iso4017-m8x30": FastenerSpec(kind="hex_bolt", size="m8", length_mm=30.0),
    "fastener-iso4032-m6": FastenerSpec(kind="hex_nut", size="m6"),
    "fastener-iso7089-m6": FastenerSpec(kind="plain_washer", size="m6"),
}


@dataclass(frozen=True)
class Truth:
    volume: float
    area: float
    z: float
    """Centroid height; every fastener is symmetric about Z."""


def _disc(d: float) -> float:
    return math.pi * d * d / 4.0


def _hex_area(s: float) -> float:
    return math.sqrt(3.0) / 2.0 * s * s


@dataclass(frozen=True)
class _Corners:
    """What one 30 degree cone turns off a hexagon s across flats: the cone
    meets the end face on the circle r = a = 0.95 s / 2 and drops by
    t (r - a), t = tan 30, outside it. A sixth of the hexagon either side of a
    flat's middle is 0 <= f <= 30 deg, a <= r <= (s/2) sec f, twelve times."""

    volume: float
    #: Moment of that volume about the end face: the integral of depth^2 / 2.
    moment: float
    #: Lost from the six flats.
    flats: float
    #: The cone's own area.
    cone: float
    #: The circle left on the end face.
    top: float


def _corners(s: float) -> _Corners:
    h, a, t = s / 2.0, 0.95 * s / 2.0, math.tan(math.pi / 6.0)
    # Integrals of sec^n over [0, 30 deg], n = 2, 3, 4.
    sec = 1.0 / math.cos(math.pi / 6.0)
    s2, s3, s4 = t, (sec * t + math.asinh(t)) / 2.0, t + t**3 / 3.0
    f = math.pi / 6.0
    volume = 12 * t * (h**3 * s3 / 3 - a * h**2 * s2 / 2 + a**3 * f / 6)
    squared = (
        h**4 * s4 / 4 - 2 * a * h**3 * s3 / 3 + a**2 * h**2 * s2 / 2 - a**4 * f / 12
    )
    # Along a flat, y = h tan f and r = h sec f.
    flats = 12 * t * (h * h * s3 - a * h * t)
    return _Corners(
        volume=volume,
        moment=12 * t * t * squared / 2,
        flats=flats,
        cone=(_hex_area(s) - math.pi * a * a) * sec,
        top=math.pi * a * a,
    )


def truth(spec: FastenerSpec) -> Truth:
    thread = THREADS[spec.size]
    length = spec.length_mm or 0.0
    if spec.kind == "socket_head_cap_screw":
        q = SOCKET_HEAD[spec.size]
        parts = [
            (_disc(thread.d) * length, -length / 2),
            (_disc(q.dk) * q.k, q.k / 2),
            (-_hex_area(q.s) * q.t, q.k - q.t / 2),
        ]
        # Two discs of the head (the shank's end stands in for the hole it
        # leaves in the seat), two walls, and the socket's six walls; its
        # floor stands in for its mouth.
        area = (
            2 * _disc(q.dk)
            + math.pi * (q.dk * q.k + thread.d * length)
            + 2 * math.sqrt(3.0) * q.s * q.t
        )
    elif spec.kind == "countersunk_screw":
        c, r = COUNTERSUNK[spec.size], thread.d / 2.0
        big = c.dk / 2.0
        # A cone from radius R at z = 0 down to r at z = -k, its centroid
        # (R^2 + 2Rr + 3r^2) / 4(R^2 + Rr + r^2) of its height below the top.
        cone = big * big + big * r + r * r
        low = c.k * (big * big + 2 * big * r + 3 * r * r) / (4 * cone)
        parts = [
            (math.pi * c.k * cone / 3, -low),
            (_disc(thread.d) * (length - c.k), -(length + c.k) / 2),
            (-_hex_area(c.s) * c.t, -c.t / 2),
        ]
        # The top (the socket's floor stands in for its mouth), the cone's
        # side, the shank and its end, and the socket's six walls.
        area = (
            _disc(c.dk)
            + math.pi * (big + r) * math.hypot(big - r, c.k)
            + math.pi * thread.d * (length - c.k)
            + _disc(thread.d)
            + 2 * math.sqrt(3.0) * c.s * c.t
        )
    elif spec.kind == "hex_bolt":
        b, cut = HEX_BOLT[spec.size], _corners(HEX_BOLT[spec.size].s)
        parts = [
            (_disc(thread.d) * length, -length / 2),
            (_hex_area(b.s) * b.k, b.k / 2),
            (-cut.volume, b.k - cut.moment / cut.volume),
        ]
        area = (
            _hex_area(b.s)
            + 2 * math.sqrt(3.0) * b.s * b.k
            - cut.flats
            + cut.cone
            + cut.top
            + math.pi * thread.d * length
        )
    elif spec.kind == "hex_nut":
        n, cut = HEX_NUT[spec.size], _corners(HEX_NUT[spec.size].s)
        bore = thread.minor_min
        parts = [((_hex_area(n.s) - _disc(bore)) * n.m - 2 * cut.volume, n.m / 2)]
        area = (
            2 * (cut.cone + cut.top - _disc(bore))
            + 2 * math.sqrt(3.0) * n.s * n.m
            - 2 * cut.flats
            + math.pi * bore * n.m
        )
    else:
        w = PLAIN_WASHER[spec.size]
        parts = [((_disc(w.d2) - _disc(w.d1)) * w.h, w.h / 2)]
        area = 2 * (_disc(w.d2) - _disc(w.d1)) + math.pi * (w.d1 + w.d2) * w.h
    volume = sum(v for v, _ in parts)
    return Truth(volume, area, sum(v * z for v, z in parts) / volume)


@pytest.mark.parametrize(
    ("spec", "row"), list(zip(SPECS, ROWS, strict=True)), ids=map(designation, SPECS)
)
def test_every_size_is_the_solid_its_table_row_describes(
    spec: FastenerSpec, row: dict[str, Any]
) -> None:
    body = build_model_solid(EvaluateTreeRequest.model_validate(row["request"]))
    assert isinstance(body, Solid) and body.is_valid
    expected = truth(spec)
    assert body.volume == pytest.approx(expected.volume, abs=1e-6)
    assert body.area == pytest.approx(expected.area, abs=1e-6)
    box = body.bounding_box()
    assert pytest.approx(-(spec.length_mm or 0.0), abs=1e-6) == box.min.Z
    assert pytest.approx(height_above_seat(spec.kind, spec.size), abs=1e-6) == box.max.Z

    # The seat circle a joint is made to resolves, and faces out of the seat, so
    # it meets the face around a hole with the head standing off it.
    frame = resolve_joint_origin(body, seat_origin(spec, uuid.UUID(int=1)))
    assert (frame.origin.x, frame.origin.y, frame.origin.z) == pytest.approx(
        (0.0, 0.0, 0.0), abs=1e-9
    )
    assert (frame.z.x, frame.z.y, frame.z.z) == pytest.approx(
        (0.0, 0.0, -1.0), abs=1e-9
    )


def test_all_35_are_covered() -> None:
    assert len({designation(spec).split(" x")[0] for spec in SPECS}) == 35


@pytest.mark.parametrize("name", GOLDEN_SPECS)
def test_the_golden_is_the_closed_form(name: str) -> None:
    pinned = json.loads((GOLDENS / name / "expected.json").read_text())
    expected = truth(GOLDEN_SPECS[name])
    properties = pinned["properties"]
    assert properties["volume"] == pytest.approx(expected.volume, abs=1e-9)
    assert properties["surface_area"] == pytest.approx(expected.area, abs=1e-9)
    assert properties["centroid"]["z"] == pytest.approx(expected.z, abs=1e-9)


@pytest.mark.parametrize("kind", STANDARDS)
def test_a_length_the_standard_does_not_list_is_refused_in_plain_words(
    kind: FastenerKind, jargon_in: Callable[[str], list[str]]
) -> None:
    with pytest.raises(ValidationError) as refused:
        FastenerSpec(kind=kind, size="m6", length_mm=1234.0)
    message = str(refused.value.errors()[0]["msg"])
    assert "M6" in message or "has no length" in message
    assert jargon_in(message) == []
