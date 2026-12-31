"""``POST /api/v1/step-shape``: the shape before a step, when nobody needs the worker.

A pointer resting on the timeline is the least important thing this worker is asked
for, so the route does not enter the modeling admission gate, where it could hold a
place in the queue or push somebody's predicted wait past its bound. Instead:

- a CACHED answer is served at once: it takes none of what the gate protects;
- anything else waits here, holding nothing, until nothing is running or waiting:
  no admitted job, no evaluation, no warm, no library picture, no other hover;
- work that arrives while it runs stops it, between features or by killing the child
  that meshes, and it waits again. What it had finished is kept, so it goes on;
- it stops for good when its caller leaves (:mod:`geometry.callers`), and after
  :data:`_PATIENCE_S` it answers 503 with a ``Retry-After``.
"""

import asyncio
import time
from collections.abc import Callable
from typing import Annotated, Final

from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from loft_wire.step_shapes import StepShape, StepShapeRequest
from py_kit.admission import get_admission_gate
from py_kit.errors import ClientGoneError, ServiceOverloadedError, ValidationApiError

from geometry.callers import Caller, evaluate_caller
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.fillet_isolation import BlendCrashed, BlendFailed, BlendTimedOut
from geometry.rebuild_cache import live_work
from geometry.step_shapes import cached_step_shape, shape_of_step
from geometry.thumbnail_gate import get_thumbnail_gate
from geometry.warm import warm_scheduler

router = APIRouter(prefix="/api/v1", tags=["geometry"])

#: How long a hover waits for the worker, all in all. Under the gateway's limit.
_PATIENCE_S: Final = 20.0
_RETRY_AFTER_S: Final = 2

#: How often a waiting hover looks whether the worker is free.
_POLL_S: Final = 0.05

_TURN_ATTR: Final = "step_shape_turn"


def _turn(request: Request) -> asyncio.Lock:
    """One hover at a time per worker; the others wait in order."""
    turn: asyncio.Lock | None = getattr(request.app.state, _TURN_ATTR, None)
    if turn is None:
        turn = asyncio.Lock()
        setattr(request.app.state, _TURN_ATTR, turn)
    return turn


def _wanted_elsewhere(request: Request) -> Callable[[], bool]:
    """Whether anything but a hover is running or waiting on this worker."""
    gate, pictures = get_admission_gate(request), get_thumbnail_gate(request)

    def busy() -> bool:
        if live_work().busy() or warm_scheduler().busy() or pictures.running:
            return True
        if gate is None:
            return False
        stats = gate.stats()
        return bool(stats.running or stats.queued)

    return busy


@router.post("/step-shape")
async def step_shape(
    request: StepShapeRequest,
    http_request: Request,
    caller: Annotated[Caller, Depends(evaluate_caller)],
) -> StepShape:
    """The part before one step, and what the step added and cut (a read)."""
    answer = await run_in_threadpool(cached_step_shape, request)
    if answer is not None:
        return answer
    busy = _wanted_elsewhere(http_request)
    turn = _turn(http_request)
    until = time.monotonic() + _PATIENCE_S

    async def pause() -> None:
        if caller.nobody_waits():
            raise ClientGoneError("Nobody waits for this shape.")
        if time.monotonic() >= until:
            raise ServiceOverloadedError(
                "The shape before a step is made only while nobody models, and this "
                "worker is busy. Retry after the interval in Retry-After.",
                retry_after_s=_RETRY_AFTER_S,
                details={"reason": "modeling_busy", "scope": "step_shape"},
            )
        await asyncio.sleep(_POLL_S)

    while True:
        while turn.locked() or busy():
            await pause()
        async with turn:
            # Whoever had the turn may have been asked the same thing.
            answer = await run_in_threadpool(cached_step_shape, request)
            if answer is None:
                try:
                    answer = await run_in_threadpool(
                        shape_of_step,
                        request,
                        stop=lambda: caller.nobody_waits() or busy(),
                    )
                except (BlendCrashed, BlendFailed, BlendTimedOut) as exc:
                    log_kernel_failure("step shape", exc)
                    raise ValidationApiError(
                        "The part before this step cannot be drawn.",
                        code="step_shape_failed",
                    ) from exc
        if answer is not None:
            return answer
        await pause()
