"""The axis of a picked cylindrical face: a circular pattern's (PATTERN-GRID) and
an assembly joint's or Concentric mate's (ASM-CYL-FACE-ORIGIN).

The overlay reports each cylindrical face's :class:`CylindricalFaceSignature`;
a circular pattern stores it as its axis and resolves it here on every rebuild,
by the axis LINE alone (docs/RESEARCH.md §30). An assembly reference needs the
FACE, because a joint origin sits at one of its ends and a stepped shaft has
several faces on one axis, so :func:`resolve_cylinder_faces` matches it in tiers
(docs/RESEARCH.md §34).

OCP's surface adaptor is untyped to pyright; the directives scope that
relaxation to this file only, as ``geometry.sheet_metal.resolve`` does.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from functools import partial

from build123d import CenterOf, Edge, Face, GeomType, Vector
from loft_wire.geometry import Vec3
from loft_wire.signatures import CylindricalFaceSignature
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Cylinder
from OCP.TopAbs import TopAbs_REVERSED

from geometry.kernel.faces import (
    CENTROID_TOL_MM,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    answers_to,
    base_face_name,
    may_be,
    same_face_base,
)
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape

#: 1 - |cos| below which two picked axes are parallel: the documented sheet-metal
#: cylinder tier (``geometry.sheet_metal.resolve``), reused rather than re-tuned.
_AXIS_PARALLEL_TOL = 1e-9


def cylinder_face_axis(face: Face) -> tuple[Vector, Vector, float] | None:
    """A cylindrical *face*'s axis (a point, its unit direction) and radius, read
    from the B-rep surface; ``None`` for any other surface."""
    if face.geom_type != GeomType.CYLINDER:
        return None
    surface = BRepAdaptor_Surface(face.wrapped)
    if surface.GetType() != GeomAbs_Cylinder:
        return None
    cylinder = surface.Cylinder()
    axis = cylinder.Axis()
    loc, direction = axis.Location(), axis.Direction()
    return (
        Vector(loc.X(), loc.Y(), loc.Z()),
        Vector(direction.X(), direction.Y(), direction.Z()).normalized(),
        float(cylinder.Radius()),
    )


#: Samples per boundary curve when looking for its extreme along the axis. The
#: best is refined between its neighbours, where 24 golden-section steps leave
#: the parameter within 2e-6 of a turn, so the height (flat at its extreme)
#: within 1e-10 of the radius.
_EXTENT_SAMPLES = 24
_GOLDEN = 0.6180339887498949
_REFINE_STEPS = 24


def _raised(height: Callable[[float], float], values: list[float], top: float) -> float:
    """*top*, or the largest value of *height* over ``[0, 1]`` when that is
    higher: the evenly spaced *values*' best, refined by golden section between
    its neighbours. Fixed work, so deterministic; a curve that clearly stays
    below *top* is not refined."""
    last = len(values) - 1
    best = max(range(len(values)), key=values.__getitem__)
    around = (values[max(best - 1, 0)], values[min(best + 1, last)])
    if values[best] + (values[best] - min(around)) < top:
        return top
    lo, hi = max(best - 1, 0) / last, min(best + 1, last) / last
    a, b = hi - _GOLDEN * (hi - lo), lo + _GOLDEN * (hi - lo)
    at_a, at_b = height(a), height(b)
    top = max(top, values[best], at_a, at_b)
    for _ in range(_REFINE_STEPS):
        if at_a >= at_b:
            hi, b, at_b = b, a, at_a
            a = hi - _GOLDEN * (hi - lo)
            at_a = height(a)
        else:
            lo, a, at_a = a, b, at_b
            b = lo + _GOLDEN * (hi - lo)
            at_b = height(b)
        top = max(top, at_a, at_b)
    return top


def _axial_range(face: Face, origin: Vector, direction: Vector) -> tuple[float, float]:
    """How far a cylindrical *face* reaches along its axis, from *origin* (mm).

    The extremes are on the face's boundary. They are read from the boundary's
    3D curves, not the surface's UV box, which is several microns loose where
    the face meets another curved one (a cross hole through a shaft), and a
    joint sits on what this returns."""
    heights: list[Callable[[float], float]] = []
    low, high = float("inf"), float("-inf")
    for edge in face.edges():
        curve = BRepAdaptor_Curve(edge.wrapped)
        first, last = curve.FirstParameter(), curve.LastParameter()

        def height(
            t: float,
            curve: BRepAdaptor_Curve = curve,
            first: float = first,
            last: float = last,
        ) -> float:
            p = curve.Value(first + (last - first) * t)
            return (
                (p.X() - origin.X) * direction.X
                + (p.Y() - origin.Y) * direction.Y
                + (p.Z() - origin.Z) * direction.Z
            )

        ends = (height(0.0), height(1.0))
        low, high = min(low, *ends), max(high, *ends)
        if edge.geom_type != GeomType.LINE and not _is_level_circle(edge, direction):
            heights.append(height)
    for curved in heights:
        values = [curved(i / _EXTENT_SAMPLES) for i in range(_EXTENT_SAMPLES + 1)]
        high = _raised(curved, values, high)
        low = -_raised(partial(_negated, curved), [-v for v in values], -low)
    return low, high


def _negated(height: Callable[[float], float], t: float) -> float:
    return -height(t)


def _is_level_circle(edge: Edge, direction: Vector) -> bool:
    """Whether *edge* is a circle square to *direction* (all at one height)."""
    if edge.geom_type != GeomType.CIRCLE:
        return False
    d = BRepAdaptor_Curve(edge.wrapped).Circle().Axis().Direction()
    cosine = d.X() * direction.X + d.Y() * direction.Y + d.Z() * direction.Z
    return 1.0 - abs(cosine) <= _AXIS_PARALLEL_TOL


def starts_first(a: Sequence[float], b: Sequence[float]) -> bool:
    """Whether point *a* is the canonical START of the pair: the smaller
    ``(x, y, z)``, coordinates within :data:`CENTROID_TOL_MM` compared as equal
    so round-off cannot swap the ends. Coincident points are in order."""
    for p, q in zip(a, b, strict=True):
        if abs(p - q) > CENTROID_TOL_MM:
            return p < q
    return True


@dataclass(frozen=True)
class CylinderFace:
    """A cylindrical face as an assembly reference sees it: where it starts and
    ends along its own axis, its radius, and whether it is a bore."""

    face: Face
    start: Vector
    end: Vector
    radius: float
    concave: bool

    @property
    def direction(self) -> Vector:
        """The unit axis, from ``start`` to ``end``."""
        return (self.end - self.start).normalized()


def _is_concave(face: Face) -> bool:
    """Whether a cylindrical *face* bounds a bore (its outward normal points at
    the axis). A mirrored body's cylinder has a left-handed frame, which turns
    the surface normal inward as a reversed face does."""
    direct = BRepAdaptor_Surface(face.wrapped).Cylinder().Position().Direct()
    return bool(direct) == (face.wrapped.Orientation() == TopAbs_REVERSED)


def cylinder_face(face: Face) -> CylinderFace | None:
    """*face* measured as a :class:`CylinderFace`; ``None`` if not cylindrical."""
    axis = cylinder_face_axis(face)
    if axis is None:
        return None
    origin, direction, radius = axis
    low, high = _axial_range(face, origin, direction)
    start, end = origin + direction * low, origin + direction * high
    if not starts_first((*start,), (*end,)):
        start, end = end, start
    return CylinderFace(face, start, end, radius, _is_concave(face))


def cylinder_face_signature(
    face: Face, name: str | None = None
) -> CylindricalFaceSignature | None:
    """The overlay's signature of a cylindrical *face* (axis, radius, area
    centroid, extent, side and history-based *name*), or ``None`` for any other
    face; what a picked axis stores."""
    axis, measured = cylinder_face_axis(face), cylinder_face(face)
    if axis is None or measured is None:
        return None
    origin, direction, radius = axis
    centroid = face.center(CenterOf.MASS)
    return CylindricalFaceSignature(
        axis_origin=Vec3(x=origin.X, y=origin.Y, z=origin.Z),
        axis_dir=Vec3(x=direction.X, y=direction.Y, z=direction.Z),
        radius_mm=radius,
        centroid=Vec3(x=centroid.X, y=centroid.Y, z=centroid.Z),
        axis_start=_vec3(measured.start),
        axis_end=_vec3(measured.end),
        concave=measured.concave,
        topo_name=name,
    )


def _vec3(v: Vector) -> Vec3:
    return Vec3(x=v.X, y=v.Y, z=v.Z)


def _vector(v: Vec3) -> Vector:
    return Vector(v.x, v.y, v.z)


def resolve_cylinder_axis(
    body: BodyShape, signature: CylindricalFaceSignature
) -> tuple[Vector, Vector]:
    """The axis LINE of the cylindrical face a stored pick names (PATTERN-GRID).

    Matches by the axis line alone: parallel within :data:`_AXIS_PARALLEL_TOL`
    and coincident within KERNEL_LINEAR_TOL_MM. The radius and centroid are NOT
    compared, because a pattern needs only the axis: editing the hole's
    diameter or depth keeps the pick, and two coaxial cylinders (a counterbore
    and its bore) name the same axis, so several matches are never ambiguous.
    The first match in ``body.faces()`` order is returned (deterministic).

    Raises:
        SubshapeUnresolvedError: no cylindrical face lies on that axis any more
            (the hole or shaft moved or is gone).
    """
    target_origin = Vector(
        signature.axis_origin.x, signature.axis_origin.y, signature.axis_origin.z
    )
    target = Vector(
        signature.axis_dir.x, signature.axis_dir.y, signature.axis_dir.z
    ).normalized()
    for face in body.faces():
        axis = cylinder_face_axis(face)
        if axis is None:
            continue
        origin, direction, _radius = axis
        if 1.0 - abs(direction.dot(target)) > _AXIS_PARALLEL_TOL:
            continue
        delta = target_origin - origin
        off_axis = delta - direction * delta.dot(direction)
        if off_axis.length <= KERNEL_LINEAR_TOL_MM:
            return origin, direction
    raise SubshapeUnresolvedError(
        "No cylindrical face of the body lies on the picked axis any more (the "
        "hole or shaft moved or was removed). Pick the axis again."
    )


def resolve_cylinder_faces(
    body: BodyShape,
    signature: CylindricalFaceSignature,
    face_names: Sequence[str | None] | None = None,
) -> list[CylinderFace]:
    """The cylindrical face an assembly reference names, re-found on *body*.

    Tiers, each only on an empty result from the one above, as for a planar face
    (:func:`~geometry.kernel.faces.match_face_records_tiered`):

    1. **exact**: the same axis line, side, radius and extent.
    2. **named**: the one face whose history-based name the reference stores,
       wherever it now is and whatever its size (a hole that moved, a shaft
       whose diameter and length both changed); failing that, when it was
       picked whole, the pieces an edit has since cut it into. A reference
       picked on ONE piece never falls to its siblings.
    3. **geometric**: the same axis line and side, and EITHER the same extent
       (the diameter was edited) OR the same radius over an overlapping extent
       (the length was edited). Both at once is left to the name: on a stepped
       shaft it would match a neighbouring step.

    A face *body* names differently from the reference is never taken (it stands
    where the picked one was), so a deleted face is an honest error even when
    another one is coaxial with it.

    Several faces are returned when they are pieces of one cylinder (an imported
    bore in two halves, a bore a slot crosses). They share one axis, so a mate
    may use any of them; whether they agree on an END is the caller's question.
    Each is oriented like the stored reference, so an edit that turns the axis
    does not exchange its start and end.

    Raises:
        SubshapeUnresolvedError: no face matches.
        SubshapeAmbiguousError: the matches are not on one axis.
    """
    assert signature.axis_start is not None
    assert signature.axis_end is not None
    want_start, want_end = _vector(signature.axis_start), _vector(signature.axis_end)
    want = (want_end - want_start).normalized()
    length = (want_end - want_start).length
    faces = body.faces()
    names: Sequence[str | None] = (
        face_names
        if face_names is not None and len(face_names) == len(faces)
        else [None] * len(faces)
    )
    name = signature.topo_name

    exact: list[int] = []
    geometric: list[int] = []
    measured: dict[int, CylinderFace] = {}
    for index, face in enumerate(faces):
        axis = cylinder_face_axis(face)
        if axis is None or not may_be(names, index, name):
            continue
        origin, direction, radius = axis
        if 1.0 - abs(direction.dot(want)) > _AXIS_PARALLEL_TOL:
            continue
        delta = want_start - origin
        off_axis = delta - direction * delta.dot(direction)
        if off_axis.length > KERNEL_LINEAR_TOL_MM:
            continue
        found = cylinder_face(face)
        if found is None or found.concave != signature.concave:
            continue
        measured[index] = found
        a = (found.start - want_start).dot(want)
        b = (found.end - want_start).dot(want)
        low, high = min(a, b), max(a, b)
        same_radius = abs(radius - signature.radius_mm) <= CENTROID_TOL_MM
        same_extent = (
            abs(low) <= KERNEL_LINEAR_TOL_MM
            and abs(high - length) <= KERNEL_LINEAR_TOL_MM
        )
        overlaps = min(high, length) - max(low, 0.0) > KERNEL_LINEAR_TOL_MM
        if same_radius and same_extent:
            exact.append(index)
        elif same_extent or (same_radius and overlaps):
            geometric.append(index)

    def named() -> list[int]:
        if name is None:
            return []
        whole = [
            i for i, n in enumerate(names) if n is not None and answers_to(n, name)
        ]
        if whole or base_face_name(name) != name:
            return whole
        return [
            i for i, n in enumerate(names) if n is not None and same_face_base(n, name)
        ]

    chosen: list[CylinderFace] = []
    for index in exact or named() or geometric:
        found = measured.get(index) or cylinder_face(faces[index])
        if found is None:
            continue
        if found.direction.dot(want) < -CENTROID_TOL_MM:
            found = replace(found, start=found.end, end=found.start)
        chosen.append(found)
    if not chosen:
        raise SubshapeUnresolvedError(
            f"The {'bore' if signature.concave else 'cylindrical face'} "
            f"(Ø{2 * signature.radius_mm:g}) this reference was picked on no "
            "longer exists. Pick the face again."
        )
    if not all(_coaxial(chosen[0], other) for other in chosen[1:]):
        raise SubshapeAmbiguousError(
            f"{len(chosen)} cylindrical faces on different axes match this "
            "reference. Pick the face again."
        )
    return chosen


def _coaxial(a: CylinderFace, b: CylinderFace) -> bool:
    axis = a.direction
    if 1.0 - abs(axis.dot(b.direction)) > _AXIS_PARALLEL_TOL:
        return False
    delta = b.start - a.start
    return (delta - axis * delta.dot(axis)).length <= KERNEL_LINEAR_TOL_MM
