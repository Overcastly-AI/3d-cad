"""Which faces a part's stored colours are on now (APPEARANCE-PER-FACE).

The one place that turns stored appearances into colours on a body: the web's
face map, the part exports and the assembly export all read it, so they cannot
disagree. It reads an evaluation that already exists and changes nothing in it.

A face entry colours a face only when it certainly is the stored one:

1. the face that holds the stored name, given on the stored body (a cut through
   two bodies names a face of each alike; bodies joined later keep telling whose
   face each was);
2. else the faces that held it before (:mod:`geometry.kernel.face_lineage`): the
   pieces an edit has cut that face into, all of them.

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
    ResolvedBody,
    ResolvedFaceAppearance,
)
from loft_wire.appearances import BodyAppearance
from loft_wire.face_appearances import AppearanceFace, FaceAppearance

from geometry.faults import unexpected_query_failure
from geometry.features import TreeEvaluation, evaluate_tree, tree_no_body_error
from geometry.kernel.colours import BodyColours
from geometry.kernel.face_lineage import spelled_out
from geometry.kernel.naming import HeldName
from geometry.kernel.provenance import explore_faces

#: What tells one of several alike faces apart, at the end of its name: a digest
#: of what bounds it (``geometry.kernel.naming``), or of its place among them.
_PIECE = re.compile(r"[/~][0-9a-f]{32}$")


@dataclass(frozen=True)
class _Face:
    body: uuid.UUID | None
    name: str | None
    past: frozenset[HeldName]
    #: The face by the names of before sweeps had any
    #: (:attr:`~geometry.kernel.naming.BodyNames.earlier`), where they differ.
    earlier: "_Face | None" = None

    @property
    def held(self) -> HeldName | None:
        """Its name now with the body that name was given on, when certain."""
        found = [held for held in self.past if held[1] == self.name]
        return found[0] if len(found) == 1 else None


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
        if names is None:
            out.append(_Face(body_id, None, frozenset()))
            continue
        then = names.earlier
        out.append(
            _Face(
                body_id,
                *names.lineage_of(face),
                None if then is None else _Face(body_id, *then.lineage_of(face)),
            )
        )
    return out


class _Index:
    """The faces by each name they have or had."""

    def __init__(self, faces: Sequence[_Face]) -> None:
        self.names: dict[HeldName, list[int]] = defaultdict(list)
        self.past: dict[HeldName, list[int]] = defaultdict(list)
        self.joined: set[str] = set()
        for index, face in enumerate(faces):
            if (held := face.held) is not None:
                self.names[held].append(index)
            self.joined.update(getattr(face.name, "aliases", ()))
            for held in face.past:
                self.past[held].append(index)
        self.earlier = (
            _Index([face.earlier or face for face in faces])
            if any(face.earlier for face in faces)
            else None
        )

    def find(self, entry: AppearanceFace) -> ResolvedFaceAppearance:
        """The faces *entry* colors. One stored before sweeps had names is looked up
        by the names of then, where those of now do not show it."""
        found = self._find(entry)
        if found.state != "shown" and self.earlier is not None:
            then = self.earlier.find(entry)
            return then if then.state == "shown" else found
        return found

    def _find(self, entry: AppearanceFace) -> ResolvedFaceAppearance:
        body, name = str(entry.base_feature_id), entry.topo_name
        found = self.names.get((body, name)) or self.past.get((body, name))
        if found:
            return ResolvedFaceAppearance(state="shown", faces=list(found))
        if name in self.joined:
            return ResolvedFaceAppearance(state="merged")
        if self.past.get((body, f"{name}+")):
            # The body has been joined to another since, and the face with it.
            return ResolvedFaceAppearance(state="ambiguous")
        while (piece := _PIECE.search(name)) is not None:
            # The face it was a piece of is here, but not certainly the piece.
            name = name[: piece.start()]
            if self.past.get((body, name)):
                return ResolvedFaceAppearance(state="ambiguous")
        return ResolvedFaceAppearance(state="gone")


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
    of_body = {
        entry.base_feature_id: entry.color
        for entry in appearances
        if not entry.material_look
    }
    entries: list[ResolvedFaceAppearance] = []
    own: list[str | None] = [None] * len(faces)
    if face_appearances:
        index = _Index(faces)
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


def _references(evaluation: TreeEvaluation) -> list[AppearanceFace | None]:
    """What to store for each face: its name, else a name from its past that is
    now its alone, with the body the name was given on. ``None`` for a face
    nothing tells apart from another."""
    faces = _faces(evaluation)
    index = _Index(faces)
    out: list[AppearanceFace | None] = []
    for at, face in enumerate(faces):
        held = face.held
        if held is None or index.names[held] != [at]:
            alone = [past for past in face.past if index.past[past] == [at]]
            # The longest is the most particular; the text settles a tie.
            held = max(alone, key=lambda past: (len(past[1]), past), default=None)
        out.append(
            None
            if held is None
            else AppearanceFace(
                base_feature_id=uuid.UUID(held[0]),
                topo_name=held[1],
                digests=spelled_out(held[1]),
            )
        )
    return out


def _bodies(
    evaluation: TreeEvaluation,
) -> tuple[list[ResolvedBody], list[int | None]]:
    """The part's bodies with their materials, and per face the one it is on."""
    bodies = [
        ResolvedBody(base_feature_id=body.base_feature_id, material=body.material)
        for body in evaluation.result.bodies
    ]
    at = {body.base_feature_id: index for index, body in enumerate(bodies)}
    return bodies, [
        None if face.body is None else at.get(face.body) for face in _faces(evaluation)
    ]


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
        bodies, face_bodies = _bodies(evaluation) if request.with_bodies else ([], [])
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
            bodies=bodies,
            face_bodies=face_bodies,
        )
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="appearance_failed", action="appearance"
        ) from exc
