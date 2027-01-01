"""APPEARANCE-PER-FACE: a colour stays on its face through edits, or on none.

The rules under test are Fusion 360's and SolidWorks': a coloured face keeps its
colour when the part around it changes, every piece of a split face keeps it,
and a face that is gone takes its colour with it. And Loft's own rule for every
stored reference: never a wrong face by guess.
"""

import importlib.util
import json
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
from loft_wire.face_appearances import (
    AppearanceFace,
    FaceAppearance,
    remap_face_appearances,
)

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

Point = tuple[float, float, float]


def _entry(name: str, color: str = RED, body: int = 2) -> FaceAppearance:
    """The face *name* of the body that feature *body* started."""
    return FaceAppearance(
        base_feature_id=uuid.UUID(fid(body)),
        topo_name=name,
        finish="custom",
        color=color,
    )


def _stored(face: AppearanceFace | None, color: str = RED) -> FaceAppearance:
    """What the panel stores for a face geometry gave the reference *face*."""
    assert face is not None
    return FaceAppearance(**face.model_dump(), finish="custom", color=color)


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
    face = _resolve(features, with_faces=True).faces[
        _centres(evaluate(features)).index(centre)
    ]
    return _stored(face)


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


def _copy(
    features: list[dict[str, Any]], *entries: FaceAppearance
) -> tuple[list[dict[str, Any]], list[FaceAppearance]]:
    """A copy of the part, its feature ids new (and in another order, so that
    every sorted list of names sorts differently), and its stored colours."""
    ids = [feature["id"] for feature in features]
    mapping = {old: str(uuid.UUID(int=2**100 - i)) for i, old in enumerate(ids)}
    text = json.dumps(features)
    for old, new in mapping.items():
        text = text.replace(old, new)
    moved = remap_face_appearances(
        [entry.model_dump(mode="json") for entry in entries], mapping
    )
    assert moved is not None
    twin = json.loads(text)
    for one, two in zip(features, twin, strict=True):
        two["naming_id"] = one.get("naming_id", one["id"])
    return twin, [FaceAppearance.model_validate(e) for e in moved]


def test_a_copy_colours_the_same_faces_also_when_the_part_moved_since() -> None:
    """A piece's name digests its neighbours' names, feature ids and all."""

    def cut(x0: float) -> list[dict[str, Any]]:
        return [
            rect(1, x0, 0, x0 + 60, 30),
            extrude(2, 1, 10.0),
            *slot(10, x0 + 20, x0 + 40),
        ]

    left = _picked(cut(0), (10.0, 15.0, 0.0))
    assert left.digests
    # Moved so that the RIGHT piece is where the left one was.
    moved = cut(-40)
    assert _shown(evaluate(moved), left) == {(-30.0, 15.0, 0.0): RED}
    twin, entries = _copy(moved, left)
    assert _shown(evaluate(twin), *entries) == {(-30.0, 15.0, 0.0): RED}
    # And a copy of the copy.
    again, entries = _copy(twin, *entries)
    assert _shown(evaluate(again), *entries) == {(-30.0, 15.0, 0.0): RED}
    # What a digest stands for need not be known.
    blank = left.model_copy(update={"digests": {}})
    twin, entries = _copy(moved, blank)
    assert _shown(evaluate(twin), *entries) == {(-30.0, 15.0, 0.0): RED}


def test_every_face_keeps_its_colour_through_a_copy() -> None:
    """Whatever kind of name it has: a fillet of a fillet's is shortened."""
    features = [
        *block(),
        *slot(10, 10, 14),
        *pocket(12, 20, 10, 30, 20),
        *_sweep(30, 60),
        _feature(40, "mirror", {"plane": YZ}),
    ]
    faces = _resolve(features, with_faces=True).faces
    entries = [_stored(face, f"#{index:06x}") for index, face in enumerate(faces)]
    before = place(evaluate(features), [], entries).faces
    twin, moved = _copy(features, *entries)
    assert place(evaluate(twin), [], moved).faces == before


YZ = {"kind": "datum_plane", "plane": "YZ"}


def _feature(n: int, kind: str, params: dict[str, Any]) -> dict[str, Any]:
    return {"id": fid(n), "feature": {"type": kind, "version": 1, "params": params}}


