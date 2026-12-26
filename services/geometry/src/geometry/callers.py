"""Who still waits for an evaluate (EVALUATE-STALE-RUNS).

A page that saves an edit drops the evaluate of the version before it. The
gateway then closes its call, and the admission gate forgets one that is still
queued (:mod:`py_kit.admission`). One that is already RUNNING asks here between
features whether anybody still wants it, and stops when nobody does.

Two callers can wait for one answer: a reload asks for the version the closed page
had asked for. They send the same bytes, so the digest of the body says whose
request is whose, and a build goes on while ANY of them is there. Only
``/evaluate`` uses this. It writes nothing but the caches, and what it leaves
there is a shorter prefix, never an answer.
"""

import asyncio
import hashlib
from collections.abc import AsyncIterator
from typing import Final

from fastapi import Request

#: How often a waiting request looks whether its caller is still there.
_POLL_S: Final = 0.2

#: Everyone queued or running, by the digest of what they asked. Written only on
#: the event loop, and each value is replaced, never changed, so the thread that
#: evaluates can read one while the loop writes.
_waiting: dict[str, tuple["Caller", ...]] = {}


class Caller:
    """One request for an evaluate, from its arrival to its answer."""

    def __init__(self, digest: str) -> None:
        self.digest = digest
        self.gone = False

    def nobody_waits(self) -> bool:
        """Whether every caller that asked this same thing has left."""
        return all(caller.gone for caller in _waiting.get(self.digest, (self,)))


async def _watch(request: Request, caller: Caller) -> None:
    while not await request.is_disconnected():
        await asyncio.sleep(_POLL_S)
    caller.gone = True


async def evaluate_caller(request: Request) -> AsyncIterator[Caller]:
    """Route dependency. Listed BEFORE the admission gate, so that a request
    still in the queue counts as waiting."""
    digest = hashlib.sha256(await request.body()).hexdigest()
    caller = Caller(digest)
    _waiting[digest] = (*_waiting.get(digest, ()), caller)
    watch = asyncio.create_task(_watch(request, caller))
    try:
        yield caller
    finally:
        watch.cancel()
        others = tuple(c for c in _waiting[digest] if c is not caller)
        if others:
            _waiting[digest] = others
        else:
            del _waiting[digest]
