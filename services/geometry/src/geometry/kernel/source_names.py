"""The names of what an operation was given, and of the faces it made from them
(:mod:`geometry.kernel.naming`)."""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

import uuid
from collections.abc import Sequence

from build123d import Edge, Face
from OCP.TopoDS import TopoDS_Shape

from geometry.kernel.naming import OpHistory, named_after


class ShapeNames:
    """Subshapes of an op's INPUT (edges or faces) by identity, with their
    names, so the history's sources can be named (``IsSame`` decides). Taken
    BEFORE the op runs: an OCCT op may rewrite a shared input subshape in place.
    """

    __slots__ = ("_by_hash",)

    def __init__(
        self, shapes: Sequence[Edge] | Sequence[Face], names: Sequence[str | None]
    ) -> None:
        self._by_hash: dict[int, list[tuple[TopoDS_Shape, str | None]]] = {}
        for shape, name in zip(shapes, names, strict=True):
            raw = shape.wrapped
            self._by_hash.setdefault(hash(raw), []).append((raw, name))

    def name_of(self, shape: Edge | Face) -> str | None:
        """The name of input subshape *shape*, or ``None``."""
        raw = shape.wrapped
        for candidate, name in self._by_hash.get(hash(raw), ()):
            if raw.IsSame(candidate):
                return name
        return None


def generated_names(
    feature_id: uuid.UUID, kind: str, history: OpHistory, sources: ShapeNames
) -> list[tuple[Face, str | None]]:
    """Hook names for faces an op GENERATED from named sources (fillet, chamfer).

    Each produced face is named ``"<feature id>:<kind>:<source name>"``; a face
    generated from an unnamed source is ``None``.
    """
    out: list[tuple[Face, str | None]] = []
    for source, produced in history.generated:
        out.append((produced, named_after(feature_id, kind, sources.name_of(source))))
    return out


def modified_names(
    history: OpHistory, sources: ShapeNames
) -> list[tuple[Face, str | None]]:
    """Hook names for faces an op MODIFIED (draft): the source's own name."""
    return [
        (produced, sources.name_of(source)) for source, produced in history.generated
    ]
