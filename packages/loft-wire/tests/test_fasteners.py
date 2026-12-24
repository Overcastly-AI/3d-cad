"""The fastener table, pinned (FASTENER-LIBRARY, RESEARCH §36).

Every number is written out again here, read a second time from the sources
``loft_wire.fasteners`` names, so an accidental edit of either copy fails.
"""

import math

import pytest
from loft_wire.fasteners import (
    COUNTERSUNK,
    HEX_BOLT,
    HEX_NUT,
    PLAIN_WASHER,
    SOCKET_HEAD,
    THREADS,
    FastenerKind,
    FastenerSize,
    FastenerSpec,
    countersunk_stand_off,
    designation,
    fastener_catalog,
    fastener_info,
    fastener_inputs,
    fastener_thread,
    head_width,
    spec_of_inputs,
    standard_lengths,
)
from pydantic import ValidationError

SIZES: tuple[FastenerSize, ...] = ("m3", "m4", "m5", "m6", "m8", "m10", "m12")


def test_iso_4762() -> None:
    assert list(SOCKET_HEAD) == list(SIZES)
    rows = [(q.dk, q.k, q.s, q.t, q.b) for q in SOCKET_HEAD.values()]
    assert rows == [
        (5.5, 3, 2.5, 1.3, 18),
        (7, 4, 3, 2, 20),
        (8.5, 5, 4, 2.5, 22),
        (10, 6, 5, 3, 24),
        (13, 8, 6, 4, 28),
        (16, 10, 8, 5, 32),
        (18, 12, 10, 6, 36),
    ]
    # The head is as tall as the thread is wide, at every size.
    assert all(q.k == THREADS[size].d for size, q in SOCKET_HEAD.items())


def test_iso_10642() -> None:
    assert list(COUNTERSUNK) == list(SIZES)
    rows = [(q.dk, q.dk_min, q.k, q.s, q.t, q.b) for q in COUNTERSUNK.values()]
    assert rows == [
        (6.72, 5.54, 1.86, 2, 1.1, 18),
        (8.96, 7.53, 2.48, 2.5, 1.5, 20),
        (11.2, 9.43, 3.1, 3, 1.9, 22),
        (13.44, 11.34, 3.72, 4, 2.2, 24),
        (17.92, 15.24, 4.96, 5, 3, 28),
        (22.4, 19.22, 6.2, 6, 3.6, 32),
        (26.88, 23.12, 7.44, 8, 4.3, 36),
    ]
    for size, q in COUNTERSUNK.items():
        d, pitch = THREADS[size].d, THREADS[size].pitch
        # The table is one 90 degree cone from dk down to the thread, and dk is
        # 2.24 d throughout.
        assert q.k == pytest.approx((q.dk - d) / 2, abs=1e-9)
        assert q.dk == pytest.approx(2.24 * d, abs=1e-9)
        # Threaded to the head up to the last length with no plain shank:
        # ls = l - b - 5P is listed from the next one.
        listed = standard_lengths("countersunk_screw", size)
        plain = next(n for n in listed if n > q.full_thread_to)
        assert plain - q.b - 5 * pitch > 0
        assert q.full_thread_to - q.b - 5 * pitch < plain - q.b - 5 * pitch


def test_a_countersunk_head_rests_on_its_cone() -> None:
    # Flush where the countersink is as wide as the head; 45 degree walls, so
    # half of any difference in diameter shows as height.
    assert countersunk_stand_off("m6", 13.44) == pytest.approx(0, abs=1e-12)
    assert countersunk_stand_off("m6", 12.44) == pytest.approx(0.5, abs=1e-12)
    assert countersunk_stand_off("m6", 14.44) == pytest.approx(-0.5, abs=1e-12)


def test_the_recess_each_head_needs() -> None:
    assert head_width("socket_head_cap_screw", "m6") == 10
    assert head_width("countersunk_screw", "m6") == 13.44
    assert head_width("plain_washer", "m6") == 12
    # Across the corners of a 10 mm hexagon.
    assert head_width("hex_bolt", "m6") == pytest.approx(11.547, abs=1e-3)
    assert head_width("hex_nut", "m6") == head_width("hex_bolt", "m6")


def test_iso_4017_and_4032() -> None:
    assert [(b.s, b.k) for b in HEX_BOLT.values()] == [
        (5.5, 2),
        (7, 2.8),
        (8, 3.5),
        (10, 4),
        (13, 5.3),
        (16, 6.4),
        (18, 7.5),
    ]
    # ISO 4032, not the older DIN 934, whose nuts are 4, 5, 6.5, 8 and 10 high
    # from M5 up.
    assert [(n.s, n.m) for n in HEX_NUT.values()] == [
        (5.5, 2.4),
        (7, 3.2),
        (8, 4.7),
        (10, 5.2),
        (13, 6.8),
        (16, 8.4),
        (18, 10.8),
    ]
    # One spanner fits a bolt and its nut.
    assert all(HEX_BOLT[size].s == HEX_NUT[size].s for size in SIZES)


