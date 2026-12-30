"""The gateway gives up an evaluate nobody needs, and only that one
(EVALUATE-STALE-RUNS). Browser -> gateway -> services over real sockets."""

import http.client
import json
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from fastapi import FastAPI, Request
from gateway import droppable
from gateway.main import GatewaySettings, build_app

sys.path.insert(0, str(Path(__file__).resolve().parent))
from loft_wire.features import EvaluateTreeResult
from py_kit.loopback import LoopbackServer
from test_edge_preview_proxy import register
from test_overlay_proxy import TEST_JWT_SECRET, db_url

__all__ = ["db_url"]

PART = uuid.uuid4()
FEATURE = uuid.uuid4()


class _Services:
    """Documents and geometry, as far as an evaluate and a save need them."""

    def __init__(self) -> None:
        self.version = 5
        self.asked = threading.Event()
        self.dropped = threading.Event()
        self.release = threading.Event()
        self.recorded: list[int] = []
        self.saved = threading.Event()
        self.version_reads = 0

    def geometry(self) -> FastAPI:
        app = FastAPI()

        @app.post("/api/v1/evaluate")
        async def evaluate(request: Request) -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
            body = await request.json()
            self.asked.set()
            while not self.release.is_set():
                if await request.is_disconnected():
                    self.dropped.set()
                    break
                time.sleep(0.005)
            return EvaluateTreeResult(
                part_id=PART,
                tree_version=body["tree_version"],
                features=[],
                mesh_glb_id=None,
                properties=None,
                last_good_feature_id=None,
            ).model_dump(mode="json")

        return app

    def documents(self) -> FastAPI:
        app = FastAPI()
        part = f"/api/v1/parts/{PART}"

        @app.get(part + "/evaluation-request")
        def evaluation_request() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
            return {
                "part_id": str(PART),
                "tree_version": self.version,
                "features": [],
            }

        @app.get(part)
        def read() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
            self.version_reads += 1
            now = "2026-01-01T00:00:00Z"
            return {
                "id": str(PART),
                "owner_id": str(uuid.uuid4()),
                "name": "p",
                "tree_version": self.version,
                "length_unit": "mm",
                "materials": {},
                "eval_state": "stale",
                "last_eval_status": None,
                "last_eval_at": None,
                "last_eval_tree_version": None,
                "created_at": now,
                "updated_at": now,
            }

        @app.put(part + "/last-evaluation")
        async def record(request: Request) -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
            self.recorded.append((await request.json())["tree_version"])
            return read()

        @app.delete(part + "/features/{feature_id}")
        def save(feature_id: uuid.UUID) -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
            self.asked.set()
            assert self.release.wait(20)
            self.saved.set()
            return {}

        return app


class _Browser:
    def __init__(self, port: int, headers: dict[str, str]) -> None:
        self._port = port
        self._headers = headers

    def ask(self, method: str, path: str) -> http.client.HTTPConnection:
        connection = http.client.HTTPConnection("127.0.0.1", self._port, timeout=20)
        connection.request(method, f"/api/v1/parts/{PART}{path}", headers=self._headers)
        return connection


@pytest.fixture
def stack(
    db_url: str, monkeypatch: pytest.MonkeyPatch, request: pytest.FixtureRequest
) -> Iterator[tuple[_Services, _Browser]]:
    defaults = droppable.unless_gone.__kwdefaults__
    assert defaults is not None
    monkeypatch.setitem(defaults, "poll_s", 0.02)
    monkeypatch.setitem(defaults, "unwanted_poll_s", 0.05)
    patience = droppable.answer_within.__kwdefaults__
    assert patience is not None
    monkeypatch.setitem(patience, "unwanted_poll_s", 0.05)
    services = _Services()
    geometry = LoopbackServer(services.geometry())
    documents = LoopbackServer(services.documents())
    settings = GatewaySettings(
        geometry_timeout_s=getattr(request, "param", 20.0),
        geometry_url=geometry.url,
        documents_url=documents.url,
        postgres_url=db_url,
        loft_env="dev",
        jwt_secret=TEST_JWT_SECRET,
    )
    gateway = LoopbackServer(build_app(settings))
    servers = (geometry, documents, gateway)
    for server in servers:
        server.start()
    try:
        with httpx.Client(base_url=gateway.url) as client:
            headers = dict(register(client))  # pyright: ignore[reportArgumentType]
        yield services, _Browser(gateway.port, headers)
    finally:
        services.release.set()
        for server in reversed(servers):
            server.stop()


