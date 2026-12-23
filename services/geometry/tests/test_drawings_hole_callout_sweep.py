"""Hole callouts against parts BUILT from known holes (DRAWINGS-DRAFTER round 3).

The reader proves every callout with one solid cylinder just inside the wall; it
used to sample lines, and each review found parts that slipped between them. So
this file does not list misreads, it builds parts from known tiles, alone and in
every pair, and holds the reader to one rule for every circular edge: the callout
equals the construction, or it is refused. Each tile sits on a 40 mm square of a
20 mm plate (z -10 to 10), and says what a drafter would write for each of its
holes; an arc that is not a hole must always be refused.
"""

from __future__ import annotations

import itertools
import math
import sys
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest
from build123d import (
    Axis,
    Box,
    Cone,
    Cylinder,
    GeomType,
    Part,
    Pos,
    Rot,
    SlotOverall,
    Solid,
    extrude,
    fillet,
)
from geometry.drawings.dimensioning import format_hole_callout
from geometry.drawings.measure_holes import (
    HoleNotReadableError,
    NotAHoleError,
    hole_features,
    measure_hole,
)
from geometry.features.evaluate import rebuild_cache_stats, reset_rebuild_cache

sys.path.insert(0, str(Path(__file__).parent))
import test_drawings_hole_callouts as trees

_R = 3.0


def _bore(r: float, top: float, bottom: float) -> Part:
    return Pos(0, 0, (top + bottom) / 2) * Cylinder(r, top - bottom)


@dataclass(frozen=True)
class _Tile:
    """What to cut from (and then add to) one square, and what each Ø there says."""

    cut: Callable[[], list[Any]]
    says: tuple[str, ...]  # one entry per hole
    add: Callable[[], list[Any]] = field(default=lambda: [])
    #: Must this tile, alone, be READ (not refused) at every rim of its holes?
    reads: bool = True


def _drill_point() -> list[Any]:
    tip = _R / math.tan(math.radians(59.0))
    return [_bore(_R, 10, 2), Pos(0, 0, 2 - tip / 2) * Cone(0.0, _R, tip)]


def _window() -> list[Any]:
    block = Box(20, 14, 20)
    return [fillet(block.edges().filter_by(Axis.Z), _R)]


def _bars(z: float) -> list[Any]:
    return [Pos(x, 0, z) * Box(0.6, 8, 1) for x in (-1, 1)]