def test_iso_7089() -> None:
    assert [(w.d1, w.d2, w.h) for w in PLAIN_WASHER.values()] == [
        (3.2, 7, 0.5),
        (4.3, 9, 0.8),
        (5.3, 10, 1),
        (6.4, 12, 1.6),
        (8.4, 16, 1.6),
        (10.5, 20, 2),
        (13, 24, 2.5),
    ]
    # A normal washer's bore is the fine clearance hole of ISO 273.
    assert all(PLAIN_WASHER[s].d1 == THREADS[s].clearance[0] for s in SIZES)


def test_threads_agree_with_their_own_geometry() -> None:
    assert [(t.d, t.pitch) for t in THREADS.values()] == [
        (3, 0.5),
        (4, 0.7),
        (5, 0.8),
        (6, 1),
        (8, 1.25),
        (10, 1.5),
        (12, 1.75),
    ]
    for t in THREADS.values():
        # ISO 68-1: D1 = d - (5/8) sqrt(3) P; ISO 965-1's 6H tolerance,
        # which the standard rounds to its own steps of up to 5 um.
        assert t.minor_min == pytest.approx(
            t.d - 0.625 * math.sqrt(3) * t.pitch, abs=6e-4
        )
        td1 = (
            230 * t.pitch**0.7 if t.pitch >= 1 else 433 * t.pitch - 190 * t.pitch**1.22
        )
        assert t.minor_max == pytest.approx(t.minor_min + td1 / 1000, abs=6e-3)
        assert t.d < t.clearance[0] < t.clearance[1] < t.clearance[2]


@pytest.mark.parametrize(
    ("kind", "ranges"),
    [
        (
            "socket_head_cap_screw",
            [(5, 30), (6, 40), (8, 50), (10, 60), (12, 80), (16, 100), (20, 120)],
        ),
        (
            "countersunk_screw",
            [(8, 30), (8, 40), (8, 50), (8, 60), (10, 80), (12, 100), (20, 100)],
        ),
        (
            "hex_bolt",
            [(6, 30), (8, 40), (10, 50), (12, 60), (16, 80), (20, 100), (25, 120)],
        ),
    ],
)
def test_the_lengths_each_standard_lists(
    kind: FastenerKind, ranges: list[tuple[float, float]]
) -> None:
    lengths = [standard_lengths(kind, size) for size in SIZES]
    assert [(row[0], row[-1]) for row in lengths] == ranges
    assert standard_lengths(kind, "m6")[-10:] == (
        *(16, 20, 25, 30, 35, 40, 45),
        *(50, 55, 60),
    )


def test_designations() -> None:
    cap = FastenerSpec(kind="socket_head_cap_screw", size="m6", length_mm=20)
    assert designation(cap) == "ISO 4762 M6 x 20"
    bolt = FastenerSpec(kind="hex_bolt", size="m10", length_mm=45)
    assert designation(bolt) == "ISO 4017 M10 x 45"
    assert designation(FastenerSpec(kind="hex_nut", size="m6")) == "ISO 4032 M6"
    assert designation(FastenerSpec(kind="plain_washer", size="m3")) == "ISO 7089 M3"


def test_a_length_off_the_list_is_refused() -> None:
    with pytest.raises(ValidationError, match="lists M6 in lengths of 10, 12"):
        FastenerSpec(kind="socket_head_cap_screw", size="m6", length_mm=22)
    with pytest.raises(ValidationError, match="lists M6 in lengths"):
        FastenerSpec(kind="hex_bolt", size="m6")
    with pytest.raises(ValidationError, match="a hex nut has no length"):
        FastenerSpec(kind="hex_nut", size="m6", length_mm=10)


def test_where_the_thread_is() -> None:
    """An M6 cap screw is threaded to the head up to 30; at 60 only its last
    24 mm are, so a tapped hole round the plain part above is a clash."""

    def span(kind: FastenerKind, length: float | None) -> tuple[float, float] | None:
        thread = fastener_thread(FastenerSpec(kind=kind, size="m6", length_mm=length))
        return None if thread is None else (thread.z_min_mm, thread.z_max_mm)

    assert span("socket_head_cap_screw", 30) == (-30, 0)
    assert span("socket_head_cap_screw", 35) == (-35, -11)
    assert span("socket_head_cap_screw", 60) == (-60, -36)
    assert span("hex_bolt", 60) == (-60, 0)
    assert span("hex_nut", None) == (0, 5.2)
    assert span("plain_washer", None) is None


def test_inputs_round_trip() -> None:
    for kind in ("socket_head_cap_screw", "hex_nut"):
        spec = FastenerSpec(
            kind=kind, size="m8", length_mm=25 if kind != "hex_nut" else None
        )
        assert spec_of_inputs(fastener_inputs(spec)) == spec
        assert fastener_info(spec).designation == designation(spec)
    assert spec_of_inputs({"kind": "rivet", "size": "m8", "length_mm": 1}) is None


def test_the_catalogue_lists_everything_once() -> None:
    catalog = fastener_catalog()
    assert [t.standard for t in catalog.types] == [
        "ISO 4762",
        "ISO 10642",
        "ISO 4017",
        "ISO 4032",
        "ISO 7089",
    ]
    assert all([s.size for s in t.sizes] == list(SIZES) for t in catalog.types)
    assert [h.size for h in catalog.holes] == list(SIZES)
