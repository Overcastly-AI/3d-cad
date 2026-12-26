"""The gate's estimate with jobs of different kinds (ADMISSION-ONE-AVERAGE).

One average over every job told a sketch solve behind three tiny jobs that
"about 25 s of work" was ahead. These tests hold the estimate to the jobs that
are really there, and hold the protection the estimate exists for: heavy work is
still refused early, and quick jobs passing slow ones starve nobody.

Time is a clock the test moves, so the arithmetic is exact.
"""

import asyncio
from collections.abc import Iterator
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from py_kit import admission
from py_kit.admission import (
    ADMISSION_CONTROL,
    ADMISSION_KIND_ATTR,
    MAX_KINDS,
    OTHER_KIND,
    OVERTAKE_MAX_S,
    AdmissionGate,
    JobKind,
)
from py_kit.app import create_app
from py_kit.config import BaseServiceSettings
from py_kit.errors import ClientGoneError, ServiceOverloadedError
from py_kit.metrics import REGISTRY
from pydantic import BaseModel

pytestmark = pytest.mark.anyio

SKETCH = JobKind("sketch", quick=True)
HOUSE = JobKind("house")
EXPORT = JobKind("export")


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def monotonic(self) -> float:
        return self.now


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Clock]:
    clock = _Clock()
    monkeypatch.setattr(admission, "time", SimpleNamespace(monotonic=clock.monotonic))
    yield clock


class _Request:
    """One request through the gate, finished when the test says so."""

    def __init__(self, gate: AdmissionGate, kind: JobKind, *, gone: bool = False):
        self.kind = kind
        self.inside = False
        self._gone = gone
        self._done = asyncio.Event()
        self.task = asyncio.create_task(self._run(gate))

    async def _run(self, gate: AdmissionGate) -> None:
        async def gone() -> bool:
            return self._gone

        async with gate.admit(kind=self.kind, is_disconnected=gone):
            self.inside = True
            await self._done.wait()

    async def finish(self) -> None:
        self._done.set()
        await self.task
        await _settle()


async def _settle() -> None:
    for _ in range(10):
        await asyncio.sleep(0)


async def _arrive(gate: AdmissionGate, *kinds: JobKind) -> list[_Request]:
    requests: list[_Request] = []
    for kind in kinds:
        requests.append(_Request(gate, kind))
        await _settle()
    return requests


async def _measured(
    gate: AdmissionGate, clock: _Clock, kind: JobKind, *seconds: float
) -> None:
    """Run jobs of *kind* through the gate, one after another."""
    for duration in seconds:
        async with gate.admit(kind=kind):
            clock.now += duration


async def _refusal(gate: AdmissionGate, kind: JobKind) -> ServiceOverloadedError:
    with pytest.raises(ServiceOverloadedError) as raised:
        async with gate.admit(kind=kind):
            pytest.fail("this arrival must be refused")
    return raised.value


# ---------------------------------------------------------------------------
# the estimate
# ---------------------------------------------------------------------------


async def test_a_sketch_behind_tiny_jobs_is_admitted_after_heavy_parts(
    clock: _Clock,
) -> None:
    """The CI case of 2026-12-25: three heavy parts done, one tiny job running,
    two queued. The fourth was told 25 s and refused."""
    gate = AdmissionGate()
    await _measured(gate, clock, HOUSE, 10.0, 12.0, 11.0)
    tiny = await _arrive(gate, SKETCH, SKETCH, SKETCH)
    assert (gate.stats().running, gate.stats().queued) == (1, 2)

    # No tiny job has finished yet, so this is judged on the first guess alone.
    assert gate.estimated_wait_s(SKETCH) <= 1.5
    [arrival] = await _arrive(gate, SKETCH)
    for job in (*tiny, arrival):
        assert job.inside
        await job.finish()


async def test_the_wait_is_the_sum_of_the_jobs_ahead(clock: _Clock) -> None:
    gate = AdmissionGate(max_wait_s=60.0)
    await _measured(gate, clock, HOUSE, 10.0)
    await _measured(gate, clock, EXPORT, 3.0)
    jobs = await _arrive(gate, HOUSE, EXPORT, HOUSE)
    assert gate.estimated_wait_s(EXPORT) == pytest.approx(10 + 3 + 10)
    clock.now += 4.0
    assert gate.estimated_wait_s(EXPORT) == pytest.approx(6 + 3 + 10)
    for job in jobs:
        await job.finish()


