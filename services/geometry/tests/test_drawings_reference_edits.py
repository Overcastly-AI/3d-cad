"""Random part edits against dimensions: the true number, or a lost reference.

A part is a table of numbers here (:class:`Part`), so what every dimension must read
after an edit is worked out from the table alone, never from the code under test:
:meth:`Part.find` says where the hole a dimension was put on is now, or that nothing
can say. Each case dimensions a part in the top, front and section views as a click
does, applies one to four random edits, measures again, and checks three things:

* a number is the true one, on the hole that was picked;
* a hole that nobody touched keeps its dimension, whatever its number is now;
* a dimension is marked ``changed`` exactly when it reads something else.

The suite runs a few seeds; ``LOFT_REFERENCE_CASES=400`` runs a long search.
"""

from __future__ import annotations

import copy
import math
import os
import random
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import pytest
from geometry.drawings import evaluate_drawing_views
from loft_wire.drawings import (
    ComposeDrawingRequest,
    MeasuredDimension,
    ProjectedViewEdge,
)

_ROW, _LOW = 30.0, 10.0
_TOL = 1e-4
_CASES = int(os.environ.get("LOFT_REFERENCE_CASES", "8"))
_FIRST = int(os.environ.get("LOFT_REFERENCE_FIRST", "0"))
_PART_ID = "00000000-0000-0000-0000-00000ed17000"

At = tuple[float, float]


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{0xED17000 + n:012x}"


@dataclass
class Part:
    """A plate with a pad on it, and holes made four ways."""

    width: float = 200.0
    thick: float = 8.0
    #: The Hole feature's points, in order.
    points: list[At] = field(default_factory=lambda: list[At]())
    bore: float = 3.0
    #: One sketch's circles by id: centre x, y and radius.
    circles: dict[str, tuple[float, float, float]] = field(
        default_factory=lambda: dict[str, tuple[float, float, float]]()
    )
    #: The patterned hole: first x, pitch, count (on the low row).
    first: float = 12.0
    pitch: float = 20.0
    count: int = 4
    #: Whether the pattern names the cut it repeats (its copies then have names).
    scoped: bool = True
    #: The mirror plane's y, or ``None``: the patterned holes again on the other side.
    mirror: float | None = None
    #: The pad's left side, right side and top; it stands behind the front face.
    pad: tuple[float, float, float] | None = (150.0, 190.0, 20.0)
    #: Whether the Hole feature comes before the sketched circles in the tree.
    points_first: bool = True

    # --- the holes, by what a person would call them ---------------------------------

    def holes(self) -> dict[tuple[str, Any], tuple[float, float, float]]:
        """Every hole: its place and radius, by how it is made."""
        out: dict[tuple[str, Any], tuple[float, float, float]] = {
            ("circle", c): v for c, v in self.circles.items()
        }
        for i, (x, y) in enumerate(self.points):
            out["point", i] = (x, y, self.bore)
        for k in range(self.count):
            x = self.first + k * self.pitch
            out["copy", k] = (x, _LOW, 3.5)
            if self.mirror is not None:
                out["mirrored", k] = (x, 2 * self.mirror - _LOW, 3.5)
        return out

    def find(self, key: tuple[str, Any], old: Part) -> tuple[Any, bool]:
        """Where the hole *key* of *old* is now, and whether nobody touched it.

        The rule of docs/RESEARCH.md section 33, from the two tables alone."""
        kind, which = key
        before, now = old.holes(), self.holes()
        was = before[key]
        same_kind = {k: v for k, v in now.items() if k[0] == kind}
        if kind == "circle":
            found = same_kind.get(key)
            if found is None:
                return None, False
            moved = math.dist(found[:2], was[:2]) > _TOL
            if moved and abs(found[2] - was[2]) > _TOL:
                return None, False
            return found, found == was
        if kind != "point" and which == 0:
            # The first hole of a pattern has no number: it is the sketched one.
            return now.get(key), now.get(key) == was
        for k, v in same_kind.items():
            if math.dist(v[:2], was[:2]) <= _TOL:
                # The sketched hole standing where a copy was means the whole row
                # moved: true there, but not a hole nobody touched.
                return v, v == was and (kind == "point" or k[1] != 0)
        if kind == "point":
            others = [i for i in range(len(old.points)) if i != which]
            fits = len(old.points) == len(self.points) and all(
                old.points[i] == self.points[i] for i in others
            )
        else:
            fits = old.count == self.count
        return (now.get(key), False) if fits else (None, False)

    def clear(self) -> bool:
        """Whether the holes stand apart from each other, the pad and the edges."""
        holes = list(self.holes().values())
        return all(
            math.dist(a[:2], b[:2]) > a[2] + b[2] + 1.0
            for i, a in enumerate(holes)
            for b in holes[:i]
        ) and all(
            r + 1 < x < min(self.width, 148.0) - r - 1 and r + 1 < y < 59 - r
            for x, y, r in holes
        )

    # --- the feature tree ------------------------------------------------------------

    def tree(self) -> list[dict[str, Any]]:
        body = _solid(1, _box(0, 0, self.width, 60), self.thick)
        if self.pad is not None:
            left, right, top = self.pad
            body += _solid(3, _box(left, 20, right, 40), top)
        hole = [_hole(self)] if self.points else []
        sketched = (
            _solid(6, [_circle(c, *v) for c, v in self.circles.items()], 50, "cut")
            if self.circles
            else []
        )
        body += hole + sketched if self.points_first else sketched + hole
        body += _solid(8, [_circle("c1", self.first, _LOW, 3.5)], 50, "cut")
        scope = [9]
        if self.count > 1:
            body.append(
                _feature(
                    10,
                    "pattern",
                    pattern={
                        "kind": "linear",
                        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                        "spacing_mm": self.pitch,
                        "count": self.count,
                    },
                    scope={"kind": "features", "features": [_ref(9)]}
                    if self.scoped
                    else {"kind": "body"},
                )
            )
            scope.append(10)
        if self.mirror is not None:
            body += [
                _feature(11, "datum", base="XZ", offset_mm=-self.mirror, flip=False),
                _feature(
                    12,
                    "mirror",
                    plane=_ref(11),
                    scope={"kind": "features", "features": [_ref(n) for n in scope]},
                ),
            ]
        return body


