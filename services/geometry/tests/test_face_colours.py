"""APPEARANCE-PER-FACE: a colour stays on its face through edits, or on none.

The rules under test are Fusion 360's and SolidWorks': a coloured face keeps its
colour when the part around it changes, every piece of a split face keeps it,
and a face that is gone takes its colour with it. And Loft's own rule for every
stored reference: never a wrong face by guess.
"""

import importlib.util
import uuid
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import (
    Align,
    Box,
    export_step,  # pyright: ignore[reportUnknownVariableType]
)
from fastapi.testclient import TestClient
from geometry.appearance import place, resolve_appearances
from geometry.features import TreeEvaluation
from geometry.features.evaluate import reset_rebuild_cache
from geometry.main import app
from loft_wire.appearance_resolve import (
    ResolveAppearancesRequest,
    ResolvedAppearances,
)
from loft_wire.appearances import BodyAppearance
from loft_wire.face_appearances import FaceAppearance

_BUILDER = Path(__file__).resolve().parent / "_colour_builder.py"


def _load_builder() -> ModuleType:
    spec = importlib.util.spec_from_file_location("_colour_builder", _BUILDER)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = _load_builder()
block, slot, pocket, rect = B.block, B.slot, B.pocket, B.rect
evaluate, extrude, fid, tree = B.evaluate, B.extrude, B.fid, B.tree

RED, BLUE = "#c0392b", "#1f6feb"
#: The block's bottom, which the slots cut.
BOTTOM = f"{fid(2)}:start"
SPOT = "0" * 32

Point = tuple[float, float, float]


def _entry(name: str | None, color: str = RED, spot: str = SPOT) -> FaceAppearance:
    return FaceAppearance(topo_name=name, spot=spot, finish="custom", color=color)


def _centres(evaluation: TreeEvaluation) -> list[Point]:
    assert evaluation.body is not None
    return [
        (round(c.X, 3), round(c.Y, 3), round(c.Z, 3))
        for c in (face.center() for face in evaluation.body.faces())
    ]


def _shown(evaluation: TreeEvaluation, *entries: FaceAppearance) -> dict[Point, str]:
    """The coloured faces, by centre."""
    placed = place(evaluation, [], list(entries))
    return {
        centre: color
        for centre, color in zip(_centres(evaluation), placed.shown, strict=True)
        if color is not None
    }


def _state(evaluation: TreeEvaluation, entry: FaceAppearance) -> str:
    [found] = place(evaluation, [], [entry]).entries
    assert bool(found.faces) == (found.state == "shown")
    return found.state


def _resolve(features: list[dict[str, Any]], **more: Any) -> ResolvedAppearances:
    return resolve_appearances(
        ResolveAppearancesRequest.model_validate({"tree": tree(features), **more})
    )


def _picked(features: list[dict[str, Any]], centre: Point) -> FaceAppearance:
    """What the panel stores for the face at *centre*."""
    faces = _resolve(features, with_faces=True).faces
    index = _centres(evaluate(features)).index(centre)
    return _entry(faces[index].topo_name, spot=faces[index].spot)


def test_a_face_colour_follows_the_face_through_a_resize() -> None:
    assert _shown(evaluate(block()), _entry(BOTTOM)) == {(20.0, 15.0, 0.0): RED}
    wider = evaluate(block(width=80.0, height=25.0))
    assert _shown(wider, _entry(BOTTOM)) == {(40.0, 15.0, 0.0): RED}


def test_a_face_colour_overrides_its_bodys() -> None:
    evaluation = evaluate(block())
    body = BodyAppearance(base_feature_id=uuid.UUID(fid(2)), finish="steel", color=BLUE)
    placed = place(evaluation, [body], [_entry(BOTTOM)])
    assert sorted(c for c in placed.shown if c is not None) == [BLUE] * 5 + [RED]
    # Cleared, the face shows its body again.
    assert place(evaluation, [body], []).shown == [BLUE] * 6


