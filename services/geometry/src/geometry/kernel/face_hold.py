"""Find the plane a component is held on again (ONE-FILE slice 3).

A hold needs the PLANE of the picked face, not the face: a face cut into pieces
still holds while the pieces lie on one plane. The name decides which face it is
(FACE-REF-JUMP); the shape alone counts only for a face without a name, and then
only when nothing about it changed.
"""

from collections.abc import Sequence
from typing import Literal

from build123d import Vector
from loft_wire.signatures import PlanarFaceSignature

from geometry.kernel.faces import PlanarCandidates, PlanarFaceRecord
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape

#: How far two unit normals may differ (rad, mm/mm) and still be one direction: at
#: 1 m from the origin this turns a held component by less than 0.001 mm.
_SAME_WAY = 1e-6

Lost = Literal["face_gone", "face_tilted", "face_split"]


class HoldPlanes:
    """The flat faces of one body, asked for one held face after another."""

    def __init__(self, body: BodyShape, names: Sequence[str | None] | None) -> None:
        self._faces = PlanarCandidates(body, names)

    def height(self, target: PlanarFaceSignature) -> float | Lost:
        """The held face's height now along its stored normal (mm from the part's
        origin), or why it does not hold."""
        found = self._pieces(target)
        if not found:
            return "face_gone"
        normal = Vector(target.normal.x, target.normal.y, target.normal.z).normalized()
        if any((r.plane.z_dir - normal).length > _SAME_WAY for r in found):
            return "face_tilted"
        heights = [r.plane.origin.dot(normal) for r in found]
        if max(heights) - min(heights) > KERNEL_LINEAR_TOL_MM:
            return "face_split"
        return heights[0]

    def _pieces(self, target: PlanarFaceSignature) -> Sequence[PlanarFaceRecord]:
        matches, tier = self._faces.match(target)
        if len(matches) == 1 and tier in ("exact", "named"):
            return matches
        name = target.topo_name
        if name is None:
            return []
        return self._faces.pieces(name)
