"""Stable references to the edges of a section view (DRAW-SECTION-DIM).

A section view draws the body with the material in front of the plane removed, so
its edges are of two kinds, and each needs its own reference:

* **a model edge seen behind the cut**, whole: it IS an edge of the part, so it
  carries the part's own signature and resolves on the part like an edge of any
  other view;
* **an edge the plane made** (the outline of the hatched faces): the part has no
  such edge, so it is named by what makes it. Every one of them is the crossing of
  the plane with ONE face of the part, so its ``topo_name`` pairs that face's
  history name with ``section:<side>:<end a>:<end b>``:

  - ``side`` tells apart the two lines the plane cuts out of a bore, boss or cone
    (which side of the axis, square to the plane's normal), ``0`` elsewhere;
  - each end is a digest of the faces the outline turns onto there, which tells
    apart the pieces a hole or a slot breaks one face's line into.

  Nothing in that name is a coordinate, so it follows the face through a model
  edit and through a moved cutting plane.

A model edge the plane shortened belongs to neither: its length is the section's,
not the part's, so it carries no reference and cannot be dimensioned.

**Resolution never guesses.** A name that no cut edge carries is unresolved, and
several that lie on different lines are ambiguous. What must match depends on what
is measured: a distance to a line needs only the line (:data:`Need` ``"line"``: any
piece of it), a length needs both of its ends, a point needs that end. So a length
whose end moved onto another face says it is lost instead of reading a number that
means something else.

A face without a history name (a pattern's copy, an import) is named by the
surface it lies on: it survives a moved cut and any edit that leaves the surface in
place, and is honestly lost when the surface moves.

The OCP wheel ships no type stubs, so the raw calls are opaque to pyright; the
directives scope that relaxation to this file.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from __future__ import annotations

import bisect
import hashlib
import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

from build123d import Edge, Face, GeomType, Vector, Vertex
from loft_wire.drawing_section import SECTION_CUT_TOKEN, section_cut_name
from loft_wire.features import EdgeSignature
from loft_wire.geometry import Vec3
from loft_wire.signatures import EdgeHolder
from OCP.TopAbs import (
    TopAbs_EDGE,
    TopAbs_FACE,
    TopAbs_ShapeEnum,
    TopAbs_VERTEX,
)
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.drawings.face_identity import (
    FaceIdentities,
    is_numbered,
    loosen,
)
from geometry.drawings.face_identity import cylinder as _cylinder
from geometry.drawings.face_identity import round_axis as _axis
from geometry.kernel.edges import edge_signature_dto, edge_signatures_match
from geometry.kernel.faces import (
    CENTROID_TOL_MM,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    base_face_name,
)
from geometry.kernel.naming import FaceName, edge_name
from geometry.kernel.provenance import SurfaceKey, surface_key
from geometry.kernel.types import BodyShape

#: What a dimension takes from an edge: the whole ``edge`` (its length), the
#: infinite ``line`` or circle it lies on, or one of its ends.
Need = Literal["edge", "line", "end_a", "end_b"]

#: Linear coincidence (mm): the kernel's subshape tolerance, not a new one.
_TOL_MM = CENTROID_TOL_MM
#: Parallel within this sine (the drawings' one direction bound).
_SIN_TOL = 1e-7
#: Where along a cut edge the part's faces are asked for: a face the plane crosses
#: contains all three; two coplanar faces the cut joined own one end each.
_SAMPLES = (0.1, 0.5, 0.9)
#: What an unnamed face's stand-in name begins with.
_SURFACE_TOKEN = "surface:"
#: Decimals (mm) an unnamed face's surface is written with.
_SURFACE_DECIMALS = 6
#: Window (mm) the part's edges are searched in, wider than any match tolerance.
_NEAR_MM = 1e-3

_V = tuple[float, float, float]
_WORLD: tuple[_V, _V, _V] = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


@dataclass(frozen=True)
class End:
    """What the outline turns onto at one end of a cut edge, as digests: the faces'
    ``names``; the same with every number blanked and the numbered faces' ``places``
    beside them; how those are ``numbered``; and the place and size of each whole
    sketch circle (:mod:`geometry.drawings.face_identity`)."""

    names: str = ""
    places: str = ""
    numbering: str = ""
    circles_at: str = ""
    circles_size: str = ""

    def __str__(self) -> str:
        return ".".join(
            (
                self.names,
                self.places,
                self.numbering,
                self.circles_at,
                self.circles_size,
            )
        )

    @classmethod
    def parse(cls, text: str) -> End:
        parts = text.split(".")
        return cls(*parts) if len(parts) == 5 else cls(names=text)

    def same(self, now: End) -> bool:
        """Whether *now* is this end: the same faces, by place or else by a numbering
        that still fits, with no circle drawn again elsewhere at another size."""
        held = self.places == now.places or (
            self.names == now.names and self.numbering == now.numbering != _UNKNOWN
        )
        return held and (
            self.circles_at == now.circles_at or self.circles_size == now.circles_size
        )


#: The numbering digest of a neighbour whose siblings cannot be read.
_UNKNOWN = "?"


@dataclass(frozen=True)
class CutEdge:
    """One edge the cutting plane made, with what identifies it (module docstring)."""

    index: int
    edge: Edge
    signature: EdgeSignature
    face: str
    side: str
    ends: tuple[End, End]
    #: The part's faces it was cut from (indexes into ``body.faces()``): one, or the
    #: coplanar ones the cut joined.
    sources: tuple[int, ...]
    #: Axis point, unit direction and radius when that face is a cylinder.
    cylinder: tuple[_V, _V, float] | None = None


@dataclass(frozen=True)
class SectionEdges:
    """The references of one section view's edges.

    ``signatures`` / ``hole_rims`` / ``round_walls`` are aligned with
    ``remaining.edges()``, as the projector indexes them."""

    axis: int
    offset: float
    identities: FaceIdentities
    signatures: list[EdgeSignature | None]
    cuts: list[CutEdge]
    hole_rims: list[bool | None] = field(default_factory=list["bool | None"])
    round_walls: list[bool] = field(default_factory=list[bool])

    def resolve(self, target: EdgeSignature, need: Need) -> CutEdge:
        """The cut edge *target* names today, for a dimension that takes *need*.

        Raises:
            SubshapeUnresolvedError: the section no longer has it.
            SubshapeAmbiguousError: it has several, and nothing says which.
        """
        parsed = _parse(target.topo_name)
        if parsed is None:
            return self._strict(target)
        face, side, ends = parsed
        found = [c for c in self._of_face(face, target) if c.side == side]
        if need in ("end_a", "end_b"):
            at = 0 if need == "end_a" else 1
            found = [c for c in found if ends[at].same(c.ends[at])]
        whole = [c for c in found if _same_ends(ends, c.ends)]
        if need == "edge" or whole:
            found = whole
        if not found:
            raise SubshapeUnresolvedError(
                "The section no longer cuts the edge this dimension was put on (the "
                "part or the cutting line changed). Re-pick the edge in the section."
            )
        first = max(found, key=_rank)
        if len(found) > 1 and (
            need != "line" or not all(_same_line(first, c) for c in found)
        ):
            raise SubshapeAmbiguousError(
                f"The section now cuts {len(found)} edges that match this dimension's "
                "reference. Refusing to guess which one it meant: re-pick the edge."
            )
        return first

    def _strict(self, target: EdgeSignature) -> CutEdge:
        """A reference without a section name matches by exact geometry only."""
        found = [c for c in self.cuts if edge_signatures_match(c.signature, target)]
        if len(found) == 1:
            return found[0]
        if found:
            raise SubshapeAmbiguousError(
                f"{len(found)} edges of the section match the stored edge. Re-pick it."
            )
        raise SubshapeUnresolvedError(
            "No edge of the section matches the stored edge. Re-pick the edge."
        )

    def _of_face(self, name: str, target: EdgeSignature) -> list[CutEdge]:
        """The cut edges of the face *target* stored as *name*: of the one standing
        where it stood, else of the one its name still proves. A split face's piece may
        have a new qualifier (it digests the neighbours); then the pieces with its
        base stand in, unless another face of the part still holds the exact name."""
        if not name:
            return []
        if name.startswith(_SURFACE_TOKEN):
            return [c for c in self.cuts if str(c.face) == name]
        holder = next(iter(target.holders or ()), None)

        def matching(level: str, only_in_place: bool) -> list[CutEdge]:
            return [
                c
                for c in self.cuts
                if self._match(c, name, holder, only_in_place) == level
            ]

        exact = matching("same", True) or matching("same", False)
        if exact or any(
            self.identities.match(i, name, holder) == "same"
            for i in range(len(self.identities.names))
        ):
            return exact
        return matching("drift", True) or matching("drift", False)

    def _match(
        self, cut: CutEdge, name: str, holder: EdgeHolder | None, only_in_place: bool
    ) -> str | None:
        """The best match among the faces a cut edge was joined from."""
        if not cut.face or cut.face.startswith(_SURFACE_TOKEN):
            return None
        levels = [
            self.identities.match(i, name, holder, only_in_place=only_in_place)
            for i in cut.sources
        ]
        return "same" if "same" in levels else "drift" if "drift" in levels else None

    def across(self, cut: CutEdge) -> CutEdge | None:
        """The opposite wall of a round section edge: the other line the plane cuts
        from the same cylinder, when the plane holds the cylinder's axis (only then
        is the distance between them the diameter). ``None`` otherwise."""
        if cut.cylinder is None or cut.signature.curve != "line":
            return None
        origin, direction, radius = cut.cylinder
        if (
            abs(direction[self.axis]) > _SIN_TOL
            or abs(origin[self.axis] - self.offset) > _TOL_MM
        ):
            return None
        best: tuple[float, tuple[float, ...], CutEdge] | None = None
        for other in self.cuts:
            if (
                other.side == cut.side
                or other.signature.curve != "line"
                or other.cylinder is None
                or abs(other.cylinder[2] - radius) > _TOL_MM
                or _off_line(other.cylinder[0], origin, direction) > _TOL_MM
                or _norm(_cross(other.cylinder[1], direction)) > _SIN_TOL
            ):
                continue
            overlap = _overlap(cut.signature, other.signature, direction)
            if overlap <= _TOL_MM:
                continue
            rank = (overlap, _rank(other), other)
            if best is None or rank[:2] > best[:2]:
                best = rank
        return best[2] if best is not None else None


def section_edges(
    body: BodyShape,
    remaining: BodyShape,
    cut_faces: Sequence[Face],
    axis: int,
    offset: float,
    identities: FaceIdentities,
    body_signatures: Sequence[EdgeSignature],
) -> SectionEdges:
    """Name every edge of *remaining*, the part *body* cut square to world *axis* at
    *offset* (see the module docstring)."""
    edges = list(remaining.edges())
    index = TopTools_IndexedMapOfShape()
    for edge in edges:
        index.Add(edge.wrapped)
    position = {index.FindIndex(e.wrapped): i for i, e in enumerate(edges)}
    on_plane = {
        position[index.FindIndex(e.wrapped)] for face in cut_faces for e in face.edges()
    }
    cuts = _cut_edges(body, remaining, edges, on_plane, cut_faces, axis)
    named = _name_cuts(cuts, remaining, position, index, identities)

    signatures: list[EdgeSignature | None] = [None] * len(edges)
    for cut in named:
        signatures[cut.index] = cut.signature
    whole = _WholeEdges(body_signatures)
    originals: dict[int, int] = {}
    for i, edge in enumerate(edges):
        if i in on_plane:
            continue
        original = whole.of(edge_signature_dto(edge))
        if original is not None:
            originals[i] = original
            signatures[i] = body_signatures[original]

    made = SectionEdges(axis, offset, identities, signatures, named)
    rims = hole_rims(body)
    walls = [False] * len(edges)
    hollow: list[bool | None] = [None] * len(edges)
    for i, original in originals.items():
        hollow[i] = rims[original]
    body_faces = body.faces()
    for cut in named:
        if cut.signature.curve == "circle":
            hollow[cut.index] = _hollow(body_faces[cut.sources[0]])
        walls[cut.index] = made.across(cut) is not None
    made.hole_rims.extend(hollow)
    made.round_walls.extend(walls)
    return made


def hole_rims(body: BodyShape) -> list[bool | None]:
    """For each edge of *body*: is it the round rim of a hole (``True``) or of a boss
    or shaft (``False``)? ``None`` for an edge with no round wall beside it."""
    faces = body.faces()
    index = TopTools_IndexedMapOfShape()
    for face in faces:
        index.Add(face.wrapped)
    at = {index.FindIndex(f.wrapped): i for i, f in enumerate(faces)}
    beside = _ancestors(body, TopAbs_EDGE, TopAbs_FACE)
    out: list[bool | None] = []
    for edge in body.edges():
        verdict: bool | None = None
        if edge.geom_type == GeomType.CIRCLE and beside.Contains(edge.wrapped):
            for shape in beside.FindFromKey(edge.wrapped):
                i = at.get(index.FindIndex(shape))
                hollow = None if i is None else _hollow(faces[i])
                if hollow is not None:
                    verdict = hollow or bool(verdict)
        out.append(verdict)
    return out


def source_rim(body: BodyShape, cut: CutEdge) -> Edge | None:
    """The part's own rim of the round face a cut circle was taken from: a hole is
    read off the whole part, never off the half the section kept."""
    if cut.edge.geom_type != GeomType.CIRCLE or cut.cylinder is None:
        return None
    origin, direction, radius = cut.cylinder
    rims = [
        edge
        for edge in body.faces()[cut.sources[0]].edges()
        if edge.geom_type == GeomType.CIRCLE
        and abs(float(edge.radius) - radius) <= _TOL_MM
        and _off_line(_v(edge.arc_center), origin, direction) <= _TOL_MM
    ]
    if not rims:
        return None
    return max(rims, key=lambda e: _dot(_v(e.arc_center), direction))


# --- naming ------------------------------------------------------------------------


@dataclass(frozen=True)
class _Raw:
    """One cut edge before it is named: the part's faces it came from, its side and
    the surface it lies on."""

    index: int
    edge: Edge
    sources: tuple[int, ...]
    side: str
    surface: str
    cylinder: tuple[_V, _V, float] | None


def _cut_edges(
    body: BodyShape,
    remaining: BodyShape,
    edges: Sequence[Edge],
    on_plane: set[int],
    cut_faces: Sequence[Face],
    axis: int,
) -> list[_Raw]:
    """The edges of the cut faces, each with the part's face it was cut from."""
    kept = TopTools_IndexedMapOfShape()
    for face in cut_faces:
        kept.Add(face.wrapped)
    beside = _ancestors(remaining, TopAbs_EDGE, TopAbs_FACE)
    faces = body.faces()
    by_surface: dict[object, list[int]] = {}
    for i, face in enumerate(faces):
        by_surface.setdefault(surface_key(face) or face.geom_type, []).append(i)
    out: list[_Raw] = []
    for i in sorted(on_plane):
        edge = edges[i]
        walls = [
            Face(TopoDS.Face_s(shape))
            for shape in beside.FindFromKey(edge.wrapped)
            if not kept.Contains(shape)
        ]
        if len(walls) != 1:
            continue  # two bodies meeting on the plane: no one face made this edge
        wall = walls[0]
        key = surface_key(wall)
        pool = by_surface.get(key or wall.geom_type)
        if pool is None:
            pool = [k for k, f in enumerate(faces) if f.geom_type == wall.geom_type]
        found: list[int] = []
        for u in _SAMPLES:
            hit = _face_at(faces, pool, wall, edge @ u)
            if hit is not None and hit not in found:
                found.append(hit)
        if found:
            out.append(
                _Raw(
                    index=i,
                    edge=edge,
                    sources=tuple(found),
                    side=_side(wall, edge, axis),
                    surface=_surface_token(key),
                    cylinder=_cylinder(wall),
                )
            )
    return out