def test_every_piece_of_a_split_face_keeps_the_colour() -> None:
    split = evaluate([*block(), *slot(10, 10, 14)])
    assert _shown(split, _entry(BOTTOM)) == {
        (5.0, 15.0, 0.0): RED,
        (27.0, 15.0, 0.0): RED,
    }
    # A second slot cuts a piece again; an earlier colour covers all three.
    twice = evaluate([*block(), *slot(10, 10, 14), *slot(12, 20, 24)])
    assert len(_shown(twice, _entry(BOTTOM))) == 3


def test_pieces_too_alike_to_name_still_keep_the_colour() -> None:
    """Two slots leave a middle piece and two ends; a pocket through each end
    is one the naming rules need not tell apart. Whatever they name, the pieces
    of the coloured face are all still pieces of it, and nothing else is."""
    features = [*block(), *slot(10, 18, 22), *pocket(12, 5, 10, 8, 20)]
    shown = _shown(evaluate(features), _entry(BOTTOM))
    assert set(shown.values()) == {RED}
    assert {centre[2] for centre in shown} == {0.0}
    assert len(shown) == 2


def test_one_piece_is_coloured_alone_and_keeps_it() -> None:
    features = [*block(), *slot(10, 10, 14)]
    left = _picked(features, (5.0, 15.0, 0.0))
    assert _shown(evaluate(features), left) == {(5.0, 15.0, 0.0): RED}
    # A pocket in that piece changes what bounds it, and so its name.
    pocketed = [*features, *pocket(12, 2, 10, 4, 20)]
    shown = _shown(evaluate(pocketed), left)
    assert list(shown.values()) == [RED]
    [(x, _y, z)] = shown
    assert x > 5.0 and z == 0.0
    # The colour of one piece wins over the older colour of the whole face.
    both = _shown(evaluate(features), left, _entry(BOTTOM, BLUE))
    assert both == {(5.0, 15.0, 0.0): RED, (27.0, 15.0, 0.0): BLUE}


def test_a_piece_that_cannot_be_told_apart_is_left_uncoloured() -> None:
    features = [*block(), *slot(10, 10, 14)]
    left = _picked(features, (5.0, 15.0, 0.0))
    # The slot is gone: the piece is part of the whole face again.
    assert _state(evaluate(block()), left) == "ambiguous"
    assert _shown(evaluate(block()), left) == {}
    # Another slot, elsewhere: neither of its pieces is certainly the old one.
    moved = evaluate([*block(), *slot(20, 24, 30)])
    assert _state(moved, left) == "ambiguous"


def test_a_face_that_is_gone_colours_nothing_and_comes_back() -> None:
    entry = _entry(f"{fid(11)}:side:e2")
    cut = [*block(), *pocket(10, 10, 10, 20, 20)]
    assert _state(evaluate(cut), entry) == "shown"
    assert _state(evaluate(block()), entry) == "gone"
    assert _shown(evaluate(block()), entry) == {}
    assert _state(evaluate(cut), entry) == "shown"


def test_material_added_on_the_same_plane_stays_uncoloured() -> None:
    """A separate block with its bottom in the coloured face's plane is not it."""
    features = [
        *block(),
        rect(10, 60, 0, 80, 30),
        extrude(11, 10, 10.0, merge=False),
    ]
    assert _shown(evaluate(features), _entry(BOTTOM)) == {(20.0, 15.0, 0.0): RED}


def test_a_face_joined_to_a_larger_one_says_so() -> None:
    """A block grown sideways: its new bottom is joined to the coloured one, and
    the face keeps the first block's name. The second's was joined away."""
    features = [*block(), rect(10, 40, 0, 60, 30), extrude(11, 10, 10.0)]
    grown = evaluate(features)
    assert _shown(grown, _entry(BOTTOM)) == {(30.0, 15.0, 0.0): RED}
    other = _entry(f"{fid(11)}:start", BLUE)
    assert _state(grown, other) in ("merged", "gone")
    assert _shown(grown, other) == {}


