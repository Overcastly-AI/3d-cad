"""What each face of a swept solid was swept from (SWEEP-NAMES, RESEARCH §14).

OCCT's pipe shell reports, for every edge of the section and every edge of the
spine, the side faces it generated; a face is known by the two together. The
faces are the pipe's RAW ones: cutting the holes and cleaning come later, and
:func:`~geometry.kernel.name_transfer.names_onto` carries the names over.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false
# pyright: reportMissingTypeArgument=false

from collections.abc import Sequence

from build123d import Edge, Face, Solid, Transition, Wire
from build123d.topology.shape_core import Shape
from build123d.topology.three_d import Mixin3D
from OCP.BRepOffsetAPI import BRepOffsetAPI_MakePipeShell
from OCP.TopAbs import TopAbs_FACE
from OCP.TopoDS import TopoDS, TopoDS_Shape

from geometry.kernel.naming import OpHistory
from geometry.kernel.occt_lists import items_of


def note_swept(
    builder: BRepOffsetAPI_MakePipeShell,
    section: Wire,
    profile_edges: Sequence[Edge],
    path: Wire | None,
    history: OpHistory,
) -> None:
    """Record the side faces *builder* made of *section*, after ``MakeSolid``.

    *profile_edges* are the profile's own edges, in *section*'s order (a closed
    sweep moves the section before it sweeps it). *path* is ``None`` for a twist,
    whose spine is not the path's own wire.
    """
    along: dict[int, list[tuple[TopoDS_Shape, Edge]]] = {}
    for leg in [] if path is None else path.edges():
        for made in items_of(builder.Generated(leg.wrapped)):
            along.setdefault(hash(made), []).append((made, leg))
    for edge, source in zip(section.edges(), profile_edges, strict=True):
        for made in items_of(builder.Generated(edge.wrapped)):
            if made.ShapeType() != TopAbs_FACE:
                continue
            carrier = next(
                (leg for f, leg in along.get(hash(made), ()) if f.IsSame(made)), None
            )
            if path is not None and carrier is None:
                continue
            history.swept.append((source, carrier, Face(TopoDS.Face_s(made))))


def note_caps(builder: BRepOffsetAPI_MakePipeShell, history: OpHistory) -> None:
    """Record the raw caps, in the path's direction (a closed sweep has none)."""
    first, last = builder.FirstShape(), builder.LastShape()
    if first.IsNull() or last.IsNull():
        return
    if first.ShapeType() == TopAbs_FACE and last.ShapeType() == TopAbs_FACE:
        history.start = Face(TopoDS.Face_s(first))
        history.end = Face(TopoDS.Face_s(last))


def sweep_open(
    face: Face, path: Wire, transition: Transition, history: OpHistory
) -> Solid:
    """``Solid.sweep(face, path, transition=transition)``, keeping the history.

    build123d's own steps, verbatim (one pipe shell per loop of the profile,
    the holes cut from the outer pipe), so the solid is the one it returns.
    """
    outer = face.outer_wire()
    pipes: list[Mixin3D] = []
    for wire in (outer, *face.inner_wires()):
        spine = Wire(path)
        builder = BRepOffsetAPI_MakePipeShell(spine.wrapped)
        builder.SetMode(False)
        builder.SetTransitionMode(Shape._transModeDict[transition])  # pyright: ignore[reportPrivateUsage]
        builder.Add(wire.wrapped, False, False)
        builder.Build()
        builder.MakeSolid()
        pipes.append(Mixin3D.cast(builder.Shape()))
        note_swept(builder, wire, wire.edges(), spine, history)
        if len(pipes) == 1:
            note_caps(builder, history)
    solid, holes = pipes[0], pipes[1:]
    if holes:
        solid = solid.cut(*holes)
    assert isinstance(solid, Solid)
    return solid