_TILES: dict[str, _Tile] = {
    "through": _Tile(lambda: [_bore(_R, 10, -10)], ("Ø6 THRU",)),
    "blind": _Tile(lambda: [_bore(_R, 10, 2)], ("Ø6 x 8 DEEP",)),
    "drill point": _Tile(_drill_point, ("Ø6 x 8 DEEP",)),
    "two blind, one axis": _Tile(
        lambda: [_bore(_R, 10, 5), _bore(_R, -7, -10)], ("Ø6 x 5 DEEP", "Ø6 x 3 DEEP")
    ),
    "stepped": _Tile(
        lambda: [_bore(_R, 10, 2), _bore(2.0, 2, -10)], ("Ø6 x 8 DEEP", "Ø4 THRU")
    ),
    "pocketed both ends": _Tile(
        lambda: [_bore(_R, 10, 6), _bore(_R, -6, -10), _bore(2.0, 10, -10)],
        ("Ø6 x 4 DEEP", "Ø6 x 4 DEEP", "Ø4 THRU"),
    ),
    "counterbore by cuts": _Tile(
        lambda: [_bore(5.0, 10, 5), _bore(_R, 10, -10)], ("Ø10 x 5 DEEP", "Ø6 THRU")
    ),
    "cross bore": _Tile(
        lambda: [_bore(_R, 10, -10), Rot(0, 90, 0) * Cylinder(4.0, 30)],
        ("Ø6 THRU", "Ø8 THRU"),
        reads=False,  # the Ø8 is blind both ways inside the plate: refused
    ),
    "keyway": _Tile(
        lambda: [_bore(_R, 10, -10), Pos(3, 0, 0) * Box(2, 2, 20)], ("Ø6 THRU",)
    ),
    "blind keyway": _Tile(
        lambda: [_bore(_R, 10, 2), Pos(3, 0, 6) * Box(2, 2, 8)], ("Ø6 x 8 DEEP",)
    ),
    "thin lip at the exit": _Tile(
        lambda: [_bore(_R, 10, -9), _bore(2.98, 10, -10)],
        ("Ø6 x 19 DEEP", "Ø5.96 THRU"),
    ),
    "slot": _Tile(lambda: [extrude(SlotOverall(20, 6), 10, both=True)], ()),
    "window": _Tile(_window, ()),
    "D bore": _Tile(
        lambda: [_bore(_R, 10, -10) - Pos(6.5, 0, 0) * Box(10, 20, 20)], ()
    ),
    "half-round notch": _Tile(lambda: [Pos(0, 20, 0) * Cylinder(_R, 20)], ()),
    "breaks an edge": _Tile(
        lambda: [Pos(0, 18.5, 0) * Cylinder(_R, 20)], ("Ø6 THRU",), reads=False
    ),
    "overlapping pair": _Tile(
        lambda: [Pos(x, 0, 0) * Cylinder(_R, 20) for x in (-2.5, 2.5)],
        ("Ø6 THRU",) * 2,
        reads=False,
    ),
    # At a 4 mm pitch each of the four keeps only a 174 degree arc.
    "overlapping four": _Tile(
        lambda: [Pos(x, y, 0) * Cylinder(_R, 20) for x in (-2, 2) for y in (-2, 2)],
        ("Ø6 THRU",) * 4,
        reads=False,
    ),
    "bars flush in the exit": _Tile(
        lambda: [_bore(_R, 10, -10)], ("BLOCKED",), lambda: _bars(-9.5), reads=False
    ),
    "bars below the exit": _Tile(
        lambda: [_bore(_R, 10, -10)], ("BLOCKED",), lambda: _bars(-10.5), reads=False
    ),
}


def _part(names: tuple[str, ...]) -> Solid:
    body: Any = Pos(20 * (len(names) - 1), 0, 0) * Box(40 * len(names), 40, 20)
    for k, name in enumerate(names):
        at = Pos(40 * k, 0, 0)
        for tool in _TILES[name].cut():
            body = body - at * tool
        for bar in _TILES[name].add():
            body = body + at * bar
    return body.solid()


def _printed(body: Solid) -> list[tuple[float, float, str | None]]:
    """(x, radius, callout or None when refused) for every circular edge."""
    out: list[tuple[float, float, str | None]] = []
    for edge in body.edges():
        if edge.geom_type != GeomType.CIRCLE:
            continue
        try:
            text = format_hole_callout(measure_hole(body, edge))
        except (HoleNotReadableError, NotAHoleError):
            text = None
        out.append((edge.arc_center.X, float(edge.radius), text))
    return out


def _true_texts(names: tuple[str, ...]) -> Counter[str]:
    return Counter(says for name in names for says in _TILES[name].says)


def _assert_true(names: tuple[str, ...]) -> list[str | None]:
    counts = _true_texts(names)
    texts: list[str | None] = []
    for x, _, text in _printed(_part(names)):
        texts.append(text)
        if text is None:
            continue
        count, _, rest = text.partition("X ")
        n, says = (int(count), rest) if rest else (1, text)
        tile = names[round(x / 40)]
        assert says in _TILES[tile].says, f"{tile}: prints {text}"
        assert n == counts[says], f"{names}: prints {text}, built {dict(counts)}"
    return texts


@pytest.mark.parametrize("name", _TILES)
def test_every_rim_of_a_tile_says_what_was_built(name: str) -> None:
    texts = _assert_true((name,))
    assert texts, "the tile has circular edges"
    if _TILES[name].reads and _TILES[name].says:
        assert None not in texts, "a plain hole must be read, not refused"
        said = {t.partition("X ")[2] or t for t in texts if t is not None}
        assert said == set(_TILES[name].says)
    elif not _TILES[name].says:
        assert set(texts) == {None}, "an arc is not a hole"