def _face_at(
    faces: Sequence[Face], pool: Sequence[int], wall: Face, point: Vector
) -> int | None:
    """The part's face in *pool* that holds *point* and faces the way *wall* does."""
    outward = wall.normal_at(point)
    for i in pool:
        face = faces[i]
        if face.distance_to(Vertex(point.X, point.Y, point.Z)) > _TOL_MM:
            continue
        if face.normal_at(point).dot(outward) > 0.0:
            return i
    return None


def _surface_token(key: SurfaceKey | None) -> str:
    """An unnamed face's stand-in name: a digest of the surface it lies on (empty
    for a free-form one, which nothing identifies)."""
    if key is None:
        return ""
    numbers = [
        round(v, _SURFACE_DECIMALS) + 0.0
        for v in (*key.axis, *key.origin, *key.scalars)
    ]
    text = f"{key.family.name}:{numbers}"
    return _SURFACE_TOKEN + hashlib.sha256(text.encode()).hexdigest()[:32]


def _face_name(raw: _Raw, face_names: Sequence[str | None]) -> str:
    """The history name of the face *raw* was cut from, else its surface's token.
    Coplanar faces the cut joined into one edge answer to each of their names."""
    names = [face_names[s] if s < len(face_names) else None for s in raw.sources]
    known = [n for n in names if n is not None]
    if not known or len(known) != len(names):
        return raw.surface
    if len(known) == 1:
        return known[0]
    every = {a for n in known for a in (n, *getattr(n, "aliases", ()))}
    primary = str(min(known))
    return FaceName(primary, frozenset(every - {primary}))


