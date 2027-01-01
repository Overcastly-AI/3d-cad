"""References stored before sweeps, twists and trimmed extrudes named their faces.

``fixtures/refs_before_sweep_names.json.gz`` holds, for the parts of
``test_colors_before_sweep_names`` and three that are trickier, what the code of before
(ca7fa600) stored for every planar face, every edge, every edge as a drawing stores it
and every edge of a section view it could find again itself. Each must still find
exactly that face or edge. Never capture it again: the code that wrote it is gone.
"""

import gzip
import json
import sys
from functools import cache
from pathlib import Path
from typing import Any

import pytest
from build123d import Edge, Face, Plane
from geometry.drawings.anchor import BodyNaming, body_naming, resolve_anchor_edge
from geometry.drawings.section import section_cut
from geometry.drawings.section_refs import SectionEdges, section_edges
from geometry.features.evaluate import reset_rebuild_cache
from geometry.features.tree import TreeEvaluation
from geometry.kernel.edges import resolve_edge_durable
from geometry.kernel.faces import (
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    resolve_faces,
)
from geometry.kernel.names_then import FaceNamesNow, either_raised
from loft_wire.features import EdgeSignature, PlanarFaceSignature

sys.path.insert(0, str(Path(__file__).parent))
from test_colors_before_sweep_names import (
    PARTS,
    Tree,
    _block,
    _mirror,
    _sweep,
    evaluate,
)

STORED = Path(__file__).parent / "fixtures" / "refs_before_sweep_names.json.gz"

ALL: dict[str, Tree] = PARTS | {
    "swept bar alone": _sweep(),
    "flush, mirrored about the flush side": [
        *_block(5, -4, 20, 4, 30.0),
        *_sweep(),
        *_mirror("XZ", 4.0),
    ],
    "the bar on a block": [*_block(-20, -4, 20, 4), *_sweep()],
}


@cache
def _stored() -> dict[str, dict[str, list[Any]]]:
    return json.loads(gzip.decompress(STORED.read_bytes()))


def where(found: Face | Edge) -> list[float]:
    at = found.center() if isinstance(found, Face) else found @ 0.5
    size = found.area if isinstance(found, Face) else found.length
    return [round(v, 3) + 0.0 for v in (at.X, at.Y, at.Z, size)]


def naming(built: TreeEvaluation) -> BodyNaming:
    assert built.body is not None
    return body_naming(built.body, built.face_names(), built.described_face_names())


def section(built: TreeEvaluation, names: BodyNaming) -> SectionEdges:
    """The part cut along XZ, just off its middle."""
    assert built.body is not None
    cut = section_cut(built.body, Plane.XZ.offset(0.37))
    return section_edges(
        built.body,
        cut.remaining,
        cut.faces,
        cut.axis,
        cut.offset,
        names.identities,
        names.signatures,
    )


def _check(name: str, built: TreeEvaluation) -> None:
    assert built.body is not None
    stored, names = _stored()[name], naming(built)
    for at, was in stored["faces"]:
        target = PlanarFaceSignature.model_validate(was)
        (face,) = resolve_faces(built.body, [target], face_names=names.face_names)
        assert where(face) == at
    for at, was in stored["edges"]:
        target = EdgeSignature.model_validate(was)
        found = resolve_edge_durable(built.body, target, face_names=names.face_names)
        assert (where(found.edge), found.tier) == (at, "exact")
    for at, was in stored["dimensions"]:
        target = EdgeSignature.model_validate(was)
        anchor = resolve_anchor_edge(built.body, target, naming=names)
        assert (where(anchor.edge), anchor.tier, anchor.proved) == (at, "exact", True)
    cut = BodyNaming(**{**vars(naming(built)), "section": section(built, names)})
    for at, was in stored["section"]:
        target = EdgeSignature.model_validate(was)
        anchor = resolve_anchor_edge(built.body, target, naming=cut)
        assert where(anchor.edge) == at
        # It is handed back by today's name, not the one it was found by.
        assert cut.section is not None
        assert anchor.signature in cut.section.signatures


@pytest.mark.parametrize("name", ALL)
def test_every_reference_of_before_resolves_on_a_plain_rebuild(name: str) -> None:
    reset_rebuild_cache()
    _check(name, evaluate(ALL[name]))


@pytest.mark.parametrize("name", ["swept cut, mirrored", "mirrored, then cut"])
def test_every_reference_of_before_resolves_on_a_resumed_rebuild(name: str) -> None:
    reset_rebuild_cache()
    evaluate(ALL[name][:-1])
    _check(name, evaluate(ALL[name]))


def _bar(width: float) -> Tree:
    """A block 8 deep with a swept bar *width* deep on it."""
    swept = _sweep()
    for line in swept[0]["feature"]["params"]["entities"]:
        for end in ("start", "end"):
            line[end]["y"] = width / 2 if line[end]["y"] > 0 else -width / 2
    return [*_block(-20, -4, 20, 4), *swept]


def test_a_name_of_before_reads_as_it_did_where_an_edit_split_the_face() -> None:
    """The block's flush side was one face with the bar's. A wider bar cuts it in two
    with the bar between, and a pick on it is either: today's names must not choose."""
    before = evaluate(_bar(8.0))
    assert isinstance(before.face_names(), FaceNamesNow)
    wide = evaluate(_bar(12.0))
    assert wide.body is not None
    side = next(
        PlanarFaceSignature.model_validate(was)
        for at, was in _stored()["the bar on a block"]["faces"]
        if at[1] == 4.0
    )
    with pytest.raises(SubshapeAmbiguousError):
        resolve_faces(wide.body, [side], face_names=wide.face_names())


def test_a_name_only_of_today_is_never_read_by_the_names_of_before() -> None:
    """A pick on the bar's side, and the bar is gone: whatever stands there now is
    another face, though the names of before could not tell."""
    built = evaluate(_bar(12.0))
    assert built.body is not None
    names = built.face_names()
    at = next(i for i, n in enumerate(names) if n is not None and ":side:e2" in n)
    face = built.body.faces()[at]
    gone = str(names[at]).replace("side:e2", "side:e9")
    target = PlanarFaceSignature.model_validate(
        {
            "normal": dict(zip("xyz", tuple(face.normal_at()), strict=True)),
            "centroid": dict(zip("xyz", tuple(face.center()), strict=True)),
            "area_mm2": face.area,
            "topo_name": gone,
        }
    )
    with pytest.raises(SubshapeUnresolvedError):
        resolve_faces(built.body, [target], face_names=names)


def test_several_before_outweighs_one_today() -> None:
    def several() -> tuple[str, bool]:
        raise SubshapeAmbiguousError("two")

    def none() -> tuple[str, bool]:
        raise SubshapeUnresolvedError("none")

    errors = SubshapeUnresolvedError, SubshapeAmbiguousError
    with pytest.raises(SubshapeAmbiguousError, match="two"):
        either_raised(lambda: ("today", False), several, *errors)
    assert either_raised(lambda: ("today", True), several, *errors) == "today"
    assert either_raised(lambda: ("today", False), none, *errors) == "today"
    assert either_raised(none, lambda: ("before", False), *errors) == "before"
    with pytest.raises(SubshapeUnresolvedError, match="none"):
        either_raised(none, none, *errors)
