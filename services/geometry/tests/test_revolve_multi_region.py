# pyright: reportPrivateUsage=false, reportUnknownMemberType=false
"""REVOLVE-MULTI-PROFILE: several closed loops in one revolve, as Extrude takes.

The golden ``revolve-cut-two-grooves-shaft-d30x100`` pins the cut's solid; here
are the add, the new bodies, the face names and the refusals. Volumes are
Pappus on rectangles.
"""

import math
import uuid
from typing import Any

import pytest
from geometry.features import evaluate_tree
from geometry.kernel import measure_shape
from loft_wire.features import EvaluateTreeRequest

from .test_revolve import (
    REVOLVE_ID,
    REVOLVE_TOL,
    SKETCH_ID,
    _custom_sketch,
    _line,
    _post,
    _request,
    revolve_input,
)

SHAFT_SKETCH, SHAFT = uuid.UUID(int=0x51), uuid.UUID(int=0x52)
X_AXIS = {"kind": "origin_axis", "axis": "X"}


def _rect(
    prefix: str, x0: float, r0: float, x1: float, r1: float
) -> list[dict[str, Any]]:
    c = [(x0, r0), (x1, r0), (x1, r1), (x0, r1)]
    return [_line(f"{prefix}{i}", c[i], c[(i + 1) % 4]) for i in range(4)]


def _ring(x0: float, r0: float, x1: float, r1: float) -> float:
    return math.pi * (r1**2 - r0**2) * (x1 - x0)


def _revolve(sketch: uuid.UUID, revolve: uuid.UUID, **params: Any) -> dict[str, Any]:
    made = revolve_input(revolve, sketch)
    made["feature"]["params"].update({"axis": X_AXIS, **params})
    return made


def _shaft() -> list[dict[str, Any]]:
    return [
        _custom_sketch(SHAFT_SKETCH, _rect("s", 0, 0, 100, 15)),
        _revolve(SHAFT_SKETCH, SHAFT, operation="add"),
    ]


def _body_volumes(payload: dict[str, Any]) -> list[tuple[str, float]]:
    done = evaluate_tree(EvaluateTreeRequest.model_validate(payload))
    return [(str(i), measure_shape(b).volume) for i, b in done.bodies.items()]


def _volume(result: Any) -> float:
    assert [f.status for f in result.features] == ["ok"] * len(result.features)
    assert result.properties is not None
    return result.properties.volume


@pytest.mark.parametrize("scope", [None, "all"])
def test_two_grooves_are_one_cut(scope: str | None) -> None:
    grooves = [*_rect("a", 10, 13.5, 13, 17), *_rect("b", 60, 12, 66, 16)]
    cut = {"operation": "cut", **({"cut_bodies": scope} if scope else {})}
    result = _post(
        _request(
            [
                *_shaft(),
                _custom_sketch(SKETCH_ID, grooves),
                _revolve(SKETCH_ID, REVOLVE_ID, **cut),
            ]
        )
    )
    want = _ring(0, 0, 100, 15) - _ring(10, 13.5, 13, 15) - _ring(60, 12, 66, 15)
    assert _volume(result) == pytest.approx(want, abs=1e-8)


def test_two_collars_join_the_shaft() -> None:
    collars = [*_rect("a", 10, 14, 13, 17), *_rect("b", 60, 14, 66, 20)]
    result = _post(
        _request(
            [
                *_shaft(),
                _custom_sketch(SKETCH_ID, collars),
                _revolve(SKETCH_ID, REVOLVE_ID, operation="add"),
            ]
        )
    )
    want = _ring(0, 0, 100, 15) + _ring(10, 15, 13, 17) + _ring(60, 15, 66, 20)
    assert _volume(result) == pytest.approx(want, abs=1e-8)
    assert len(result.bodies) == 1


def test_new_body_makes_one_body_per_region_in_drawn_order() -> None:
    # The first drawn is the farther one: order follows drawing, not position.
    rings = [*_rect("a", 60, 5, 66, 10), *_rect("b", 10, 5, 12, 10)]
    request = _request(
        [
            _custom_sketch(SKETCH_ID, rings),
            _revolve(SKETCH_ID, REVOLVE_ID, operation="add"),
        ]
    )
    bodies = _body_volumes(request)
    assert [v for _, v in bodies] == pytest.approx(
        [_ring(60, 5, 66, 10), _ring(10, 5, 12, 10)], abs=REVOLVE_TOL
    )
    assert bodies[0][0] == str(REVOLVE_ID)
    assert _body_volumes(request) == bodies


def test_a_half_profile_on_its_centreline_revolves_beside_a_second_region() -> None:
    open_on_axis = _rect("a", 0, 0, 20, 8)[1:]  # three sides; the axis closes it
    sketch = _custom_sketch(
        SKETCH_ID,
        [
            *open_on_axis,
            _line("axis", (0.0, 0.0), (20.0, 0.0), construction=True),
            *_rect("b", 30, 5, 34, 9),
        ],
    )
    axis = {"kind": "sketch_line", "entity": "axis"}
    bodies = _body_volumes(
        _request([sketch, _revolve(SKETCH_ID, REVOLVE_ID, operation="add", axis=axis)])
    )
    assert [v for _, v in bodies] == pytest.approx(
        [_ring(0, 0, 20, 8), _ring(30, 5, 34, 9)], abs=REVOLVE_TOL
    )


@pytest.mark.parametrize(
    ("second", "params", "code"),
    [
        # Crossing regions: an add would fuse or overlap by drawing order.
        ((12, 14, 20, 19), {"operation": "add"}, "profile_unsupported"),
        # A collar clear of the shaft would float.
        ((60, 20, 66, 25), {"operation": "add"}, "join_off_body"),
        # A groove that removes nothing is named, not dropped.
        (
            (60, 20, 66, 25),
            {"operation": "cut", "cut_bodies": "all"},
            "cut_removed_nothing",
        ),
        # One region across the axis.
        ((60, -20, 66, -14), {"operation": "cut"}, "axis_intersects_profile"),
    ],
)
def test_refusals(
    second: tuple[float, float, float, float], params: dict[str, Any], code: str
) -> None:
    regions = [*_rect("a", 10, 13.5, 13, 17), *_rect("b", *second)]
    result = _post(
        _request(
            [
                *_shaft(),
                _custom_sketch(SKETCH_ID, regions),
                _revolve(SKETCH_ID, REVOLVE_ID, **params),
            ]
        )
    )
    error = result.features[-1].error
    assert error is not None and error.code == code


def test_a_spline_across_the_axis_is_refused() -> None:
    """Its ends are on one side; the curve between them is not."""
    bow = {
        "id": "s",
        "kind": "spline",
        "points": [{"x": x, "y": y} for x, y in ((0, 5), (10, -6), (20, 5))],
    }
    sketch = _custom_sketch(
        SKETCH_ID,
        [
            bow,
            _line("a", (20, 5), (20, 12)),
            _line("b", (20, 12), (0, 12)),
            _line("c", (0, 12), (0, 5)),
        ],
    )
    result = _post(_request([sketch, _revolve(SKETCH_ID, REVOLVE_ID, operation="add")]))
    error = result.features[-1].error
    assert error is not None and error.code == "axis_intersects_profile"