async def test_two_slots_drain_the_queue_together(clock: _Clock) -> None:
    gate = AdmissionGate(concurrency=2, max_wait_s=60.0)
    await _measured(gate, clock, HOUSE, 10.0)
    await _measured(gate, clock, EXPORT, 3.0)
    jobs = await _arrive(gate, HOUSE)
    assert gate.estimated_wait_s(HOUSE) == 0.0, "a slot is free"
    jobs += await _arrive(gate, EXPORT, HOUSE)
    # The export's slot frees at 3 s and takes the queued house to 13 s; the
    # running house frees the other at 10 s.
    assert gate.estimated_wait_s(HOUSE) == pytest.approx(10.0)
    for job in jobs:
        await job.finish()


async def test_a_job_past_its_average_is_expected_to_run_on(clock: _Clock) -> None:
    gate = AdmissionGate(max_wait_s=20.0)
    await _measured(gate, clock, EXPORT, 3.0)
    [running] = await _arrive(gate, EXPORT)
    clock.now += 3.0
    assert gate.estimated_wait_s(EXPORT) == pytest.approx(0.0)
    clock.now += 5.0
    assert gate.estimated_wait_s(EXPORT) == pytest.approx(5.0)
    clock.now += 500.0
    # A guess, so on its own it never turns an arrival away.
    assert gate.estimated_wait_s(EXPORT) == pytest.approx(10.0)
    await running.finish()


async def test_an_unknown_kind_gets_the_first_guess_not_the_others_average(
    clock: _Clock,
) -> None:
    gate = AdmissionGate(initial_service_time_s=2.0)
    await _measured(gate, clock, HOUSE, 30.0)
    assert gate.expected_s(EXPORT) == 2.0
    await _measured(gate, clock, EXPORT, 6.0)
    assert gate.expected_s(EXPORT) == pytest.approx(6.0), "measured from the first"
    assert gate.expected_s(HOUSE) == pytest.approx(30.0)


async def test_the_number_of_kinds_is_bounded(clock: _Clock) -> None:
    gate = AdmissionGate()
    for index in range(MAX_KINDS + 20):
        await _measured(gate, clock, JobKind(f"kind-{index}"), 1.0)
    times = gate.stats().service_times_s
    assert len(times) <= MAX_KINDS + 1
    assert OTHER_KIND in times


async def test_a_failed_job_can_raise_an_average_but_not_lower_it(
    clock: _Clock,
) -> None:
    """A request refused as invalid in a millisecond says nothing about what the
    valid ones cost; one that ran 40 s before it failed does."""
    gate = AdmissionGate()
    await _measured(gate, clock, HOUSE, 20.0)
    for _ in range(10):
        with pytest.raises(ValueError):
            async with gate.admit(kind=HOUSE):
                raise ValueError("invalid")
    assert gate.expected_s(HOUSE) == pytest.approx(20.0)
    with pytest.raises(ValueError):
        async with gate.admit(kind=HOUSE):
            clock.now += 40.0
            raise ValueError("late")
    assert gate.expected_s(HOUSE) == pytest.approx(30.0)


# ---------------------------------------------------------------------------
# protection against overload
# ---------------------------------------------------------------------------


async def test_a_flood_of_heavy_jobs_is_refused_early(clock: _Clock) -> None:
    gate = AdmissionGate(max_wait_s=20.0, queue_depth=8)
    await _measured(gate, clock, HOUSE, 9.0)
    jobs = await _arrive(gate, HOUSE, HOUSE, HOUSE)
    error = await _refusal(gate, HOUSE)
    assert error.details["reason"] == "predicted_wait"
    assert error.details["queued"] == 2
    assert error.retry_after_s == 27, "the same number the refusal was made on"
    # The running one is 7.5 s in: 1.5 + 9 + 9 now fits.
    clock.now += 7.5
    jobs += await _arrive(gate, HOUSE)
    for job in jobs:
        await job.finish()


