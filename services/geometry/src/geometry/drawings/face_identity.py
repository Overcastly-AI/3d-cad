"""Which face a drawing's reference means, when part of its name is only a number.

A face's history name (:mod:`geometry.kernel.naming`) says how it was made. Some parts
of a name are stable ids (a feature, a sketch circle); others are a place in a list:

* ``hole:<n>:...``: the n-th point of a Hole feature;
* ``i3`` / ``i2j1``: a copy's place in its pattern;
* ``side:<id>:<n>``: the n-th span of a loft.

Removing or reordering a hole point renumbers the rest, so the hole that is ``hole:1``
today need not be the one a dimension was put on. For a dimension a wrong hole is a
wrong number on a print, so here a number is never proof by itself:

1. **A face that stands where it stood is the face**, whatever its number is now (in
   a pattern, the repeated hole itself has none).
2. **One that moved is followed by its number only while the numbering still fits**:
   the pattern has the same copies, and every OTHER point of the Hole feature is where
   it was, under the number it had. That is "this one point was moved" and nothing
   else.
3. Otherwise the reference is lost, and says so.

The evidence (:class:`~loft_wire.signatures.EdgeHolder`) is stored with the reference
when the edge is picked. A reference without it can only be proved by where it is.

One stable id is not quite an identity either: a sketch circle that was deleted and
drawn again can get the old one's id. A whole circle whose place AND size both changed
is taken for another circle.

Stored names are never rewritten here: fillets and mates resolve by them.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import hashlib
import json
import math
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import cached_property
from typing import Literal

from build123d import Face, GeomType
from loft_wire.features import EdgeSignature
from loft_wire.geometry import Vec3
from loft_wire.signatures import EdgeHolder
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepTools import BRepTools
from OCP.GeomAbs import GeomAbs_SurfaceType
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.faces import (
    CENTROID_TOL_MM,
    answers_to,
    base_face_name,
    same_face_base,
)
from geometry.kernel.types import BodyShape

_V = tuple[float, float, float]
#: How surely a face is the one a reference names: ``drift`` when only a split
#: piece's qualifier differs (it digests the neighbours).
Match = Literal["same", "drift"]

_TOL_MM = CENTROID_TOL_MM
_SIN_TOL = 1e-7
#: Decimals (mm) a sibling's place is digested with.
_PLACE_DECIMALS = 4

_ID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_HOLE = re.compile(rf"({_ID}):hole:(\d+)(?=:)")
_COPY = re.compile(rf"({_ID}):(im?\d+(?:jm?\d+)?)(?=:)")
_SPAN = re.compile(rf"({_ID}:side:[^:\"\\/]+):(\d+)(?![^\"\\/])")
#: A label too long to spell out: whatever numbers it held cannot be read.
_DIGESTED = re.compile(rf"{_ID}:#[0-9a-f]{{32}}")
_SWEPT = re.compile(rf"{_ID}:side:[^:\"\\/]+$")
#: An assembly's faces are ``<occurrence>@<name>``.
_SCOPE = re.compile(rf"^{_ID}@")


def scoped(occurrence: object, name: str) -> str:
    """*name* as the face of one *occurrence* of a part in an assembly."""
    return f"{occurrence}@{name}"


def loosen(name: str) -> str:
    """*name* with every number in it blanked."""
    name = _HOLE.sub(r"\1:hole:*", name)
    name = _COPY.sub(r"\1:i*", name)
    return _SPAN.sub(r"\1:*", name)


def _source(name: str) -> str:
    """*name* without its numbers: of a pattern's copy, the name of what it repeats."""
    return re.sub(rf"{_ID}:i\*:", "", loosen(name))


def is_numbered(name: str) -> bool:
    return loosen(name) != name or _DIGESTED.search(name) is not None


def stored_pair(name: str | None) -> tuple[str, str] | None:
    """The two face names an edge name pairs, or ``None`` when it pairs none."""
    if name is None:
        return None
    try:
        pair = json.loads(name)
    except ValueError:
        return None
    if (
        isinstance(pair, list)
        and len(pair) == 2
        and all(isinstance(n, str) for n in pair)
    ):
        return pair[0], pair[1]
    return None


