"""A dimension on a wall two pads share, one of which a cut has since taken away.

Before FACE-REF-JUMP such a wall went on being called after the pad that is gone, and
drawings stored that name. It is called after the pad that is left now. Opening the
drawing must lose no dimension, on a view or on a section.
"""
# pyright: reportUnknownMemberType=false, reportPrivateUsage=false

import sys
from pathlib import Path

import pytest
from build123d import Plane
from geometry.drawings.anchor import (
    BodyNaming,
    body_naming,
    index_of,
    resolve_anchor_edge,
)
from geometry.drawings.section import section_cut
from geometry.drawings.section_refs import SectionEdges, section_edges
from geometry.kernel.edge_sides import placed_name
from geometry.kernel.face_overlap import Region
from geometry.kernel.faces import SubshapeUnresolvedError
from geometry.kernel.naming import FaceName, carried
from geometry.kernel.types import BodyShape

sys.path.insert(0, str(Path(__file__).parent))

from test_face_refs_among_copies import _blocks
from test_face_refs_follow import Tree, _errors, evaluate

PARTS = {
    "the first pad gone": _blocks(
        ("add", 0, 0, 0, 5, 8, 4),
        ("add", 5, 0, 0, 10, 8, 4),
        ("cut", -1, -1, -1, 5, 9, 9),
    ),
    "its upper half gone": _blocks(
        ("add", 0, 0, 0, 10, 8, 4),
        ("add", 0, 0, 4, 10, 8, 8),
        ("cut", -1, -1, -1, 11, 9, 4),
    ),
    "in a ring": _blocks(
        ("add", 0, 0, 0, 5, 8, 4),
        ("add", 5, 0, 0, 10, 8, 4),
        ("cut", 5, 0, 2, 10, 8, 9),
        ("cut", 0, 0, 2, 5, 8, 9),
        ("ring", 4, -1),
    ),
}


def _named(tree: Tree, *, before: bool) -> tuple[BodyShape, BodyNaming]:
    """The part with its face names, or those a drawing stored *before*."""
    built = evaluate(tree)
    assert _errors(built) == []
    assert built.body is not None
    names, known = built.face_names(), built.described_face_names()
    if before:
        names = [None if name is None else carried(name) for name in names]
        known = [None if name is None else carried(name) for name in known]
    return built.body, body_naming(built.body, names, known)


def _section(body: BodyShape, naming: BodyNaming) -> SectionEdges:
    cut = section_cut(body, Plane.YZ.offset(7.0))
    return section_edges(
        body,
        cut.remaining,
        cut.faces,
        cut.axis,
        cut.offset,
        naming.identities,
        naming.signatures,
    )


@pytest.mark.parametrize("part", PARTS)
def test_every_dimension_of_before_is_on_its_edge(part: str) -> None:
    body, now = _named(PARTS[part], before=False)
    _, before = _named(PARTS[part], before=True)
    assert before.face_names != now.face_names, "no wall here outlived its name"
    for index, stored in enumerate(before.signatures):
        found = resolve_anchor_edge(body, stored, naming=now)
        assert (index_of(body, found.edge), found.tier) == (index, "exact")


@pytest.mark.parametrize("part", PARTS)
def test_every_section_dimension_of_before_is_on_its_edge(part: str) -> None:
    now = _section(*_named(PARTS[part], before=False))
    before = _section(*_named(PARTS[part], before=True))
    for cut in before.cuts:
        assert now.resolve(cut.signature, "edge").index == cut.index


def test_the_old_name_is_no_answer_where_the_edge_stood_elsewhere() -> None:
    _, before = _named(PARTS["the first pad gone"], before=True)
    (stored,) = [
        pick
        for pick in before.signatures
        if (pick.midpoint.x, pick.midpoint.y, pick.midpoint.z) == (7.5, 0.0, 4.0)
    ]
    moved = _blocks(
        ("add", 0, 0, 0, 5, 8, 4),
        ("add", 5, 2, 0, 12, 8, 3),
        ("cut", -1, -1, -1, 5, 9, 9),
    )
    body, now = _named(moved, before=False)
    with pytest.raises(SubshapeUnresolvedError):
        resolve_anchor_edge(body, stored, naming=now)


def test_a_placed_name_takes_its_parts_along() -> None:
    body, naming = _named(
        _blocks(("add", 0, 0, 0, 5, 8, 4), ("add", 5, 0, 0, 10, 8, 4)), before=False
    )
    assert body is not None
    joined = next(
        name
        for name in naming.face_names
        if isinstance(name, FaceName) and name.aliases
    )
    placed = placed_name(joined, lambda own: f"a@{own}", [100, 0, 0, 0, 0, 0, 1])
    assert placed == f"a@{joined}"
    assert placed.aliases == {f"a@{alias}" for alias in joined.aliases}
    for own, parts in joined.parts.items():
        (here,), (there,) = parts, placed.parts[f"a@{own}"]
        assert isinstance(there, Region)
        assert there.box.CornerMin().X() == pytest.approx(
            here.box.CornerMin().X() + 100
        )