async def test_quick_jobs_do_not_get_past_the_depth_cap(clock: _Clock) -> None:
    gate = AdmissionGate(queue_depth=2, max_wait_s=1000.0)
    jobs = await _arrive(gate, HOUSE, HOUSE, HOUSE)
    assert (await _refusal(gate, SKETCH)).details["reason"] == "queue_full"
    for job in jobs:
        await job.finish()


# ---------------------------------------------------------------------------
# quick jobs pass slow ones, within a bound
# ---------------------------------------------------------------------------


async def test_a_sketch_goes_ahead_of_waiting_rebuilds_but_not_the_running_one(
    clock: _Clock,
) -> None:
    gate = AdmissionGate(max_wait_s=20.0)
    await _measured(gate, clock, HOUSE, 9.0)
    await _measured(gate, clock, SKETCH, 0.01)
    running, waiting, last = await _arrive(gate, HOUSE, HOUSE, HOUSE)
    # A heavy job would be refused here (27 s); the sketch has 9 s ahead of it.
    assert gate.estimated_wait_s(SKETCH) == pytest.approx(9.0)
    first, second = await _arrive(gate, SKETCH, SKETCH)
    assert not first.inside
    assert gate.stats().running == 1

    await running.finish()
    assert first.inside
    assert not (second.inside or waiting.inside)
    await first.finish()
    assert second.inside, "quick jobs keep their own order"
    await second.finish()
    assert waiting.inside
    await waiting.finish()
    await last.finish()


async def test_a_stream_of_sketches_cannot_starve_a_rebuild(clock: _Clock) -> None:
    gate = AdmissionGate(max_wait_s=1000.0, queue_depth=100)
    await _measured(gate, clock, SKETCH, 0.4)
    running, rebuild = await _arrive(gate, HOUSE, HOUSE)
    sketches = await _arrive(gate, *[SKETCH] * 12)
    await running.finish()
    passed = 0
    for sketch in sketches:
        if rebuild.inside:
            break
        assert sketch.inside
        clock.now += 0.4
        await sketch.finish()
        passed += 1
    assert rebuild.inside
    assert passed == int(OVERTAKE_MAX_S / 0.4)
    await rebuild.finish()
    for sketch in sketches[passed:]:
        await sketch.finish()


async def test_nothing_is_held_past_the_wait_it_was_admitted_on(
    clock: _Clock,
) -> None:
    gate = AdmissionGate(max_wait_s=20.0)
    await _measured(gate, clock, HOUSE, 19.9)
    await _measured(gate, clock, SKETCH, 0.2)
    running, rebuild = await _arrive(gate, HOUSE, HOUSE)  # admitted on 19.9 s
    assert gate.estimated_wait_s(SKETCH) == pytest.approx(2 * 19.9)
    await running.finish()
    await rebuild.finish()


async def test_a_quick_kind_that_turns_slow_waits_like_the_others(
    clock: _Clock,
) -> None:
    gate = AdmissionGate(max_wait_s=60.0)
    await _measured(gate, clock, HOUSE, 9.0)
    await _measured(gate, clock, SKETCH, 4.0)
    jobs = await _arrive(gate, HOUSE, HOUSE)
    assert gate.estimated_wait_s(SKETCH) == pytest.approx(18.0)
    for job in jobs:
        await job.finish()


# ---------------------------------------------------------------------------
# cancellation and disconnects
# ---------------------------------------------------------------------------


async def test_a_canceled_waiter_stops_counting_at_once(clock: _Clock) -> None:
    gate = AdmissionGate(max_wait_s=60.0)
    await _measured(gate, clock, HOUSE, 10.0)
    running, waiting = await _arrive(gate, HOUSE, HOUSE)
    assert gate.estimated_wait_s(HOUSE) == pytest.approx(20.0)
    waiting.task.cancel()
    await _settle()
    assert gate.estimated_wait_s(HOUSE) == pytest.approx(10.0)
    assert gate.stats().queued == 0
    await running.finish()