def _ref(n: int) -> dict[str, Any]:
    return {"kind": "feature", "feature_id": _id(n)}


def _feature(n: int, kind: str, **params: Any) -> dict[str, Any]:
    return {"id": _id(n), "feature": {"type": kind, "version": 1, "params": params}}


def _box(x0: float, y0: float, x1: float, y1: float) -> list[dict[str, Any]]:
    at = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [
        {
            "id": f"e{i}",
            "kind": "line",
            "construction": False,
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": at[(i + 1) % 4][0], "y": at[(i + 1) % 4][1]},
        }
        for i, a in enumerate(at)
    ]


def _circle(name: str, x: float, y: float, r: float) -> dict[str, Any]:
    return {
        "id": name,
        "kind": "circle",
        "construction": False,
        "center": {"x": x, "y": y},
        "radius": r,
    }


def _solid(
    n: int, entities: list[dict[str, Any]], height: float, operation: str = "add"
) -> list[dict[str, Any]]:
    plane = {"kind": "datum_plane", "plane": "XY"}
    return [
        _feature(n, "sketch", plane=plane, entities=entities, constraints=[]),
        _feature(
            n + 1,
            "extrude",
            profile=_ref(n),
            distance_mm=height,
            operation=operation,
            direction="normal",
        ),
    ]


def _hole(part: Part) -> dict[str, Any]:
    at = [{"x": x, "y": y, "z": part.thick} for x, y in part.points]
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": part.width / 2, "y": 30.0, "z": part.thick},
        "area_mm2": part.width * 60.0,
    }
    face = {
        "kind": "subshape",
        "feature_id": _id(2),
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }
    return _feature(
        5,
        "hole",
        face=face,
        position=at[0],
        diameter_mm=2 * part.bore,
        depth={"kind": "through_all"},
        **({"extra_positions": at[1:]} if len(at) > 1 else {}),
    )


