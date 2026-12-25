"""Bounded admission control for CPU-bound routes (docs/PERF.md CONC-2).

WHY THIS EXISTS, in one measurement. Sixteen simultaneous 50-feature evaluates
were issued at one geometry worker on 2026-08-01. Thirteen of them finished
**within 0.4 s of each other, at 39-40 s**::

    completions (s): 29.3 35.2 36.4 37.4 37.9 39.2 39.4 39.4 39.4 39.5
                     39.5 39.5 39.5 39.5 39.6 39.6

That is *processor sharing*: every request creeps forward together instead of
one finishing while the others wait. It is the worst possible policy under a
client deadline, because it converts "some requests are late" into "every
request is late". Against the gateway's read timeout it delivered **1 of 16**
useful answers where a plain FIFO queue on the identical hardware delivers
**11 of 16** — same CPU, same work, 11x the output.

Nothing in the stack bounded the concurrency: httpx defaults to 100
connections, anyio's threadpool to 40 workers, and a geometry worker has
**one** effective core because OCP does not release the GIL (CONC-5). So the
fix is not a faster kernel, it is a queue.

WHAT THIS DOES

``AdmissionGate`` admits at most ``concurrency`` requests into the expensive
section at a time and makes the rest **wait in arrival order** (one bounded
exception, below). Waiting costs a coroutine, not a thread and not a core. Past
the bound the gate **refuses**, and refuses honestly:

* it refuses BEFORE any work starts, so nothing is computed and discarded —
  the CLAUDE.md "do not silently drop work" rule read literally: the only work
  this module discards is work it never began;
* it answers 503 ``service_overloaded`` with a ``Retry-After`` derived from the
  gate's own **measured** service times (an average per KIND of job), not
  from a constant somebody guessed;
* it never answers 502 "unreachable". The service is up. Saying otherwise is
  the CONC-3 defect in a different costume.

Three refusal reasons, deliberately distinguishable in the metric:

``queue_full``
    ``queue_depth`` requests are already waiting. A hard cap on memory and on
    how far ahead the queue can commit.
``predicted_wait``
    The queue is shorter than the cap, but the jobs actually ahead are expected
    to take longer than ``max_wait_s``. Adaptive: the same queue depth is fine
    for 0.2 s sketch edits and hopeless for 40 s rebuilds, and only measured
    service times can tell those apart.
``wait_timeout``
    It waited, the estimate was optimistic, and the budget ran out. The
    backstop that makes ``max_wait_s`` a real bound rather than a hope.

ONE AVERAGE PER KIND OF JOB (ADMISSION-ONE-AVERAGE). The routes behind one gate
differ by four orders of magnitude: a sketch check takes 2 ms, a cold rebuild of
a 760-feature house 30 s. One average over both described neither. On
2026-12-25 it stood at 8.1 s after a few heavy parts, and a sketch solve behind
three tiny jobs was refused as "25 s of work ahead". So each job names its
:class:`JobKind`, each kind has its own average, and the predicted wait is the
sum over the jobs really ahead: what is left of the running ones plus the whole
of the queued ones. ``Retry-After`` is that same number.

QUICK JOBS MAY PASS SLOW ONES, within a bound. A right estimate alone still puts
a 2 ms sketch check behind every rebuild already queued, up to ``max_wait_s``,
or refuses it. Letting it pass costs each of those rebuilds 2 ms. So a kind
marked ``quick`` goes ahead of waiting jobs that are not, as long as its measured
average really is short (:data:`QUICK_MAX_S`), and each waiting job can be held
back by :data:`OVERTAKE_MAX_S` of PREDICTED time in total, after which nothing
passes it: a stream of sketch edits cannot starve a rebuild. Nothing overtakes the
RUNNING job, and nothing runs beside it: this changes the order, never the
concurrency.

STATE, AND WHY IT CANNOT CROSS REQUESTS. Correctness under load is currently
clean (96 audited responses, zero crossed bodies —
``services/geometry/tests/test_concurrent_modelers.py``), and shared mutable
state is exactly how that would break. So this object holds only the jobs inside
and waiting (a kind and a few times each, at most ``concurrency + queue_depth``
of them) and one average per kind (at most :data:`MAX_KINDS`). It never touches
a body, a tree, or a result, so nothing of one request can be handed to another.
All of it is mutated only from the event-loop thread.
"""

