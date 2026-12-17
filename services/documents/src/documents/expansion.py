"""Plugin expansion off the event loop, bounded, and inside the gateway's
budget (PLUGIN-UPDATE-OFFLOOP).

Expanding a custom feature (a deck's 200 members, a wall framing its doors,
the dry runs behind every ``plugin_update`` offer) is pure Python and
CPU-bound. It ran on documents' one event loop, so while an Update all of 15
decks expanded for 15.2 s every other request of every user waited, and the
gateway's 504 at 10 s told the user it failed while it went on to commit.

Three rules, in one place:

* **Off the loop.** :func:`off_loop` runs a synchronous expansion step in a
  worker thread. The step reads and writes the ORM rows the handler already
  loaded (no session call, no lazy load: the sessions never expire on commit
  and ``Feature``/``Part`` have no relationships), while the handler awaits
  it, so no two threads touch a session at once.
* **Bounded.** The threads are an :class:`ExpansionLane`: at most
  :data:`EXPANSION_CONCURRENCY` expansions at once, the rest waiting in FIFO
  order, and past :data:`EXPANSION_QUEUE_DEPTH` waiters (or a predicted wait
  over :data:`EXPANSION_MAX_WAIT_S`) a 503 ``service_overloaded`` with a
  measured ``Retry-After`` before any work starts (:mod:`py_kit.admission`).
  Python threads share one core, so more would only make each finish later.
* **Never commit past the budget.** A write that has run longer than
  :data:`~py_kit.budgets.DOCUMENTS_COMMIT_BUDGET_S` since the request
  arrived is refused with nothing written (:func:`check_budget`), and the
  writes that answer with the whole tree build it BEFORE they commit, so a
  commit is always answered inside the gateway's timeout.

Off a request (a script, a direct call in a test) there is no lane and no
clock: the step runs inline and no budget applies.
"""

import contextvars
import time
from collections.abc import Callable
from typing import Final

import anyio.to_thread
from anyio import CapacityLimiter
from py_kit.admission import AdmissionGate
from py_kit.budgets import DOCUMENTS_COMMIT_BUDGET_S
from py_kit.errors import ApiError
from starlette.types import ASGIApp, Receive, Scope, Send

#: Expansions running at once. Two, not one, so a small edit is not queued
#: behind one large Update all; not more, as the GIL gives them one core.
EXPANSION_CONCURRENCY: Final = 2

#: Expansions that may wait for a thread; past it, 503 before any work.
EXPANSION_QUEUE_DEPTH: Final = 32

#: The longest a request waits for a thread: under the commit budget, so a
#: write that waited still has time to run.
EXPANSION_MAX_WAIT_S: Final = 4.0

#: What the lane's 503 says is at capacity.
LANE_NAME: Final = "Plugin expansion"

#: The code of a write refused for running past the budget.
OVER_BUDGET: Final = "documents_over_budget"


class OverBudgetError(ApiError):
    """A write ran past the commit budget and was not committed (HTTP 503).

    Not ``service_overloaded``: retrying the same write takes as long, so
    there is no ``Retry-After``; the message says what to do instead."""

    status_code = 503
    code = OVER_BUDGET


class ExpansionLane:
    """The bounded worker threads expansions run in (one per app)."""

    def __init__(
        self,
        *,
        concurrency: int = EXPANSION_CONCURRENCY,
        queue_depth: int = EXPANSION_QUEUE_DEPTH,
        max_wait_s: float = EXPANSION_MAX_WAIT_S,
    ) -> None:
        self.gate = AdmissionGate(
            concurrency=concurrency,
            queue_depth=queue_depth,
            max_wait_s=max_wait_s,
            initial_service_time_s=0.5,
            name=LANE_NAME,
        )
        self._concurrency = concurrency
        self._limiter: CapacityLimiter | None = None

    async def run[**P, T](
        self, fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs
    ) -> T:
        """``fn(*args, **kwargs)`` in a lane thread, once admitted."""
        async with self.gate.admit():
            if self._limiter is None:
                # Created on the loop that serves the app (anyio binds it).
                self._limiter = CapacityLimiter(self._concurrency)
            return await anyio.to_thread.run_sync(
                lambda: fn(*args, **kwargs), limiter=self._limiter
            )


_LANE: contextvars.ContextVar[ExpansionLane | None] = contextvars.ContextVar(
    "documents_expansion_lane", default=None
)
_STARTED: contextvars.ContextVar[float | None] = contextvars.ContextVar(
    "documents_request_started", default=None
)


class ExpansionContext:
    """ASGI middleware: each request's lane and arrival time, for
    :func:`off_loop` and :func:`check_budget` deep in the call tree."""

    def __init__(self, app: ASGIApp, *, lane: ExpansionLane) -> None:
        self.app = app
        self.lane = lane

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        lane = _LANE.set(self.lane)
        started = _STARTED.set(time.monotonic())
        try:
            await self.app(scope, receive, send)
        finally:
            _STARTED.reset(started)
            _LANE.reset(lane)


async def off_loop[**P, T](fn: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """``fn(*args, **kwargs)`` in the request's expansion lane, or inline off
    a request. *fn* must not touch the session: it reads and writes rows
    already loaded."""
    lane = _LANE.get()
    if lane is None:
        return fn(*args, **kwargs)
    return await lane.run(fn, *args, **kwargs)


def deadline() -> float | None:
    """When this request's commit budget runs out (``time.monotonic()``), or
    None off a request. Read on the loop and handed to a lane step, which
    checks it with :func:`check_deadline` between units of work."""
    started = _STARTED.get()
    return None if started is None else started + DOCUMENTS_COMMIT_BUDGET_S


def check_deadline(at: float | None, what: str, instead: str) -> None:
    """Refuse (:class:`OverBudgetError`) once *at* has passed: *what* took
    too long, nothing was changed, and *instead* says what to do."""
    if at is not None and time.monotonic() > at:
        raise OverBudgetError(
            f"{what} took longer than {DOCUMENTS_COMMIT_BUDGET_S:g} s, so "
            f"nothing was changed. {instead}",
            details={"budget_s": DOCUMENTS_COMMIT_BUDGET_S},
        )


def check_budget(what: str, instead: str = "Try again in a moment.") -> None:
    """:func:`check_deadline` against this request's budget: called just
    before a write commits."""
    check_deadline(deadline(), what, instead)


__all__ = [
    "EXPANSION_CONCURRENCY",
    "EXPANSION_MAX_WAIT_S",
    "EXPANSION_QUEUE_DEPTH",
    "OVER_BUDGET",
    "ExpansionContext",
    "ExpansionLane",
    "OverBudgetError",
    "check_budget",
    "check_deadline",
    "deadline",
    "off_loop",
]