def _name_cuts(
    raw: Sequence[_Raw],
    remaining: BodyShape,
    position: dict[int, int],
    index: TopTools_IndexedMapOfShape,
    identities: FaceIdentities,
) -> list[CutEdge]:
    """*raw* with each edge's name: its face, its side, and what it turns onto."""
    faces = {r.index: _face_name(r, identities.names) for r in raw}
    by_index = {r.index: r for r in raw}
    around = _ancestors(remaining, TopAbs_VERTEX, TopAbs_EDGE)

    def end(r: _Raw, at: Vec3) -> End:
        """What the outline turns onto at one end of *r*."""
        others: set[int] = set()
        for vertex in r.edge.vertices():
            if math.dist((vertex.X, vertex.Y, vertex.Z), _t(at)) > _TOL_MM:
                continue
            for shape in around.FindFromKey(vertex.wrapped):
                j = position.get(index.FindIndex(shape))
                if j is not None and j != r.index and j in by_index:
                    others.add(j)
        return _end([(by_index[j], faces[j]) for j in sorted(others)], identities)

    out: list[CutEdge] = []
    for r in raw:
        bare = _steady(edge_signature_dto(r.edge))
        closed = math.dist(_t(bare.end_a), _t(bare.end_b)) <= _TOL_MM
        ends = (End(), End()) if closed else (end(r, bare.end_a), end(r, bare.end_b))
        face = faces[r.index]
        token = f"{SECTION_CUT_TOKEN}{r.side}:{ends[0]}:{ends[1]}"
        name = edge_name(face, token) if face else None
        holder = (
            None
            if name is None or face.startswith(_SURFACE_TOKEN)
            else identities.holder(r.sources[0], sorted((face, token)).index(face))
        )
        out.append(
            CutEdge(
                index=r.index,
                edge=r.edge,
                signature=bare.model_copy(
                    update={
                        "topo_name": name,
                        "holders": [] if holder is None else [holder],
                    }
                ),
                face=face,
                side=r.side,
                ends=ends,
                sources=r.sources,
                cylinder=r.cylinder,
            )
        )
    return out


