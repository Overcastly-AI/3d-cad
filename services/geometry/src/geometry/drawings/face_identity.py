"""Which face a drawing's reference means, when its name does not say it all.

A face's history name (:mod:`geometry.kernel.naming`) says how it was made, and most
of it is identity: the feature, a sketch circle's id, a copy's index in its pattern, a
part's instance in an assembly. A dimension follows that identity whatever moved. An
edge standing where the picked one stood proves nothing: move a row of holes by one
pitch and every place is taken by a neighbour.

One part of a name is only a number: ``hole:<n>``, a point's place in its Hole
feature's list. Its identity is the point's own id
(:class:`~loft_wire.hole_params.HolePoint`), carried beside the name in the reference
(:class:`~loft_wire.signatures.EdgeHolder`) because fillets and mates resolve by the
stored names, which therefore never change. A feature saved before points had ids has
only the numbers. They are believed while nothing says otherwise: the list is as long
as it was and moved as a whole. Any other difference and the reference is lost.

Two kinds of face have no name of their own and get a DESCRIPTION instead, for
references only: a ``body``-scope copy of a cut (after what it copies), and an unnamed
face of a part in an assembly (its surface in the part's own frame).

A reference without evidence (stored before there was any) is believed only where it
stands exactly as stored, under the number it had.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from functools import cached_property
from typing import Literal

from build123d import Edge, Face, GeomType
from loft_wire.drawing_section import SECTION_CUT_TOKEN
from loft_wire.features import EdgeSignature
from loft_wire.hole_params import HoleParamsV1, implied_point_id
from loft_wire.signatures import EdgeHolder
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_SurfaceType
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.edge_sides import reaching
from geometry.kernel.name_match import base_face_name
from geometry.kernel.names_then import (
    could_have_written,
    earlier_names,
    stored_pair,
)
from geometry.kernel.naming import FaceName, carried
from geometry.kernel.occt_lists import items_of
from geometry.kernel.provenance import SurfaceKey
from geometry.kernel.types import BodyShape

_V = tuple[float, float, float]
#: How surely a face is the one a reference names: ``drift`` when only a split
#: piece's qualifier differs (it digests the neighbours).
Match = Literal["same", "drift"]

#: Decimals (mm) a list's layout is digested with.
_LAYOUT_DECIMALS = 4
#: Decimals (mm) an unnamed face's surface is written with.
_SURFACE_DECIMALS = 6

_ID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_HOLE = re.compile(rf"({_ID}):hole:(\d+)(?=:)")
_SPAN = re.compile(rf"({_ID}:side:[^:\"\\/]+):(\d+)(?![^\"\\/])")
#: What stands for names it does not spell out: a label that was too long, or the
#: neighbours of a split piece, inside a longer name.
_DIGESTED = re.compile(rf"{_ID}:#[0-9a-f]{{32}}|/[0-9a-f]{{32}}(?!$)")
#: An assembly's faces are ``<occurrence>@<name>``.
_SCOPE = re.compile(rf"^({_ID})@")

#: The Hole features a body was made with, by ``(occurrence or "", feature id)``.
Holes = Mapping[tuple[str, str], HoleParamsV1]


def scoped(occurrence: object, name: str) -> str:
    """*name* as the face of one *occurrence* of a part in an assembly."""
    return f"{occurrence}@{name}"


def surface_token(key: SurfaceKey | None) -> str:
    """An unnamed face's stand-in name: a digest of the surface it lies on (empty
    for a free-form one, which nothing identifies)."""
    if key is None:
        return ""
    numbers = [
        round(v, _SURFACE_DECIMALS) + 0.0
        for v in (*key.axis, *key.origin, *key.scalars)
    ]
    text = f"{key.family.name}:{numbers}"
    return SURFACE_TOKEN + hashlib.sha256(text.encode()).hexdigest()[:32]


#: What an unnamed face's stand-in name begins with.
SURFACE_TOKEN = "surface:"
#: What a section edge's name says that is no face's name.
_TOKENS = (SURFACE_TOKEN, SECTION_CUT_TOKEN)


def is_numbered(name: str) -> bool:
    """Whether part of *name* is a number, or hides one: no proof by itself."""
    return any(p.search(name) is not None for p in (_HOLE, _SPAN, _DIGESTED))


def reference_pair(target: EdgeSignature) -> tuple[str, str] | None:
    """The two faces a stored edge lies between: its name's, or the descriptions it
    carries when the part cannot name it."""
    named = stored_pair(target.topo_name)
    if named is not None:
        return named
    held = [h.topo_name for h in target.holders or ()]
    if len(held) == 2 and held[0] is not None and held[1] is not None:
        return held[0], held[1]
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
            found = [
                index.FindIndex(f) - 1
                for f in items_of(beside.FindFromKey(edge.wrapped))
            ]
            if len(found) == 2 and found[0] != found[1] and min(found) >= 0:
                pair = (found[0], found[1])
        out.append(pair)
    return out


@dataclass(frozen=True)
class Evidence:
    """What stands beside a face's name (:class:`~loft_wire.signatures.EdgeHolder`)."""

    points: tuple[str, ...] = ()
    #: ``None`` when ids say it all, ``"?"`` when nothing can say it.
    numbering: str | None = None
    hidden: str | None = None


