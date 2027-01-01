"""The two faces an edge bounds, by name (:mod:`geometry.kernel.edges`)."""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from collections.abc import Callable, Sequence

from build123d import Edge
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopLoc import TopLoc_Location
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.export import placement_trsf
from geometry.kernel.face_overlap import Region, box_of
from geometry.kernel.naming import FaceName
from geometry.kernel.occt_lists import items_of
from geometry.kernel.provenance import explore_faces
from geometry.kernel.types import BodyShape

#: Where along an edge a part of a merged face is looked for: its middle, then toward
#: both ends.
_STATIONS = (0.5, 0.25, 0.75, 0.1, 0.9)


def reaching(name: str, edge: Edge) -> str:
    """*name* without the merged names whose part of the face is elsewhere: the floor
    of a pocket 5 mm away, now flush with this face, had none of its edges."""
    if not isinstance(name, FaceName) or not name.parts:
        return name
    points = [edge.position_at(at).to_pnt() for at in _STATIONS]
    box = box_of(edge.wrapped)
    near = frozenset(
        alias
        for alias in name.aliases
        if any(
            not box.IsOut(part.box) and any(part.touches(p) for p in points)
            for part in name.parts.get(alias, ())
        )
    )
    if near == name.aliases:
        return name
    return FaceName(str(name), near, former=name.former)


def placed_name(
    name: str, call: Callable[[str], str], place: Sequence[float]
) -> FaceName:
    """*name* and what it answers to, each as *call* gives it, for a copy of the face
    at *place*: a translation, then a quaternion."""
    if not isinstance(name, FaceName):
        return FaceName(call(name), frozenset())
    x, y, z, a, b, c, d = place
    where = TopLoc_Location(placement_trsf((x, y, z), (a, b, c, d)))
    return FaceName(
        call(name),
        frozenset(call(alias) for alias in name.aliases),
        former=None if name.former is None else call(name.former),
        parts={
            call(own): tuple(Region(part.face.Moved(where)) for part in parts)
            for own, parts in name.parts.items()
        },
    )


def face_name_pairs(
    body: BodyShape, edges: Sequence[Edge], face_names: Sequence[str | None]
) -> list[tuple[str, str] | None]:
    """For each of *edges*, the names of the two distinct faces it bounds, or
    ``None`` when it does not bound exactly two or either is unnamed. A merged face
    answers here only to the names whose part of it reaches the edge."""
    faces = explore_faces(body)
    if len(faces) != len(face_names):
        return [None] * len(edges)
    face_index = TopTools_IndexedMapOfShape()
    for face in faces:
        face_index.Add(face)
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, ancestors)
    out: list[tuple[str, str] | None] = []
    for edge in edges:
        pair: tuple[str, str] | None = None
        if ancestors.Contains(edge.wrapped):
            incident = items_of(ancestors.FindFromKey(edge.wrapped))
            if len(incident) == 2 and not incident[0].IsSame(incident[1]):
                at = [face_index.FindIndex(f) for f in incident]
                a, b = (face_names[i - 1] if i > 0 else None for i in at)
                if a is not None and b is not None:
                    pair = (reaching(a, edge), reaching(b, edge))
        out.append(pair)
    return out


def edge_face_name_pairs(
    body: BodyShape, face_names: Sequence[str | None]
) -> list[tuple[str, str] | None]:
    """Every edge's two face names, aligned with ``body.edges()`` — the
    alias-preserving *held* form :func:`edge_name_agreement` prefers, for a
    caller (the drawing anchor) that guards many candidates on one body."""
    return face_name_pairs(body, list(body.edges()), face_names)
