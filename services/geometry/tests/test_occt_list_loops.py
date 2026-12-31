"""No Python loop over an OCCT list: it costs 230 microseconds before the first item
(``kernel/occt_lists.py``). One such loop was 1.0 s of a 72-feature part's 2.6 s.

Two nets. :func:`_loops` reads the source, so a line no test runs is seen too, but it
knows a list only by the call it came from. ``conftest.py`` makes the list itself
refuse to be iterated from ``geometry`` in every test, whatever it is called.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

import ast
from pathlib import Path

import pytest
from build123d import Box
from geometry.kernel.occt_lists import items_of
from OCP.BRepOffset import BRepOffset_Interval, BRepOffset_ListOfInterval
from OCP.ChFiDS import ChFiDS_TypeOfConcavity
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_VERTEX
from OCP.TopExp import TopExp
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_ListOfShape,
)

_SOURCE = Path(__file__).parents[1] / "src" / "geometry"

#: OCCT methods that answer with a list.
_LISTS = {
    "Areas",
    "ChangeFromIndex",
    "ChangeFromKey",
    "FindFromIndex",
    "FindFromKey",
    "Generated",
    "Modified",
}
#: Built-ins that walk what they are given.
_LISTERS = {"frozenset", "iter", "list", "map", "set", "sorted", "tuple", "zip"}
_FOLDERS = {"all", "any", "enumerate", "max", "min", "next", "reversed", "sum"}


def _is_list_call(node: ast.AST | None) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in _LISTS
    )


def _loops(source: str) -> list[int]:
    """The lines of *source* that walk an OCCT list, or a name given one."""
    tree = ast.parse(source)
    scopes = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.Module)
    ]
    found: set[int] = set()
    for scope in scopes:
        nodes = list(ast.walk(scope))
        held: set[str] = set()
        if not isinstance(scope, ast.Module):
            for node in nodes:
                if isinstance(node, ast.Assign) and _is_list_call(node.value):
                    held |= {t.id for t in node.targets if isinstance(t, ast.Name)}

        def slow(node: ast.AST, held: set[str] = held) -> bool:
            if isinstance(node, ast.Starred):
                node = node.value
            named = isinstance(node, ast.Name) and node.id in held
            return named or _is_list_call(node)

        for node in nodes:
            walked: list[ast.AST] = []
            if isinstance(node, ast.For | ast.comprehension):
                walked = [node.iter]
            elif isinstance(node, ast.Starred):
                walked = [node]
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                walked = list(node.args) if node.func.id in _LISTERS | _FOLDERS else []
            elif isinstance(node, ast.Assign) and any(
                isinstance(target, ast.Tuple | ast.List) for target in node.targets
            ):
                walked = [node.value]
            found |= {w.lineno for w in walked if slow(w)}  # type: ignore[attr-defined]
    return sorted(found)


def test_no_source_line_walks_an_occt_list() -> None:
    files = sorted(_SOURCE.rglob("*.py"))
    assert len(files) > 200
    slow = [
        f"{path.relative_to(_SOURCE)}:{line}"
        for path in files
        for line in _loops(path.read_text(encoding="utf-8"))
    ]
    assert not slow, f"use geometry.kernel.occt_lists.items_of: {slow}"


@pytest.mark.parametrize(
    "line",
    [
        "for f in m.FindFromKey(e): pass",
        "x = [f for f in m.FindFromIndex(1)]",
        "x = list(maker.Modified(f))",
        "a, b = m.FindFromKey(e)",
        "x = [*maker.Generated(e)]",
        "users = m.FindFromKey(e)\n    a, b = (g(f) for f in users)",
        "users = m.FindFromKey(e)\n    x = sorted(users)",
    ],
)
def test_the_reading_finds_each_way_to_walk_one(line: str) -> None:
    assert _loops(f"def f(m, e, maker, g):\n    {line}\n")


def test_the_reading_lets_the_fast_ways_pass() -> None:
    assert not _loops(
        "def f(m, e):\n"
        "    users = m.FindFromKey(e)\n"
        "    if users.Size() != 2: return users.First()\n"
        "    return [g for g in items_of(users)]\n"
    )


@pytest.mark.parametrize(
    ("of", "by", "size"),
    [(TopAbs_EDGE, TopAbs_FACE, 2), (TopAbs_VERTEX, TopAbs_EDGE, 6)],
)
def test_items_of_gives_what_a_loop_gives(of: object, by: object, size: int) -> None:
    """The same shapes in the same order and orientation, and they outlive the
    copy they were taken from; the map's own list keeps them all."""
    table = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(Box(1, 2, 3).wrapped, of, by, table)
    read = [items_of(table.FindFromIndex(i)) for i in range(1, table.Extent() + 1)]
    for index, items in enumerate(read, start=1):
        found = table.FindFromIndex(index)
        assert found.Size() == size
        looped = list(found)
        assert len(items) == size
        assert all(a.IsEqual(b) for a, b in zip(items, looped, strict=True))
        assert [type(a) for a in items] == [type(b) for b in looped]


def test_items_of_short_lists() -> None:
    found = TopTools_ListOfShape()
    assert items_of(found) == []
    box = Box(1, 1, 1).wrapped
    found.Append(box)
    (only,) = items_of(found)
    assert only.IsEqual(box)


def test_items_of_reads_the_intervals_of_an_edge_too() -> None:
    kinds = [
        ChFiDS_TypeOfConcavity.ChFiDS_Concave,
        ChFiDS_TypeOfConcavity.ChFiDS_Convex,
        ChFiDS_TypeOfConcavity.ChFiDS_Tangential,
    ]
    found = BRepOffset_ListOfInterval()
    for place, kind in enumerate(kinds):
        found.Append(BRepOffset_Interval(place, place + 1.0, kind))
    items = items_of(found)
    assert [i.Type() for i in items] == kinds
    assert [i.First() for i in items] == [0.0, 1.0, 2.0]
    assert found.Size() == 3


def test_the_list_itself_refuses_a_loop_from_the_service() -> None:
    walk = eval("lambda found: list(found)", {"__name__": "geometry.kernel.made_up"})
    with pytest.raises(AssertionError, match="items_of"):
        walk(TopTools_ListOfShape())
    assert list(TopTools_ListOfShape()) == []  # a test may