# --- random parts and edits -----------------------------------------------------------


def _random_part(rng: random.Random) -> Part:
    while True:
        spots = rng.sample([float(x) for x in range(12, 140, 8)], 6)
        some = rng.randint(2, 4)
        part = Part(
            points=[(x, _ROW) for x in spots[:some]],
            circles={
                f"c{i + 1}": (x, _ROW, rng.choice([2.0, 2.5]))
                for i, x in enumerate(spots[some:])
            },
            pitch=rng.choice([16.0, 20.0, 24.0]),
            count=rng.randint(2, 5),
            scoped=rng.random() < 0.7,
            mirror=rng.choice([None, 30.0]),
        )
        if part.clear():
            return part


def _edit(part: Part, rng: random.Random) -> str:
    """One edit an engineer makes, on *part* in place."""
    x = float(rng.randrange(12, 140, 4))
    y = rng.choice([_ROW, _ROW, _ROW, 22.0])
    points, circles = part.points, part.circles
    name = rng.choice(sorted(circles)) if circles else ""
    radius = rng.choice([2.0, 2.5, 3.0])
    match kind := rng.choice(
        [
            "remove",
            "reorder",
            "move",
            "move",
            "resize",
            "add",
            "suppress",
            "delete",
            "redraw",
            "drag",
            "size",
            "pitch",
            "count",
            "first",
            "mirror",
            "order",
            "width",
            "thickness",
            "pad",
        ]
    ):
        case "remove" if len(points) > 1:
            points.pop(rng.randrange(len(points)))
        case "reorder":
            rng.shuffle(points)
        case "move" if points:
            points[rng.randrange(len(points))] = (x, y)
        case "resize":
            part.bore = rng.choice([2.0, 2.5, 3.0, 3.5])
        case "add":
            points.insert(rng.randint(0, len(points)), (x, y))
        case "suppress":
            points.clear()
        case "delete" if name:
            del circles[name]
        case "redraw" if name:
            circles[name] = (x, y, circles[name][2] + 0.75)
        case "drag" if name:
            circles[name] = (x, y, circles[name][2])
        case "size" if name:
            circles[name] = (*circles[name][:2], radius)
        case "pitch":
            part.pitch = rng.choice([10.0, 16.0, 20.0, 24.0, 32.0])
        case "count":
            part.count = rng.randint(1, 6)
        case "first":
            part.first = rng.choice([8.0, 12.0, 16.0, 28.0, 32.0])
        case "mirror":
            part.mirror = rng.choice([None, 29.0, 30.0, 31.0])
        case "order":
            part.points_first = not part.points_first
        case "width":
            part.width = rng.choice([195.0, 200.0, 220.0])
        case "thickness":
            part.thick = rng.choice([6.0, 8.0, 12.0])
        case "pad":
            part.pad = rng.choice([None, (150.0, 185.0, 24.0), (155.0, 190.0, 20.0)])
        case _:
            return "nothing"
    return kind


# --- dimensions, as clicked, and what they must read ----------------------------------


@dataclass
class Placed:
    """One dimension: the view, the authored params, and the holes it is on."""

    view: str
    kind: str
    dimension: dict[str, Any]
    on: list[tuple[str, Any]]

    def truth(self, part: Part, old: Part, line: float) -> tuple[float | None, bool]:
        """What it must read on *part* (``None``: lost), and whether nothing it
        stands on was touched."""
        if self.kind == "pad":
            if part.pad is None:
                return None, False
            return part.pad[1], part.pad == old.pad
        if self.kind == "pad height":
            if part.pad is None:
                return None, False
            still = part.pad == old.pad and part.thick == old.thick
            return part.pad[2] - part.thick, still
        found = [part.find(k, old) for k in self.on]
        places = [f[0] for f in found]
        if any(p is None for p in places):
            return None, False
        still = all(f[1] for f in found)
        if self.view == "section":
            if any(abs(p[1] - line) > _TOL for p in places):
                return None, False
            still = still and part.thick == old.thick
        x, _y, r = places[0]
        match self.kind:
            case "left":
                return x, still
            case "wall":
                return x - r, still
            case "width":
                return 2 * r, still
            case "diameter" | "callout":
                return 2 * r, still
            case "pitch":
                return abs(places[1][0] - x), still
            case "straight":
                return math.dist(places[0][:2], places[1][:2]), still
            case _:
                a, b = sorted(places)
                return (b[0] - b[2]) - (a[0] - a[2]), still