def round_axis(face: Face) -> tuple[_V, _V] | None:
    """A point on, and the unit direction of, a round face's axis."""
    surface = BRepAdaptor_Surface(face.wrapped)
    kind = surface.GetType()
    if kind == GeomAbs_SurfaceType.GeomAbs_Cylinder:
        axis = surface.Cylinder().Axis()
    elif kind == GeomAbs_SurfaceType.GeomAbs_Cone:
        axis = surface.Cone().Axis()
    elif kind == GeomAbs_SurfaceType.GeomAbs_Torus:
        axis = surface.Torus().Axis()
    else:
        return None
    at, along = axis.Location(), axis.Direction()
    return (at.X(), at.Y(), at.Z()), (along.X(), along.Y(), along.Z())


def cylinder(face: Face) -> tuple[_V, _V, float] | None:
    """A cylindrical face's axis point, direction and radius."""
    if face.geom_type != GeomType.CYLINDER:
        return None
    axis = round_axis(face)
    assert axis is not None
    return (*axis, float(BRepAdaptor_Surface(face.wrapped).Cylinder().Radius()))


def edge_faces(body: BodyShape) -> list[tuple[int, int] | None]:
    """The two distinct faces beside each edge of *body*, as indexes into
    ``body.faces()``; ``None`` for an edge without exactly two."""
    index = TopTools_IndexedMapOfShape()
    for face in body.faces():
        index.Add(face.wrapped)
    beside = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, beside)
    out: list[tuple[int, int] | None] = []
    for edge in body.edges():
        pair: tuple[int, int] | None = None
        if beside.Contains(edge.wrapped):
            found = [index.FindIndex(f) - 1 for f in beside.FindFromKey(edge.wrapped)]
            if len(found) == 2 and found[0] != found[1] and min(found) >= 0:
                pair = (found[0], found[1])
        out.append(pair)
    return out


@dataclass(frozen=True)
class Place:
    """Where a face stands: a round one's axis, a flat one's centre and normal."""

    at: _V
    axis: _V
    round: bool

    def same(self, other: Place) -> bool:
        return (
            self.round == other.round
            and math.dist(self.at, other.at) <= _TOL_MM
            and _norm(_cross(self.axis, other.axis)) <= _SIN_TOL
        )

    @property
    def key(self) -> str:
        return ",".join(
            f"{round(v, _PLACE_DECIMALS) + 0.0:.{_PLACE_DECIMALS}f}"
            for v in (*self.at, *self.axis)
        )