def _until(ready: Callable[[], object]) -> None:
    deadline = time.monotonic() + 20
    while not ready():
        assert time.monotonic() < deadline
        time.sleep(0.01)


def test_a_superseded_evaluate_is_dropped(stack: tuple[_Services, _Browser]) -> None:
    services, browser = stack
    page = browser.ask("POST", "/evaluate")
    assert services.asked.wait(20)
    services.version = 6
    page.close()
    assert services.dropped.wait(20)
    assert services.recorded == []


def test_the_current_version_is_finished_and_recorded_though_the_page_closed(
    stack: tuple[_Services, _Browser],
) -> None:
    """The registers read the verdict: closing the page after an edit must not
    leave the part marked stale. A save made later still supersedes it."""
    services, browser = stack
    browser.ask("POST", "/evaluate").close()
    _until(lambda: services.version_reads >= 2)
    assert not services.dropped.is_set()
    services.release.set()
    _until(lambda: services.recorded)
    assert services.recorded == [5]


def test_a_save_after_the_page_closed_still_supersedes(
    stack: tuple[_Services, _Browser],
) -> None:
    services, browser = stack
    browser.ask("POST", "/evaluate").close()
    _until(lambda: services.version_reads >= 1)
    services.version = 6
    assert services.dropped.wait(20)


def test_an_edit_preview_is_dropped_with_its_editor(
    stack: tuple[_Services, _Browser],
) -> None:
    services, browser = stack
    page = browser.ask("POST", f"/evaluate?before={FEATURE}")
    assert services.asked.wait(20)
    page.close()
    assert services.dropped.wait(20)
    assert services.version_reads == 0


@pytest.mark.parametrize("stack", [0.3], indirect=True)
@pytest.mark.parametrize("path", ["/evaluate", f"/evaluate?before={FEATURE}"])
def test_a_build_slower_than_the_time_limit_goes_on_until_a_newer_version(
    stack: tuple[_Services, _Browser], path: str
) -> None:
    """Only the gateway lost patience: closing the call would stop the build, and
    a part slower than the limit would be stopped at every try."""
    services, browser = stack
    response = browser.ask("POST", path).getresponse()
    assert response.status == 504
    assert "still working" in json.loads(response.read())["error"]["message"]
    reads = services.version_reads
    _until(lambda: services.version_reads >= reads + 3)
    assert not services.dropped.is_set()
    services.version = 6
    assert services.dropped.wait(20)


@pytest.mark.parametrize("stack", [0.3], indirect=True)
def test_late_calls_cannot_fill_the_connection_pool(
    stack: tuple[_Services, _Browser], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A geometry server that is stuck never ends them."""
    monkeypatch.setattr(droppable, "LATE_CALLS_MAX", 0)
    services, browser = stack
    assert browser.ask("POST", "/evaluate").getresponse().status == 504
    assert services.dropped.wait(20)


@pytest.mark.parametrize("stack", [0.3], indirect=True)
def test_a_page_closed_before_the_time_limit_does_not_stop_the_build(
    stack: tuple[_Services, _Browser],
) -> None:
    services, browser = stack
    page = browser.ask("POST", "/evaluate")
    # A page gone before geometry was asked leaves no build to stop.
    assert services.asked.wait(20)
    page.close()
    time.sleep(0.6)
    assert not services.dropped.is_set()
    services.version = 6
    assert services.dropped.wait(20)


def test_an_evaluate_somebody_waits_for_is_answered(
    stack: tuple[_Services, _Browser],
) -> None:
    services, browser = stack
    page = browser.ask("POST", "/evaluate")
    assert services.asked.wait(20)
    services.version = 6
    time.sleep(0.2)
    services.release.set()
    response = page.getresponse()
    assert response.status == 200
    assert json.loads(response.read())["tree_version"] == 5


def test_a_save_is_finished_though_the_page_closed(
    stack: tuple[_Services, _Browser],
) -> None:
    services, browser = stack
    page = browser.ask("DELETE", f"/features/{FEATURE}?expected_tree_version=5")
    assert services.asked.wait(20)
    page.close()
    time.sleep(0.2)
    services.release.set()
    assert services.saved.wait(20)