def _evaluate(
    part: Part, line: float, dims: Sequence[Placed]
) -> tuple[dict[str, list[ProjectedViewEdge]], list[MeasuredDimension]]:
    views = ("top", "front", "section")
    request = ComposeDrawingRequest.model_validate(
        {
            "part_id": _PART_ID,
            "tree_version": 1,
            "features": part.tree(),
            "views": list(views),
            "scale": {"numerator": 1, "denominator": 1},
            "dimensions": [
                {
                    "id": _id(100 + i),
                    "view": d.view,
                    "dimension": {"precision": "auto", **d.dimension},
                }
                for i, d in enumerate(dims)
            ],
            "section_params": {
                "2": {
                    "cut_line": {
                        "parent": "top",
                        "a": {"x_mm": -8.0, "y_mm": line},
                        "b": {"x_mm": 240.0, "y_mm": line},
                    }
                }
            },
            "layout": {
                "size": "A3",
                "orientation": "landscape",
                "projection": "third_angle",
                "title": "Edited part",
                "views": [
                    {
                        "projection": v,
                        "position": {"x_mm": 0.0, "y_mm": 0.0},
                        "auto_place": True,
                    }
                    for v in views
                ],
            },
            "format": "svg",
        }
    )
    result = evaluate_drawing_views(request)
    assert result.part_error is None, result.part_error
    return (
        {str(v.view): v.edges for v in result.views},
        [d.measured for d in result.dimensions],
    )


def _sig(edge: ProjectedViewEdge) -> dict[str, Any]:
    assert edge.source_edge is not None
    return edge.source_edge.model_dump(mode="json")


def _upright(edges: list[ProjectedViewEdge], x: float) -> dict[str, Any] | None:
    found = [
        e
        for e in edges
        if e.dimensionable
        and e.primitive == "line"
        and abs(e.start.x_mm - x) < _TOL
        and abs(e.end.x_mm - x) < _TOL
    ]
    return _sig(found[0]) if found else None


def _level(edges: list[ProjectedViewEdge], z: float, x: float) -> dict[str, Any] | None:
    found = [
        e
        for e in edges
        if e.dimensionable
        and e.primitive == "line"
        and abs(e.start.y_mm - z) < _TOL
        and abs(e.end.y_mm - z) < _TOL
        and min(e.start.x_mm, e.end.x_mm) < x < max(e.start.x_mm, e.end.x_mm)
    ]
    return _sig(found[0]) if found else None


def _rim(edges: list[ProjectedViewEdge], at: tuple[float, ...]) -> dict[str, Any]:
    for e in edges:
        s = e.source_edge
        if not e.dimensionable or s is None or s.curve != "circle":
            continue
        x, y = (s.end_a.x + s.midpoint.x) / 2, (s.end_a.y + s.midpoint.y) / 2
        if math.dist((x, y), at[:2]) < _TOL:
            return _sig(e)
    raise AssertionError(f"no rim at {at}")


def _linear(mode: str, **refs: Any) -> dict[str, Any]:
    return {"type": "linear", "measurement": {"mode": mode, **refs}}