_UNKNOWN = "?"
#: No point's id: what a number past the end of its list stands for.
_GONE = "?"


class FaceIdentities:
    """The faces of one body, as a drawing's references tell them apart.

    ``names`` are the faces' names, with the description of each one that has none."""

    def __init__(
        self,
        faces: Sequence[Face],
        names: Sequence[str | None],
        described: Sequence[str | None] = (),
        holes: Holes | None = None,
    ) -> None:
        self._faces = faces
        blank: list[str | None] = [None] * len(faces)
        own = names if len(names) == len(faces) else blank
        known = described if len(described) == len(faces) else blank
        self.names: list[str | None] = [
            d if n is None else n for n, d in zip(own, known, strict=True)
        ]
        self._own, self._described = own, known
        self._holes: Holes = holes or {}
        self._evidence: dict[str, Evidence] = {}
        self._near: dict[tuple[int, int], list[tuple[Edge, str]]] = {}
        self._spelled: dict[
            tuple[int, frozenset[str]], tuple[frozenset[str], frozenset[str]]
        ] = {}

    @cached_property
    def earlier(self) -> FaceIdentities | None:
        """These faces by the names of :mod:`geometry.kernel.names_then`."""
        names, described = earlier_names(self._own), earlier_names(self._described)
        if names is None and described is None:
            return None
        return FaceIdentities(
            self._faces,
            self._own if names is None else names,
            self._described if described is None else described,
            self._holes,
        )

    def could_have_written(self, target: EdgeSignature) -> bool:
        """Whether :attr:`earlier` could have written the reference *target*."""
        was = self.earlier
        if was is None:
            return False
        beside = [face.topo_name for face in target.adjacent_faces or ()]
        names = [*(reference_pair(target) or ()), *beside]
        return could_have_written(
            was.names, [n for n in names if not n or not n.startswith(_TOKENS)]
        )

    @cached_property
    def carried(self) -> FaceIdentities | None:
        """These faces by the names they are CARRIED under, which is what a reference
        stored before :class:`~geometry.kernel.naming.FaceName` had a ``former`` calls
        a face whose first part is cut away. Such a reference is this face only where
        the edge is exactly as stored. ``None`` when there is no such face."""
        if all(getattr(name, "former", None) is None for name in self.names):
            return None
        names = [
            name
            if name is None or carried(name) == name
            else FaceName(carried(name), frozenset(_spellings(name)))
            for name in self.names
        ]
        return FaceIdentities(self._faces, names, self._described, self._holes)

    # --- what a name's numbers mean on this body --------------------------------------

    def _point(self, scope: str, owner: str, number: int) -> tuple[str, str | None]:
        """A Hole point's id; and, when it is only implied, the list's layout."""
        params = self._holes.get((scope, owner))
        if params is None:
            return implied_point_id(number), _UNKNOWN
        points = params.positions()
        if number >= len(points):
            return _GONE, None
        ids = [p.id for p in points]
        own = ids[number]
        if own is not None and ids.count(own) == 1:
            return own, None
        at = points[number]
        offsets = [
            f"{round(v, _LAYOUT_DECIMALS) + 0.0:.{_LAYOUT_DECIMALS}f}"
            for p in points
            for v in (p.x - at.x, p.y - at.y, p.z - at.z)
        ]
        return implied_point_id(number), f"{number}|{','.join(offsets)}"

    @cached_property
    def _spans(self) -> dict[tuple[str, str], set[str]]:
        """The numbers each lofted side has."""
        out: dict[tuple[str, str], set[str]] = {}
        for name in self.names:
            for spelled in _spellings(name) if name is not None else ():
                scope, rest = _split_scope(base_face_name(spelled))
                for owner, number in _SPAN.findall(rest):
                    out.setdefault((scope, owner), set()).add(number)
        return out

    @cached_property
    def _every_list(self) -> str:
        """Every Hole feature's list of points, for a name that hides which it
        holds. A list of one renumbers nothing."""
        parts: list[str] = []
        for (scope, owner), params in self._holes.items():
            points = params.positions()
            if len(points) > 1:
                ids = [self._point(scope, owner, n) for n in range(len(points))]
                parts.append(str(ids))
        return _digest(parts)

    def evidence(self, name: str) -> Evidence:
        """What a face called *name* on this body is known by beside its name."""
        found = self._evidence.get(name)
        if found is None:
            scope, rest = _split_scope(name)
            points: list[str] = []
            layouts: list[str] = []
            base = base_face_name(rest)
            for owner, number in _HOLE.findall(base):
                point, layout = self._point(scope, owner, int(number))
                points.append(point)
                if layout is not None:
                    layouts.append(layout)
            for owner, number in _SPAN.findall(base):
                every = sorted(self._spans.get((scope, owner), ()))
                layouts.append(f"{number}|{';'.join(every)}")
            hides = base != rest or _DIGESTED.search(rest) is not None
            found = Evidence(
                tuple(points),
                None
                if not layouts
                else _UNKNOWN
                if _UNKNOWN in layouts
                else _digest(layouts),
                self._every_list if hides else None,
            )
            self._evidence[name] = found
        return found

    def spelled(self, name: str) -> str:
        """*name* with each hole's number replaced by its point's id."""
        return _with_points(name, self.evidence(name).points)

    def _at(self, index: int, name: str, edge: Edge) -> str:
        """*name*, the face's at *index*, as *edge* may be known by. Asked of every
        edge for every dimension that has moved, so each is worked out once."""
        known = self._near.setdefault((index, hash(edge.wrapped)), [])
        for other, near in known:
            if other.is_same(edge):
                return near
        known.append((edge, reaching(name, edge)))
        return known[-1][1]

    def _spelled_at(
        self, index: int, edge: Edge | None
    ) -> tuple[frozenset[str], frozenset[str]]:
        """Every name the face at *index* answers to, at its *edge* when given, and
        the same without their split qualifiers."""
        name = self.names[index]
        if name is not None and edge is not None and getattr(name, "parts", None):
            name = self._at(index, name, edge)
        names = frozenset(_spellings(name)) if name is not None else frozenset[str]()
        key = (index, names)
        if key not in self._spelled:
            every = frozenset(self.spelled(n) for n in names)
            self._spelled[key] = every, frozenset(base_face_name(n) for n in every)
        return self._spelled[key]

    # --- a reference's evidence -------------------------------------------------------

    def holder(
        self,
        index: int,
        position: int,
        *,
        described: bool = False,
        always: bool = False,
    ) -> EdgeHolder | None:
        """The evidence to store for the face at *index*, which stands at *position*
        in its edge's name; ``None`` when the name alone identifies it, unless
        *always*. *described* says the edge has no name, so the face's goes with the
        evidence."""
        name = self.names[index]
        if name is None:
            return None
        found = self.evidence(name)
        if not (described or always) and found == Evidence():
            return None
        return EdgeHolder(
            face=0 if position == 0 else 1,
            topo_name=str(name) if described else None,
            radius_mm=self.radius(index),
            points=list(found.points) or None,
            numbering=found.numbering,
            hidden=found.hidden,
        )

    def radius(self, index: int) -> float | None:
        found = cylinder(self._faces[index])
        return None if found is None else found[2]

    def match(
        self,
        index: int,
        stored: str,
        holder: EdgeHolder | None,
        *,
        in_place: bool = False,
        edge: Edge | None = None,
    ) -> Match | None:
        """Whether the face at *index* is the one stored as *stored* (module rules),
        asked of its *edge* when given.

        *in_place* says the edge itself is exactly where and what it was: all that
        can prove a number without evidence."""
        if self.names[index] is None:
            return None
        numbers = [int(n) for _, n in _HOLE.findall(base_face_name(stored))]
        then = Evidence(
            tuple(implied_point_id(n) for n in numbers)
            if holder is None or holder.points is None
            else tuple(holder.points),
            None if holder is None else holder.numbering,
            None if holder is None else holder.hidden,
        )
        want = _with_points(stored, then.points)
        every, bases = self._spelled_at(index, edge)
        level: Match | None = (
            "same"
            if want in every
            else "drift"
            if base_face_name(want) in bases
            else None
        )
        if level is None or not (is_numbered(stored) or then.hidden is not None):
            return level
        if holder is None:
            return level if in_place else None
        now = self.evidence(stored)
        if then.numbering is not None:
            # Both lists without ids (or a loft's spans): the numbers hold only while
            # the layout does. A list that has ids since was numbered by its editor.
            layout = now.numbering if now.points == then.points else None
            if layout is not None and (
                layout != then.numbering or _UNKNOWN in (layout, then.numbering)
            ):
                return None
        if then.hidden is not None and then.hidden != self._every_list:
            if _DIGESTED.search(stored) is not None:
                return None
            # What qualifies a split piece may name holes that are numbered
            # differently now: the piece is one of the face's, no more.
            return "drift"
        return level


