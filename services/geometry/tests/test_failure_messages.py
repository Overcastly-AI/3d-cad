"""What an engineer reads when a feature fails: which feature, why, what to try.

The models here fail for the usual reasons, end to end through the API. That no
message of ANY failure in the suite carries kernel words is checked for every
test by ``conftest._messages_are_plain``; here the check itself, the causes that
:mod:`geometry.features.whats_wrong` finds, and the log line are pinned.
"""

import itertools
import json
import uuid
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from geometry.features.dispatch import FEATURE_HANDLERS
from geometry.kernel.curve_crossing import Crossing, crossing_point
from geometry.main import app
from loft_wire.sketch import SketchEntity
from OCP.StdFail import (  # pyright: ignore[reportMissingTypeStubs]
    StdFail_NotDone,  # pyright: ignore[reportAttributeAccessIssue, reportUnknownVariableType]
)
from py_kit.config import BaseServiceSettings
from py_kit.logging import configure_logging
from pydantic import TypeAdapter

Json = dict[str, Any]
Points = list[tuple[float, float]]

_ENTITIES: TypeAdapter[list[SketchEntity]] = TypeAdapter(list[SketchEntity])
_ids = itertools.count(0xE0000)


def _at(point: tuple[float, float]) -> Json:
    return {"x": point[0], "y": point[1]}


def _lines(points: Points, *, closed: bool = True) -> list[Json]:
    ends = [*points[1:], points[0]] if closed else points[1:]
    return [
        {"id": f"l{i}", "kind": "line", "start": _at(a), "end": _at(b)}
        for i, (a, b) in enumerate(zip(points, ends, strict=False))
    ]


def _circle(x: float, y: float, radius: float) -> list[Json]:
    return [{"id": "c", "kind": "circle", "center": _at((x, y)), "radius": radius}]


def _spline(points: Points) -> list[Json]:
    return [{"id": "s", "kind": "spline", "points": [_at(p) for p in points]}]


def _rect(w: float, h: float, x: float = 0.0, y: float = 0.0) -> list[Json]:
    return _lines([(x, y), (x + w, y), (x + w, y + h), (x, y + h)])


BOW_TIE = _lines([(0, 0), (20, 20), (20, 0), (0, 20)])


def _feature(kind: str, params: Json) -> Json:
    return {
        "id": str(uuid.UUID(int=next(_ids))),
        "feature": {"type": kind, "version": 1, "params": params},
    }


def _ref(feature: Json) -> Json:
    return {"kind": "feature", "feature_id": feature["id"]}


def _sketch(plane: str | Json, entities: list[Json]) -> Json:
    on = {"kind": "datum_plane", "plane": plane} if isinstance(plane, str) else plane
    return _feature("sketch", {"plane": on, "entities": entities, "constraints": []})


def _extrude(sketch: Json, distance: float, operation: str = "add") -> Json:
    params = {"profile": _ref(sketch), "distance_mm": distance}
    return _feature(
        "extrude", {**params, "operation": operation, "direction": "normal"}
    )


def _body() -> list[Json]:
    base = _sketch("XY", _rect(60, 60))
    return [base, _extrude(base, 10)]


def _extruded(entities: list[Json], operation: str, *under: Json) -> list[Json]:
    sketch = _sketch("XY", entities)
    return [*under, sketch, _extrude(sketch, 25, operation)]


def _swept(profile: list[Json], path: list[Json], path_plane: str = "XZ") -> list[Json]:
    section, along = _sketch("XY", profile), _sketch(path_plane, path)
    params = {"profile": _ref(section), "path": _ref(along), "operation": "add"}
    return [section, along, _feature("sweep", params)]


def _lofted(*sections: tuple[float, list[Json]]) -> list[Json]:
    tree: list[Json] = []
    outlines: list[Json] = []
    for height, entities in sections:
        datum = _feature("datum", {"base": "XY", "offset_mm": height, "flip": False})
        outlines.append(_sketch(_ref(datum), entities))
        tree += [datum, outlines[-1]]
    params = {"profiles": [_ref(outline) for outline in outlines], "operation": "add"}
    return [*tree, _feature("loft", params)]


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture
def evaluate(client: TestClient) -> Callable[..., list[Json]]:
    def run(tree: list[Json], **headers: str) -> list[Json]:
        response = client.post(
            "/api/v1/evaluate",
            json={
                "part_id": str(uuid.UUID(int=5)),
                "tree_version": 1,
                "features": tree,
            },
            headers=headers,
        )
        assert response.status_code == 200, response.text
        return response.json()["features"]

    return run


