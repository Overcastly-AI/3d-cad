"""Which faces a part's stored colours are on now (APPEARANCE-PER-FACE).

The one place that turns stored appearances into colours on a body: the web's
face map, the part exports and the assembly export all read it, so they cannot
disagree. It reads an evaluation that already exists and changes nothing in it.

A face entry colours a face only when it certainly is the stored one:

1. the face that holds the stored name;
2. else the faces that held it before (:mod:`geometry.kernel.face_lineage`): the
   pieces an edit has cut that face into, all of them;
3. for a piece whose neighbours changed, and its name with them, the piece of
   the same face that has not moved;
4. an entry without a name (a copy of the part, whose names were dropped), the
   one face with the stored spot.

Anything else colours nothing and says why: the face is gone, it was joined to
a larger face, or it is one of several pieces that cannot be told apart.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false

import re
import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

from loft_wire.appearance_resolve import (
    ResolveAppearancesRequest,
    ResolvedAppearances,
    ResolvedFaceAppearance,
)
from loft_wire.appearances import BodyAppearance
from loft_wire.face_appearances import AppearanceFace, FaceAppearance

from geometry.faults import unexpected_query_failure
from geometry.features import TreeEvaluation, evaluate_tree, tree_no_body_error
from geometry.kernel.colours import BodyColours
from geometry.kernel.face_lineage import face_spot
from geometry.kernel.provenance import explore_faces

#: A split piece's name: the face it was cut from, then a digest of what bounds
#: it (``geometry.kernel.naming``).
_PIECE = re.compile(r"/[0-9a-f]{32}$")


@dataclass(frozen=True)
class _Face:
    body: uuid.UUID | None
    name: str | None
    past: frozenset[str]


@dataclass(frozen=True)
class Placed:
    """Stored appearances placed on one body."""

    #: Per face in ``faces()`` order, its own colour (``None``: its body's).
    faces: list[str | None]
    #: Per face, the colour of the body it is on.
    bodies: list[str | None]
    #: Per solid, the colour of its body.
    solids: list[str | None]
    #: One per face appearance, in order.
    entries: list[ResolvedFaceAppearance]

    @property
    def shown(self) -> list[str | None]:
        """Per face, the colour it is drawn in."""
        return [f or b for f, b in zip(self.faces, self.bodies, strict=True)]

    def colours(self) -> BodyColours | None:
        """What an exporter writes, or ``None`` when nothing is coloured."""
        if not any(self.faces) and not any(self.solids):
            return None
        return BodyColours(solids=tuple(self.solids), faces=tuple(self.faces))


def _faces(evaluation: TreeEvaluation) -> list[_Face]:
    """Every face of the evaluated part: its body, its name and its past."""
    assert evaluation.body is not None
    held: dict[int, list[tuple[object, uuid.UUID]]] = defaultdict(list)
    for body_id, body in evaluation.bodies.items():
        for face in explore_faces(body):
            held[hash(face)].append((face, body_id))
    out: list[_Face] = []
    for face in explore_faces(evaluation.body):
        body_id = next(
            (b for f, b in held[hash(face)] if face.IsSame(f)),  # pyright: ignore[reportArgumentType]
            None,
        )
        names = None if body_id is None else evaluation.topo_names.get(body_id)
        name, past = (
            (None, frozenset[str]()) if names is None else names.lineage_of(face)
        )
        out.append(_Face(body_id, name, past))
    return out


class _Index:
    """The faces by each name they have or had."""

    def __init__(self, evaluation: TreeEvaluation, faces: Sequence[_Face]) -> None:
        self._evaluation = evaluation
        self._spots: dict[str, list[int]] | None = None
        self.names: dict[str, list[int]] = defaultdict(list)
        self.past: dict[str, list[int]] = defaultdict(list)
        self.joined: set[str] = set()
        for index, face in enumerate(faces):
            if face.name is not None:
                self.names[face.name].append(index)
                self.joined.update(getattr(face.name, "aliases", ()))
            for name in face.past:
                self.past[name].append(index)

    def spots(self) -> dict[str, list[int]]:
        """The faces by spot, read once and only for an entry that needs it."""
        if self._spots is None:
            self._spots = defaultdict(list)
            for index, spot in enumerate(_spots(self._evaluation)):
                self._spots[spot].append(index)
        return self._spots

    def find(self, entry: AppearanceFace) -> ResolvedFaceAppearance:
        name = entry.topo_name
        if name is None:
            found = self.spots().get(entry.spot, [])
            if len(found) > 1:
                return ResolvedFaceAppearance(state="ambiguous")
        else:
            found = self.names.get(name) or self.past.get(name) or []
        if found:
            return ResolvedFaceAppearance(state="shown", faces=list(found))
        if name is not None and name in self.joined:
            return ResolvedFaceAppearance(state="merged")
        if name is not None and _PIECE.search(name) is not None:
            pieces = self.past.get(_PIECE.sub("", name), [])
            # Its neighbours changed, and with them its name. The piece of the
            # same face that has not moved is still the one.
            same = [i for i in self.spots().get(entry.spot, []) if i in pieces]
            if len(same) == 1:
                return ResolvedFaceAppearance(state="shown", faces=same)
            if pieces:
                return ResolvedFaceAppearance(state="ambiguous")
        return ResolvedFaceAppearance(state="gone")


def _spots(evaluation: TreeEvaluation) -> list[str]:
    assert evaluation.body is not None
    return [face_spot(face) for face in explore_faces(evaluation.body)]


def place(
    evaluation: TreeEvaluation,
    appearances: Sequence[BodyAppearance],
    face_appearances: Sequence[FaceAppearance],
) -> Placed:
    """*appearances* and *face_appearances* on the body *evaluation* holds.

    Two entries can cover one face: a face coloured before it was split, and one
    of its pieces coloured since. The entry that covers fewer faces wins, then
    the later one.
    """
    faces = _faces(evaluation)
    of_body = {entry.base_feature_id: entry.color for entry in appearances}
    entries: list[ResolvedFaceAppearance] = []
    own: list[str | None] = [None] * len(faces)
    if face_appearances:
        index = _Index(evaluation, faces)
        entries = [index.find(entry) for entry in face_appearances]
        order = sorted(range(len(entries)), key=lambda i: -len(entries[i].faces))
        for i in order:
            for face in entries[i].faces:
                own[face] = face_appearances[i].color
    solids: list[str | None] = []
    for body in evaluation.result.bodies:
        solids.extend([of_body.get(body.base_feature_id)] * body.lumps)
    return Placed(
        faces=own,
        bodies=[None if f.body is None else of_body.get(f.body) for f in faces],
        solids=solids,
        entries=entries,
    )


def _references(evaluation: TreeEvaluation) -> list[AppearanceFace]:
    """What to store for each face: its name, else a name from its past that is
    now its alone."""
    faces = _faces(evaluation)
    index = _Index(evaluation, faces)
    out: list[AppearanceFace] = []
    for face, spot in zip(faces, _spots(evaluation), strict=True):
        name = None if face.name is None else str(face.name)
        if name is None:
            alone = [past for past in face.past if len(index.past[past]) == 1]
            # The longest is the most particular; the text settles a tie.
            name = max(alone, key=lambda past: (len(past), past), default=None)
        out.append(AppearanceFace(topo_name=name, spot=spot))
    return out


def resolve_appearances(request: ResolveAppearancesRequest) -> ResolvedAppearances:
    """The colour of every face of ``request.tree``'s mesh.

    Raises a clean 422 when the tree makes no body, as the overlay does.
    """
    evaluation = evaluate_tree(request.tree)
    if evaluation.body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_appearance_failed", action="colour"
        )
    try:
        placed = place(evaluation, request.appearances, request.face_appearances)
        palette = sorted({color for color in placed.shown if color is not None})
        slot = {color: index for index, color in enumerate(palette)}
        return ResolvedAppearances(
            mesh_glb_id=evaluation.result.mesh_glb_id,
            palette=palette,
            face_colors=[None if c is None else slot[c] for c in placed.shown]
            if palette
            else [],
            entries=placed.entries,
            faces=_references(evaluation) if request.with_faces else [],
        )
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="appearance_failed", action="appearance"
        ) from exc