def with_holders(
    signatures: Sequence[EdgeSignature],
    pairs: Sequence[tuple[int, int] | None],
    identities: FaceIdentities,
) -> list[EdgeSignature]:
    """*signatures* (aligned with the body's edges) with their evidence."""
    return [
        sig.model_copy(update={"holders": _edge_holders(identities, pair, sig)})
        for sig, pair in zip(signatures, pairs, strict=True)
    ]


def _edge_holders(
    identities: FaceIdentities, pair: tuple[int, int] | None, sig: EdgeSignature
) -> list[EdgeHolder]:
    names = stored_pair(sig.topo_name)
    if pair is None:
        return []
    out: list[EdgeHolder] = []
    for position, index in enumerate(pair):
        held = identities.names[index]
        if names is None:
            found = identities.holder(index, position, described=True)
            if found is None:
                return []
        elif held is None or str(held) not in names:
            continue
        else:
            found = identities.holder(index, names.index(str(held)))
        if found is not None:
            out.append(found)
    return sorted(out, key=lambda h: h.face)


def match_edge(
    identities: FaceIdentities,
    pair: tuple[int, int] | None,
    target: EdgeSignature,
    *,
    in_place: bool = False,
    edge: Edge | None = None,
) -> Match | None:
    """Whether the edge between the faces *pair* (*edge* itself, when given) is the
    one *target* names."""
    names = reference_pair(target)
    if names is None or pair is None:
        return None
    held = {h.face: h for h in target.holders or ()}
    best: Match | None = None
    for first, second in (pair, pair[::-1]):
        found = [
            identities.match(
                index, names[at], held.get(at), in_place=in_place, edge=edge
            )
            for at, index in enumerate((first, second))
        ]
        if found == ["same", "same"]:
            return "same"
        if None not in found:
            best = "drift"
    if best is None and in_place and (was := identities.carried) is not None:
        called = match_edge(was, pair, target, in_place=True, edge=edge)
        return None if called is None else "drift"
    return best


# --- names ----------------------------------------------------------------------------


def _with_points(name: str, points: Sequence[str]) -> str:
    """*name* with the numbers of its holes replaced, in order, by *points*."""
    ids = iter(points)
    return _HOLE.sub(lambda m: f"{m.group(1)}:hole:={next(ids, '?')}", name)


def _spellings(name: str) -> tuple[str, ...]:
    """A face's name and every name a merge folded into it."""
    return (str(name), *sorted(getattr(name, "aliases", ())))


def _split_scope(name: str) -> tuple[str, str]:
    found = _SCOPE.match(name)
    return ("", name) if found is None else (found.group(1), name[found.end() :])


def _digest(parts: Iterable[str]) -> str:
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:16]
