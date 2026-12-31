"""A web's end grown on to what closes it off, one cut at a time.

Used by the web builder of :mod:`geometry.kernel.rib`.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import math
from collections.abc import Mapping, Sequence

from build123d import Face, Solid, Vector, Vertex
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Builder
from OCP.BRepBndLib import BRepBndLib
from OCP.gp import gp_Pnt
from OCP.TopoDS import TopoDS_Compound, TopoDS_Shape

from geometry.kernel import rib_errors as say
from geometry.kernel.face_overlap import interior_points
from geometry.kernel.healing import shape_volume
from geometry.kernel.rib_errors import RibError
from geometry.kernel.rib_slabs import (
    Slab,
    SlabCut,
    cut_slab,
)
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.web_joints import Landing
from geometry.kernel.web_walls import (
    PROBE_IN,
)


class Growth:
    """A slab being trimmed one tool at a time, keeping at each step only what
    still carries on the *web* it grows from. Each cut then works on the short
    piece that is left, so a lattice costs one or two cuts an end rather than
    one cut against every web in it."""

    def __init__(self, slab: Slab, web: Sequence[Solid]) -> None:
        self._slab = slab
        self._web = web
        self._whole = shape_volume(Solid(slab.solid))
        self._shape = slab.solid
        self._roles = {
            name: list(getattr(slab, name)) for name in ("far_ends", "far_floor")
        }
        self._roles["seam"] = list(slab.seam)
        self._roles["top"] = [face for face, _ in slab.extended]
        self.solids: list[Solid] = [Solid(slab.solid)]

    def cut(self, tool: TopoDS_Shape) -> None:
        cut = cut_slab(self._shape, [tool])
        keep = carried_on(cut, self._roles["seam"], self._web)
        self.solids = [cut.solids[i] for i in sorted(keep)]
        self._roles = {
            name: [part for face in faces for i, part in cut.owners(face) if i in keep]
            for name, faces in self._roles.items()
        }
        self._hold()

    def _hold(self) -> None:
        held = TopoDS_Compound()
        builder = BRep_Builder()
        builder.MakeCompound(held)
        for solid in self.solids:
            builder.Add(held, solid.wrapped)
        self._shape = held

    def holding(self, point: Vector) -> int | None:
        """The piece that holds *point*, if any."""
        for index, solid in enumerate(self.solids):
            if solid.is_inside(point, KERNEL_LINEAR_TOL_MM):
                return index
        return None

    def carried_by(self, index: int, web: Mapping[int, Solid]) -> set[int]:
        """The pieces of *web* that the piece *index* carries on."""
        seams = [f for f in self._roles["seam"] if _owns(self.solids[index], f)]
        return {i for i, piece in web.items() if _on_any(seams, [piece])}

    def carry_on(self, web: Mapping[int, Solid]) -> None:
        """Keep only what carries on *web*: the pieces left of the first one."""
        self._web = list(web.values())
        for index in reversed(range(len(self.solids))):
            if not self.carried_by(index, web):
                self.drop(index)

    def drop(self, index: int) -> None:
        gone = self.solids.pop(index)
        self._roles = {
            name: [face for face in faces if not _owns(gone, face)]
            for name, faces in self._roles.items()
        }
        self._hold()

    def leaks(self) -> bool:
        far = self._roles["far_ends"] or self._roles["far_floor"]
        return bool(far) or self.emerged()

    def emerged(self) -> bool:
        """Whether the top comes back beyond what closed it off at the web."""
        return any(
            part.distance_to(seam) > KERNEL_LINEAR_TOL_MM
            for _, seam in self._slab.extended
            for part in self._roles["top"]
        )

    def cut_near(self, tools: Sequence[tuple[TopoDS_Shape, Bnd_Box]]) -> None:
        """Cut by the *tools* that still reach what is left, in order."""
        for tool, box in tools:
            if self.solids and not box.IsOut(self.box()):
                self.cut(tool)

    def box(self) -> Bnd_Box:
        box = Bnd_Box()
        for solid in self.solids:
            BRepBndLib.Add_s(solid.wrapped, box, False)
        return box

    @property
    def untouched(self) -> bool:
        left = sum(shape_volume(s) for s in self.solids)
        return math.isclose(left, self._whole, rel_tol=1e-9)

    def runs_past(self) -> bool:
        """Whether the TOP runs from the web all the way out: nothing stands in
        the line's way. (A piece that only leaks lower down, by a hole, has its
        top closed off by a wall.)"""
        tops = [
            part
            for _, seam in self._slab.extended
            for part in self._roles["top"]
            if part.distance_to(seam) <= KERNEL_LINEAR_TOL_MM
        ]
        return any(
            top.distance_to(far) <= KERNEL_LINEAR_TOL_MM
            for top in tops
            for far in self._roles["far_ends"]
        )

    def passes_at_top(self, point: Vector) -> bool:
        """Whether the top itself runs from the web to *point* (just under it)."""
        here = Vertex(*point)
        return any(
            part.distance_to(seam) <= KERNEL_LINEAR_TOL_MM
            and part.distance_to(here) <= 2 * PROBE_IN
            for _, seam in self._slab.extended
            for part in self._roles["top"]
        )

    def closed(self, open_end: str | None = None) -> list[Solid]:
        """What is left, once none of it leaks. *open_end*: what it means here
        when the far end is reached, if not an opening in the body."""
        if open_end is not None and (self._roles["far_ends"] or self.emerged()):
            raise RibError("rib_ends_open", open_end)
        if self.leaks():
            raise RibError("rib_opening", say.OPENING)
        return self.solids


def bounds_of(shape: TopoDS_Shape) -> Bnd_Box:
    box = Bnd_Box()
    BRepBndLib.Add_s(shape, box, False)
    return box


def tools_from(
    at: Vector, slabs: Sequence[Slab], bounds: Sequence[Bnd_Box], skip: set[int]
) -> list[tuple[TopoDS_Shape, Bnd_Box]]:
    """Every web but those in *skip*, nearest to *at* first."""
    here = Bnd_Box(gp_Pnt(at.X, at.Y, at.Z), gp_Pnt(at.X, at.Y, at.Z))
    away: list[tuple[float, int]] = [
        (float(bounds[i].Distance(here)), i) for i in range(len(slabs)) if i not in skip
    ]
    return [(slabs[i].solid, bounds[i]) for _, i in sorted(away)]


def past_landing(
    landing: Landing, whole: Sequence[Slab], drawn: Slab, built: Slab
) -> list[Solid]:
    """What of a web as *drawn* is on the far side of those it lands on: the
    pieces that touch nothing of it as *built*, pulled back from them."""
    cut = cut_slab(drawn.solid, [whole[n].solid for n in landing.webs])
    kept = Solid(built.solid)
    return [s for s in cut.solids if s.distance_to(kept) > KERNEL_LINEAR_TOL_MM]


def close_corner(
    holding: Growth, onto: Slab, stem: Slab, stopped: Growth, along: Slab, arm: Slab
) -> None:
    """Two webs that end on each other (*stem* carried on by *onto*, *arm* by
    *along*, both pulled back clear of the other): the *holding* one is cut off
    at the other's far side, and the *stopped* one at its near side."""
    past = cut_slab(onto.solid, [arm.solid, along.solid])
    near = carried_on(past, onto.seam, [Solid(stem.solid)])
    for index, solid in enumerate(past.solids):
        if index not in near:
            holding.cut(solid.wrapped)
    stopped.cut(stem.solid)
    stopped.cut(onto.solid)


def _owns(solid: Solid, face: Face) -> bool:
    return any(f.wrapped.IsSame(face.wrapped) for f in solid.faces())


def _on_any(seams: Sequence[Face], web: Sequence[Solid]) -> bool:
    """Whether part of a seam lies on one of the *web*'s pieces."""
    inside = [
        Vertex(p.X(), p.Y(), p.Z())
        for part in seams
        for p in interior_points(part.wrapped)
    ]
    return any(s.distance_to(v) <= KERNEL_LINEAR_TOL_MM for s in web for v in inside)


def carried_on(cut: SlabCut, seam: Sequence[Face], web: Sequence[Solid]) -> set[int]:
    """The pieces of an extension that continue the kept *web*: their part of
    the seam lies on it. (The slab also reaches below the body, where another
    part of the seam continues nothing.)"""
    return {
        index
        for face in seam
        for index, part in cut.owners(face)
        if _on_any([part], web)
    }