class FaceIdentities:
    """The faces of one body, as a drawing's references tell them apart."""

    def __init__(self, faces: Sequence[Face], names: Sequence[str | None]) -> None:
        self._faces = faces
        self.names: list[str | None] = (
            list(names) if len(names) == len(faces) else [None] * len(faces)
        )
        self._places: dict[int, Place | None] = {}

    @cached_property
    def _hole_places(self) -> dict[str, Place]:
        """Each hole's axis, by the front of its faces' names (``...:hole:<n>``), so
        its flat faces (a counterbore's floor) are placed by the hole, not by a
        centre a resize moves."""
        out: dict[str, Place] = {}
        for i, name in enumerate(self.names):
            if name is None:
                continue
            for spelled in _spellings(name):
                front = _hole_front(spelled)
                if front is None or front in out:
                    continue
                found = _round_place(self._faces[i])
                if found is not None:
                    out[front] = found
        return out

    @cached_property
    def _points(self) -> dict[tuple[str, str], dict[int, str]]:
        """Each Hole feature's own points: where number *n* stands."""
        out: dict[tuple[str, str], dict[int, str]] = {}
        for front, place in self._hole_places.items():
            scope, rest = _split_scope(front)
            found = _HOLE.match(rest + ":")
            if found is not None and found.end() == len(rest):
                points = out.setdefault((scope, found.group(1)), {})
                points[int(found.group(2))] = place.key
        return out

    @cached_property
    def _labels(self) -> dict[tuple[str, str], set[str]]:
        """The numbers each pattern (or lofted side) has, by its id."""
        out: dict[tuple[str, str], set[str]] = {}
        for name in self.names:
            for spelled in _spellings(name) if name is not None else ():
                scope, rest = _split_scope(base_face_name(spelled))
                for pattern in (_COPY, _SPAN):
                    for owner, number in pattern.findall(rest):
                        out.setdefault((scope, owner), set()).add(number)
        return out

    def place(self, index: int) -> Place | None:
        if index not in self._places:
            face = self._faces[index]
            name = self.names[index]
            found = _round_place(face)
            if found is None and name is not None:
                front = _hole_front(name)
                found = None if front is None else self._hole_places.get(front)
            if found is None and face.geom_type == GeomType.PLANE:
                centre = face.center()
                normal = face.normal_at(centre)
                found = Place(
                    (centre.X, centre.Y, centre.Z),
                    _sign_free((normal.X, normal.Y, normal.Z)),
                    round=False,
                )
            self._places[index] = found
        return self._places[index]

    def radius(self, index: int) -> float | None:
        found = cylinder(self._faces[index])
        return None if found is None else found[2]

    def full_circle(self, index: int) -> bool:
        """Whether the face was swept from one whole sketch circle."""
        name = self.names[index]
        if name is None or _SWEPT.search(base_face_name(name)) is None:
            return False
        face = self._faces[index]
        if face.geom_type != GeomType.CYLINDER:
            return False
        u0, u1, _v0, _v1 = BRepTools.UVBounds_s(face.wrapped)
        return u1 - u0 >= 2.0 * math.pi - 1e-6

    def numbering(self, name: str) -> str | None:
        """How the siblings of the face called *name* are numbered: the copies of each
        pattern in it, and where the other points of each Hole feature stand."""
        if _DIGESTED.search(name) is not None:
            return None
        scope, rest = _split_scope(base_face_name(name))
        parts: list[str] = []
        for owner, number in _HOLE.findall(rest):
            points = self._points.get((scope, owner), {})
            if int(number) not in points:
                return None
            others = [
                f"{n}@{at}" for n, at in sorted(points.items()) if n != int(number)
            ]
            parts.append(f"{owner}|{number}|{';'.join(others)}")
        for pattern in (_COPY, _SPAN):
            for owner, number in pattern.findall(rest):
                every = sorted(self._labels.get((scope, owner), ()))
                parts.append(f"{owner}|{number}|{';'.join(every)}")
        return _digest(parts)

    def holder(self, index: int, position: int) -> EdgeHolder | None:
        """The evidence to store for the face at *index*, which stands at *position*
        in its edge's name; ``None`` when the name alone identifies it."""
        name = self.names[index]
        if name is None:
            return None
        numbered = is_numbered(name)
        full = self.full_circle(index)
        place = self.place(index) if numbered or full else None
        if place is None:
            return None
        return EdgeHolder(
            face=0 if position == 0 else 1,
            at=_vec(place.at),
            axis=_vec(place.axis),
            radius_mm=self.radius(index),
            full_circle=full,
            numbered=numbered,
            numbering=self.numbering(name) if numbered else None,
        )

    def stands(self, index: int, holder: EdgeHolder | None) -> bool:
        """Whether the face is where *holder* saw it."""
        place = self.place(index)
        return (
            holder is not None
            and place is not None
            and Place(_t(holder.at), _t(holder.axis), place.round).same(place)
        )

    def match(
        self,
        index: int,
        stored: str,
        holder: EdgeHolder | None,
        *,
        in_place: bool = False,
        only_in_place: bool = False,
    ) -> Match | None:
        """Whether the face at *index* is the one stored as *stored* (module rules).

        *in_place* says the caller already knows it stands where it stood (the edge
        itself is where it was); *only_in_place* refuses to follow a number."""
        name = self.names[index]
        if name is None:
            return None
        numbered = is_numbered(stored)
        level = _level(name, stored)
        if numbered:
            stands = in_place or self.stands(index, holder)
            loose = _level(name, stored, loosely=True)
            if stands and loose is not None:
                return loose
            if (
                only_in_place
                or level is None
                or holder is None
                or holder.numbering is None
                or holder.numbering != self.numbering(name)
            ):
                return None
        if level is None or in_place or holder is None:
            return level
        if (holder.full_circle or self.full_circle(index)) and not (
            self.stands(index, holder)
        ):
            radius = self.radius(index)
            if (
                radius is None
                or holder.radius_mm is None
                or abs(radius - holder.radius_mm) > _TOL_MM
            ):
                return None
        return level


def edge_holders(
    identities: FaceIdentities, pair: tuple[int, int] | None, name: str | None
) -> list[EdgeHolder]:
    """The evidence stored with an edge called *name* between the faces *pair*."""
    names = stored_pair(name)
    if pair is None or names is None:
        return []
    out: list[EdgeHolder] = []
    for index in pair:
        held = identities.names[index]
        if held is None or str(held) not in names:
            continue
        found = identities.holder(index, names.index(str(held)))
        if found is not None:
            out.append(found)
    return sorted(out, key=lambda h: h.face)


