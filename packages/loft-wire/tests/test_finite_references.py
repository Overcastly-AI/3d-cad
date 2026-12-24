"""EDGE-REF-NAN: a picked edge or face with a NaN or infinite number is refused
when it is written, while the same reference still loads from a stored row."""

import copy
from typing import Any

import pytest
from loft_wire.assemblies import Mate, MateCreate
from loft_wire.drawings import Dimension, DimensionCreate
from loft_wire.features import AuthoredFeature, FeatureCreate
from loft_wire.signatures import STORED_REFERENCES, reference_problem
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


_NOT_FINITE = [float("nan"), float("inf"), float("-inf")]


def _requests(kind: str, signature: dict[str, Any]) -> list[tuple[Any, Any, Any]]:
    """(stored type, stored value, request type + body) for one bad reference."""

    def feature(value: dict[str, Any]) -> list[tuple[Any, Any, Any]]:
        guard = {"expected_tree_version": 0, "name": "Feature1", "feature": value}
        return [(AuthoredFeature, value, (FeatureCreate, guard))]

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


@pytest.mark.parametrize("bad", _NOT_FINITE)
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


@pytest.mark.parametrize(
    ("kind", "path"),
    [
        ("edge", ["end_a", "x"]),
        ("edge", ["length_mm"]),
        ("edge", ["adjacent_faces", 1, "centroid", "y"]),
        ("face", ["centroid", "z"]),
    ],
)
def test_a_reference_too_far_away_says_so(kind: str, path: list[Any]) -> None:
    good = EDGE if kind == "edge" else FACE
    for _, _, request in _requests(kind, _damaged(good, path, 1e300)):
        with pytest.raises(ValidationError, match=f"picked {kind}.*within 1,000 km"):
            _write(request)


def _big(size: float) -> tuple[dict[str, Any], dict[str, Any]]:
    """A *size* mm square face, with its outer boundary, and one edge of it."""
    half = size / 2
    face = {
        **FACE,
        "centroid": _v(half, half, 300),
        "area_mm2": size * size,
        "outer_area_mm2": size * size,
        "outer_centroid": _v(half, half, 300),
        "outer_perimeter_mm": 4 * size,
    }
    edge = {
        **EDGE,
        "end_a": _v(0, 0, 300),
        "end_b": _v(size, 0, 300),
        "midpoint": _v(half, 0, 300),
        "length_mm": size,
        "adjacent_faces": [face, {**FACE, "normal": _v(0, -1, 0)}],
    }
    return face, edge


@pytest.mark.parametrize("size", [40_000.0, 1_000_000.0])
def test_the_limit_on_lengths_is_not_applied_to_areas(size: float) -> None:
    face, edge = _big(size)
    for kind, signature in (("face", face), ("edge", edge)):
        for _, _, request in _requests(kind, signature):
            _write(request)


@pytest.mark.parametrize("bad", [*_NOT_FINITE, 1e300])
def test_a_reference_already_stored_is_not_refused_again(bad: float) -> None:
    feature: TypeAdapter[Any] = TypeAdapter(AuthoredFeature)
    damaged = _shell(_damaged(FACE, ["centroid", "z"], bad))
    stored = feature.validate_python(damaged)
    damaged["params"]["thickness_mm"] = 3.0
    edited = feature.validate_python(damaged)
    assert reference_problem(edited) is not None
    assert reference_problem(edited, stored) is None
    assert reference_problem(edited, feature.validate_python(_shell(FACE))) is not None
    body = {"expected_tree_version": 0, "name": "Shell1", "feature": damaged}
    FeatureCreate.model_validate(body, context=STORED_REFERENCES)
