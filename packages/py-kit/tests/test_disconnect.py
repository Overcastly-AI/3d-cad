"""A dropped connection is SEEN inside the app, over a real socket.

``TestClient`` has no connection to drop, and a faked ``is_disconnected`` passed
while the real one never turned true behind ``BaseHTTPMiddleware``.
"""

import asyncio
import http.client
import threading
import time
from collections.abc import Iterator

import pytest
from fastapi import FastAPI, Request
from py_kit.admission import ADMISSION_CONTROL
from py_kit.app import REQUEST_ID_HEADER, create_app
from py_kit.config import BaseServiceSettings
from py_kit.loopback import LoopbackServer
from pydantic import BaseModel


class _Job(BaseModel):
    name: str


class _Stage:
    def __init__(self) -> None:
        self.gone = threading.Event()
        self.waiting = threading.Event()
        self.started = threading.Event()
        self.release = threading.Event()
        self.ran: list[str] = []


def _app(stage: _Stage) -> FastAPI:
    app = create_app(BaseServiceSettings(), title="t", version="0")

    @app.post("/watch")
    async def watch(job: _Job, request: Request) -> dict[str, str]:
        stage.waiting.set()
        for _ in range(1000):
            if await request.is_disconnected():
                stage.gone.set()
                break
            await asyncio.sleep(0.01)
        return {"name": job.name}

    @app.post("/slow", dependencies=[ADMISSION_CONTROL])
    def slow(job: _Job) -> dict[str, str]:
        stage.ran.append(job.name)
        stage.started.set()
        if job.name == "running":
            assert stage.release.wait(20)
        return {"name": job.name}

    return app


@pytest.fixture
def served() -> Iterator[tuple[_Stage, FastAPI, int]]:
    stage = _Stage()
    app = _app(stage)
    server = LoopbackServer(app)
    server.start()
    try:
        yield stage, app, server.port
    finally:
        stage.release.set()
        server.stop()


def _post(port: int, path: str, name: str) -> http.client.HTTPConnection:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    connection.request(
        "POST",
        path,
        body=_Job(name=name).model_dump_json(),
        headers={"Content-Type": "application/json", REQUEST_ID_HEADER: f"id-{name}"},
    )
    return connection


def test_a_handler_sees_its_client_hang_up(
    served: tuple[_Stage, FastAPI, int],
) -> None:
    stage, _, port = served
    connection = _post(port, "/watch", "a")
    assert stage.waiting.wait(10)
    assert not stage.gone.is_set()
    connection.close()
    assert stage.gone.wait(10)


def test_a_queued_request_whose_client_left_never_runs(
    served: tuple[_Stage, FastAPI, int],
) -> None:
    stage, app, port = served
    gate = app.state.admission_gate

    def queued(count: int) -> None:
        until = time.monotonic() + 10
        while gate._queued != count:
            assert time.monotonic() < until
            time.sleep(0.01)

    running = _post(port, "/slow", "running")
    assert stage.started.wait(10)
    abandoned = _post(port, "/slow", "abandoned")
    queued(1)
    waiting = _post(port, "/slow", "waiting")
    queued(2)
    abandoned.close()
    time.sleep(0.2)  # let the server read the hang-up
    stage.release.set()
    for connection, name in ((running, "running"), (waiting, "waiting")):
        response = connection.getresponse()
        assert response.status == 200
        assert response.getheader(REQUEST_ID_HEADER) == f"id-{name}"
        connection.close()
    assert stage.ran == ["running", "waiting"]
