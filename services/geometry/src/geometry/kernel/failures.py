"""Log a failed kernel call, so its message can stay in the user's words.

What the user reads names the feature, the likely cause and something to try,
never an exception. The exception goes here, on a ``kernel_failure`` log line
carrying the request id the error envelope and response header show, so support
can find it.
"""

from py_kit.logging import get_logger

_logger = get_logger("geometry.kernel")

#: Kernel exception text is unbounded; a log line is not the place for a page.
_DETAIL_CHARS = 500


def log_kernel_failure(operation: str, exc: BaseException) -> None:
    """Record *exc*, raised by the kernel while it ran *operation*."""
    _logger.warning(
        "kernel_failure",
        operation=operation,
        error_type=type(exc).__name__,
        detail=str(exc)[:_DETAIL_CHARS],
    )