@pytest.mark.parametrize(
    "pair", list(itertools.combinations_with_replacement(_TILES, 2)), ids="+".join
)
def test_two_tiles_never_print_a_wrong_count_or_callout(pair: tuple[str, str]) -> None:
    _assert_true(pair)


@pytest.mark.parametrize("decoy", ["slot", "window", "half-round notch"])
@pytest.mark.parametrize("hole", ["through", "blind", "keyway"])
def test_decoy_arcs_of_the_same_radius_leave_the_count_alone(
    hole: str, decoy: str
) -> None:
    texts = _assert_true((hole, decoy, hole))
    assert f"2X {_TILES[hole].says[0]}" in texts


@pytest.mark.parametrize(
    "broken", ["breaks an edge", "overlapping pair", "overlapping four", "D bore"]
)
def test_a_broken_hole_of_the_same_size_refuses_the_count(broken: str) -> None:
    """More than half of a wall, or two walls of one size meeting at a crease, was
    drilled: counting the plain holes alone would print a low number."""
    assert set(_assert_true(("through", broken, "through"))) == {None}


# --- the review's own parts -----------------------------------------------------------
def test_a_bearing_housing_has_two_pockets_not_a_through_hole() -> None:
    body = (
        Box(60, 60, 60) - _bore(20, 30, 18) - _bore(20, -18, -30) - _bore(12, 30, -30)
    ).solid()
    texts = {r: t for _, r, t in _printed(body)}
    assert texts == {20.0: "2X Ø40 x 12 DEEP", 12.0: "Ø24 THRU"}


@pytest.mark.parametrize("z", [-8.5, -11.5])
def test_a_bore_with_bars_across_it_is_never_thru(z: float) -> None:
    """Two 3 mm bars at x = ±5, flush with the exit or just below it."""
    body: Any = Box(50, 50, 20) - _bore(15, 10, -10)
    for x in (-5, 5):
        body = body + Pos(x, 0, z) * Box(3, 40, 3)
    assert {t for _, r, t in _printed(body.solid()) if r == 15.0} == {None}


@pytest.mark.parametrize("lip", [0.015, 0.05, 0.25])
def test_a_lip_wider_than_the_clearance_is_seen(lip: float) -> None:
    """The proving cylinder runs 0.01 mm inside the wall, so any lip a drawing
    could print (2 places) stops the hole; at 0.99 r one under 0.085 r passed."""
    body = (Box(40, 40, 20) - _bore(_R, 10, -9) - _bore(_R - lip, 10, -10)).solid()
    assert {t for _, r, t in _printed(body) if r == _R} == {"Ø6 x 19 DEEP"}


def test_a_lip_under_the_clearance_is_the_named_tolerance() -> None:
    """0.005 mm is under the last printed place: the hole reads through."""
    body = (Box(40, 40, 20) - _bore(_R, 10, -9) - _bore(_R - 0.005, 10, -10)).solid()
    assert "Ø6 THRU" in {t for _, _, t in _printed(body)}


def test_twins_with_import_rounding_are_counted() -> None:
    twin = Pos(10, 0, 0) * Rot(0.001, 0, 0) * Cylinder(_R + 2e-5, 40)
    body = (Box(40, 40, 20) - Pos(-10, 0, 0) * Cylinder(_R, 40) - twin).solid()
    texts = {t for x, _, t in _printed(body) if x < 0}
    assert texts == {"2X Ø6 THRU"}


# --- Hole features, copied every way --------------------------------------------
_KINDS: dict[str, tuple[dict[str, Any], str]] = {
    "simple": ({"kind": "simple"}, ""),
    "cbore": (
        {"kind": "counterbore", "cbore_diameter_mm": 11.0, "cbore_depth_mm": 4.0},
        ", CBORE Ø11 x 4 DEEP",
    ),
    "csk": (
        {"kind": "countersink", "csink_diameter_mm": 12.0, "csink_angle_deg": 90.0},
        ", CSK Ø12 x 90°",
    ),
}
_DEPTHS: dict[str, tuple[dict[str, Any], str]] = {
    "thru": ({"kind": "through_all"}, "Ø6 THRU"),
    "blind": ({"kind": "blind", "depth_mm": 10.0}, "Ø6 x 10 DEEP"),
}
_SELECTED = {
    "kind": "features",
    "features": [{"kind": "feature", "feature_id": trees._HOLE}],  # pyright: ignore[reportPrivateUsage]
}


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-0000000000f{n}"


