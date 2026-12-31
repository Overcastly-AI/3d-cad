"""Random edits against dimensions: the true number, or a lost reference.

A part is a table here (:class:`Part`), and every hole in it is an OBJECT the edits
carry along: a point keeps its identity through each list operation, a copy is its
index in its row, a sketched circle is itself until it is deleted. So what a dimension
must read after an edit is known from the edit, never from where a hole ended up and
never from the code under test. Each case dimensions a part (or two of it in an
assembly) in its views as a click does, applies one to four random edits, measures
again, and checks:

* a number is the true one, on the hole that was picked;
* a dimension whose hole is still there is not lost;
* a dimension is marked ``changed`` exactly when it reads something else.

Moves of exactly one pitch, of the whole part and of an instance are over-represented:
they put a neighbour where every hole was.

The suite runs a few seeds; ``LOFT_REFERENCE_CASES=400`` runs a long search.
"""

from __future__ import annotations

import copy
import dataclasses
import itertools
import json
import math
import os
import random
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import pytest
from geometry.drawings.assembly_project import compose_drawing_evaluation
from geometry.drawings.compose import place_sheet
from loft_wire.drawings import (
    ComposeDrawingRequest,
    MeasuredDimension,
    ProjectedViewEdge,
)
from loft_wire.topo_names import rename_in_occurrences

_ROW, _LOW, _MID = 30.0, 10.0, 20.0
_TOL = 1e-4
_CASES = int(os.environ.get("LOFT_REFERENCE_CASES", "8"))
_FIRST = int(os.environ.get("LOFT_REFERENCE_FIRST", "0"))
_PART_ID = "00000000-0000-0000-0000-00000ed17000"

At = tuple[float, float]
#: A hole, by what it is: its kind and the identity the edits carry.
Key = tuple[Any, ...]
_fresh = itertools.count(1)


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-{0xED17000 + n:012x}"


@dataclass
class Point:
    """One point of a Hole feature. ``who`` is the test's own: only ``pid`` is sent."""

    x: float
    y: float
    pid: str | None = None
    who: int = field(default_factory=lambda: next(_fresh))


def _points(*at: At, saved: bool = True) -> list[Point]:
    points = [Point(x, y) for x, y in at]
    if saved:
        _save(points)
    return points


def _save(points: list[Point]) -> None:
    """The ids points saved without any answer to, written out: what the editor sends
    once the list is edited (``documents.hole_points``)."""
    for i, p in enumerate(points):
        if p.pid is None:
            p.pid = f"p{i}"


def _new(x: float, y: float) -> Point:
    """A point added to a list that has ids: it gets one nothing ever had."""
    point = Point(x, y)
    point.pid = f"n{point.who}"
    return point