def _sweep(n: int, x: float, size: float = 10.0) -> list[dict[str, Any]]:
    """A body of its own: a square swept straight up."""
    path = {
        "plane": {"kind": "datum_plane", "plane": "XZ"},
        "entities": [
            {
                "id": "p1",
                "kind": "line",
                "start": {"x": x + size / 2, "y": 0},
                "end": {"x": x + size / 2, "y": 20},
            }
        ],
        "constraints": [],
    }
    return [
        rect(n, x, 0, x + size, size),
        _feature(n + 1, "sketch", path),
        _feature(
            n + 2,
            "sweep",
            {
                "profile": {"kind": "feature", "feature_id": fid(n)},
                "path": {"kind": "feature", "feature_id": fid(n + 1)},
                "operation": "add",
                "merge": False,
            },
        ),
    ]


def test_a_piece_moved_to_anothers_place_does_not_take_its_colour() -> None:
    """The block moves and a pocket goes in before the slot, which renames the
    left piece; the right piece now lies where the left one was."""

    def cut(x0: float, *before: dict[str, Any]) -> list[dict[str, Any]]:
        return [
            rect(1, x0, 0, x0 + 60, 30),
            extrude(2, 1, 10.0),
            *before,
            *slot(10, x0 + 20, x0 + 40),
        ]

    left = _picked(cut(0), (10.0, 15.0, 0.0))
    moved = evaluate(cut(-40, *pocket(30, -35, 10, -30, 20)))
    assert _shown(moved, left) == {}
    assert _state(moved, left) == "ambiguous"


def test_a_body_in_anothers_place_does_not_take_its_colour() -> None:
    """The color goes where its own sweep went, not to the one now in its place."""
    first = [*_sweep(50, 0), *_sweep(60, 40)]
    swapped = [*_sweep(50, 80), *_sweep(60, 0)]
    for centre in _centres(evaluate(first)):
        picked = _picked(first, centre)
        assert _shown(evaluate(first), picked) == {centre: RED}
        moved = (centre[0] + (80 if centre[0] <= 10 else -40), *centre[1:])
        assert _shown(evaluate(swapped), picked) == {moved: RED}
    # Nor one side of a sweep that has moved by its own width another's.
    side = _picked(first, (10.0, 5.0, 10.0))
    stepped = evaluate([*_sweep(50, 10), *_sweep(60, 40)])
    assert _shown(stepped, side) == {(20.0, 5.0, 10.0): RED}