import asyncio
import heapq
import math
import time
from collections.abc import (
    AsyncGenerator,
    AsyncIterator,
    Awaitable,
    Callable,
    Mapping,
    Sequence,
)
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from typing import Final

from fastapi import Depends, Request
from fastapi.params import Depends as DependsMarker

from py_kit.errors import ClientGoneError, ServiceOverloadedError
from py_kit.logging import get_logger
from py_kit.metrics import (
    ADMISSION_ABANDONED,
    ADMISSION_IN_FLIGHT,
    ADMISSION_QUEUED,
    ADMISSION_REJECTED,
    ADMISSION_SERVICE,
    ADMISSION_WAIT,
)

_logger = get_logger("py_kit.admission")

#: Weight of the newest sample in a kind's running average (EWMA), once the kind
#: has a few. 0.25 keeps the estimate responsive to a change of part size (a few
#: requests) without letting one 40 s outlier dictate the next minute of
#: admission decisions.
_EWMA_ALPHA: Final = 0.25

#: Floor on the advertised ``Retry-After``. Below one second the header is
#: meaningless (RFC 9110 delta-seconds is integral) and a stampede of
#: sub-second retries is worse than none.
_MIN_RETRY_AFTER_S: Final = 1

#: Ceiling on the advertised ``Retry-After``. A number larger than this is not
#: actionable advice, it is an outage report; cap it and let the client decide.
_MAX_RETRY_AFTER_S: Final = 300


#: Kinds one gate keeps an average for. A caller names kinds from its own route
#: table, so this is never reached; it is what makes the state bounded.
MAX_KINDS: Final = 128

#: The kind a job past :data:`MAX_KINDS` is counted under.
OTHER_KIND: Final = "other"

#: The longest a ``quick`` kind may take on average and still pass slower jobs,
#: and what one is expected to take before the first has finished.
QUICK_MAX_S: Final = 0.5

#: The longest a waiting job is held back by quick jobs passing it, in total, by
#: what those jobs are expected to take.
OVERTAKE_MAX_S: Final = 2.0

#: The least one overtaking is charged, so that jobs measured at a millisecond
#: cannot pass the same waiting job without end.
_OVERTAKE_MIN_S: Final = 0.05


#: How often a waiting job looks whether its caller is still there.
_GONE_POLL_S: Final = 0.2


@dataclass(frozen=True)
class JobKind:
    """What sort of job is asking: jobs of one kind share an average.

    ``quick`` says such a job is worth letting past slower ones (see the module
    docstring). It is a claim the gate checks against the measured average.
    """

    name: str
    quick: bool = False


#: The kind of a caller that names none: a gate all of whose jobs are alike.
ANY_JOB: Final = JobKind("any")


@dataclass
class _Average:
    """The running average of one kind."""

    seconds: float
    samples: int = 0

    def add(self, seconds: float) -> None:
        # The first sample replaces the guess and the next few count equally, so
        # a kind is judged by what it costs from its first completion on.
        self.samples += 1
        weight = max(_EWMA_ALPHA, 1.0 / self.samples)
        self.seconds += weight * (seconds - self.seconds)


@dataclass(eq=False)
class _Job:
    """One admitted or waiting request: its kind and its times, nothing of it."""

    kind: JobKind
    #: How much longer quick jobs passing this one may still hold it back.
    slack_s: float = 0.0
    #: When it got its slot (``time.monotonic()``).
    started: float = 0.0
    #: Resolved when a slot is handed to it. None for one that never waited.
    turn: asyncio.Future[None] | None = field(default=None)


@dataclass(frozen=True)
class AdmissionStats:
    """A point-in-time read of the gate (for ``/readyz`` reports and tests)."""

    running: int
    queued: int
    #: Measured average seconds per kind; kinds with no completion are absent.
    service_times_s: Mapping[str, float]
    concurrency: int
    queue_depth: int