#: name -> (tree, code, what the message says, index of the sketch it points at)
_CASES: dict[str, tuple[list[Json], str, list[str], int | None]] = {
    "extrude a crossing profile": (
        _extruded(BOW_TIE, "add"),
        "invalid_body",
        ["The extrude failed", "profile crosses itself near (10, 10)", "Trim"],
        0,
    ),
    "cut with a crossing profile": (
        _extruded(BOW_TIE, "cut", *_body()),
        "cut_removed_nothing",
        ["profile crosses itself near (10, 10)"],
        2,
    ),
    "join a crossing profile": (
        _extruded(BOW_TIE, "add", *_body()),
        "boolean_failed",
        ["profile crosses itself near (10, 10)"],
        2,
    ),
    "sweep a crossing profile": (
        _swept(BOW_TIE, _lines([(0, 0), (0, 30)], closed=False)),
        "sweep_self_intersecting",
        ["The sweep failed", "profile crosses itself near (10, 10)"],
        0,
    ),
    "sweep along a crossing path": (
        _swept(
            _rect(10, 10),
            _lines([(0, 0), (0, 30), (30, 30), (30, 15), (-20, 15)], closed=False),
        ),
        "sweep_self_intersecting",
        ["The sweep failed", "path crosses itself near (0, 15)"],
        1,
    ),
    "sweep along a path in the profile's plane": (
        _swept(_circle(0, 0, 5), _lines([(0, 0), (30, 0)], closed=False), "XY"),
        "sweep_self_intersecting",
        ["The sweep failed", "same plane as its profile"],
        1,
    ),
    "loft two sections in one plane": (
        _lofted((0, _rect(20, 20)), (0, _rect(20, 20))),
        "loft_failed",
        ["The loft failed", "sections 1 and 2 are in the same plane", "Move one"],
        3,
    ),
    "loft a crossing section": (
        _lofted((0, _rect(20, 20)), (20, BOW_TIE)),
        "invalid_body",
        ["The loft failed", "section 2 crosses itself near (10, 10)"],
        3,
    ),
    "cut the body in two": (
        _extruded(_rect(5, 60, 20, 0), "cut", *_body()),
        "boolean_failed",
        ["This cut leaves the body in 2 pieces", "Move or resize"],
        None,
    ),
    "cut the whole body away": (
        _extruded(_rect(100, 100, -10, -10), "cut", *_body()),
        "boolean_failed",
        ["This cut removes the whole body", "Make the profile smaller"],
        None,
    ),
}


@pytest.mark.parametrize("name", _CASES)
def test_a_failure_names_its_cause_and_what_to_try(
    name: str,
    evaluate: Callable[..., list[Json]],
    jargon_in: Callable[[str], list[str]],
) -> None:
    tree, code, said, sketch = _CASES[name]
    failed = evaluate(tree)[-1]
    assert failed["status"] == "error"
    error = failed["error"]
    assert error["code"] == code
    for words in said:
        assert words in error["message"]
    assert jargon_in(error["message"]) == []
    # One or two short sentences.
    assert len(error["message"]) <= 260, error["message"]
    if sketch is not None:
        assert error["upstream_feature_id"] == tree[sketch]["id"]


def test_a_cause_that_was_not_found_is_only_a_may(
    monkeypatch: pytest.MonkeyPatch, evaluate: Callable[..., list[Json]]
) -> None:
    """Good sections and a kernel failure: nothing is claimed as fact."""
    monkeypatch.setattr("geometry.kernel.loft._thru_sections", _not_done)
    error = evaluate(_lofted((0, _rect(20, 20)), (20, _rect(10, 10))))[-1]["error"]
    assert error["code"] == "loft_failed"
    assert " may " in error["message"]
    assert "in the same plane, with" not in error["message"]


