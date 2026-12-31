"""The shape before a step, and what the step changed (:mod:`geometry.step_shapes`).

The part is a 40 x 30 x 10 plate. Every volume below is worked by hand from its
dimensions, never read off the kernel.
"""

from __future__ import annotations

import asyncio
import copy
import hashlib
import http.client
import importlib.util
import json
import math
import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any, Literal

import httpx2 as httpx
import pytest
from fastapi.testclient import TestClient
from geometry import step_shape_api, step_shapes
from geometry.features import step_bodies
from geometry.features import tree as tree_module
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.kernel import fillet_isolation, step_pieces
from geometry.kernel.fillet_isolation import BlendCrashed
from geometry.kernel.tessellate import glb_stats
from geometry.kernel.types import BodyShape
from geometry.main import GeometrySettings, app, build_app
from geometry.mesh_store import MeshStore, fetch_mesh_glb
from geometry.rebuild_cache import RUNG_SPACING, live_work
from geometry.step_shapes import cached_step_shape, shape_of_step, step_key
from geometry.warm import warm_scheduler
from loft_wire.step_shapes import StepShape, StepShapeRequest
from py_kit.loopback import LoopbackServer
from pydantic import ValidationError

_PATH = Path(__file__).resolve().parent / "_big_part_builders.py"
_SPEC = importlib.util.spec_from_file_location("_big_part_builders", _PATH)
assert _SPEC is not None and _SPEC.loader is not None
_BUILDERS = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_BUILDERS)

_URL = "/api/v1/step-shape"
_TREE_VERSION = 7


def _never() -> bool:
    return False


def _forget() -> None:
    step_shapes.forget_step_shapes()
    step_bodies.forget_replay()
    reset_rebuild_cache()


@pytest.fixture(autouse=True)
def _cold() -> Iterator[None]:  # pyright: ignore[reportUnusedFunction]
    _forget()
    yield
    _forget()


# --- the part ---------------------------------------------------------------------


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{n:012x}"


def _sketch(n: int, points: list[tuple[float, float]]) -> dict[str, Any]:
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(zip(points, points[1:] + points[:1], strict=True))
    ]
    params = {
        "plane": {"kind": "datum_plane", "plane": "XY"},
        "entities": lines,
        "constraints": [],
    }
    return {"id": _id(n), "feature": {"type": "sketch", "version": 1, "params": params}}


def _box(n: int, x: float, y: float, w: float, h: float) -> dict[str, Any]:
    return _sketch(n, [(x, y), (x + w, y), (x + w, y + h), (x, y + h)])


def _extrude(n: int, sketch: int, depth: float, **params: Any) -> dict[str, Any]:
    params = {
        "profile": {"kind": "feature", "feature_id": _id(sketch)},
        "distance_mm": depth,
        "operation": "add",
        "direction": "normal",
        **params,
    }
    return {
        "id": _id(n),
        "feature": {"type": "extrude", "version": 1, "params": params},
    }


def _round(n: int, radius: float) -> dict[str, Any]:
    params = {"edges": {"kind": "axis_parallel", "axis": "Z"}, "radius_mm": radius}
    return {"id": _id(n), "feature": {"type": "fillet", "version": 1, "params": params}}


PLATE = [_box(1, 0, 0, 40, 30), _extrude(2, 1, 10)]
#: 10 x 10 through the plate, then a 10 x 10 boss standing 15 above its top.
CUT = [_box(3, 5, 5, 10, 10), _extrude(4, 3, 10, operation="cut")]
BOSS = [_box(5, 25, 10, 10, 10), _extrude(6, 5, 25)]


def _request(
    features: list[dict[str, Any]], step: int, *, solids: bool = False, last: int = 0
) -> StepShapeRequest:
    """*step* is the position of the step; it ends at *last* when it is several."""
    tree = {
        "part_id": _id(99),
        "tree_version": _TREE_VERSION,
        "features": copy.deepcopy(features),
    }
    return StepShapeRequest.model_validate(
        {"tree": tree, "start": step, "end": last or step + 1, "solids": solids}
    )


