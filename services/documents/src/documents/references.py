"""The check on picked edges and faces when a stored definition is replaced.

A create is checked by its request model (:class:`loft_wire.signatures.
WritesReferences`). An update is checked here, where the stored value is at
hand: only a reference the edit brings in can be refused, so a damaged one
stored earlier never blocks an edit of another field.
"""

from collections.abc import Callable
from typing import Any

from loft_wire.signatures import reference_problem
from py_kit import ValidationApiError
from pydantic import ValidationError


def check_new_references(value: Any, load_stored: Callable[[], Any]) -> None:
    """422 when *value* brings in a picked edge or face that cannot be stored.

    *load_stored* gives the value being replaced; it is called only when
    *value* has such a reference."""
    if reference_problem(value) is None:
        return
    try:
        stored = load_stored()
    except ValidationError:
        stored = None
    if problem := reference_problem(value, stored):
        raise ValidationApiError(f"{problem[0].upper()}{problem[1:]}.")