@dataclass
class Part:
    """A plate with a pad on it, and holes made four ways, all of it at ``at``."""

    at: At = (0.0, 0.0)
    width: float = 200.0
    thick: float = 8.0
    #: The Hole feature's points, in order.
    points: list[Point] = field(default_factory=lambda: list[Point]())
    bore: float = 3.0
    #: One sketch's circles by entity id: centre x, y and radius.
    circles: dict[str, tuple[float, float, float]] = field(
        default_factory=lambda: dict[str, tuple[float, float, float]]()
    )
    #: The patterned hole: first x, pitch, count (on the low row).
    first: float = 12.0
    pitch: float = 20.0
    count: int = 4
    skip: frozenset[int] = frozenset()
    #: What the pattern repeats: a sketched circle (``None``), or these points of a
    #: Hole feature, from the first hole's centre.
    seeds: list[Point] | None = None
    #: Whether the pattern names the cut it repeats (else its copies have no names).
    scoped: bool = True
    #: The mirror plane's y, or ``None``: the patterned holes again on the other side.
    mirror: float | None = None
    #: The pad's left side, right side and top; it stands behind the front face.
    pad: tuple[float, float, float] | None = (150.0, 190.0, 20.0)
    #: Whether the Hole feature comes before the sketched circles in the tree.
    points_first: bool = True

    # --- the holes, by what they are -------------------------------------------------

    def holes(self) -> dict[Key, tuple[float, float, float]]:
        """Every hole: its place and radius, by its identity."""
        dx, dy = self.at
        out: dict[Key, tuple[float, float, float]] = {
            ("circle", c): (x + dx, y + dy, r) for c, (x, y, r) in self.circles.items()
        }
        for p in self.points:
            out["point", p.who] = (p.x + dx, p.y + dy, self.bore)
        seeds = [Point(0.0, 0.0, who=0)] if self.seeds is None else self.seeds
        for k in range(self.count):
            for p in seeds if k not in self.skip else []:
                x, y = self.first + k * self.pitch + p.x, _LOW + p.y
                out["copy", k, p.who] = (x + dx, y + dy, 3.5)
                if self.mirror is not None:
                    out["mirrored", k, p.who] = (x + dx, 2 * self.mirror - y + dy, 3.5)
        return out

    def clear(self) -> bool:
        """Whether the holes stand apart from each other, the pad and the edges."""
        dx, dy = self.at
        holes = [(x - dx, y - dy, r) for x, y, r in self.holes().values()]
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
        dx, dy = self.at
        body = _solid(1, _box(dx, dy, self.width + dx, 60 + dy), self.thick)
        if self.pad is not None:
            left, right, top = self.pad
            body += _solid(3, _box(left + dx, 20 + dy, right + dx, 40 + dy), top)
        hole = [_hole(5, self, self.points, self.bore)] if self.points else []
        circles = [
            _circle(c, x + dx, y + dy, r) for c, (x, y, r) in self.circles.items()
        ]
        sketched = _solid(6, circles, 50, "cut") if circles else []
        body += hole + sketched if self.points_first else sketched + hole
        if self.seeds is None:
            seed = _circle("c1", self.first + dx, _LOW + dy, 3.5)
            body += _solid(8, [seed], 50, "cut")
        else:
            at = [Point(self.first + p.x, _LOW + p.y, p.pid) for p in self.seeds]
            body.append(_hole(9, self, at, 3.5))
        scope = [9]
        if self.count > 1:
            skipped = [{"i": k} for k in sorted(self.skip)]
            body.append(
                _feature(
                    10,
                    "pattern",
                    pattern={
                        "kind": "linear",
                        "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                        "spacing_mm": self.pitch,
                        "count": self.count,
                        **({"skip": skipped} if skipped else {}),
                    },
                    scope={"kind": "features", "features": [_ref(9)]}
                    if self.scoped
                    else {"kind": "body"},
                )
            )
            scope.append(10)
        if self.mirror is not None:
            body += [
                _feature(
                    11, "datum", base="XZ", offset_mm=-(self.mirror + dy), flip=False
                ),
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


def _hole(n: int, part: Part, points: Sequence[Point], bore: float) -> dict[str, Any]:
    dx, dy = part.at
    at = [
        {"x": p.x + dx, "y": p.y + dy, "z": part.thick}
        | ({} if p.pid is None else {"id": p.pid})
        for p in points
    ]
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": part.width / 2 + dx, "y": 30.0 + dy, "z": part.thick},
        "area_mm2": part.width * 60.0,
    }
    face = {
        "kind": "subshape",
        "feature_id": _id(2),
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }
    return _feature(
        n,
        "hole",
        face=face,
        position=at[0],
        diameter_mm=2 * bore,
        depth={"kind": "through_all"},
        **({"extra_positions": at[1:]} if len(at) > 1 else {}),
    )


# --- random parts and edits -----------------------------------------------------------


def _random_part(rng: random.Random) -> Part:
    while True:
        spots = rng.sample([float(x) for x in range(12, 140, 8)], 6)
        some = rng.randint(2, 4)
        saved = rng.random() < 0.7
        part = Part(
            points=_points(*((x, _ROW) for x in spots[:some]), saved=saved),
            circles={
                f"c{i + 1}": (x, _ROW, rng.choice([2.0, 2.5]))
                for i, x in enumerate(spots[some:])
            },
            pitch=rng.choice([16.0, 20.0, 24.0]),
            count=rng.randint(2, 5),
            scoped=rng.random() < 0.6,
            mirror=rng.choice([None, 30.0]),
            seeds=rng.choice(
                [None, None, _points((0.0, 0.0), (8.0, 0.0), saved=saved)]
            ),
        )
        if part.clear():
            return part


