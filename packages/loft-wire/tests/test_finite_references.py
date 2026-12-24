"""EDGE-REF-NAN: a picked edge or face with a NaN or infinite number is refused
when it is written, while the same reference still loads from a stored row."""

import copy
from typing import Any

import pytest
from loft_wire.assemblies import Mate, MateCreate
from loft_wire.drawings import Dimension, DimensionCreate
from loft_wire.features import AuthoredFeature, FeatureCreate, FeatureUpdate
from pydantic import BaseModel, TypeAdapter, ValidationError

ID_A = "00000000-0000-4000-8000-00000000000a"
ID_B = "00000000-0000-4000-8000-00000000000b"


def _v(x: float, y: float, z: float) -> dict[str, float]:
    return {"x": x, "y": y, "z": z}


FACE: dict[str, Any] = {
    "subshape_type": "face",
    "surface": "plane",
    "normal": _v(0, 0, 1),
    "centroid": _v(5, 5, 10),
    "area_mm2": 100.0,
}
EDGE: dict[str, Any] = {
    "subshape_type": "edge",
    "curve": "line",
    "end_a": _v(0, 0, 10),
    "end_b": _v(10, 0, 10),
    "midpoint": _v(5, 0, 10),
    "length_mm": 10.0,
    "adjacent_faces": [FACE, {**FACE, "normal": _v(0, -1, 0)}],
}


def _ref(kind: str, signature: dict[str, Any]) -> dict[str, Any]:
    return {
        "kind": "subshape",
        "feature_id": ID_A,
        "subshape_type": kind,
        "selector": {"selector_version": 1, "signature": signature},
    }


def _fillet(edge: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "fillet",
        "version": 1,
        "params": {
            "radius_mm": 2.0,
            "edges": {"kind": "edges", "refs": [_ref("edge", edge)]},
        },
    }


def _shell(face: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "shell",
        "version": 1,
        "params": {
            "thickness_mm": 2.0,
            "faces": {"kind": "faces", "refs": [_ref("face", face)]},
        },
    }


def _mate(face: dict[str, Any]) -> dict[str, Any]:
    side = {"kind": "face", "signature": face}
    return {
        "type": "coincident",
        "a": {**side, "instance_id": ID_A},
        "b": {**side, "instance_id": ID_B, "signature": FACE},
    }


def _dimension(edge: dict[str, Any]) -> dict[str, Any]:
    return {"type": "linear", "measurement": {"mode": "edge_length", "edge": edge}}


def _damaged(signature: dict[str, Any], path: list[Any], bad: float) -> dict[str, Any]:
    out = copy.deepcopy(signature)
    at: Any = out
    for key in path[:-1]:
        at = at[key]
    at[path[-1]] = bad
    return out


_BAD = [float("nan"), float("inf"), float("-inf"), 1e300]


def _requests(kind: str, signature: dict[str, Any]) -> list[tuple[Any, Any, Any]]:
    """(stored type, stored value, request type + body) for one bad reference."""

    def feature(value: dict[str, Any]) -> list[tuple[Any, Any, Any]]:
        guard = {"expected_tree_version": 0, "name": "Feature1", "feature": value}
        return [
            (AuthoredFeature, value, (model, guard))
            for model in (FeatureCreate, FeatureUpdate)
        ]

    if kind == "edge":
        dimension = _dimension(signature)
        body = {"expected_version": 0, "dimension": dimension}
        return [
            *feature(_fillet(signature)),
            (Dimension, dimension, (DimensionCreate, body)),
        ]
    mate = _mate(signature)
    body = {"expected_version": 0, "mate": mate}
    return [*feature(_shell(signature)), (Mate, mate, (MateCreate, body))]


def _write(request: tuple[type[BaseModel], dict[str, Any]]) -> None:
    model, body = request
    model.model_validate(body)


@pytest.mark.parametrize("bad", _BAD)
@pytest.mark.parametrize(
    ("kind", "path"),
    [
        ("edge", ["end_a", "x"]),
        ("edge", ["midpoint", "z"]),
        ("edge", ["adjacent_faces", 1, "centroid", "y"]),
        ("face", ["normal", "x"]),
        ("face", ["centroid", "z"]),
    ],
)
def test_a_reference_that_is_not_finite_is_refused_when_written_not_when_read(
    kind: str, path: list[Any], bad: float
) -> None:
    good = EDGE if kind == "edge" else FACE
    for _, _, request in _requests(kind, good):
        _write(request)
    for stored_type, stored, request in _requests(kind, _damaged(good, path, bad)):
        TypeAdapter(stored_type).validate_python(stored)
        with pytest.raises(ValidationError, match=f"picked {kind}.* must be finite"):
            _write(request)


@pytest.mark.parametrize(
    ("kind", "field"), [("edge", "length_mm"), ("face", "area_mm2")]
)
def test_an_infinite_size_is_refused_when_written(kind: str, field: str) -> None:
    good = EDGE if kind == "edge" else FACE
    for _, _, request in _requests(kind, {**good, field: float("inf")}):
        with pytest.raises(ValidationError, match="must be finite"):
            _write(request)