def _end(around: Sequence[tuple[_Raw, str]], identities: FaceIdentities) -> End:
    names: list[str] = []
    places: list[str] = []
    numbering: list[str] = []
    circles_at: list[str] = []
    circles_size: list[str] = []
    for raw, face in around:
        base = base_face_name(face)
        place = identities.place(raw.sources[0])
        names.append(f"{base}|{raw.side}")
        if is_numbered(base):
            where = "" if place is None else place.key
            places.append(f"{loosen(base)}|{raw.side}|{where}")
            numbering.append(identities.numbering(face) or _UNKNOWN)
        else:
            places.append(names[-1])
        if identities.full_circle(raw.sources[0]) and place is not None:
            circles_at.append(place.key)
            circles_size.append(f"{identities.radius(raw.sources[0]):.{4}f}")
    return End(
        names=_short(names),
        places=_short(places),
        numbering=_UNKNOWN if _UNKNOWN in numbering else _short(numbering),
        circles_at=_short(circles_at),
        circles_size=_short(circles_size),
    )


def _short(parts: Sequence[str]) -> str:
    return hashlib.sha256("\n".join(sorted(set(parts))).encode()).hexdigest()[:12]


def _same_ends(stored: tuple[End, End], now: tuple[End, End]) -> bool:
    (a, b), (c, d) = stored, now
    return (a.same(c) and b.same(d)) or (a.same(d) and b.same(c))


