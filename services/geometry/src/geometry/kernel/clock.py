"""Failures that a second try might not repeat: a time limit, a dead child process.

The rebuild cache may keep a failed feature's result only when it is a property
of the tree. Every exception that is not derives from :class:`ClockFailure`,
which counts itself on the thread that raises it, so the evaluator can ask
whether one happened while a feature ran, even one the kernel caught and turned
into another error.
"""

import threading


class _Count(threading.local):
    raised = 0


_count = _Count()


class ClockFailure(Exception):
    """A failure of the moment, not of the geometry."""

    def __init__(self, *args: object) -> None:
        super().__init__(*args)
        _count.raised += 1


def clock_failures() -> int:
    """How many :class:`ClockFailure` this thread has raised so far."""
    return _count.raised