def _dimension(part: Part, line: float) -> list[Placed]:
    """Dimensions on every hole of *part*, each picked off the drawn views."""
    views, _ = _evaluate(part, line, [])
    top, front, cut = views["top"], views["front"], views["section"]
    holes = part.holes()
    out: list[Placed] = []
    left = _upright(top, 0.0)
    assert left is not None
    keys = list(holes)
    for key, other in zip(keys, keys[1:] + keys[:1], strict=True):
        rim, last = _rim(top, holes[key]), _rim(top, holes[other])
        out += [
            Placed(
                "top", "left", _linear("edge_to_centre", edge=left, centre=rim), [key]
            ),
            Placed("top", "diameter", {"type": "diameter", "edge": rim}, [key]),
            Placed("top", "callout", {"type": "hole_callout", "edge": rim}, [key]),
            Placed(
                "top",
                "straight",
                _linear("centre_to_centre", a=rim, b=last, orientation="aligned"),
                [key, other],
            ),
            Placed(
                "top",
                "pitch",
                _linear("centre_to_centre", a=rim, b=last, orientation="horizontal"),
                [key, other],
            ),
        ]
    side = _upright(cut, 0.0)
    assert side is not None
    walls = {
        key: (_upright(cut, x - r), _upright(cut, x + r))
        for key, (x, y, r) in holes.items()
        if abs(y - line) < _TOL
    }
    row = sorted(walls, key=lambda k: holes[k])
    for i, key in enumerate(row):
        near, far = walls[key]
        assert near is not None and far is not None
        out += [
            Placed(
                "section",
                "wall",
                _linear("edge_to_edge", edge_a=side, edge_b=near),
                [key],
            ),
            Placed(
                "section",
                "width",
                _linear("edge_to_edge", edge_a=near, edge_b=far),
                [key],
            ),
        ]
        if i:
            before = walls[row[i - 1]][0]
            out.append(
                Placed(
                    "section",
                    "gap",
                    _linear("edge_to_edge", edge_a=before, edge_b=near),
                    [row[i - 1], key],
                )
            )
    if part.pad is not None:
        # The pad stands 20 mm behind the plate's front corner: a distance in the
        # view, not through it.
        near, far = _upright(front, 0.0), _upright(front, part.pad[1])
        out.append(
            Placed("front", "pad", _linear("edge_to_edge", edge_a=near, edge_b=far), [])
        )
        low, high = (
            _level(front, part.thick, 5.0),
            _level(front, part.pad[2], part.pad[0] + 5.0),
        )
        out.append(
            Placed(
                "front",
                "pad height",
                _linear("edge_to_edge", edge_a=low, edge_b=high),
                [],
            )
        )
    return out


def _case(seed: int) -> tuple[list[str], dict[str, int]]:
    rng = random.Random(seed)
    old = _random_part(rng)
    line = rng.choice([_ROW, _ROW, _LOW])
    dims = _dimension(old, line)
    while True:
        new = copy.deepcopy(old)
        edits = [_edit(new, rng) for _ in range(rng.randint(1, 4))]
        if new.clear():
            break
    _views, measured = _evaluate(new, line, dims)
    wrong: list[str] = []
    tally = {"true": 0, "lost": 0, "lost but knowable": 0, "changed": 0}
    for dim, got in zip(dims, measured, strict=True):
        truth, untouched = dim.truth(new, old, line)
        before, _ = dim.truth(old, old, line)
        assert before is not None
        label = f"seed {seed} {edits}: {dim.view} {dim.kind} {dim.on}"
        if got.error is not None:
            tally["lost" if truth is None else "lost but knowable"] += 1
            if untouched:
                wrong.append(f"{label}: lost ({got.error.code}), nothing touched it")
            continue
        assert got.value is not None and got.anchor is not None
        if truth is None or abs(got.value - truth) > _TOL:
            wrong.append(f"{label}: read {got.value}, true {truth}")
            continue
        tally["true"] += 1
        changed = abs(truth - before) > _TOL
        tally["changed"] += changed
        if got.anchor.changed != changed:
            wrong.append(f"{label}: {before} -> {truth}, changed={got.anchor.changed}")
        if dim.view == "top" and dim.kind in ("diameter", "callout"):
            now = got.anchor.primary
            assert now is not None
            place = new.find(dim.on[0], old)[0]
            centre = (
                (now.end_a.x + now.midpoint.x) / 2,
                (now.end_a.y + now.midpoint.y) / 2,
            )
            if math.dist(centre, place[:2]) > _TOL:
                wrong.append(f"{label}: drawn at {centre}, true {place}")
    return wrong, tally