async def test_canceled_as_its_turn_comes_the_slot_goes_to_the_next(
    clock: _Clock,
) -> None:
    """Both orders of the race: the slot handed over first, and the cancel
    first. Losing the slot in either would close the gate for good."""
    for cancel_first in (False, True):
        gate = AdmissionGate()
        running, waiting, following = await _arrive(gate, HOUSE, HOUSE, HOUSE)
        if cancel_first:
            waiting.task.cancel()
            running._done.set()  # pyright: ignore[reportPrivateUsage]
        else:
            running._done.set()  # pyright: ignore[reportPrivateUsage]
            await running.task  # the slot is handed over; the waiter has not run
            waiting.task.cancel()
        await _settle()
        assert waiting.task.cancelled()
        assert following.inside
        await following.finish()
        assert (gate.stats().running, gate.stats().queued) == (0, 0)
        assert gate.estimated_wait_s() == 0.0


async def test_a_gone_client_gives_its_slot_on_and_teaches_nothing(
    clock: _Clock,
) -> None:
    gate = AdmissionGate()
    await _measured(gate, clock, HOUSE, 5.0)
    [running] = await _arrive(gate, HOUSE)
    gone = _Request(gate, HOUSE, gone=True)
    await _settle()
    [following] = await _arrive(gate, HOUSE)
    clock.now += 5.0
    await running.finish()
    with pytest.raises(ClientGoneError):
        await gone.task
    assert following.inside
    assert gate.expected_s(HOUSE) == pytest.approx(5.0)
    clock.now += 5.0
    await following.finish()
    assert gate.expected_s(HOUSE) == pytest.approx(5.0)


async def test_a_waiter_whose_client_leaves_gives_up_its_place_at_once(
    clock: _Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Not when its turn comes: until then it filled a place and counted as work
    ahead of the version the page had moved on to."""
    monkeypatch.setattr(admission, "_GONE_POLL_S", 0.01)
    gate = AdmissionGate(queue_depth=1, max_wait_s=60.0)
    await _measured(gate, clock, HOUSE, 10.0)
    [running] = await _arrive(gate, HOUSE)
    stale = _Request(gate, HOUSE, gone=True)
    await _settle()
    assert gate.stats().queued == 1
    assert gate.estimated_wait_s(HOUSE) == pytest.approx(20.0)
    with pytest.raises(ClientGoneError):
        await asyncio.wait_for(stale.task, 5)
    assert not stale.inside
    assert gate.stats().queued == 0
    assert gate.estimated_wait_s(HOUSE) == pytest.approx(10.0)
    [current] = await _arrive(gate, HOUSE)
    await running.finish()
    assert current.inside
    await current.finish()


# ---------------------------------------------------------------------------
# wiring
# ---------------------------------------------------------------------------


class _Body(BaseModel):
    size: int


def _app() -> FastAPI:
    settings = BaseServiceSettings(service_name="test-kinds", loft_env="dev")
    app = create_app(settings, title="t", version="0")

    @app.post("/jobs/{name}", dependencies=[ADMISSION_CONTROL])
    def job(name: str, body: _Body) -> dict[str, int]:
        return {name: body.size}

    return app


def test_each_route_is_a_kind_unless_the_service_says_more() -> None:
    app = _app()
    gate: AdmissionGate = app.state.admission_gate
    with TestClient(app) as client:
        assert client.post("/jobs/a", json={"size": 1}).status_code == 200
        assert list(gate.stats().service_times_s) == ["/jobs/{name}"]

        def by_size(path: str, body: object) -> JobKind:
            return JobKind(f"{path} {body}")

        setattr(app.state, ADMISSION_KIND_ATTR, by_size)
        assert client.post("/jobs/a", json={"size": 7}).status_code == 200
        kind = "/jobs/{name} {'size': 7}"
        assert kind in gate.stats().service_times_s
        # Not JSON at all: the handler refuses it, as it did before.
        broken = client.post("/jobs/a", content=b"\xff", headers={"content-type": "x"})
        assert broken.status_code == 422
    name = "loft_admission_service_seconds_count"
    assert REGISTRY.get_sample_value(name, {"kind": kind}) == 1.0