def _parse(name: str | None) -> tuple[str, str, tuple[End, End]] | None:
    """``(face, side, ends)`` of a cut edge's name, or ``None`` for any other."""
    pair = section_cut_name(name)
    if pair is None:
        return None
    face, token = pair
    parts = token[len(SECTION_CUT_TOKEN) :].split(":")
    if len(parts) != 3:
        return None
    return face, parts[0], (End.parse(parts[1]), End.parse(parts[2]))


def _steady(sig: EdgeSignature) -> EdgeSignature:
    """*sig* with its two ends ordered by their coordinates rounded to the kernel
    tolerance. A cut edge's ends share a coordinate up to float noise, and the noise
    must not decide which end is which."""

    def key(p: Vec3) -> _V:
        return (
            round(p.x, _SURFACE_DECIMALS),
            round(p.y, _SURFACE_DECIMALS),
            round(p.z, _SURFACE_DECIMALS),
        )

    if key(sig.end_a) <= key(sig.end_b):
        return sig
    return sig.model_copy(update={"end_a": sig.end_b, "end_b": sig.end_a})


def _side(wall: Face, edge: Edge, axis: int) -> str:
    """Which side of *wall*'s axis *edge* runs, looking square at the plane: the
    world axis of the cut and a sign, or ``0`` for a surface without an axis in the
    plane (or an edge astride it)."""
    found = _axis(wall)
    if found is None or abs(found[1][axis]) > _SIN_TOL:
        return "0"
    origin, direction = found
    square = _cross(_WORLD[axis], direction)
    first = next(c for c in square if abs(c) > _SIN_TOL)
    offset = _dot(_sub(_v(edge @ 0.5), origin), square) * math.copysign(1.0, first)
    if abs(offset) <= _TOL_MM:
        return "0"
    return "xyz"[axis] + ("+" if offset > 0.0 else "-")