class AdmissionGate:
    """A bounded queue in front of an expensive, non-parallel section.

    ``concurrency`` is how many requests may be *inside* the section at once.
    For OCCT work the honest value is **1 per effective core of this process**,
    and a geometry worker has exactly one (CONC-5): admitting a second request
    does not make it finish sooner, it makes both finish later.

    ``queue_depth`` is how many may WAIT. ``max_wait_s`` is the longest a
    request may wait before the gate gives up on it — the knob that decides
    whether the answer to overload is "everyone waits forever" or "some of you
    get served and the rest get told when to come back".

    ``initial_service_time_s`` is what a kind is expected to take before its
    first completion, so the very first burst is still judged against something
    plausible rather than against zero. A new kind is NOT judged by the others:
    what a house costs says nothing about a sketch.

    ``name`` is what the refusal says is at capacity (``Geometry`` for the
    OCCT routes; documents names its plugin-expansion lane).
    """

    def __init__(
        self,
        *,
        concurrency: int = 1,
        queue_depth: int = 8,
        max_wait_s: float = 20.0,
        initial_service_time_s: float = 2.0,
        name: str = "Geometry",
    ) -> None:
        if concurrency < 1:
            raise ValueError("concurrency must be >= 1")
        if queue_depth < 0:
            raise ValueError("queue_depth must be >= 0")
        if max_wait_s <= 0:
            raise ValueError("max_wait_s must be > 0")
        self._name = name
        self._concurrency = concurrency
        self._queue_depth = queue_depth
        self._max_wait_s = max_wait_s
        self._initial_s = max(initial_service_time_s, 0.001)
        self._averages: dict[str, _Average] = {}
        #: The jobs that have a slot, and those waiting for one in the order they
        #: will get it. Nothing waits while a slot is free.
        self._holding: list[_Job] = []
        self._waiting: list[_Job] = []
        self._running = 0

    # --- introspection ------------------------------------------------------

    def stats(self) -> AdmissionStats:
        """Current occupancy — read by the readiness report and by tests."""
        return AdmissionStats(
            running=self._running,
            queued=self._queued,
            service_times_s={k: a.seconds for k, a in self._averages.items()},
            concurrency=self._concurrency,
            queue_depth=self._queue_depth,
        )

    @property
    def _queued(self) -> int:
        return len(self._waiting)

    @property
    def _full(self) -> bool:
        return len(self._holding) >= self._concurrency

    def expected_s(self, kind: JobKind) -> float:
        """How long a job of *kind* takes: measured, or the guess before that."""
        average = self._averages.get(self._name_of(kind))
        if average is not None:
            return average.seconds
        return min(self._initial_s, QUICK_MAX_S) if kind.quick else self._initial_s

    def estimated_wait_s(self, kind: JobKind = ANY_JOB) -> float:
        """How long a job of *kind* arriving now would wait for its slot."""
        return self._wait_behind(self._waiting[: self._place(kind)])

    def _name_of(self, kind: JobKind) -> str:
        known = kind.name in self._averages or len(self._averages) < MAX_KINDS
        return kind.name if known else OTHER_KIND

    def _remaining_s(self, job: _Job, now: float) -> float:
        """What is left of a job that has a slot.

        One past its average is not about to finish: durations are heavy-tailed,
        so it is expected to run on for as long as it has already overrun. That
        guess stops at half of ``max_wait_s``: it is a guess, and on its own it
        must not turn away an arrival that waiting would serve.
        """
        left = self.expected_s(job.kind) - (now - job.started)
        return left if left >= 0 else min(-left, self._max_wait_s / 2)

    def _wait_behind(self, ahead: Sequence[_Job]) -> float:
        """When a slot frees up for a job with *ahead* waiting before it."""
        if not self._full:
            return 0.0
        now = time.monotonic()
        free_at = [self._remaining_s(job, now) for job in self._holding]
        heapq.heapify(free_at)
        for job in ahead:
            heapq.heapreplace(free_at, free_at[0] + self.expected_s(job.kind))
        return free_at[0]

    def _is_quick(self, kind: JobKind) -> bool:
        return kind.quick and self.expected_s(kind) <= QUICK_MAX_S

    def _overtake_cost_s(self, kind: JobKind) -> float:
        return max(self.expected_s(kind), _OVERTAKE_MIN_S)

    def _place(self, kind: JobKind) -> int:
        """Where in the queue a job of *kind* goes: last, or for a quick one
        ahead of the slower jobs at the end that can still be held back."""
        place = len(self._waiting)
        if self._is_quick(kind):
            cost = self._overtake_cost_s(kind)
            while place > 0:
                last = self._waiting[place - 1]
                if self._is_quick(last.kind) or last.slack_s < cost:
                    break
                place -= 1
        return place

    # --- admission ----------------------------------------------------------

    def _retry_after(self, wait_s: float) -> int:
        return max(_MIN_RETRY_AFTER_S, min(_MAX_RETRY_AFTER_S, math.ceil(wait_s)))

    def _refuse(
        self, reason: str, kind: JobKind, wait_s: float
    ) -> ServiceOverloadedError:
        ADMISSION_REJECTED.labels(reason=reason).inc()
        retry_after_s = self._retry_after(wait_s)
        _logger.warning(
            "admission_refused",
            reason=reason,
            kind=kind.name,
            running=[job.kind.name for job in self._holding],
            queued=[job.kind.name for job in self._waiting],
            expected_wait_s=round(wait_s, 3),
            retry_after_s=retry_after_s,
        )
        return ServiceOverloadedError(
            f"{self._name} is at capacity and this request would not be served in "
            f"time (about {retry_after_s} s of work is already queued ahead of "
            "it). Nothing was computed and discarded — retry after the "
            "interval in Retry-After.",
            retry_after_s=retry_after_s,
            details={
                "reason": reason,
                "running": self._running,
                "queued": self._queued,
                "concurrency": self._concurrency,
                "queue_depth": self._queue_depth,
                "retry_after_s": retry_after_s,
            },
        )

    @asynccontextmanager
    async def admit(
        self,
        *,
        is_disconnected: Callable[[], Awaitable[bool]] | None = None,
        kind: JobKind = ANY_JOB,
    ) -> AsyncGenerator[float]:
        """Enter the expensive section, or raise :class:`ServiceOverloadedError`.

        Yields the seconds spent queueing (0.0 when admitted immediately).
        *kind* decides which average the job is judged by and adds to.

        ``is_disconnected`` is asked while the job waits and once more when its
        turn comes: a request whose browser gave up would otherwise burn a full
        core producing an answer with no reader, and until then hold a place in
        the queue and count as work ahead of everybody behind it.
        """
        # The depth cap governs WAITING, not arriving: a free slot is served
        # even at ``queue_depth=0``, which is what makes 0 mean "never queue,
        # shed instead" rather than "refuse everything".
        place = self._place(kind)
        predicted = self._wait_behind(self._waiting[:place])
        if self._full and self._queued >= self._queue_depth:
            raise self._refuse("queue_full", kind, predicted)
        if predicted > self._max_wait_s:
            raise self._refuse("predicted_wait", kind, predicted)

        arrived = time.monotonic()
        # A job may be held back, but never past the wait it was admitted on.
        slack = min(OVERTAKE_MAX_S, self._max_wait_s - predicted)
        job = _Job(kind=kind, slack_s=slack)
        if self._full:
            await self._wait_turn(job, place, is_disconnected)
        else:
            self._give_slot(job)
        waited = time.monotonic() - arrived
        ADMISSION_WAIT.observe(waited)

        try:
            if is_disconnected is not None and await is_disconnected():
                raise self._abandon(waited)
            async with self._running_job(job):
                yield waited
        finally:
            self._give_back(job)

    @asynccontextmanager
    async def _running_job(self, job: _Job) -> AsyncGenerator[None]:
        """Count *job* as running, and learn from how long it takes."""
        self._running += 1
        ADMISSION_IN_FLIGHT.inc()
        started = time.monotonic()
        finished = False
        try:
            yield
            finished = True
        finally:
            self._observe_service(
                job.kind, time.monotonic() - started, finished=finished
            )
            self._running -= 1
            ADMISSION_IN_FLIGHT.dec()

    def _abandon(self, waited: float) -> ClientGoneError:
        ADMISSION_ABANDONED.inc()
        _logger.info("admission_abandoned", waited_s=round(waited, 3))
        return ClientGoneError("Client disconnected before its turn came up.")

    async def _wait_turn(
        self,
        job: _Job,
        place: int,
        is_disconnected: Callable[[], Awaitable[bool]] | None,
    ) -> None:
        """Queue *job* at *place* until it is handed a slot; refuse it when that
        takes too long, and forget it when its caller leaves."""
        cost = self._overtake_cost_s(job.kind)
        for passed in self._waiting[place:]:
            passed.slack_s -= cost
        loop = asyncio.get_running_loop()
        job.turn = loop.create_future()
        arrived = loop.time()
        self._waiting.insert(place, job)
        ADMISSION_QUEUED.inc()
        try:
            while not job.turn.done():
                waited = loop.time() - arrived
                if waited >= self._max_wait_s:
                    self._leave_queue(job)
                    raise self._refuse(
                        "wait_timeout", job.kind, self.estimated_wait_s(job.kind)
                    )
                left = self._max_wait_s - waited
                await asyncio.wait({job.turn}, timeout=min(left, _GONE_POLL_S))
                if job.turn.done() or is_disconnected is None:
                    continue
                # The turn may come during this very question, and then the
                # check after admission gives the slot on.
                if await is_disconnected() and not job.turn.done():
                    self._leave_queue(job)
                    raise self._abandon(loop.time() - arrived)
        except BaseException:
            # Canceled while waiting, or just as its turn came: the slot must go
            # to the next in line, or the gate is one slot short for good.
            self._leave_queue(job)
            if job in self._holding:
                self._give_back(job)
            raise
        finally:
            ADMISSION_QUEUED.dec()

    def _leave_queue(self, job: _Job) -> None:
        if job in self._waiting:
            self._waiting.remove(job)

    def _give_slot(self, job: _Job) -> None:
        job.started = time.monotonic()
        self._holding.append(job)

    def _give_back(self, job: _Job) -> None:
        """Return *job*'s slot and hand it to the next in line."""
        self._holding.remove(job)
        while self._waiting and not self._full:
            following = self._waiting.pop(0)
            # A canceled waiter has not run yet to leave the queue itself.
            if following.turn is not None and not following.turn.done():
                self._give_slot(following)
                following.turn.set_result(None)

    def _observe_service(
        self, kind: JobKind, seconds: float, *, finished: bool = True
    ) -> None:
        """Fold one job's duration into its kind's average.

        A job that failed or was canceled proves only that the work takes at
        least this long: it may raise the average, never lower it. Otherwise a
        run of requests refused as invalid within a millisecond would make the
        heavy ones behind them look free.
        """
        name = self._name_of(kind)
        ADMISSION_SERVICE.labels(kind=name).observe(seconds)
        if not finished and seconds <= self.expected_s(kind):
            return
        self._averages.setdefault(name, _Average(self._initial_s)).add(seconds)


