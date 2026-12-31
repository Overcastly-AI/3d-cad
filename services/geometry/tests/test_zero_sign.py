"""Zero is written without a sign in the mesh and in STEP (``kernel/zero_sign.py``).

Two builds of one body may hold ``-0.`` and ``0.`` at the same place: a fillet
rewrites the sign on faces it does not touch. The files must not show it.
"""

import json
import re
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from build123d import (
    Box,
    Cylinder,
    Pos,
    Solid,
    Unit,
    export_gltf,  # pyright: ignore[reportUnknownVariableType]
)
from geometry.harness import build_model_solid, load_model_request
from geometry.kernel.export import export_step_bytes
from geometry.kernel.tessellate import (
    _build_glb,  # pyright: ignore[reportPrivateUsage]
    _read_accessor,  # pyright: ignore[reportPrivateUsage]
    _split_glb,  # pyright: ignore[reportPrivateUsage]
    tessellate_glb,
    unsigned_zeros,
)
from geometry.kernel.zero_sign import unsign_json_bounds

GOLDENS = Path(__file__).resolve().parents[1] / "goldens"
_NEGATIVE_ZERO = re.compile(rb"(?<![\w.])-0\.(?!\d)")


def _drilled() -> Solid:
    """A block about the origin with a bore: ``-0.`` in many places."""
    return (Box(40, 25, 10) - Pos(5, 0, 0) * Cylinder(4, 10)).solids()[0]


def _floats(glb: bytes) -> list[Any]:
    document, blob = _split_glb(glb)
    return [
        _read_accessor(document, blob, index)
        for index, accessor in enumerate(document["accessors"])
        if accessor["componentType"] == 5126
    ]


def _signed(values: Any) -> int:
    return int(np.count_nonzero((values == 0.0) & np.signbit(values)))


def test_the_mesh_differs_from_occts_only_in_the_sign_of_zero(tmp_path: Any) -> None:
    target = tmp_path / "raw.glb"
    assert export_gltf(_drilled(), target, unit=Unit.MM, binary=True)
    raw = target.read_bytes()
    ours = unsigned_zeros(raw)

    before, after = _floats(raw), _floats(ours)
    assert sum(map(_signed, before)) > 0, "nothing to test"
    assert sum(map(_signed, after)) == 0
    for old, new in zip(before, after, strict=True):
        assert np.array_equal(old, new)  # -0.0 == 0.0; every other value exact
    assert len(ours) == len(raw)
    assert _split_glb(ours)[0] == _split_glb(raw)[0]


@pytest.mark.parametrize("deflection", [0.1, 5.0], ids=["one per face", "fused"])
def test_a_published_mesh_has_no_negative_zero(deflection: float) -> None:
    glb, _ = tessellate_glb(_drilled(), deflection)
    assert sum(map(_signed, _floats(glb))) == 0
    for accessor in _split_glb(glb)[0]["accessors"]:
        for bound in (*accessor.get("min", ()), *accessor.get("max", ())):
            assert bound != 0 or not np.signbit(bound)


def test_interleaved_vertex_data_keeps_its_other_bytes() -> None:
    rows = np.zeros(2, dtype=[("p", "<f4", 3), ("tag", "<u4")])
    rows["p"] = [[-0.0, 1.0, -2.0], [0.5, -0.0, 0.0]]
    rows["tag"] = 0x80000000  # the bit pattern of -0.0, but not a float
    document = {
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 2, "type": "VEC3"}
        ],
        "bufferViews": [{"buffer": 0, "byteLength": 32, "byteStride": 16}],
    }
    _, blob = _split_glb(unsigned_zeros(_build_glb(document, rows.tobytes())))
    after = np.frombuffer(blob, dtype=rows.dtype)
    assert _signed(after["p"]) == 0
    assert np.array_equal(after["p"], rows["p"])
    assert np.array_equal(after["tag"], rows["tag"])


def test_only_bounds_lose_the_sign_in_the_json() -> None:
    text = rb'{"name":"a [-0,-0.0]","min":[-0.0,-0,-0.5],"max":[0,-1,-0]}'
    after = unsign_json_bounds(text)
    assert after == rb'{"name":"a [-0,-0.0]","min":[ 0.0, 0,-0.5],"max":[0,-1, 0]}'
    assert json.loads(after)["min"] == [0, 0, -0.5]


def test_step_has_no_negative_zero_and_writing_leaves_the_body_alone() -> None:
    body = _drilled()
    data = export_step_bytes(body)
    assert _NEGATIVE_ZERO.search(data) is None
    assert export_step_bytes(body) == data


def test_a_splines_knots_lose_the_sign_too() -> None:
    """A pipe's mitered ring has a 2D curve that ends at ``-0.``."""
    model = GOLDENS / "pipe-mitred-corners-ring-od20-t2-100x80x60" / "model.json"
    data = export_step_bytes(build_model_solid(load_model_request(model.read_text())))
    knots = re.findall(rb"B_SPLINE_CURVE_WITH_KNOTS\([^;]*;", data)
    assert any(re.search(rb",\s*0\.\)", one) for one in knots)
    assert _NEGATIVE_ZERO.search(data) is None