# --- surfaces and geometry ------------------------------------------------------------


def _hollow(face: Face) -> bool | None:
    """Whether a cylinder or cone is a hole's wall (its outward side faces its own
    axis); ``None`` for any other surface."""
    if face.geom_type not in (GeomType.CYLINDER, GeomType.CONE):
        return None
    axis = _axis(face)
    assert axis is not None
    origin, direction = axis
    centre = face.center()
    at, normal = _v(centre), _v(face.normal_at(centre))
    along = _dot(_sub(at, origin), direction)
    foot = _add(origin, _scale(direction, along))
    return _dot(normal, _sub(foot, at)) > 0.0


class _WholeEdges:
    """The part's own edges, to find which of them the section kept whole."""

    def __init__(self, signatures: Sequence[EdgeSignature]) -> None:
        self._signatures = signatures
        self._order = sorted(
            range(len(signatures)), key=lambda i: signatures[i].midpoint.x
        )
        self._xs = [signatures[i].midpoint.x for i in self._order]

    def of(self, sig: EdgeSignature) -> int | None:
        """The one part edge equal to *sig*, or ``None``."""
        lo = bisect.bisect_left(self._xs, sig.midpoint.x - _NEAR_MM)
        hi = bisect.bisect_right(self._xs, sig.midpoint.x + _NEAR_MM)
        found = [
            i
            for i in self._order[lo:hi]
            if edge_signatures_match(self._signatures[i], sig)
        ]
        return found[0] if len(found) == 1 else None


