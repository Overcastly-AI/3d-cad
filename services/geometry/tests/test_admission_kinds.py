"""Which kind of job each gated route's request is (ADMISSION-ONE-AVERAGE)."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from geometry.admission_kinds import job_kind
from geometry.main import GeometrySettings, build_app
from py_kit.admission import AdmissionGate, JobKind

_GOLDENS = Path(__file__).parents[1] / "goldens"
_PLATE = "sketch-extrude-plate-2holes-40x25x10"


@pytest.fixture(scope="module")
def plate() -> dict[str, Any]:
    return json.loads((_GOLDENS / _PLATE / "model.json").read_text())


def _only_sketches(tree: dict[str, Any]) -> dict[str, Any]:
    sketches = [f for f in tree["features"] if f["feature"]["type"] == "sketch"]
    return {**tree, "features": sketches}


def test_a_part_is_judged_with_parts_of_its_size(plate: dict[str, Any]) -> None:
    feature = plate["features"][-1]
    small, big = plate, {**plate, "features": [feature] * 760}
    assert job_kind("/api/v1/evaluate", small) == JobKind("evaluate:1-10")
    assert job_kind("/api/v1/evaluate", big) == JobKind("evaluate:201+")
    assert job_kind("/api/v1/overlay", {"tree": big}) == JobKind("overlay:201+")


def test_only_sketch_work_is_quick(plate: dict[str, Any]) -> None:
    sketches = _only_sketches(plate)
    solve = job_kind("/api/v1/evaluate", sketches)
    assert solve == JobKind("evaluate:sketches:small", quick=True)
    check = job_kind(
        "/api/v1/sketch/check", sketches["features"][0]["feature"]["params"]
    )
    assert check == JobKind("sketch/check:small", quick=True)
    assert not job_kind("/api/v1/evaluate", plate).quick
    assert not job_kind("/api/v1/export/tree", sketches).quick


def test_a_part_of_many_or_big_sketches_waits_its_turn() -> None:
    """100 sketches of 150 lines take 21 s; as quick jobs they went ahead of a
    queued rebuild and got it refused."""

    def part(sketches: int, lines: int) -> dict[str, Any]:
        params: dict[str, Any] = {"entities": [{}] * lines, "constraints": [{}] * lines}
        return {
            "features": [{"feature": {"type": "sketch", "params": params}}] * sketches
        }

    def kind(sketches: int, lines: int) -> JobKind:
        return job_kind("/api/v1/evaluate", part(sketches, lines))

    assert kind(1, 150).quick
    assert kind(10, 20).quick
    assert kind(100, 150) == JobKind("evaluate:sketches:201+")
    assert not kind(1, 201).quick
    assert not kind(11, 1).quick, "each sketch costs something of its own"
    # A check of 300 constrained lines still takes 0.3 s or less.
    big: dict[str, Any] = {"entities": [{}] * 1200}
    assert job_kind("/api/v1/sketch/check", big).quick
    big = {"entities": [{}] * 1201}
    assert job_kind("/api/v1/sketch/check", big) == JobKind("sketch/check:201+")


@pytest.mark.parametrize(
    "body",
    [None, [], "x", {"features": 3}, {"tree": 3}, {"tree": {"features": None}}],
)
def test_a_body_it_cannot_read_leaves_the_route(body: object) -> None:
    assert job_kind("/api/v1/evaluate", body) == JobKind("evaluate")


@pytest.mark.parametrize(
    "item", [None, 3, {}, {"feature": 3}, {"feature": {"type": []}}]
)
def test_a_feature_it_cannot_read_is_not_a_sketch(item: object) -> None:
    assert not job_kind("/api/v1/evaluate", {"features": [item]}).quick


def test_the_app_measures_each_kind_apart(plate: dict[str, Any]) -> None:
    app = build_app(GeometrySettings(loft_env="dev", blend_server_prewarm=False))
    gate: AdmissionGate = app.state.admission_gate
    sketches = _only_sketches(plate)
    params = sketches["features"][0]["feature"]["params"]
    with TestClient(app) as client:
        for path, body in (
            ("evaluate", plate),
            ("evaluate", sketches),
            ("sketch/check", params),
        ):
            answer = client.post(f"/api/v1/{path}", json=body)
            assert answer.status_code == 200, answer.text
    assert set(gate.stats().service_times_s) == {
        "evaluate:1-10",
        "evaluate:sketches:small",
        "sketch/check:small",
    }