def _not_done(*_args: object, **_kwargs: object) -> Any:
    raise StdFail_NotDone("BRep_API: command not done")


def _fail_the_kernel_call(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("geometry.kernel.loft._thru_sections", _not_done)


def _fail_outside_every_handler(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(FEATURE_HANDLERS, "loft", _not_done)


@pytest.mark.parametrize(
    ("break_it", "event"),
    [
        (_fail_the_kernel_call, "kernel_failure"),
        (_fail_outside_every_handler, "feature_evaluation_error"),
    ],
)
def test_the_exception_is_in_the_log_with_the_request_id_not_in_the_message(
    break_it: Callable[[pytest.MonkeyPatch], None],
    event: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    evaluate: Callable[..., list[Json]],
    jargon_in: Callable[[str], list[str]],
) -> None:
    configure_logging(BaseServiceSettings(service_name="geometry"))
    break_it(monkeypatch)
    tree = _lofted((0, _rect(20, 20)), (20, _rect(10, 10)))
    message = evaluate(tree, **{"X-Request-ID": "support-42"})[-1]["error"]["message"]
    assert "loft" in message.lower()
    assert jargon_in(message) == []
    _assert_logged(capsys, event)


def test_a_view_that_cannot_be_drawn_says_so_plainly(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    jargon_in: Callable[[str], list[str]],
) -> None:
    configure_logging(BaseServiceSettings(service_name="geometry"))
    monkeypatch.setattr("geometry.drawings.project.HLRBRep_Algo", _not_done)
    part = {"part_id": str(uuid.UUID(int=5)), "tree_version": 1, "features": _body()}
    response = client.post(
        "/api/v1/drawing/evaluate",
        json={**part, "views": ["iso"], "scale": {"numerator": 1, "denominator": 1}},
        headers={"X-Request-ID": "support-42"},
    )
    assert response.status_code == 200, response.text
    error = response.json()["views"][0]["error"]
    assert error["code"] == "view_projection_failed"
    assert error["message"].startswith("The isometric view could not be drawn")
    assert jargon_in(error["message"]) == []
    _assert_logged(capsys, "kernel_failure")


def _assert_logged(capsys: pytest.CaptureFixture[str], event: str) -> None:
    lines = [
        json.loads(line)
        for line in capsys.readouterr().out.splitlines()
        if line.startswith("{")
    ]
    [line] = [line for line in lines if line["event"] == event]
    assert line["error_type"] == "StdFail_NotDone"
    assert line["request_id"] == "support-42"


@pytest.mark.parametrize(
    "message",
    [
        "Loft failed in the kernel; the sections may not line up.",
        "Loft failed (StdFail_NotDone).",
        "Unexpected ValueError while evaluating.",
        "OCCT rejects the body (BRepCheck).",
        "Boolean cut produced 2 lumps.",
        "Set allow_disjoint, or merge=False.",
        "'l1' and 'l4' do not meet.",
        "mate 00000000-0000-4000-8000-00000000000a cannot be satisfied",
        "out of scope (design §4.3)",
    ],
)
def test_the_check_finds_the_words_it_is_for(
    message: str, jargon_in: Callable[[str], list[str]]
) -> None:
    assert jargon_in(message)


def _crossing(entities: list[Json]) -> Crossing | None:
    return crossing_point(_ENTITIES.validate_python(entities))


_ARC = {
    "id": "a",
    "kind": "arc",
    "center": _at((20, 5)),
    "start": _at((20, 0)),
    "end": _at((20, 10)),
}
_WAVE: Points = [(0, 0), (10, 8), (20, -8), (30, 0)]
_EGG: Points = [(0, 0), (20, -10), (45, 0), (20, 10), (0, 0)]
_SLOT_SIDES: Points = [(20, 10), (0, 10), (0, 0), (20, 0)]


@pytest.mark.parametrize(
    "entities",
    [
        _rect(20, 20),
        _rect(20, 20) + _circle(10, 10, 3),
        # A tangent arc, and separate outlines that overlap (allowed for a cut).
        [*_lines(_SLOT_SIDES, closed=False), _ARC],
        _rect(20, 20) + _circle(20, 10, 5),
        _spline(_WAVE) + _lines([(30, 0), (30, 40), (0, 40), (0, 0)], closed=False),
        _spline(_EGG),
        [],
    ],
    ids=[
        "rectangle",
        "hole",
        "tangent arc",
        "overlapping outlines",
        "spline side",
        "closed spline",
        "empty",
    ],
)
def test_a_good_outline_is_never_said_to_cross_itself(entities: list[Json]) -> None:
    assert _crossing(entities) is None


def test_a_crossing_is_found_on_lines_arcs_and_a_looping_spline() -> None:
    met = _crossing(BOW_TIE)
    assert met is not None and met.crosses
    assert (met.x, met.y) == pytest.approx((10, 10))
    # The arc's far side is at x = 25; a corner pulled past it crosses the arc.
    notch: Points = [(20, 10), (0, 10), (30, 5), (0, 0), (20, 0)]
    assert _crossing([*_lines(notch, closed=False), _ARC]) is not None
    loop: Points = [(0, 0), (20, 0), (20, 15), (10, 15), (10, -10)]
    assert _crossing(_spline(loop)) is not None


#: A corner of the outline resting on another edge: it touches, or barely crosses.
TOUCHING = _lines([(0, 0), (30, 0), (30, 20), (15, 0), (0, 20)])


def test_a_corner_that_rests_on_an_edge_is_not_said_to_cross(
    evaluate: Callable[..., list[Json]],
) -> None:
    met = _crossing(TOUCHING)
    assert met is not None and not met.crosses
    assert (met.x, met.y) == pytest.approx((15, 0))
    error = evaluate(_extruded(TOUCHING, "add"))[-1]["error"]
    assert "crosses or touches itself near (15, 0)" in error["message"]


def _moved(entities: list[Json], dx: float, dy: float) -> list[Json]:
    def by(p: Json) -> Json:
        return {"x": p["x"] + dx, "y": p["y"] + dy}

    return [{**e, "start": by(e["start"]), "end": by(e["end"])} for e in entities]


_L_BODY = _lines([(0, 0), (60, 0), (60, 10), (10, 10), (10, 60), (0, 60)])


@pytest.mark.parametrize("scope", [None, "all"])
@pytest.mark.parametrize(
    ("body", "at", "direction", "crossing"),
    [
        (_rect(60, 60), (0, 0), "normal", True),
        (_rect(60, 60), (50, 50), "normal", True),
        (_L_BODY, (5, 5), "normal", True),
        (_rect(60, 60), (100, 100), "normal", False),
        (_L_BODY, (25, 25), "normal", False),
        (_rect(60, 60), (0, 0), "reverse", False),
        (_rect(60, 60), (60, 0), "normal", False),
    ],
    ids=["over", "corner", "L", "beside", "in the L's notch", "away", "against"],
)
def test_a_cut_off_the_part_is_not_blamed_on_its_profile(
    body: list[Json],
    at: tuple[float, float],
    direction: str,
    crossing: bool,
    scope: str | None,
    evaluate: Callable[..., list[Json]],
) -> None:
    base = _sketch("XY", body)
    sketch = _sketch("XY", _moved(BOW_TIE, *at))
    cut = _extrude(sketch, 25, "cut")
    cut["feature"]["params"]["direction"] = direction
    if scope is not None:
        cut["feature"]["params"]["cut_bodies"] = scope
    error = evaluate([base, _extrude(base, 10), sketch, cut])[-1]["error"]
    if not crossing:
        assert error["code"] == "cut_removed_nothing"
    assert ("crosses itself" in error["message"]) is crossing, error["message"]


def test_a_very_large_sketch_is_not_searched() -> None:
    """The bound is on the count, so the message never depends on the clock."""
    circles = [
        {**_circle(3.0 * i, 0, 1)[0], "id": f"c{i}"} for i in range(500)
    ] + BOW_TIE
    assert _crossing(circles) is None
    wave: Points = [(float(i), float(i % 2)) for i in range(400)]
    splines = [{**_spline(wave)[0], "id": f"s{i}"} for i in range(3)]
    assert _crossing(splines + BOW_TIE) is None
