"""Reading an OCCT list from Python without its slow iterator.

``for shape in some_list`` over any OCCT list costs about 230 microseconds before
the first item: the bindings build an iterator type on every call. ``First``,
``Last`` and ``RemoveFirst`` take about one each. A body has thousands of edges, each
with a list of its faces, so one such loop was 1.0 s of a 72-feature part's 2.6 s
(RESEARCH §15g). ``tests/test_occt_list_loops.py`` refuses a new one.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

from typing import Any


def items_of(found: Any) -> list[Any]:
    """The items of *found*, an OCCT list (``TopTools_ListOfShape`` and its like), in
    its order: what ``list(found)`` gives. *found* is left as it is."""
    count = found.Size()
    if count == 0:
        return []
    if count == 1:
        return [found.First()]
    if count == 2:
        return [found.First(), found.Last()]
    rest = type(found)(found)  # a copy to take apart: *found* may be a map's own
    items: list[Any] = []
    for _ in range(count):
        items.append(rest.First())
        rest.RemoveFirst()
    return items