def with_holders(
    signatures: Sequence[EdgeSignature],
    pairs: Sequence[tuple[int, int] | None],
    identities: FaceIdentities,
) -> list[EdgeSignature]:
    """*signatures* (aligned with the body's edges) with their evidence."""
    return [
        sig.model_copy(
            update={"holders": edge_holders(identities, pair, sig.topo_name)}
        )
        for sig, pair in zip(signatures, pairs, strict=True)
    ]


def match_edge(
    identities: FaceIdentities,
    pair: tuple[int, int] | None,
    target: EdgeSignature,
    *,
    in_place: bool = False,
    only_in_place: bool = False,
) -> Match | None:
    """Whether the edge between the faces *pair* is the one *target* names."""
    names = stored_pair(target.topo_name)
    if names is None or pair is None:
        return None
    held = {h.face: h for h in target.holders or ()}
    best: Match | None = None
    for first, second in (pair, pair[::-1]):
        found = [
            identities.match(
                index,
                names[at],
                held.get(at) or _seen_circle(identities, index, target, names[at]),
                in_place=in_place,
                only_in_place=only_in_place,
            )
            for at, index in enumerate((first, second))
        ]
        if found == ["same", "same"]:
            return "same"
        if None not in found:
            best = "drift"
    return best


def _seen_circle(
    identities: FaceIdentities, index: int, target: EdgeSignature, stored: str
) -> EdgeHolder | None:
    """The evidence a reference stored without any still gives: a full circle's own
    centre and radius, read against the round face at *index*."""
    if target.holders is not None or target.curve != "circle":
        return None
    a, b, m = _t(target.end_a), _t(target.end_b), _t(target.midpoint)
    place = identities.place(index)
    if math.dist(a, b) > _TOL_MM or place is None or not place.round:
        return None
    centre = _scale(_add(a, m), 0.5)
    return EdgeHolder(
        face=0,
        at=_vec(_foot(centre, place.axis)),
        axis=_vec(place.axis),
        radius_mm=math.dist(a, m) / 2.0,
        numbered=is_numbered(stored),
    )


# --- names and geometry ---------------------------------------------------------------


def _level(name: str, stored: str, *, loosely: bool = False) -> Match | None:
    if not loosely:
        if answers_to(name, stored):
            return "same"
        return "drift" if same_face_base(name, stored) else None
    if _DIGESTED.search(stored) is not None:
        return _level(name, stored)
    whole, base = _source(stored), _source(base_face_name(stored))
    spelled = _spellings(name)
    if any(_source(n) == whole for n in spelled):
        return "same"
    if any(_source(base_face_name(n)) == base for n in spelled):
        return "drift"
    return None


def _spellings(name: str) -> tuple[str, ...]:
    """A face's name and every name a merge folded into it."""
    return (str(name), *sorted(getattr(name, "aliases", ())))


def _split_scope(name: str) -> tuple[str, str]:
    found = _SCOPE.match(name)
    return ("", name) if found is None else (found.group(0), name[found.end() :])


def _hole_front(name: str) -> str | None:
    """``...:hole:<n>`` of a face a Hole made (or a copy of one), else ``None``: a
    fillet NAMED from a hole's edge is not the hole."""
    base = base_face_name(name)
    if '"' in base:
        return None
    found = _HOLE.search(base)
    return None if found is None else base[: found.end()]


def _round_place(face: Face) -> Place | None:
    axis = round_axis(face)
    if axis is None:
        return None
    direction = _sign_free(axis[1])
    return Place(_foot(axis[0], direction), direction, round=True)


def _foot(point: _V, direction: _V) -> _V:
    """The point nearest the origin on the line through *point* along *direction*."""
    along = sum(p * d for p, d in zip(point, direction, strict=True))
    return _add(point, _scale(direction, -along))


def _sign_free(v: _V) -> _V:
    first = next((c for c in v if abs(c) > _SIN_TOL), 1.0)
    return v if first > 0.0 else _scale(v, -1.0)


def _digest(parts: Iterable[str]) -> str:
    return hashlib.sha256("\n".join(sorted(parts)).encode()).hexdigest()[:16]


def _add(a: _V, b: _V) -> _V:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _scale(a: _V, s: float) -> _V:
    return (a[0] * s, a[1] * s, a[2] * s)


def _cross(a: _V, b: _V) -> _V:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _norm(a: _V) -> float:
    return math.sqrt(sum(c * c for c in a))


def _vec(p: _V) -> Vec3:
    return Vec3(x=p[0], y=p[1], z=p[2])


def _t(p: Vec3) -> _V:
    return (p.x, p.y, p.z)