@pytest.mark.parametrize("seed", range(_FIRST, _FIRST + _CASES))
def test_an_edited_part_reads_true_or_lost(seed: int) -> None:
    wrong, tally = _case(seed)
    assert not wrong, "\n".join(wrong)
    assert tally["true"] or tally["lost"]


# --- the named cases ----------------------------------------------------------------


def _row_of(*xs: float, bore: float = 3.0) -> Part:
    return Part(
        points=[(x, _ROW) for x in xs], bore=bore, first=12.0, count=1, circles={}
    )


def _read(dims: Sequence[Placed], part: Part) -> list[tuple[float | str | None, bool]]:
    _views, measured = _evaluate(part, _ROW, dims)
    return [
        (m.error.code, False)
        if m.error is not None
        else (round(m.value or 0.0, 4), m.anchor is not None and m.anchor.changed)
        for m in measured
    ]


def _on_points(part: Part, kind: str) -> list[Placed]:
    return [
        d for d in _dimension(part, _ROW) if d.kind == kind and d.on[0][0] == "point"
    ]


_LOST = ("subshape_unresolved", False)


@pytest.mark.parametrize(("kind", "less"), [("left", 0.0), ("wall", 3.0)])
def test_removing_or_reordering_a_hole_point_renumbers_no_dimension(
    kind: str, less: float
) -> None:
    """Holes at 20, 40, 60 and 80 from the left edge: the one a dimension is on keeps
    it whatever its number is, in the top view and in the section."""
    dims = _on_points(_row_of(20, 40, 60, 80), kind)
    dims.sort(key=lambda d: d.on[0][1])

    def at(x: float, changed: bool = False) -> tuple[float, bool]:
        return x - less, changed

    same = [at(20), at(40), at(60), at(80)]
    assert _read(dims, _row_of(20, 40, 60, 80)) == same
    assert _read(dims, _row_of(20, 60, 80)) == [at(20), _LOST, at(60), at(80)]
    assert _read(dims, _row_of(80, 20, 60, 40)) == same
    # One point moved, the rest as they were: its dimension follows it, and says so.
    assert _read(dims, _row_of(20, 48, 60, 80)) == [at(20), at(48, True), *same[2:]]
    # Moved AND renumbered: nothing says which hole it is now.
    assert _read(dims, _row_of(20, 60, 80, 48)) == [at(20), _LOST, *same[2:]]


def test_a_reference_stored_without_evidence_is_never_followed_by_number() -> None:
    """Dimensions saved before the evidence was: found where they were, else lost."""
    dims = _on_points(_row_of(20, 40, 60), "left")
    for d in dims:
        found = d.dimension["measurement"]
        found["edge"] = {**found["edge"], "holders": None}
        found["centre"] = {**found["centre"], "holders": None}
    dims.sort(key=lambda d: d.on[0][1])
    kept, lost = [(20.0, False), (60.0, False)], _LOST
    assert _read(dims, _row_of(20, 60)) == [kept[0], lost, kept[1]]
    assert _read(dims, _row_of(20, 48, 60)) == [kept[0], lost, kept[1]]


def test_a_saved_distance_that_ran_into_the_view_is_flagged_once() -> None:
    """The pad stands 20 mm behind the plate's edge. A dimension saved when distances
    were 3D printed ~191.05; it reads 190 now and asks to be checked. Confirming
    stores the current reference, and the question is not asked again."""
    part = _row_of(20)
    (pad,) = [d for d in _dimension(part, _ROW) if d.kind == "pad"]
    assert _read([pad], part) == [(190.0, False)]
    measurement = pad.dimension["measurement"]
    for ref in (measurement["edge_a"], measurement["edge_b"]):
        del ref["holders"]
    _views, (first,) = _evaluate(part, _ROW, [pad])
    assert first.anchor is not None and first.anchor.changed and not first.foreshortened
    assert first.anchor.primary is not None and first.anchor.secondary is not None
    measurement["edge_a"] = first.anchor.primary.model_dump(mode="json")
    measurement["edge_b"] = first.anchor.secondary.model_dump(mode="json")
    assert _read([pad], part) == [(190.0, False)]