def _shape(request: StepShapeRequest) -> StepShape:
    answer = shape_of_step(request, stop=_never)
    assert answer is not None
    return answer


def _of(features: list[dict[str, Any]], step: int, **more: Any) -> StepShape:
    return _shape(_request(features, step, **more))


def _box_mm(mesh_id: str | None) -> tuple[list[float], list[float]]:
    """The corners of a mesh, in the part's millimeters and axes."""
    assert mesh_id is not None
    glb = fetch_mesh_glb(mesh_id)
    assert glb is not None
    size = int.from_bytes(glb[12:16], "little")
    document = json.loads(glb[20 : 20 + size])
    boxes = [
        document["accessors"][primitive["attributes"]["POSITION"]]
        for mesh in document["meshes"]
        for primitive in mesh["primitives"]
    ]
    low = [min(box["min"][i] for box in boxes) for i in range(3)]
    high = [max(box["max"][i] for box in boxes) for i in range(3)]
    return low, high


def _sizes(mesh_id: str | None) -> list[float]:
    """Width, depth and height, sorted: free of the file's axes and units."""
    low, high = _box_mm(mesh_id)
    sizes = [b - a for a, b in zip(low, high, strict=True)]
    scale = 1.0 if max(sizes) > 1.0 else 1000.0
    return sorted(round(size * scale, 3) for size in sizes)


# --- what it shows ----------------------------------------------------------------


def test_a_step_that_cuts() -> None:
    shape = _of([*PLATE, *CUT], 3)
    assert (shape.status, shape.solids) == ("ok", "ready")
    assert shape.tree_version == _TREE_VERSION
    assert shape.removed_mm3 == pytest.approx(10 * 10 * 10, rel=1e-9)
    assert (shape.added_mm3, shape.added_mesh_id) == (0.0, None)
    assert shape.faces_mesh_id is None
    assert _sizes(shape.before_mesh_id) == [10, 30, 40]
    assert _sizes(shape.removed_mesh_id) == [10, 10, 10]


def test_a_step_that_adds_shows_only_what_is_new() -> None:
    """The boss is 25 tall from the ground, and 10 of it is in the plate already."""
    shape = _of([*PLATE, *BOSS], 3)
    assert shape.added_mm3 == pytest.approx(10 * 10 * 15, rel=1e-9)
    assert (shape.removed_mm3, shape.removed_mesh_id) == (0.0, None)
    assert _sizes(shape.added_mesh_id) == [10, 10, 15]


def test_a_step_that_does_both() -> None:
    """An L rounded along Z: five outer corners lose what the inner one gains."""
    ell = [(0.0, 0.0), (40.0, 0.0), (40.0, 10.0), (10.0, 10.0), (10.0, 30.0), (0, 30.0)]
    shape = _of([_sketch(1, ell), _extrude(2, 1, 10), _round(3, 3)], 2)
    corner = 3 * 3 * (1 - math.pi / 4) * 10
    assert shape.added_mm3 == pytest.approx(corner, rel=1e-6)
    assert shape.removed_mm3 == pytest.approx(5 * corner, rel=1e-6)
    assert _sizes(shape.added_mesh_id)[-1] == 10
    assert _sizes(shape.removed_mesh_id) == [10, 30, 40]


def test_the_first_body_has_nothing_before_it() -> None:
    for step in (0, 1):
        shape = _of(PLATE, step)
        assert (shape.status, shape.before_mesh_id) == ("ok", None)
    assert shape.added_mm3 == pytest.approx(40 * 30 * 10, rel=1e-9)
    assert _sizes(shape.added_mesh_id) == [10, 30, 40]


