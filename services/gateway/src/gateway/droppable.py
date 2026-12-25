"""Give up an upstream call when nobody will read its answer.

Closing the call is what tells geometry: its admission gate forgets a job still
queued, and an evaluate already running stops at the next feature
(:mod:`geometry.callers`). So running out of patience must NOT close it
(:func:`answer_within`): the part is still wanted, and a part slower than the
limit would otherwise be stopped at every try.

Only for a call whose answer is the whole point. One that saves, exports or
records something is never made through here: it finishes whether or not the
browser stays.
"""

import asyncio
import math
import time
from collections.abc import Awaitable, Callable, Coroutine
from typing import Any, Final

from fastapi import Request
from py_kit.errors import ClientGoneError

#: How often a droppable request looks whether its browser is still there.
GONE_POLL_S: Final = 0.2

#: How often one whose browser has left asks again whether it is still worth
#: finishing.
UNWANTED_POLL_S: Final = 2.0

#: The longest a call goes on after its request was answered with a timeout.
LATE_CALL_MAX_S: Final = 3600.0

#: The most calls that go on at once. A geometry server refuses all but 9 jobs, so
#: only one that is stuck gets here, and the clients' pools (100 connections) must
#: outlast it. Past this a call is closed with its 504.
LATE_CALLS_MAX: Final = 32

#: Calls that go on after their request was answered. The event loop holds only
#: weak references to its tasks.
_late: set[asyncio.Task[None]] = set()


async def answer_within[T](
    call: Callable[[], Coroutine[Any, Any, T]],
    limit_s: float,
    *,
    too_late: Callable[[], Exception],
    unwanted: Callable[[], Awaitable[bool]],
    unwanted_poll_s: float = UNWANTED_POLL_S,
) -> T:
    """``await call()``, or raise *too_late* after *limit_s* and let it go on.

    What it finishes is then in geometry's cache for the next try. It is given up
    once *unwanted* says so. Cancelling this cancels the call.
    """
    running = asyncio.create_task(call())
    try:
        done, _ = await asyncio.wait({running}, timeout=limit_s)
    except asyncio.CancelledError:
        running.cancel()
        raise
    if done:
        return running.result()
    if len(_late) >= LATE_CALLS_MAX:
        running.cancel()
        raise too_late()
    late = asyncio.create_task(_see_out(running, unwanted, unwanted_poll_s))
    _late.add(late)
    late.add_done_callback(_late.discard)
    raise too_late()


async def _see_out(
    running: asyncio.Task[Any],
    unwanted: Callable[[], Awaitable[bool]],
    poll_s: float,
) -> None:
    until = time.monotonic() + LATE_CALL_MAX_S
    try:
        while not (await asyncio.wait({running}, timeout=poll_s))[0]:
            if time.monotonic() >= until or await unwanted():
                break
    finally:
        running.cancel()
        # Its request is long answered, so nobody is left to tell of a failure.
        await asyncio.gather(running, return_exceptions=True)


async def unless_gone[T](
    http_request: Request,
    call: Callable[[], Awaitable[T]],
    *,
    unwanted: Callable[[], Awaitable[bool]] | None = None,
    poll_s: float = GONE_POLL_S,
    unwanted_poll_s: float = UNWANTED_POLL_S,
) -> T:
    """``await call()``, or :class:`ClientGoneError` once the browser has left.

    *unwanted* has the last word when leaving alone does not settle it: the call
    is then dropped only when it says so, and asked again every
    *unwanted_poll_s* until the call is done.
    """
    asked = -math.inf

    async def drop() -> bool:
        nonlocal asked
        if not await http_request.is_disconnected():
            return False
        if unwanted is None:
            return True
        if time.monotonic() - asked < unwanted_poll_s:
            return False
        asked = time.monotonic()
        return await unwanted()

    if await drop():
        raise ClientGoneError("The browser left before this was started.")
    running = asyncio.ensure_future(call())
    try:
        while not (await asyncio.wait({running}, timeout=poll_s))[0]:
            if await drop():
                raise ClientGoneError("The browser left and nobody needs the answer.")
        return await running
    finally:
        running.cancel()