def _mirror(plane: dict[str, Any], scope: dict[str, Any]) -> dict[str, Any]:
    params = {"plane": plane, "scope": scope}
    return {
        "id": _id(1),
        "feature": {"type": "mirror", "version": 1, "params": params},
    }


def _pattern(x: float, spacing: float, n: int, scope: dict[str, Any]) -> dict[str, Any]:
    geometry = {
        "kind": "linear",
        "direction": {"x": x, "y": 1.0 - x, "z": 0.0},
        "spacing_mm": spacing,
        "count": n,
    }
    params = {"pattern": geometry, "scope": scope}
    return {
        "id": _id(2),
        "feature": {"type": "pattern", "version": 1, "params": params},
    }


_MIDPLANE = {"kind": "datum_plane", "plane": "YZ"}
_FACE_PLANE = {
    "id": _id(3),
    "feature": {
        "type": "datum",
        "version": 1,
        "params": {"kind": "offset", "base": "YZ", "offset_mm": 20.0},
    },
}
_BODY = {"kind": "body"}
_COPIES: dict[str, tuple[list[dict[str, Any]], int]] = {
    "single": ([], 1),
    "features mirror": ([_mirror(_MIDPLANE, _SELECTED)], 2),
    "body mirror of the cut": ([_mirror(_MIDPLANE, _BODY)], 2),
    "body mirror of the part": (
        [_FACE_PLANE, _mirror({"kind": "feature", "feature_id": _id(3)}, _BODY)],
        2,
    ),
    "features pattern": ([_pattern(0.0, 13.0, 2, _SELECTED)], 2),
    "body pattern of the cut": ([_pattern(0.0, 13.0, 2, _BODY)], 2),
    "body pattern of the part": ([_pattern(1.0, 40.0, 3, _BODY)], 3),
}


def _tree(
    depth: str, kind: str, points: list[tuple[float, float]]
) -> list[dict[str, Any]]:
    features = trees._hole_tree(_DEPTHS[depth][0], _KINDS[kind][0])  # pyright: ignore[reportPrivateUsage]
    first, *rest = [{"x": x, "y": y, "z": 20.0} for x, y in points]
    params = features[-1]["feature"]["params"]
    params["position"] = first
    if rest:
        params["extra_positions"] = rest
    return features


def _feature_texts(features: list[dict[str, Any]]) -> list[str | None]:
    """The callout (``None``: refused) at every circular edge of the part."""
    request, evaluation = trees._evaluate(features)  # pyright: ignore[reportPrivateUsage]
    out: list[str | None] = []
    for edge in evaluation.body.edges():
        if edge.geom_type != GeomType.CIRCLE:
            continue
        try:
            hole = measure_hole(
                evaluation.body,
                edge,
                evaluation.described_face_names(),
                hole_features(request.features),
            )
            out.append(format_hole_callout(hole))
        except HoleNotReadableError:
            out.append(None)
    return out


@pytest.mark.parametrize("copies", _COPIES)
@pytest.mark.parametrize("depth", _DEPTHS)
@pytest.mark.parametrize("kind", _KINDS)
def test_a_copied_hole_feature_counts_every_copy(
    kind: str, depth: str, copies: str
) -> None:
    """Every rim of the seed AND of each copy reads the whole callout: a copy
    used to carry no face names under a ``body`` scope and lost its CBORE."""
    extra, n = _COPIES[copies]
    texts = _feature_texts([*_tree(depth, kind, [(-10.0, 0.0)]), *extra])
    count = f"{n}X " if n > 1 else ""
    assert set(texts) == {f"{count}{_DEPTHS[depth][1]}{_KINDS[kind][1]}"}
    assert len(texts) == n * (2 if kind == "simple" else 3 if kind == "csk" else 4)


