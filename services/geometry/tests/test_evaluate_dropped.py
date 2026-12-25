"""An evaluate nobody waits for stops at the next feature (EVALUATE-STALE-RUNS).

Two things must hold. What it leaves in the cache is a genuine prefix: whatever
is built from it is, byte for byte, what a clean build gives. And it stops only
when nobody waits: over real sockets, because a test client has no connection to
drop.
"""

from __future__ import annotations

import copy
import http.client
import importlib.util
import json
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from geometry import callers
from geometry.features import tree as tree_module
from geometry.features.evaluate import (
    EvaluationDroppedError,
    evaluate_tree,
    rebuild_cache_stats,
    reset_rebuild_cache,
)
from geometry.main import GeometrySettings, build_app
from geometry.rebuild_cache import RUNG_SPACING
from loft_wire.features import EvaluateTreeRequest
from py_kit.loopback import LoopbackServer

_PATH = Path(__file__).resolve().parent / "_big_part_builders.py"
_SPEC = importlib.util.spec_from_file_location("_big_part_builders", _PATH)
assert _SPEC is not None and _SPEC.loader is not None
_BUILDERS = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_BUILDERS)

TREE_N = 12


@pytest.fixture(autouse=True)
def _empty_cache() -> Iterator[None]:  # pyright: ignore[reportUnusedFunction]
    reset_rebuild_cache()
    yield
    reset_rebuild_cache()


def _payload(n: int = TREE_N) -> dict[str, Any]:
    return _BUILDERS.housing_tree(n)


def _last_extrude(payload: dict[str, Any]) -> int:
    kinds = [item["feature"]["type"] for item in payload["features"]]
    return len(kinds) - 1 - kinds[::-1].index("extrude")


def _edited(payload: dict[str, Any]) -> dict[str, Any]:
    edited = copy.deepcopy(payload)
    params = edited["features"][_last_extrude(edited)]["feature"]["params"]
    params["distance_mm"] = params["distance_mm"] * 0.9
    return edited


def _same(payload: dict[str, Any]) -> dict[str, Any]:
    return payload


def _broken(payload: dict[str, Any]) -> dict[str, Any]:
    """The same part with a feature in the middle that cannot be built."""
    broken = copy.deepcopy(payload)
    fillet = next(f for f in broken["features"] if f["feature"]["type"] == "fillet")
    fillet["feature"]["params"]["radius_mm"] = 5000.0
    return broken


def _answer(payload: dict[str, Any]) -> tuple[object, ...]:
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(payload))
    return evaluation.result, evaluation.glb, evaluation.face_provenance


def _after(polls: int) -> Callable[[], bool]:
    """True from the *polls*-th question on: once before the pass begins, once
    before each feature, once before measuring and meshing."""
    asked = 0

    def dropped() -> bool:
        nonlocal asked
        asked += 1
        return asked > polls

    return dropped


@pytest.mark.parametrize("built", [1, 5, RUNG_SPACING, RUNG_SPACING + 1, TREE_N])
@pytest.mark.parametrize("change", [_same, _edited, _broken])
def test_what_a_dropped_build_leaves_rebuilds_to_the_clean_answer(
    built: int, change: Callable[[dict[str, Any]], dict[str, Any]]
) -> None:
    payload = _payload()
    following = change(payload)
    clean = _answer(following)
    reset_rebuild_cache()
    stores = rebuild_cache_stats().stores

    with pytest.raises(EvaluationDroppedError, match=f"after {built} of {TREE_N} "):
        evaluate_tree(
            EvaluateTreeRequest.model_validate(payload), dropped=_after(1 + built)
        )
    before = rebuild_cache_stats()
    assert before.stores == stores + 1, "the finished features are kept"
    assert _answer(following) == clean
    if following == payload:
        assert rebuild_cache_stats().hits == before.hits + 1


@pytest.mark.parametrize("polls", range(1, 2 * TREE_N))
def test_dropped_while_it_replays_after_a_failure(polls: int) -> None:
    broken = _broken(_payload())
    evaluated = evaluate_tree(EvaluateTreeRequest.model_validate(broken))
    assert "error" in {feature.status for feature in evaluated.result.features}
    del evaluated
    clean = _answer(broken)
    reset_rebuild_cache()
    try:
        evaluate_tree(EvaluateTreeRequest.model_validate(broken), dropped=_after(polls))
    except EvaluationDroppedError:
        assert _answer(broken) == clean


def test_dropped_before_it_starts_it_leaves_the_cache_alone() -> None:
    payload = _payload()
    clean = _answer(payload)
    held = rebuild_cache_stats()
    with pytest.raises(EvaluationDroppedError):
        evaluate_tree(EvaluateTreeRequest.model_validate(payload), dropped=lambda: True)
    assert rebuild_cache_stats() == held
    assert _answer(payload) == clean


