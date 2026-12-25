"""Give up an upstream call when nobody will read its answer.

Closing the call is what tells geometry: its admission gate forgets a job still
queued, and an evaluate already running stops at the next feature
(:mod:`geometry.callers`).

Only for a call whose answer is the whole point. One that saves, exports or
records something is never made through here: it finishes whether or not the
browser stays.
"""

import asyncio
import math
import time
from collections.abc import Awaitable, Callable
from typing import Final

from fastapi import Request
from py_kit.errors import ClientGoneError

#: How often a droppable request looks whether its browser is still there.
GONE_POLL_S: Final = 0.2

#: How often one whose browser has left asks again whether it is still worth
#: finishing.
UNWANTED_POLL_S: Final = 2.0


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