@pytest.mark.parametrize("copies", [c for c in _COPIES if c.startswith("body")])
def test_a_copy_added_to_a_cached_part_keeps_its_names(copies: str) -> None:
    """The copy is evaluated from the cached checkpoint of the tree before it, so
    the cut's face names must survive the fork the cache hands out."""
    seed = _tree("blind", "cbore", [(-10.0, 0.0)])
    whole = [*seed, *_COPIES[copies][0]]

    def names() -> tuple[str | None, ...]:
        return tuple(trees._evaluate(whole)[1].described_face_names())  # pyright: ignore[reportPrivateUsage]

    reset_rebuild_cache()
    cold = names()
    reset_rebuild_cache()
    trees._evaluate(seed)  # pyright: ignore[reportPrivateUsage]
    before = rebuild_cache_stats()
    assert names() == cold
    assert rebuild_cache_stats().hits == before.hits + 1, "it resumed the seed"
    assert sum(1 for n in cold if n and n.endswith("cbore_wall")) == _COPIES[copies][1]


_POINTS = [(-10.0, 0.0), (10.0, 0.0), (0.0, 12.0)]


@pytest.mark.parametrize("depth", _DEPTHS)
@pytest.mark.parametrize("kind", _KINDS)
def test_one_hole_feature_with_three_points_reads_3x(kind: str, depth: str) -> None:
    texts = _feature_texts(_tree(depth, kind, _POINTS))
    assert set(texts) == {f"3X {_DEPTHS[depth][1]}{_KINDS[kind][1]}"}


@pytest.mark.parametrize(
    "points",
    [
        [(-10.0, 0.0), (0.0, 0.0), (18.5, 0.0)],
        [(-10.0, 0.0), (0.0, 0.0), (20.0, 0.0)],  # half a hole, known by its name
        [(-10.0, 0.0), (0.0, -10.0), (5.0, 5.0), (10.0, 5.0)],
    ],
    ids=["breaks the edge", "centred on the edge", "two overlap"],
)
def test_a_point_that_breaks_out_or_overlaps_refuses_the_count(
    points: list[tuple[float, float]],
) -> None:
    assert set(_feature_texts(_tree("thru", "simple", points))) == {None}


@pytest.mark.parametrize("depth", _DEPTHS)
@pytest.mark.parametrize("kind", _KINDS)
def test_a_changed_point_leaves_no_wrong_count(kind: str, depth: str) -> None:
    """A later cut mills x > 4 down by 2 mm, so the point at x = 10 is shallower
    than the feature says. A plain through hole is still 3X; otherwise nothing
    may print, neither 3X nor 2X with a hole that may or may not match."""
    sketch, cut = _id(4), _id(5)
    top = trees._rect(sketch)  # pyright: ignore[reportPrivateUsage]
    for line in top["feature"]["params"]["entities"]:
        for end in ("start", "end"):
            line[end]["x"] = max(line[end]["x"], 4.0)
    top["feature"]["params"]["plane"] = {"kind": "feature", "feature_id": _id(3)}
    datum = {
        "id": _id(3),
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"kind": "offset", "base": "XY", "offset_mm": 18.0},
        },
    }
    mill = trees._extrude(cut, sketch, 5.0, "normal")  # pyright: ignore[reportPrivateUsage]
    mill["feature"]["params"]["operation"] = "cut"
    texts = _feature_texts([*_tree(depth, kind, _POINTS), datum, top, mill])
    plain = depth == "thru" and kind == "simple"
    assert set(texts) == ({"3X Ø6 THRU"} if plain else {None})


# --- a slot across a hole splits its walls in two -------------------------------
_FOUR = [(-10.0, 0.0), (0.0, 10.0), (0.0, -10.0), (10.0, 0.0)]


def _slot(x: float, width: float) -> list[dict[str, Any]]:
    """A through slot 10 mm long, *width* wide, centred on (x, 0)."""
    sketch, cut = _id(6), _id(7)
    outline = trees._rect(sketch)  # pyright: ignore[reportPrivateUsage]
    for line in outline["feature"]["params"]["entities"]:
        for end in ("start", "end"):
            line[end]["x"] = x + math.copysign(5.0, line[end]["x"])
            line[end]["y"] = math.copysign(width / 2, line[end]["y"])
    tool = trees._extrude(cut, sketch, 30.0, "normal")  # pyright: ignore[reportPrivateUsage]
    tool["feature"]["params"]["operation"] = "cut"
    return [outline, tool]