def _imported() -> list[dict[str, Any]]:
    import tempfile

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "box.step"
        export_step(Box(40, 30, 10, align=(Align.MIN, Align.MIN, Align.MIN)), path)
        data = path.read_text()
    return [
        {
            "id": fid(2),
            "feature": {
                "type": "import",
                "version": 1,
                "params": {"format": "step", "data": data},
            },
        }
    ]


def test_a_face_of_an_imported_solid_keeps_its_colour_through_later_cuts() -> None:
    """An imported face has no name, only its place in the file; later features
    pass that on as they would a name."""
    features = _imported()
    bottom = _picked(features, (20.0, 15.0, 0.0))
    assert _shown(evaluate(features), bottom) == {(20.0, 15.0, 0.0): RED}
    cut = [*features, *slot(10, 2, 6)]
    shown = _shown(evaluate(cut), bottom)
    assert {centre[2] for centre in shown} == {0.0}
    assert len(shown) == 2


def test_a_copy_without_names_finds_each_face_by_its_spot() -> None:
    features = [*block(), *slot(10, 10, 14)]
    left = _picked(features, (5.0, 15.0, 0.0))
    nameless = left.model_copy(update={"topo_name": None})
    assert _shown(evaluate(features), nameless) == {(5.0, 15.0, 0.0): RED}
    # Moved, it is not guessed at.
    assert _state(evaluate([*block(width=44), *slot(10, 12, 16)]), nameless) == "gone"


def test_every_face_has_a_reference_that_finds_it_alone() -> None:
    for features in (
        block(),
        [*block(), *slot(10, 10, 14), *pocket(12, 20, 10, 30, 20)],
        [*_imported(), *slot(10, 2, 6)],
    ):
        evaluation = evaluate(features)
        for index, face in enumerate(_resolve(features, with_faces=True).faces):
            [found] = place(
                evaluation, [], [_entry(face.topo_name, spot=face.spot)]
            ).entries
            assert found.faces == [index]


def test_the_answer_is_the_same_cold_and_resumed() -> None:
    features = [*_imported(), *slot(10, 2, 6), *pocket(12, 10, 10, 14, 14)]
    reset_rebuild_cache()
    cold = _resolve(features, with_faces=True)
    reset_rebuild_cache()
    prefix = evaluate(features[:3])
    del prefix
    assert _resolve(features, with_faces=True) == cold


def test_a_colour_evaluates_nothing_and_names_the_mesh_it_is_for() -> None:
    features = block()
    evaluation = evaluate(features)
    mesh = evaluation.result.mesh_glb_id
    answer = _resolve(
        features, face_appearances=[_entry(BOTTOM).model_dump(mode="json")]
    )
    assert answer.mesh_glb_id == mesh
    assert answer.palette == [RED]
    assert [c for c in answer.face_colors if c is not None] == [0]
    assert _resolve(features).face_colors == []


def test_the_route_answers_and_refuses_a_part_without_a_body() -> None:
    client = TestClient(app)
    good = client.post(
        "/api/v1/appearance",
        json={
            "tree": tree(block()),
            "face_appearances": [_entry(BOTTOM).model_dump(mode="json")],
        },
    )
    assert good.status_code == 200, good.text
    assert good.json()["entries"][0]["state"] == "shown"
    empty = client.post("/api/v1/appearance", json={"tree": tree([block()[0]])})
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "tree_appearance_failed"


@pytest.mark.parametrize("count", [3])
def test_two_bodies_keep_their_own_colours(count: int) -> None:
    features = block()
    for i in range(1, count):
        n = 10 * i
        features += [
            rect(n, 60 * i, 0, 60 * i + 20, 30),
            extrude(n + 1, n, 10.0, merge=False),
        ]
    evaluation = evaluate(features)
    bodies = [
        BodyAppearance(base_feature_id=uuid.UUID(fid(2)), finish="custom", color=RED),
        BodyAppearance(base_feature_id=uuid.UUID(fid(11)), finish="custom", color=BLUE),
    ]
    placed = place(evaluation, bodies, [])
    assert placed.shown == [RED] * 6 + [BLUE] * 6 + [None] * 6
    assert placed.solids == [RED, BLUE, None]
