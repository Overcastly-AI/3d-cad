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
# pyright: reportAttributeAccessIssue=false

from collections.abc import Sequence
from dataclasses import dataclass

from build123d import Face

from geometry.kernel.face_overlap import box_of, kept_copy, samples_inside
from geometry.kernel.naming import FaceName
from geometry.kernel.types import BodyShape


@dataclass(frozen=True)
class RawName:
    """*name* for the raw *face*; of several names that end up on one face the
    lowest *rank* is its name. A ``None`` name claims nothing."""

    face: Face
    name: str | None
    rank: tuple[int, ...] = ()


def _shares_region(raw: Face, made: Face) -> bool:
    """Whether the two faces lie on one surface and overlap: a point strictly
    inside one is on the other. Measured, not read from the surfaces' numbers: the
    legs of a path give one plane that differs in the last digits."""
    if raw.geom_type != made.geom_type:
        return False
    a, b = raw.wrapped, made.wrapped
    return samples_inside(a, b, all_on=True) or samples_inside(b, a, all_on=True)


def names_onto(
    solid: BodyShape, raw: Sequence[RawName], rest: str | None = None
) -> list[tuple[Face, str | None]]:
    """A name for every face of *solid* (explorer order), from *raw*.

    *rest* is the end a trim made: the ONE face no raw face reaches gets it (with
    two or more such faces, none does). A face reached only by nameless raw
    faces has no name.
    """
    faces = solid.faces()
    found: list[set[tuple[tuple[int, ...], str]]] = [set() for _ in faces]
    regions: list[dict[str, list[Face]]] = [{} for _ in faces]
    reached: set[int] = set()
    known: dict[int, list[int]] = {}
    for index, face in enumerate(faces):
        known.setdefault(hash(face.wrapped), []).append(index)
    boxes = [box_of(face.wrapped) for face in faces]
    for claim in raw:
        shape = claim.face.wrapped
        hits = {i for i in known.get(hash(shape), ()) if faces[i].is_same(claim.face)}
        if not hits:
            box = box_of(shape)
            hits = {
                i
                for i, face in enumerate(faces)
                if not box.IsOut(boxes[i]) and _shares_region(claim.face, face)
            }
        reached |= hits
        if claim.name is not None:
            for index in hits:
                found[index].add((claim.rank, claim.name))
                regions[index].setdefault(claim.name, []).append(claim.face)
    new = [index for index in range(len(faces)) if index not in reached]
    end = rest if len(new) == 1 else None
    out: list[tuple[Face, str | None]] = []
    for index, face in enumerate(faces):
        names = [name for _rank, name in sorted(found[index])]
        if not names:
            out.append((face, None if index in reached else end))
            continue
        others = frozenset(names[1:]) - {names[0]}
        if not others:
            out.append((face, names[0]))
            continue
        stood = {
            name: tuple(kept_copy(part.wrapped) for part in parts)
            for name, parts in regions[index].items()
        }
        out.append((face, FaceName(names[0], others, stood)))
    return out