def _edit(part: Part, rng: random.Random) -> str:
    """One edit an engineer makes, on *part* in place.

    A list of points that changes other than as a whole is written by the editor,
    with every point's id; one that only moves as a whole is left as it was saved."""
    x = float(rng.randrange(12, 140, 4))
    y = rng.choice([_ROW, _ROW, _ROW, 22.0])
    circles = part.circles
    points = (
        part.points if part.seeds is None else rng.choice([part.points, part.seeds])
    )
    seeds = points is part.seeds
    name = rng.choice(sorted(circles)) if circles else ""
    kind = rng.choice(
        [
            "remove",
            "reorder",
            "move",
            "move",
            "swap",
            "insert",
            "suppress",
            "row",
            "row",
            "circle-delete",
            "circle-redraw",
            "circle-drag",
            "circle-swap",
            "circle-size",
            "resize",
            "pitch",
            "count",
            "first",
            "first-by-pitch",
            "first-by-pitch",
            "skip",
            "mirror",
            "order",
            "width",
            "thickness",
            "pad",
            "part-by-pitch",
            "part-by-pitch",
            "part-by-gap",
            "part",
        ]
    )
    match kind:
        case "remove" if len(points) > 1:
            _save(points)
            points.pop(rng.randrange(len(points)))
        case "reorder":
            _save(points)
            rng.shuffle(points)
        case "move" if points:
            _save(points)
            p = rng.choice(points)
            p.x, p.y = (rng.choice([-8.0, 8.0, 4.0]), 0.0) if seeds else (x, y)
        case "swap" if len(points) > 1:
            # Each to the other's place: every place is taken, by the wrong hole.
            _save(points)
            a, b = rng.sample(points, 2)
            a.x, a.y, b.x, b.y = b.x, b.y, a.x, a.y
        case "insert":
            _save(points)
            at = (rng.choice([-8.0, 8.0, 16.0]), 0.0) if seeds else (x, y)
            points.insert(rng.randint(0, len(points)), _new(*at))
        case "suppress" if not seeds:
            points.clear()
        case "row" if len(points) > 1:
            # The whole list by one of its own steps: holes land on their neighbours.
            a, b = rng.sample(points, 2)
            step = b.x - a.x
            for p in points:
                p.x += step
        case "circle-delete" if name:
            del circles[name]
        case "circle-redraw" if name:
            del circles[name]
            circles[f"c{next(_fresh) + 100}"] = (x, y, rng.choice([2.0, 2.5]))
        case "circle-drag" if name:
            circles[name] = (x, y, circles[name][2])
        case "circle-swap" if len(circles) > 1:
            one, two = rng.sample(sorted(circles), 2)
            circles[one], circles[two] = circles[two], circles[one]
        case "circle-size" if name:
            circles[name] = (*circles[name][:2], rng.choice([2.0, 2.5, 3.0]))
        case "resize":
            part.bore = rng.choice([2.0, 2.5, 3.0, 3.5])
        case "pitch":
            part.pitch = rng.choice([10.0, 16.0, 20.0, 24.0, 32.0])
        case "count":
            part.count = rng.randint(1, 6)
        case "first":
            part.first = rng.choice([8.0, 12.0, 16.0, 28.0, 32.0])
        case "first-by-pitch":
            part.first += rng.choice([-1, 1, 1, 2]) * part.pitch
        case "skip" if part.count > 2:
            part.skip = part.skip ^ {rng.randrange(1, part.count)}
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
        case "part-by-pitch":
            step = rng.choice([-1, 1]) * part.pitch
            part.at = (part.at[0] + step, part.at[1])
        case "part-by-gap" if len(part.points) > 1:
            a, b = rng.sample(part.points, 2)
            part.at = (part.at[0] + b.x - a.x, part.at[1])
        case "part":
            part.at = (
                part.at[0] + rng.choice([-7.0, 0.0, 13.0]),
                part.at[1] + rng.choice([0.0, 0.0, 20.0, -20.0]),
            )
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
    on: list[Key]

    def truth(self, part: Part, line: float) -> float | None:
        """What it must read on *part*; ``None`` when what it is on is gone."""
        if self.kind == "pad":
            return None if part.pad is None else part.pad[1]
        if self.kind == "pad height":
            return None if part.pad is None else part.pad[2] - part.thick
        holes = part.holes()
        if any(k not in holes for k in self.on):
            return None
        places = [holes[k] for k in self.on]
        if self.view == "section" and any(abs(p[1] - line) > _TOL for p in places):
            return None
        left = part.at[0]
        x, _y, r = places[0]
        match self.kind:
            case "left":
                return x - left
            case "wall":
                return x - r - left
            case "width" | "diameter" | "callout":
                return 2 * r
            case "pitch":
                return abs(places[1][0] - x)
            case "straight":
                return math.dist(places[0][:2], places[1][:2])
            case _:
                a, b = sorted(places)
                return (b[0] - b[2]) - (a[0] - a[2])