#: Colors stored while the faces of a sweep had no names (f310ab53): the mark of
#: each, for two swept squares, and for one joined to a block and mirrored.
_MARKS_OF_TWO: dict[Point, str] = {
    (
        5.0,
        0.0,
        10.0,
    ): "00000000-0000-0000-0000-000000000034:~6881697c378c6944279e71a86946fc09",
    (
        10.0,
        5.0,
        10.0,
    ): "00000000-0000-0000-0000-000000000034:~e245d6b4bfdf9502c6ce15bbc3318634",
    (
        5.0,
        10.0,
        10.0,
    ): "00000000-0000-0000-0000-000000000034:~d9706ceaf7ec902db8bb47f44f17d225",
    (
        0.0,
        5.0,
        10.0,
    ): "00000000-0000-0000-0000-000000000034:~34f3c19475521695f43d746523062b2d",
    (
        5.0,
        5.0,
        0.0,
    ): "00000000-0000-0000-0000-000000000034:~29366e8682c506c981deffb6e999248f",
    (
        5.0,
        5.0,
        20.0,
    ): "00000000-0000-0000-0000-000000000034:~f06b723de0570fe702bdf3ef4e1c6ad2",
    (
        45.0,
        0.0,
        10.0,
    ): "00000000-0000-0000-0000-00000000003e:~606fc74c62a70edf5284e0f329bbdc97",
    (
        50.0,
        5.0,
        10.0,
    ): "00000000-0000-0000-0000-00000000003e:~9fc54ce06d6ae15a4ceb42ebeb59ddda",
    (
        45.0,
        10.0,
        10.0,
    ): "00000000-0000-0000-0000-00000000003e:~bc80465eaf996e2af316585739dd6e15",
    (
        40.0,
        5.0,
        10.0,
    ): "00000000-0000-0000-0000-00000000003e:~a1577ef2e7445e5e86d7995e4e5b54ea",
    (
        45.0,
        5.0,
        0.0,
    ): "00000000-0000-0000-0000-00000000003e:~fde0f47e800e9da30daa0cc6d52314da",
    (
        45.0,
        5.0,
        20.0,
    ): "00000000-0000-0000-0000-00000000003e:~01de08e3e7deae677682088ff0b2eb32",
}
_MARKS_OF_MIRRORED: dict[Point, str] = {
    (
        20.0,
        5.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000034:~ad2a0d59320394c76a01f6ea3abaf4e8",
    (
        15.0,
        10.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000034:~223e25546390336cd68ad14f41ad880e",
    (
        15.0,
        5.0,
        20.0,
    ): "00000000-0000-0000-0000-000000000034:~5147c7005a03760a6da33998b88879ed",
    (
        10.0,
        5.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000034:~43c59cc52f41531a757102d5e6f17e52",
    (
        -10.0,
        5.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000046:~af9c5fd372563a5fa0035b4157652000",
    (
        -15.0,
        10.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000046:~33c7140deb98b7081c05e6c54daff4ea",
    (
        -15.0,
        5.0,
        20.0,
    ): "00000000-0000-0000-0000-000000000046:~e58a88b3823778b3d27f86f4c3f425f4",
    (
        -20.0,
        5.0,
        15.0,
    ): "00000000-0000-0000-0000-000000000046:~58ee00178da6fdc5163ecf32db039db8",
}


def _joined_and_mirrored() -> list[dict[str, Any]]:
    joined = _sweep(50, 10)
    del joined[-1]["feature"]["params"]["merge"]
    plane = {"plane": {"kind": "datum_plane", "plane": "YZ"}}
    return [*block(), *joined, _feature(70, "mirror", plane)]


@pytest.mark.parametrize(
    ("features", "body", "marks"),
    [
        ([*_sweep(50, 0), *_sweep(60, 40)], None, _MARKS_OF_TWO),
        (_joined_and_mirrored(), 2, _MARKS_OF_MIRRORED),
    ],
)
def test_a_color_stored_before_sweeps_had_names_still_shows(
    features: list[dict[str, Any]], body: int | None, marks: dict[Point, str]
) -> None:
    evaluation = evaluate(features)
    for centre, mark in marks.items():
        # The body the mark's face is on: the sweep that made it, or the block.
        entry = _entry(mark, body=body or int(mark.split(":")[0][-4:], 16))
        assert _shown(evaluation, entry) == {centre: RED}


def test_a_color_stored_before_sweeps_had_names_shows_on_a_resumed_rebuild() -> None:
    """The mirror is built on the kept state of the sweep, not from the start."""
    reset_rebuild_cache()
    features = _joined_and_mirrored()
    evaluate(features[:-1])
    resumed = evaluate(features)
    for centre, mark in _MARKS_OF_MIRRORED.items():
        assert _shown(resumed, _entry(mark)) == {centre: RED}


def test_a_color_stored_before_sweeps_had_names_is_never_anothers() -> None:
    swapped = evaluate([*_sweep(50, 80), *_sweep(60, 0)])
    for mark in _MARKS_OF_TWO.values():
        entry = _entry(mark, body=int(mark.split(":")[0][-4:], 16))
        assert _state(swapped, entry) == "gone"


def _two(*after: dict[str, Any], merged: bool = False) -> list[dict[str, Any]]:
    """Two blocks (bodies 2 and 11), a slot through the bottoms of both, and
    *after*. They touch when they are to be *merged*."""
    x = 40 if merged else 60
    return [
        *block(),
        rect(10, x, 0, x + 40, 30),
        extrude(11, 10, 10.0, merge=False),
        rect(20, -5, 10, 105, 15),
        extrude(21, 20, 5, "cut", cut_bodies="all"),
        *after,
    ]


def _join(n: int) -> dict[str, Any]:
    return _feature(
        n,
        "boolean",
        {
            "operation": "union",
            "allow_disjoint": True,
            "target": {"kind": "feature", "feature_id": fid(2)},
            "tool": {"kind": "feature", "feature_id": fid(11)},
        },
    )


def test_a_cut_through_two_bodies_gives_each_its_own_faces() -> None:
    """Its faces have the same names in both; a colour is on one body's."""
    features = _two()
    evaluation = evaluate(features)
    faces = _resolve(features, with_faces=True).faces
    names = [face.topo_name for face in faces if face is not None]
    assert len(names) == len(faces) and len(set(names)) < len(names)
    entries = [_stored(face, f"#{index:06x}") for index, face in enumerate(faces)]
    for index, entry in enumerate(entries):
        [found] = place(evaluation, [], [entry]).entries
        assert found.faces == [index]
    # Stored together, and in a copy, each still colours its own face alone.
    own = [entry.color for entry in entries]
    assert place(evaluation, [], entries).faces == own
    twin, moved = _copy(features, *entries)
    assert place(evaluate(twin), [], moved).faces == own


def test_a_colour_follows_its_face_when_bodies_are_joined() -> None:
    """The slot's ceiling in each body, before and after the two are one."""
    apart = _two(merged=True)
    ceilings = [c for c in _centres(evaluate(apart)) if c[1:] == (12.5, 5.0)]
    assert ceilings == [(20.0, 12.5, 5.0), (60.0, 12.5, 5.0)]
    # Two that never met: the bodies stand clear of each other.
    clear = _two()
    joined = evaluate([*clear, _join(29)])
    for centre in [(20.0, 12.5, 5.0), (80.0, 12.5, 5.0)]:
        assert set(_shown(joined, _picked(clear, centre))) == {centre}
    # The two ceilings met and are one face, which is neither body's; a later cut
    # does not hand it to either. It takes a colour of its own.
    after = [*apart, _join(29)]
    for features in (after, [*after, *pocket(40, 38, 5, 42, 20)]):
        evaluation = evaluate(features)
        for centre in ceilings:
            assert _state(evaluation, _picked(apart, centre)) != "shown"
        for centre in [c for c in _centres(evaluation) if c[1:] == (12.5, 5.0)]:
            assert set(_shown(evaluation, _picked(features, centre))) == {centre}


def test_a_join_before_a_cut_does_not_hand_a_colour_to_the_other_block() -> None:
    """The slot's ceiling in block 2 is red. The blocks are joined before the slot
    is cut, and block 2 moves clear: the slot's one ceiling is block 11's."""
    entry = _picked(_two(), (20.0, 12.5, 5.0))
    blocks, cut = _two()[2:4], _two()[4:]
    moved = [rect(1, -90, 0, -50, 30), extrude(2, 1, 10), *blocks, _join(29), *cut]
    evaluation = evaluate(moved)
    assert (80.0, 12.5, 5.0) in _centres(evaluation)
    assert _state(evaluation, entry) == "ambiguous"


def test_every_face_has_a_reference_that_finds_it_alone() -> None:
    for features in (
        block(),
        [*block(), *slot(10, 10, 14), *pocket(12, 20, 10, 30, 20)],
        [*_imported(), *slot(10, 2, 6)],
    ):
        evaluation = evaluate(features)
        for index, face in enumerate(_resolve(features, with_faces=True).faces):
            [found] = place(evaluation, [], [_stored(face)]).entries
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


def test_each_face_names_its_body_and_what_that_is_made_of() -> None:
    """Two bodies that touch, as a stud on its plate does: no mesh can tell them
    apart, so geometry says which face is whose."""
    features = [
        *block(),
        rect(3, 40, 0, 20, 30),
        extrude(4, 3, 10, merge=False),
    ]
    made = resolve_appearances(
        ResolveAppearancesRequest.model_validate(
            {
                "tree": {
                    **tree(features),
                    "materials": {
                        "default_material": "steel_1018",
                        "bodies": [
                            {"base_feature_id": fid(4), "material": "white_oak"}
                        ],
                    },
                },
                "with_bodies": True,
            }
        )
    )
    assert [(str(b.base_feature_id), b.material) for b in made.bodies] == [
        (fid(2), "steel_1018"),
        (fid(4), "white_oak"),
    ]
    assert made.face_bodies == [0] * 6 + [1] * 6
    assert _resolve(features).face_bodies == []