def _ancestors(
    shape: BodyShape, of: TopAbs_ShapeEnum, within: TopAbs_ShapeEnum
) -> TopTools_IndexedDataMapOfShapeListOfShape:
    out = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape.wrapped, of, within, out)
    return out


def _rank(cut: CutEdge) -> tuple[float, ...]:
    """Longest first, then by place: which piece of one line a dimension is drawn
    on does not depend on the kernel's order."""
    mid = cut.signature.midpoint
    return (round(cut.signature.length_mm, 6), -mid.x, -mid.y, -mid.z)


def _same_line(a: CutEdge, b: CutEdge) -> bool:
    """Whether two cut edges lie on one straight line, or on one circle."""
    if a.signature.curve != b.signature.curve:
        return False
    if a.signature.curve == "line":
        p, q = _t(a.signature.end_a), _t(a.signature.end_b)
        along = _unit(_sub(q, p))
        return along is not None and all(
            _off_line(_t(e), p, along) <= _TOL_MM
            for e in (b.signature.end_a, b.signature.end_b)
        )
    if a.signature.curve == "circle":
        return (
            math.dist(_v(a.edge.arc_center), _v(b.edge.arc_center)) <= _TOL_MM
            and abs(float(a.edge.radius) - float(b.edge.radius)) <= _TOL_MM
        )
    return False


def _overlap(a: EdgeSignature, b: EdgeSignature, along: _V) -> float:
    """The length over which two parallel edges run beside each other."""
    a0, a1 = sorted((_dot(_t(a.end_a), along), _dot(_t(a.end_b), along)))
    b0, b1 = sorted((_dot(_t(b.end_a), along), _dot(_t(b.end_b), along)))
    return min(a1, b1) - max(a0, b0)


def _v(p: Vector) -> _V:
    return (float(p.X), float(p.Y), float(p.Z))


def _t(p: Vec3) -> _V:
    return (p.x, p.y, p.z)


def _add(a: _V, b: _V) -> _V:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a: _V, b: _V) -> _V:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a: _V, s: float) -> _V:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: _V, b: _V) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: _V, b: _V) -> _V:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _norm(a: _V) -> float:
    return math.sqrt(_dot(a, a))


def _unit(a: _V) -> _V | None:
    length = _norm(a)
    return _scale(a, 1.0 / length) if length > _TOL_MM else None


def _off_line(p: _V, origin: _V, direction: _V) -> float:
    """Distance from *p* to the line through *origin* along unit *direction*."""
    return _norm(_cross(_sub(p, origin), direction))