def _request(
    views: Sequence[str], dims: Sequence[Placed], **what: Any
) -> ComposeDrawingRequest:
    return ComposeDrawingRequest.model_validate(
        {
            "part_id": _PART_ID,
            "tree_version": 1,
            "features": [],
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
            **what,
        }
    )


def _compose(
    views: Sequence[str], dims: Sequence[Placed], **what: Any
) -> tuple[dict[str, list[ProjectedViewEdge]], list[MeasuredDimension]]:
    result = compose_drawing_evaluation(_request(views, dims, **what))
    assert result.part_error is None, result.part_error
    return (
        {str(v.view): v.edges for v in result.views},
        [d.measured for d in result.dimensions],
    )


def _evaluate(
    part: Part, line: float, dims: Sequence[Placed]
) -> tuple[dict[str, list[ProjectedViewEdge]], list[MeasuredDimension]]:
    cut = {
        "parent": "top",
        "a": {"x_mm": -200.0, "y_mm": line},
        "b": {"x_mm": 500.0, "y_mm": line},
    }
    return _compose(
        ("top", "front", "section"),
        dims,
        features=part.tree(),
        section_params={"2": {"cut_line": cut}},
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


def _check(
    label: str,
    dims: Sequence[Placed],
    measured: Sequence[MeasuredDimension],
    truths: Sequence[tuple[float | None, float | None]],
    on: Sequence[tuple[float, float] | None],
) -> tuple[list[str], dict[str, int]]:
    """Each reading against ``(before, after)`` and the hole's place after."""
    wrong: list[str] = []
    tally = {"true": 0, "gone": 0, "lost needlessly": 0, "changed": 0}
    for dim, got, (before, truth), place in zip(
        dims, measured, truths, on, strict=True
    ):
        assert before is not None
        what = f"{label}: {dim.view} {dim.kind} {dim.on}"
        if got.error is not None:
            if truth is None:
                tally["gone"] += 1
            else:
                tally["lost needlessly"] += 1
                if os.environ.get("LOFT_REFERENCE_SAY"):
                    print(f"{what}: {got.error.message}")
            continue
        assert got.value is not None and got.anchor is not None
        if truth is None or abs(got.value - truth) > _TOL:
            wrong.append(f"{what}: read {got.value}, true {truth}")
            continue
        tally["true"] += 1
        changed = abs(truth - before) > _TOL
        tally["changed"] += changed
        if got.anchor.changed != changed:
            wrong.append(f"{what}: {before} -> {truth}, changed={got.anchor.changed}")
        if dim.view == "top" and dim.kind in ("diameter", "callout"):
            now = got.anchor.primary
            assert now is not None and place is not None
            centre = (
                (now.end_a.x + now.midpoint.x) / 2,
                (now.end_a.y + now.midpoint.y) / 2,
            )
            if math.dist(centre, place) > _TOL:
                wrong.append(f"{what}: drawn at {centre}, true {place}")
    return wrong, tally


def _edited(part: Part, rng: random.Random) -> tuple[Part, list[str]]:
    while True:
        new = copy.deepcopy(part)
        edits = [_edit(new, rng) for _ in range(rng.randint(1, 4))]
        if new.clear():
            return new, edits


def _case(seed: int) -> tuple[list[str], dict[str, int]]:
    rng = random.Random(seed)
    old = _random_part(rng)
    line = rng.choice([_ROW, _ROW, _LOW])
    dims = _dimension(old, line)
    new, edits = _edited(old, rng)
    _views, measured = _evaluate(new, line, dims)
    holes = new.holes()
    return _check(
        f"seed {seed} {edits}",
        dims,
        measured,
        [(d.truth(old, line), d.truth(new, line)) for d in dims],
        [holes[d.on[0]][:2] if d.on and d.on[0] in holes else None for d in dims],
    )


@pytest.mark.parametrize("seed", range(_FIRST, _FIRST + _CASES))
def test_an_edited_part_reads_true_or_lost(seed: int) -> None:
    wrong, tally = _case(seed)
    assert not wrong, "\n".join(wrong)
    assert tally["true"] or tally["gone"]
    assert tally["lost needlessly"] <= tally["true"] + tally["gone"]


# --- two of the part in an assembly ---------------------------------------------------


@dataclass
class Pair:
    """Two instances of one part, and in which order the assembly lists them."""

    part: Part
    where: list[At]
    order: list[int]
    #: How far the first instance is turned about its own origin, in degrees.
    turn: float = 0.0
    #: The instances that show a copy of the part (every id its own), by its ids.
    copied: dict[int, dict[str, str]] = field(
        default_factory=lambda: dict[int, dict[str, str]]()
    )
    #: Whether what was picked is read through the copies' ids.
    read_through: bool = True

    def _tree(self, which: int) -> list[dict[str, Any]]:
        tree = self.part.tree()
        ids = self.copied.get(which)
        if ids is None:
            return tree
        text = json.dumps(tree)
        for old, new in ids.items():
            text = text.replace(old, new)
        first = {new: old for old, new in ids.items()}
        return [{**row, "naming_id": first[row["id"]]} for row in json.loads(text)]

    def spot(self, key: Key) -> tuple[float, float, float] | None:
        which, hole = key
        found = self.part.holes().get(hole)
        if found is None:
            return None
        dx, dy = self.where[int(which)]
        return found[0] + dx, found[1] + dy, found[2]

    def evaluate(
        self, dims: Sequence[Placed]
    ) -> tuple[dict[str, list[ProjectedViewEdge]], list[MeasuredDimension]]:
        half = math.radians(self.turn) / 2
        turned = {"x": 0.0, "y": 0.0, "z": math.sin(half), "w": math.cos(half)}
        still = {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}
        instances = [
            {
                "instance_id": _id(500 + n),
                "part_key": f"copy-{n}" if n in self.copied else "part",
                "features": self._tree(n),
                "placement": {
                    "position": {"x": x, "y": y, "z": 0.0},
                    "orientation": still if n else turned,
                },
                "grounded": True,
            }
            for n, (x, y) in ((n, self.where[n]) for n in self.order)
        ]
        assembly = {
            "assembly_id": _PART_ID,
            "version": 1,
            "instances": instances,
            "mates": [],
        }
        if self.read_through:
            ids = {_id(500 + n): mapping for n, mapping in self.copied.items()}
            dims = [
                dataclasses.replace(
                    d, dimension=rename_in_occurrences(d.dimension, ids)
                )
                for d in dims
            ]
        return _compose(("top", "front"), dims, assembly=assembly)

    def truth(self, dim: Placed) -> float | None:
        places = [self.spot(k) for k in dim.on]
        if any(p is None for p in places):
            return None
        first, *rest = [p for p in places if p is not None]
        if dim.kind == "diameter":
            return 2 * first[2]
        if dim.kind == "left":
            return first[0] - self.where[int(dim.on[0][0])][0] - self.part.at[0]
        return math.dist(first[:2], rest[0][:2])


def _pair_case(
    seed: int, copies: bool = False, *, read_through: bool = True
) -> tuple[list[str], dict[str, int]]:
    rng = random.Random(seed)
    old = Pair(_random_part(rng), [(0.0, 0.0), (rng.choice([0.0, 8.0]), 100.0)], [0, 1])
    top = old.evaluate([])[0]["top"]
    keys: list[Key] = [(n, k) for n in (0, 1) for k in old.part.holes()]
    rng.shuffle(keys)
    dims: list[Placed] = []
    for key, other in zip(keys, keys[1:] + keys[:1], strict=True):
        here, there = old.spot(key), old.spot(other)
        assert here is not None and there is not None
        rim, last = _rim(top, here), _rim(top, there)
        x, y = old.where[int(key[0])]
        left = _upright([e for e in top if y - 1 < e.start.y_mm < y + 61], x)
        assert left is not None
        measure = _linear("edge_to_centre", edge=left, centre=rim)
        across = _linear("centre_to_centre", a=rim, b=last, orientation="aligned")
        dims += [
            Placed("top", "left", measure, [key]),
            Placed("top", "diameter", {"type": "diameter", "edge": rim}, [key]),
            Placed("top", "straight", across, [key, other]),
        ]
    part, edits = (old.part, []) if rng.random() < 0.5 else _edited(old.part, rng)
    new = Pair(part, list(old.where), list(old.order), read_through=read_through)
    if copies:
        ids = [str(row["id"]) for row in part.tree()]
        other = random.Random(-seed - 1)
        for which in other.choice([[0], [1], [0, 1]]):
            new.copied[which] = {
                old_id: str(uuid.UUID(int=other.getrandbits(128), version=4))
                for old_id in ids
            }
    for _ in range(rng.randint(0 if edits else 1, 3)):
        which = rng.randrange(2)
        x, y = new.where[which]
        match kind := rng.choice(["by-pitch", "by-pitch", "by", "order", "trade"]):
            case "by-pitch":
                new.where[which] = (x + rng.choice([-1, 1]) * old.part.pitch, y)
            case "by":
                new.where[which] = (x + 7.0, y)
            case "order":
                new.order.reverse()
            case _:
                new.where.reverse()
        edits.append(f"instance-{kind}")
    _views, measured = new.evaluate(dims)
    spots = [new.spot(d.on[0]) for d in dims]
    return _check(
        f"seed {seed} {edits}",
        dims,
        measured,
        [(old.truth(d), new.truth(d)) for d in dims],
        [None if s is None else s[:2] for s in spots],
    )


@pytest.mark.parametrize("seed", range(_FIRST, _FIRST + max(_CASES // 2, 1)))
def test_an_edited_assembly_reads_true_or_lost(seed: int) -> None:
    wrong, _tally = _pair_case(seed)
    assert not wrong, "\n".join(wrong)


@pytest.mark.parametrize("seed", range(_FIRST, _FIRST + max(_CASES // 2, 1)))
def test_a_drawing_follows_a_component_onto_a_copy_of_its_part(seed: int) -> None:
    """ "Make a copy here", then edits: with one or both instances showing a copy, every
    dimension reads exactly what it would have with the part they showed before."""
    wrong, tally = _pair_case(seed, copies=True)
    assert not wrong, "\n".join(wrong)
    assert tally == _pair_case(seed)[1]


# --- the named cases ----------------------------------------------------------------


def _row_of(*xs: float, bore: float = 3.0, saved: bool = True) -> Part:
    return Part(
        points=_points(*((x, _ROW) for x in xs), saved=saved),
        bore=bore,
        first=12.0,
        count=1,
        circles={},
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
    """The dimensions of *kind* on the Hole feature's points, in list order."""
    dims = [
        d for d in _dimension(part, _ROW) if d.kind == kind and d.on[0][0] == "point"
    ]
    order = [p.who for p in part.points]
    return sorted(dims, key=lambda d: order.index(d.on[0][1]))


def _with(part: Part, *points: tuple[int | None, float]) -> Part:
    """*part* saved by the editor with these points: which old one, and its x now."""
    new = copy.deepcopy(part)
    _save(new.points)
    old = list(new.points)
    new.points = [
        _new(x, _ROW) if n is None else dataclasses.replace(old[n], x=x)
        for n, x in points
    ]
    return new


_LOST = ("subshape_unresolved", False)


@pytest.mark.parametrize(("kind", "less"), [("left", 0.0), ("wall", 3.0)])
@pytest.mark.parametrize("saved", [True, False])
def test_a_dimension_on_a_hole_point_follows_its_id(
    kind: str, less: float, saved: bool
) -> None:
    """Holes at 20, 40, 60 and 80: removed, reordered, inserted, moved onto a
    neighbour's place. In the top view and in the section, and for a feature saved
    before points had ids, whose first edit writes them."""
    part = _row_of(20, 40, 60, 80, saved=saved)
    dims = _on_points(part, kind)

    def at(x: float, changed: bool = False) -> tuple[float, bool]:
        return x - less, changed

    same = [at(20), at(40), at(60), at(80)]
    assert _read(dims, part) == same
    gone = _with(part, (0, 20), (2, 60), (3, 80))
    assert _read(dims, gone) == [at(20), _LOST, at(60), at(80)]
    # The next hole slid into the place of the removed one is still the next hole.
    slid = _with(part, (0, 20), (2, 40), (3, 60))
    assert _read(dims, slid) == [at(20), _LOST, at(40, True), at(60, True)]
    # A new hole where the removed one was is another hole.
    redrawn = _with(part, (0, 20), (None, 40), (2, 60), (3, 80))
    assert _read(dims, redrawn) == [at(20), _LOST, at(60), at(80)]
    turned = _with(part, (3, 80), (0, 20), (2, 60), (1, 40))
    assert _read(dims, turned) == same
    moved = _with(part, (0, 20), (2, 60), (3, 80), (1, 48))
    assert _read(dims, moved) == [at(20), at(48, True), at(60), at(80)]


def test_a_list_without_ids_is_followed_only_when_it_moved_as_a_whole() -> None:
    """Written by a client that sends no ids: the numbers are believed when the count
    is the same and every hole moved by one vector, and nothing else is guessed."""
    part = _row_of(20, 40, 60, saved=False)
    dims = _on_points(part, "left")

    def at(*xs: float) -> list[tuple[float | str | None, bool]]:
        return _read(dims, _row_of(*xs, saved=False))

    assert at(20, 40, 60) == [(20.0, False), (40.0, False), (60.0, False)]
    assert at(40, 60, 80) == [(40.0, True), (60.0, True), (80.0, True)]
    assert at(27, 47, 67) == [(27.0, True), (47.0, True), (67.0, True)]
    for other in ((20, 60), (60, 40, 20), (20, 48, 60), (40, 60, 100)):
        assert at(*other) == [_LOST] * 3, other


def test_moving_the_whole_part_by_a_hole_pitch_moves_every_reference() -> None:
    """The edge and the hole both land on where a neighbour stood: 40 stays 40."""
    for saved in (True, False):
        part = _row_of(20, 40, 60, 80, saved=saved)
        dims = _on_points(part, "left") + _on_points(part, "wall")
        same = [(x - r, False) for r in (0.0, 3.0) for x in (20.0, 40.0, 60.0, 80.0)]
        for step in (0.0, 7.0, 20.0, -20.0):
            assert _read(dims, dataclasses.replace(part, at=(step, 0.0))) == same


def test_a_pattern_moved_by_its_pitch_keeps_every_copy_its_own() -> None:
    """Four at pitch 20, the first at 12 and then at 32. The distances between copies
    stay, the ones to the edge grow by 20, and a skipped or dropped copy is lost."""
    part = Part(first=12.0, pitch=20.0, count=4)
    dims = _dimension(part, _LOW)
    left = [d for d in dims if d.kind == "left"]
    gaps = [d for d in dims if d.kind in ("gap", "straight", "across")]
    assert [d.on[0][:2] for d in left] == [("copy", k) for k in range(4)]
    assert len(gaps) > 6

    def read(which: Sequence[Placed], part: Part) -> list[float | str | None]:
        _views, measured = _evaluate(part, _LOW, which)
        return [
            m.error.code if m.error is not None else round(m.value or 0.0, 4)
            for m in measured
        ]

    moved = dataclasses.replace(part, first=32.0)
    assert read(left, part) == [12, 32, 52, 72]
    assert read(left, moved) == [32, 52, 72, 92]
    assert read(gaps, moved) == read(gaps, part)
    skipped = dataclasses.replace(moved, skip=frozenset({1}))
    assert read(left, skipped) == [32, _LOST[0], 72, 92]
    assert read(left, dataclasses.replace(part, count=3)) == [12, 32, 52, _LOST[0]]


def test_moving_an_instance_by_a_hole_pitch_moves_only_its_own_holes() -> None:
    old = Pair(_row_of(20, 40, 60), [(0.0, 0.0), (0.0, 100.0)], [0, 1])
    top = old.evaluate([])[0]["top"]
    keys: list[Key] = [(n, ("point", p.who)) for n in (0, 1) for p in old.part.points]
    dims: list[Placed] = []
    for key in keys:
        here = old.spot(key)
        assert here is not None
        edge = _upright([e for e in top if 0 <= e.start.y_mm - 100 * key[0] < 61], 0.0)
        assert edge is not None
        measure = _linear("edge_to_centre", edge=edge, centre=_rim(top, here))
        dims.append(Placed("top", "left", measure, [key]))
    for a, b in itertools.pairwise([*keys[:3], keys[4]]):
        first, last = old.spot(a), old.spot(b)
        assert first is not None and last is not None
        across = _linear(
            "centre_to_centre",
            a=_rim(top, first),
            b=_rim(top, last),
            orientation="horizontal",
        )
        dims.append(Placed("top", "across", across, [a, b]))

    def read(where: list[At], order: list[int], turn: float = 0.0) -> list[float]:
        _views, measured = Pair(old.part, where, order, turn).evaluate(dims)
        assert [m.error for m in measured] == [None] * len(dims)
        return [round(m.value or 0.0, 4) for m in measured]

    own = [20, 40, 60, 20, 40, 60, 20, 20]
    assert read(old.where, [0, 1]) == [*own, 20]
    assert read(old.where, [1, 0]) == [*own, 20]
    assert read([(20.0, 0.0), (0.0, 100.0)], [0, 1]) == [*own, 40]
    assert read([(0.0, 0.0), (20.0, 100.0)], [1, 0]) == [*own, 0]
    assert read([(0.0, 100.0), (0.0, 0.0)], [0, 1]) == [*own, 20]
    # Turned end for end, its third hole now stands left of its second.
    assert read([(80.0, 60.0), (0.0, 100.0)], [0, 1], 180.0) == [*own, 20]


def test_a_reference_stored_without_evidence_is_believed_only_in_place() -> None:
    """Dimensions saved before the evidence was: the same number in the same place."""
    part = _row_of(20, 40, 60)
    dims = _on_points(part, "left")
    for d in dims:
        found = d.dimension["measurement"]
        found["edge"] = {**found["edge"], "holders": None}
        found["centre"] = {**found["centre"], "holders": None}
    kept = [(20.0, False), (40.0, False), (60.0, False)]
    assert _read(dims, part) == kept
    assert _read(dims, _with(part, (0, 20), (1, 48), (2, 60))) == [
        kept[0],
        _LOST,
        kept[2],
    ]
    # Renumbered by a removal, or landed on by its neighbour.
    assert _read(dims, _row_of(20, 60)) == [kept[0], _LOST, _LOST]
    assert _read(dims, _row_of(40, 60, 80)) == [_LOST] * 3


def test_a_half_hidden_edge_is_dimensioned_across_the_whole_of_it() -> None:
    """A block in front hides 50 mm of the plate's 200 mm top edge. The hidden piece
    is a line of its own to pick; its number is the edge's, and so is its arrow."""
    features = [
        *_solid(1, _box(0, 0, 200, 60), 8),
        *_solid(3, _box(100, 0, 150, 10), 14),
    ]
    front = _compose(("front",), [], features=features)[0]["front"]
    (piece,) = [e for e in front if e.whole_start is not None]
    assert (piece.start.x_mm, piece.end.x_mm) == (100.0, 150.0)
    dim = Placed("front", "length", _linear("edge_length", edge=_sig(piece)), [])
    request = _request(("front",), [dim], features=features)
    (view,) = place_sheet(
        compose_drawing_evaluation(request), request.dimensions, request.layout
    ).views
    (drawn,) = view.dimensions
    assert drawn.kind == "measured"
    assert drawn.text.value == "200"
    arrows = [ln for ln in drawn.lines if ln.role == "dimension"]
    xs = [x for ln in arrows for x in (ln.x1, ln.x2)]
    assert max(xs) - min(xs) == pytest.approx(200.0)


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