def test_a_sketch_and_the_cut_made_with_it_share_a_mesh(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    features = [*PLATE, *CUT, BOSS[0]]
    before = _of(features, 3).before_mesh_id
    monkeypatch.setattr(step_shapes, "mesh_step", None)
    assert _of(features, 2).before_mesh_id == before


def _suppressed(item: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(item)
    out["feature"]["suppressed"] = True
    return out


def test_a_step_without_a_change_shows_the_part_there() -> None:
    plane = {
        "id": _id(8),
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {
                "kind": "offset",
                "base": "XY",
                "offset_mm": 5.0,
            },
        },
    }
    before = _of([*PLATE, *CUT], 3).before_mesh_id
    cases: list[
        tuple[list[dict[str, Any]], int, Literal["ok", "error", "suppressed"]]
    ] = [
        ([*PLATE, CUT[0]], 2, "ok"),
        ([*PLATE, plane], 2, "ok"),
        ([*PLATE, CUT[0], _suppressed(CUT[1])], 3, "suppressed"),
        ([*PLATE, _round(3, 500)], 2, "error"),
    ]
    for features, step, status in cases:
        shape = _of(features, step)
        assert shape == StepShape(
            tree_version=_TREE_VERSION, status=status, before_mesh_id=before
        )


def test_a_step_after_a_failed_one() -> None:
    shape = _of([*PLATE, _round(7, 500), *CUT], 4)
    assert shape.status == "ok"
    assert shape.removed_mm3 == pytest.approx(1000, rel=1e-9)


def test_a_new_body_inside_another_is_shown_whole() -> None:
    """A body of its own, half in the plate: the step added all of it."""
    other = _extrude(6, 5, 25, merge=False)
    shape = _of([*PLATE, BOSS[0], other], 3)
    assert shape.added_mm3 == pytest.approx(10 * 10 * 25, rel=1e-9)
    assert shape.removed_mm3 == 0.0
    # And the next step's "before" is both of them.
    after = _of([*PLATE, BOSS[0], other, _box(9, 0, 0, 5, 5)], 4)
    assert _sizes(after.before_mesh_id) == [25, 30, 40]


def test_a_cut_in_one_body_of_two() -> None:
    far = [_box(5, 60, 0, 10, 10), _extrude(6, 5, 10, merge=False)]
    notch = _extrude(8, 7, 10, operation="cut")
    shape = _of([*PLATE, *far, _box(7, 60, 0, 5, 10), notch], 5)
    assert shape.removed_mm3 == pytest.approx(5 * 10 * 10, rel=1e-9)
    assert _sizes(shape.before_mesh_id) == [10, 30, 70]


def test_a_new_body_at_a_rung_is_shown_whole() -> None:
    """After every eighth feature the state is a copy of itself, so the body the step
    left alone is no longer the same object."""
    sketches = [_box(20 + i, i, 0, 1, 1) for i in range(RUNG_SPACING - 4)]
    features = [*PLATE, *sketches, BOSS[0], _extrude(6, 5, 25, merge=False)]
    assert len(features) == RUNG_SPACING
    shape = _of(features, RUNG_SPACING - 1)
    assert shape.added_mm3 == pytest.approx(10 * 10 * 25, rel=1e-9)


def test_several_entries_are_one_step() -> None:
    """A custom feature is its members: before the first, after the last."""
    shape = _of([*PLATE, *CUT, *BOSS], 2, last=6)
    assert shape.removed_mm3 == pytest.approx(1000, rel=1e-9)
    assert shape.added_mm3 == pytest.approx(1500, rel=1e-9)
    assert _sizes(shape.before_mesh_id) == [10, 30, 40]


def test_a_step_with_no_entries_changes_nothing() -> None:
    request = StepShapeRequest(tree=_request(PLATE, 0).tree, start=2, end=2)
    assert _shape(request).status == "ok"
    assert _sizes(_shape(request).before_mesh_id) == [10, 30, 40]


def test_a_step_outside_the_tree_is_refused() -> None:
    tree = _request(PLATE, 0).tree
    for start, end in ((0, 3), (2, 1), (-1, 1)):
        with pytest.raises(ValidationError):
            StepShapeRequest(tree=tree, start=start, end=end)


# --- a long part ------------------------------------------------------------------


@pytest.fixture
def _everything_is_long(  # pyright: ignore[reportUnusedFunction]
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(step_shapes, "STEP_SHAPE_SOLIDS_AT_ONCE", 3)


@pytest.mark.usefixtures("_everything_is_long")
def test_a_long_part_answers_with_the_faces_first(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    features = [*PLATE, *CUT]
    first = _of(features, 3)
    assert first.solids == "later"
    assert (first.removed_mesh_id, first.removed_mm3) == (None, 0.0)
    # The four walls of the pocket, and not the plate's top it opened.
    assert _sizes(first.faces_mesh_id) == [10, 10, 10]
    assert _triangles(first.faces_mesh_id) == 8
    assert cached_step_shape(_request(features, 3)) == first
    assert cached_step_shape(_request(features, 3, solids=True)) is None

    # The second question replays nothing.
    monkeypatch.setattr(step_shapes, "replay_step", None)
    second = _of(features, 3, solids=True)
    assert (second.solids, second.faces_mesh_id) == ("ready", None)
    assert second.removed_mm3 == pytest.approx(1000, rel=1e-9)
    assert second.before_mesh_id == first.before_mesh_id
    # From now on the first question has the whole answer too.
    assert cached_step_shape(_request(features, 3)) == second


@pytest.mark.usefixtures("_everything_is_long")
def test_a_long_part_has_nothing_to_wait_for_without_a_change() -> None:
    assert _of([*PLATE, *CUT], 2).solids == "ready"


def _triangles(mesh_id: str | None) -> int:
    assert mesh_id is not None
    glb = fetch_mesh_glb(mesh_id)
    assert glb is not None
    return glb_stats(glb).triangles


def test_solids_that_cannot_be_made_fall_back_to_the_faces(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    called = fillet_isolation.call_isolated
    asked: list[list[bool]] = []

    def crash(header: dict[str, Any], *rest: Any) -> Any:
        asked.append(list(header["want"]))
        if header["want"][2]:
            raise BlendCrashed("signal 11")
        return called(header, *rest)

    monkeypatch.setattr(step_pieces, "call_isolated", crash)
    shape = _of([*PLATE, *CUT], 3)
    assert asked == [[True, False, True], [True, True, False]]
    assert (shape.solids, shape.removed_mesh_id) == ("failed", None)
    assert _triangles(shape.faces_mesh_id) == 8


def test_pieces_that_do_not_account_for_the_volume_are_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request = _request([*PLATE, *CUT], 0).tree
    before = evaluate_tree(
        request.model_copy(update={"features": request.features[:2]})
    )
    after = evaluate_tree(request)
    assert before.body is not None
    assert after.body is not None
    pieces = step_pieces._pieces([before.body], [after.body])  # pyright: ignore[reportPrivateUsage]
    assert pieces is not None
    assert pieces.removed_mm3 == pytest.approx(1000, rel=1e-9)

    def nothing(_bodies: list[BodyShape], _others: list[BodyShape]) -> list[BodyShape]:
        return []

    monkeypatch.setattr(step_pieces, "_minus", nothing)
    assert step_pieces._pieces([before.body], [after.body]) is None  # pyright: ignore[reportPrivateUsage]


# --- the cache --------------------------------------------------------------------


def test_only_the_steps_from_an_edit_on_are_spoiled() -> None:
    features = [*PLATE, *CUT, *BOSS]
    edited = copy.deepcopy(features)
    edited[3]["feature"]["params"]["distance_mm"] = 6.0
    keys = [step_key(_request(features, i)) for i in range(6)]
    after = [step_key(_request(edited, i)) for i in range(6)]
    assert [a == b for a, b in zip(keys, after, strict=True)] == [True] * 3 + [
        False
    ] * 3
    assert len(set(keys)) == 6
    # A longer tree and another version of the part are the same step.
    assert step_key(_request(features[:3], 2)) == keys[2]


def test_a_lost_mesh_is_made_again(monkeypatch: pytest.MonkeyPatch) -> None:
    request = _request([*PLATE, *CUT], 3)
    first = _shape(request)
    assert cached_step_shape(request) == first
    monkeypatch.setattr("geometry.mesh_store._side_store", MeshStore(8))
    assert cached_step_shape(request) is None
    assert _shape(request) == first
    assert cached_step_shape(request) == first


def test_the_side_store_holds_to_its_weight() -> None:
    store = MeshStore(100, max_bytes=10)
    first, second = store.put(b"a" * 6), store.put(b"b" * 6)
    assert (store.get(first), store.get(second)) == (None, b"b" * 6)
    heavy = store.put(b"c" * 40)
    assert store.get(heavy) == b"c" * 40


def _big(n: int = 26) -> list[dict[str, Any]]:
    features: list[dict[str, Any]] = _BUILDERS.housing_tree(n)["features"]
    return features


def _digest(features: list[dict[str, Any]], steps: list[int]) -> list[str]:
    return [
        hashlib.sha256(_of(features, i).model_dump_json().encode()).hexdigest()
        for i in steps
    ]


def test_the_answer_is_the_same_cold_warm_and_in_any_order() -> None:
    """Mesh ids are content addresses, so equal answers are equal bytes."""
    features = _big()
    steps = list(range(6, 26))
    swept = _digest(features, steps)
    _forget()
    backward = _digest(features, steps[::-1])[::-1]
    assert backward == swept
    step_shapes.forget_step_shapes()
    evaluate_tree(_request(features, 0).tree)
    assert _digest(features, steps[::3]) == swept[::3]


_PROBE = """
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("probe", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(json.dumps(module._digest(module._big(), [8, 13, 15, 20])))
"""


def test_the_answer_is_the_same_in_another_process() -> None:
    def run(seed: str) -> list[str]:
        done = subprocess.run(
            [sys.executable, "-c", _PROBE, __file__],
            env={**os.environ, "PYTHONHASHSEED": seed},
            capture_output=True,
            text=True,
            timeout=300,
            check=True,
        )
        return json.loads(done.stdout.splitlines()[-1])

    assert run("1") == run("4242")


# --- making way -------------------------------------------------------------------


def _live_entries() -> set[str]:
    cache = tree_module._REBUILD_CACHE  # pyright: ignore[reportPrivateUsage]
    return set(cache._entries)  # pyright: ignore[reportPrivateUsage]


@pytest.mark.parametrize("broken", [False, True])
def test_it_leaves_the_open_part_in_the_cache(broken: bool) -> None:
    """A part rolled back to feature 12 and pointed at past it: the step is built on
    top of what is cached for the open part, which must still be there."""
    features = _big()
    if broken:
        features[14] = _round(500, 5000)
    full = _request(features, 0).tree
    evaluate_tree(full.model_copy(update={"features": full.features[:12]}))
    held = _live_entries()
    assert held
    for step in (11, 13, 14, 16):
        _of(features, step)
        assert _live_entries() == held


def test_a_stopped_replay_goes_on_where_it_was() -> None:
    features = _big()
    clean = _of(features, 14)
    _forget()
    asked = 0

    def stop() -> bool:
        nonlocal asked
        asked += 1
        return asked > 5

    assert shape_of_step(_request(features, 14), stop=stop) is None
    held = step_bodies._Slot.held  # pyright: ignore[reportPrivateUsage]
    assert held is not None
    assert held.length == 5
    assert _of(features, 14) == clean


def test_the_child_is_killed_as_soon_as_it_must_make_way() -> None:
    """The meshing and the booleans hold no lock of this process and end at once."""
    features = _big()
    request = _request(features, 14)
    step = step_bodies.replay_step(request.tree, 14, 15, stop=_never)
    assert step is not None
    made = step_pieces.mesh_step(
        step.bodies,
        0.1,
        before=True,
        faces=True,
        solids=True,
        twisted=False,
        stop=lambda: True,
    )
    assert made is None
    # And the server serves the next one.
    assert _of(features, 14).before_mesh_id is not None


# --- the route --------------------------------------------------------------------


def _post(client: TestClient, request: StepShapeRequest) -> Any:
    return client.post(
        _URL,
        content=request.model_dump_json(),
        headers={"content-type": "application/json"},
    )


def test_the_route_answers_and_its_meshes_are_served() -> None:
    with TestClient(app) as client:
        response = _post(client, _request([*PLATE, *CUT], 3))
        assert response.status_code == 200, response.text
        shape = StepShape.model_validate_json(response.content)
        assert shape.removed_mm3 == pytest.approx(1000, rel=1e-9)
        for mesh_id in (shape.before_mesh_id, shape.removed_mesh_id):
            mesh = client.get(f"/api/v1/meshes/{mesh_id}")
            assert mesh.status_code == 200
            assert mesh.content.startswith(b"glTF")


def test_it_waits_while_anybody_models(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(step_shape_api, "_PATIENCE_S", 0.3)
    cached, other = _request([*PLATE, *CUT], 3), _request([*PLATE, *BOSS], 3)
    done = threading.Event()

    def hold(_stop: Callable[[], bool]) -> None:
        done.wait(30)

    with TestClient(app) as client:
        assert _post(client, cached).status_code == 200
        warm_scheduler().submit("t", hold)
        try:
            refused = _post(client, other)
            assert _post(client, cached).status_code == 200, "a cached one is served"
        finally:
            done.set()
        assert refused.status_code == 503
        assert int(refused.headers["retry-after"]) > 0
        assert warm_scheduler().wait_idle(10)
        with live_work().tracked():
            assert _post(client, other).status_code == 503
        assert _post(client, other).status_code == 200


def _wait_for(ready: Callable[[], bool]) -> None:
    until = time.monotonic() + 30
    while not ready():
        assert time.monotonic() < until
        time.sleep(0.02)


def test_an_edit_interrupts_it_and_a_caller_who_leaves_ends_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Over real sockets: a test client has no connection to drop."""
    runs: list[str] = []

    def shape(_request: StepShapeRequest, *, stop: Callable[[], bool]) -> None:
        runs.append("started")
        _wait_for(stop)
        runs.append("stopped")

    monkeypatch.setattr(step_shape_api, "shape_of_step", shape)
    server = LoopbackServer(
        build_app(GeometrySettings(s3_url=None, blend_server_prewarm=False))
    )
    server.start()
    try:
        connection = http.client.HTTPConnection("127.0.0.1", server.port, timeout=60)
        connection.request(
            "POST",
            _URL,
            _request([*PLATE, *CUT], 3).model_dump_json(),
            {"content-type": "application/json"},
        )
        _wait_for(lambda: runs == ["started"])
        with live_work().tracked():
            _wait_for(lambda: runs == ["started", "stopped"])
            time.sleep(0.3)
            assert len(runs) == 2, "it must wait until the edit is through"
        _wait_for(lambda: len(runs) == 3)
        connection.close()
        _wait_for(lambda: len(runs) == 4)
        time.sleep(0.4)
        assert len(runs) == 4, "nobody waits for it, so it does not start again"
    finally:
        server.stop()


def test_one_at_a_time(monkeypatch: pytest.MonkeyPatch) -> None:
    running = most = 0

    def shape(request: StepShapeRequest, *, stop: Callable[[], bool]) -> StepShape:
        del stop
        nonlocal running, most
        running += 1
        most = max(most, running)
        time.sleep(0.05)
        running -= 1
        return StepShape(tree_version=request.start, status="ok", before_mesh_id=None)

    monkeypatch.setattr(step_shape_api, "shape_of_step", shape)

    async def ask() -> list[int]:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://geometry.test"
        ) as client:
            answers = await asyncio.gather(
                *(
                    client.post(
                        _URL,
                        content=_request([*PLATE, *CUT], i).model_dump_json(),
                        headers={"content-type": "application/json"},
                    )
                    for i in range(4)
                )
            )
        return [answer.json()["tree_version"] for answer in answers]

    assert asyncio.run(ask()) == [0, 1, 2, 3]
    assert most == 1
