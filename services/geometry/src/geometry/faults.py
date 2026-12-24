"""Belt-and-braces fault mapping for the stateless query endpoints.

The stateless query endpoints (measure, overlay) promise — in their module +
kernel docstrings — that a kernel failure "surfaces as a 422, never a 500".
The named kernel errors (``EdgeIndexError``, ``MeasureError``) already map to
clean envelopes, but a RAW OCCT/std raise from deep in the kernel (e.g. the
``BRepExtrema_DistShapeShape`` constructor on a degenerate recomputed edge, or
a ``PointOnShape1(1)`` when ``NbSolution() == 0``) would otherwise escape
uncaught and become a 500.

:func:`unexpected_query_failure` is the shared trailing ``except Exception``
mapping (CLAUDE.md DRY rule — measure AND overlay use it). The exception goes to
the log with the request id; the client reads what failed and what to try, the
same posture as the feature dispatcher's belt-and-braces
(:func:`geometry.features.evaluate._dispatch`).
"""

from py_kit.errors import ValidationApiError

from geometry.kernel.failures import log_kernel_failure


def unexpected_query_failure(
    exc: Exception, *, code: str, action: str
) -> ValidationApiError:
    """A clean 422 for an *unexpected* kernel raise (never a 500).

    *action* is the verb the message uses ("measurement", "overlay"); *code*
    is the endpoint's failure code (``measure_failed``, ``overlay_failed``).
    The exception itself is only logged (:func:`log_kernel_failure`).
    """
    log_kernel_failure(action, exc)
    return ValidationApiError(
        f"The {action} could not be completed. Try again, or pick other geometry.",
        code=code,
    )