# ---------------------------------------------------------------------------
# over the wire
# ---------------------------------------------------------------------------


class _Stage:
    """The geometry app on a socket, its evaluator held at the third feature."""

    def __init__(self, port: int) -> None:
        self.port = port
        self.built: list[int] = []
        self.held = threading.Event()
        self.release = threading.Event()

    def ask(self, path: str, body: dict[str, Any]) -> http.client.HTTPConnection:
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        headers = {"Content-Type": "application/json"}
        connection.request("POST", f"/api/v1/{path}", json.dumps(body), headers)
        return connection

    def wait(self, ready: Callable[[], bool]) -> None:
        deadline = time.monotonic() + 30
        while not ready():
            assert time.monotonic() < deadline
            time.sleep(0.01)

    def everyone_left(self) -> bool:
        waiting = [c for group in tuple(callers._waiting.values()) for c in group]  # pyright: ignore[reportPrivateUsage]
        return all(caller.gone for caller in waiting)

    def idle(self) -> bool:
        return not callers._waiting  # pyright: ignore[reportPrivateUsage]


@pytest.fixture
def stage(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Stage]:
    monkeypatch.setattr(callers, "_POLL_S", 0.01)
    monkeypatch.setattr("py_kit.admission._GONE_POLL_S", 0.01)
    app = build_app(GeometrySettings(loft_env="dev", blend_server_prewarm=False))
    server = LoopbackServer(app)
    stage = _Stage(server.port)
    dispatch = tree_module._dispatch_one  # pyright: ignore[reportPrivateUsage]

    def held(item: Any, state: Any, results: Any, *rest: Any) -> bool:
        if len(stage.built) == 2:
            stage.held.set()
            assert stage.release.wait(60)
        stage.built.append(len(results))
        return dispatch(item, state, results, *rest)

    monkeypatch.setattr(tree_module, "_dispatch_one", held)
    server.start()
    try:
        yield stage
    finally:
        stage.release.set()
        server.stop()


def _result(connection: http.client.HTTPConnection) -> dict[str, Any]:
    response = connection.getresponse()
    body = json.loads(response.read())
    assert response.status == 200, body
    return body


def test_a_running_evaluate_stops_at_the_next_feature(stage: _Stage) -> None:
    payload = _payload()
    page = stage.ask("evaluate", payload)
    assert stage.held.wait(30)
    page.close()
    stage.wait(stage.everyone_left)
    stage.release.set()
    stage.wait(stage.idle)
    assert stage.built == [0, 1, 2], "the feature it was in, and no other"

    again = _result(stage.ask("evaluate", payload))
    assert stage.built[3:] == list(range(3, TREE_N)), "from where it stopped"
    reset_rebuild_cache()
    assert again == _result(stage.ask("evaluate", payload))


def test_one_of_two_callers_leaves_and_the_other_is_answered(stage: _Stage) -> None:
    payload = _payload()
    first = stage.ask("evaluate", payload)
    assert stage.held.wait(30)
    second = stage.ask("evaluate", payload)
    stage.wait(lambda: sum(map(len, tuple(callers._waiting.values()))) == 2)  # pyright: ignore[reportPrivateUsage]
    first.close()
    stage.wait(lambda: any(c.gone for g in tuple(callers._waiting.values()) for c in g))  # pyright: ignore[reportPrivateUsage]
    stage.release.set()
    answer = _result(second)
    assert [f["status"] for f in answer["features"]] == ["ok"] * TREE_N
    assert stage.built == list(range(TREE_N)), "built once, to the end"


def test_a_queued_evaluate_whose_caller_left_never_runs(stage: _Stage) -> None:
    payload = _payload()
    running = stage.ask("evaluate", payload)
    assert stage.held.wait(30)
    stale = stage.ask("evaluate", {**_edited(payload), "tree_version": 2})
    stage.wait(lambda: len(callers._waiting) == 2)  # pyright: ignore[reportPrivateUsage]
    stale.close()
    stage.wait(lambda: len(callers._waiting) == 1)  # pyright: ignore[reportPrivateUsage]
    stage.release.set()
    _result(running)
    assert stage.built == list(range(TREE_N))


def test_an_export_is_finished_though_its_caller_left(stage: _Stage) -> None:
    export = stage.ask("export/tree", {**_payload(), "format": "step"})
    assert stage.held.wait(30)
    export.close()
    time.sleep(0.1)
    stage.release.set()
    stage.wait(lambda: len(stage.built) == TREE_N)