@pytest.mark.parametrize("width", [1.0, 5.0, 5.9, 7.0])
@pytest.mark.parametrize("depth", _DEPTHS)
@pytest.mark.parametrize("kind", _KINDS)
def test_a_slot_across_one_of_four_holes_never_undercounts(
    kind: str, depth: str, width: float
) -> None:
    """The split walls are named ``hole:3:wall/<digest>``, which no pattern read,
    so four drilled holes printed 3X. At 7 mm the slot is wider than the bore: a
    plain hole is gone and three are left, but a recess still shows it."""
    texts = set(_feature_texts([*_tree(depth, kind, _FOUR), *_slot(10.0, width)]))
    says = f"{_DEPTHS[depth][1]}{_KINDS[kind][1]}"
    if width == 7.0 and kind == "simple":
        assert texts == {f"3X {says}"}
    elif width == 1.0:
        assert texts <= {None, f"4X {says}"}
    else:
        assert texts == {None}


@pytest.mark.parametrize("width", [1.0, 5.0, 5.9])
@pytest.mark.parametrize("depth", _DEPTHS)
@pytest.mark.parametrize("kind", _KINDS)
def test_a_lone_slotted_hole_keeps_its_recess_or_refuses(
    kind: str, depth: str, width: float
) -> None:
    texts = set(_feature_texts([*_tree(depth, kind, [(10.0, 0.0)]), *_slot(10, width)]))
    assert texts <= {None, f"{_DEPTHS[depth][1]}{_KINDS[kind][1]}"}
    if width > 1.0:
        assert texts == {None}
    if width == 1.0 and depth == "thru" and kind != "csk":
        assert None not in texts, "a slitted bore still goes round: it is read"


@pytest.mark.parametrize("width", [1.0, 5.0, 5.9])
@pytest.mark.parametrize("copies", [c for c in _COPIES if c != "single"])
@pytest.mark.parametrize("slot_first", [False, True], ids=["copied", "split copied"])
@pytest.mark.parametrize("kind", ["simple", "cbore"])
def test_a_copy_with_a_split_hole_never_undercounts(
    kind: str, slot_first: bool, copies: str, width: float
) -> None:
    """The slot splits the seed after the copy is made, or before it (a copied
    part then carries the split names inside its own)."""
    if slot_first and copies.startswith("body") and "of the part" not in copies:
        pytest.skip("the last cut is the slot, so a body copy repeats the slot")
    extra, n = _COPIES[copies]
    seed, slot = _tree("thru", kind, [(-10.0, 0.0)]), _slot(-10.0, width)
    texts = set(
        _feature_texts([*seed, *slot, *extra] if slot_first else [*seed, *extra, *slot])
    )
    if slot_first and width > 1.0 and "of the part" in copies:
        assert texts == {None}
    assert texts <= {None, f"{n}X Ø6 THRU{_KINDS[kind][1]}"}


@pytest.mark.parametrize("width", [1.0, 5.0, 5.9])
@pytest.mark.parametrize("recess", ["simple", "cbore", "csk"])
def test_a_slot_across_a_plain_cut_hole_never_undercounts(
    recess: str, width: float
) -> None:
    """No names at all: two arcs facing each other across one axis are one hole."""
    body: Any = Box(40, 40, 20)
    for x, y in _FOUR:
        body = body - Pos(x, y, 0) * Cylinder(_R, 20)
        if recess == "cbore":
            body = body - Pos(x, y, 8) * Cylinder(5.5, 4)
        elif recess == "csk":
            body = body - Pos(x, y, 8.5) * Cone(_R, 6.0, 3)
    body = (body - Pos(10, 0, 0) * Box(10, width, 20)).solid()
    texts = {t for _, r, t in _printed(body) if r == _R}
    assert texts <= ({None, "4X Ø6 THRU"} if width == 1.0 else {None})
