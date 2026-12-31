"""Names given to a construction's raw faces, moved to the solid it ended as.

A sweep, a twisted extrusion or an extrusion trimmed at a face is built in
steps: one pipe per profile loop, the holes cut from the outer pipe, a trim, a
clean. OCCT's history says where each face of the FIRST step came from; the
later steps re-bound those faces, or merge neighbors on one surface. So each
face of the finished solid answers to every raw face on its own surface that it
overlaps (:func:`names_onto`): the first in rank names it, the others are its
aliases (:class:`~geometry.kernel.naming.FaceName`), exactly as for faces a
clean merges (docs/RESEARCH.md §14).
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

from collections.abc import Sequence
from dataclasses import dataclass

from build123d import Face
from OCP.TopoDS import TopoDS

from geometry.kernel.naming import BodyNames, FaceName, faces_over
from geometry.kernel.types import BodyShape


@dataclass(frozen=True)
class RawName:
    """*name* for the raw *face*; of several names that end up on one face the
    lowest *rank* is its name. A ``None`` name claims nothing."""

    face: Face
    name: str | None
    rank: tuple[int, ...] = ()


def names_onto(
    solid: BodyShape, raw: Sequence[RawName], rest: str | None = None
) -> list[tuple[Face, str | None]]:
    """A name for every face of *solid* (explorer order), from *raw*.

    *rest* is the end a trim made: the ONE face no raw face reaches gets it (with
    two or more such faces, none does). A face reached only by nameless raw
    faces has no name.
    """
    faces = solid.faces()
    wrapped = [face.wrapped for face in faces]
    held = BodyNames.of_pairs((face, None) for face in faces)
    at = {id(entry): index for index, entry in enumerate(held.entries)}
    found: list[set[tuple[tuple[int, ...], str]]] = [set() for _ in faces]
    reached: set[int] = set()
    for claim in raw:
        same = next(
            (i for i, w in enumerate(wrapped) if w.IsSame(claim.face.wrapped)), None
        )
        if same is not None:
            hits = {same}
        else:
            on = [
                (at[id(entry)], entry.face)
                for entry in held.on_surface_of(claim.face.wrapped)
            ]
            hits = faces_over(TopoDS.Face_s(claim.face.wrapped), on)
        reached |= hits
        if claim.name is not None:
            for index in hits:
                found[index].add((claim.rank, claim.name))
    new = [index for index in range(len(faces)) if index not in reached]
    end = rest if len(new) == 1 else None
    out: list[tuple[Face, str | None]] = []
    for index, face in enumerate(faces):
        names = [name for _rank, name in sorted(found[index])]
        if not names:
            out.append((face, None if index in reached else end))
            continue
        others = frozenset(names[1:]) - {names[0]}
        out.append((face, FaceName(names[0], others) if others else names[0]))
    return out