#: Where the gate lives on ``app.state``. One attribute name, read by the
#: dependency below and written once by a service's lifespan — the same shape
#: as ``rate_limiter`` (:mod:`py_kit.ratelimit`).
ADMISSION_GATE_ATTR: Final = "admission_gate"


#: Where a service puts how it names its jobs: a function from the route's path
#: template and the parsed JSON body (None when there is none) to a
#: :class:`JobKind`. Without one, each route is a kind.
ADMISSION_KIND_ATTR: Final = "admission_kind"

type JobKindOf = Callable[[str, object], JobKind]


async def _job_kind(request: Request) -> JobKind:
    """The kind of *request*, by the service's own rule or by its route.

    The body is the one FastAPI has read and parsed before any dependency runs
    (Starlette keeps it on the request), so looking at it costs nothing. One that
    is not JSON is the handler's to refuse, not this function's.
    """
    route = request.scope.get("route")
    path = str(getattr(route, "path", ANY_JOB.name))
    kind_of: JobKindOf | None = getattr(request.app.state, ADMISSION_KIND_ATTR, None)
    if kind_of is None:
        return JobKind(path)
    try:
        body: object = await request.json()
    except (ValueError, RecursionError):
        body = None
    return kind_of(path, body)


def get_admission_gate(request: Request) -> AdmissionGate | None:
    """The installed gate, or ``None`` when admission control is off."""
    return getattr(request.app.state, ADMISSION_GATE_ATTR, None)


async def _admission_dependency(request: Request) -> AsyncIterator[None]:
    """Hold a slot in the gate for the whole handler (a ``yield`` dependency).

    ``None`` installed is a deliberate no-op rather than an error: unit suites,
    ``documents``, and a single-user localhost stack have nothing to admit, and
    a bound that only exists when configured is one less thing to get wrong.
    """
    gate = get_admission_gate(request)
    if gate is None:
        yield
        return
    kind = await _job_kind(request)
    async with gate.admit(is_disconnected=request.is_disconnected, kind=kind):
        yield


def admission_controlled() -> DependsMarker:
    """Route dependency: queue this route behind the process's admission gate.

    Applied as ``dependencies=[ADMISSION_CONTROL]`` on the expensive routes. It
    declares no request or response schema, so it does **not** move the OpenAPI
    contract (same posture as the gateway's ``COMPUTE_RATE_LIMIT``).
    """
    return Depends(_admission_dependency)


#: Shared marker for the CPU-bound surface — one queue per process, across all
#: the expensive routes, so a caller cannot dodge the bound by fanning out
#: across endpoints.
ADMISSION_CONTROL: Final = admission_controlled()
