"""The axis of a picked cylindrical face: a circular pattern's (PATTERN-GRID) and
an assembly joint's or Concentric mate's (ASM-CYL-FACE-ORIGIN).

The overlay reports each cylindrical face's :class:`CylindricalFaceSignature`;
a circular pattern stores it as its axis and resolves it here on every rebuild,
by the axis LINE alone (docs/RESEARCH.md §30). An assembly reference needs the
FACE, because a joint origin sits at one of its ends and a stepped shaft has
several faces on one axis, so :func:`resolve_cylinder_faces` matches it in tiers
(docs/RESEARCH.md §35).

OCP's surface adaptor is untyped to pyright; the directives scope that
relaxation to this file only, as ``geometry.sheet_metal.resolve`` does.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from functools import partial
from typing import Literal

from build123d import CenterOf, Edge, Face, GeomType, Vector
from loft_wire.geometry import Vec3
from loft_wire.signatures import CylindricalFaceSignature
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Cylinder, GeomAbs_Ellipse
from OCP.gp import gp_Dir, gp_Pnt
from OCP.TopAbs import TopAbs_REVERSED

from geometry.kernel.faces import (
    CENTROID_TOL_MM,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    may_be,
    was_called,
)
from geometry.kernel.name_match import answers_to, base_face_name, same_face_base
from geometry.kernel.names_then import resolve_by_either
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape

#: 1 - |cos| below which two picked axes are parallel: the documented sheet-metal
#: cylinder tier (``geometry.sheet_metal.resolve``), reused rather than re-tuned.
_AXIS_PARALLEL_TOL = 1e-9


#: A cylinder's axis: a point on it, its unit direction, and the radius.
_Axis = tuple[Vector, Vector, float]

#: Which point of a cylindrical face's axis a joint sits on.
CylinderPoint = Literal["start", "mid", "end"]


def cylinder_face_axis(face: Face) -> _Axis | None:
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


#: Samples per boundary curve that is no conic when looking for its extreme
#: along the axis. Each peak is refined between its neighbours, where 24
#: golden-section steps leave the parameter within 2e-6 of a turn, so the height
#: (flat at its extreme) within 1e-10 of the radius.
_EXTENT_SAMPLES = 24
_GOLDEN = 0.6180339887498949
_REFINE_STEPS = 24


def _raised(
    height: Callable[[float], float], values: list[float], top: float, closed: bool
) -> float:
    """*top*, or the largest value of *height* over ``[0, 1]`` when that is
    higher: every peak of the evenly spaced *values*, refined by golden section
    between its neighbours. On a *closed* curve the first and last values are one
    point and its neighbours lie on both sides of the seam. A peak that clearly
    stays below *top* is not refined, and the work is fixed, so deterministic."""
    last = len(values) - 1
    for i in range(last if closed else last + 1):
        lo, hi = (i - 1, i + 1) if closed else (max(i - 1, 0), min(i + 1, last))
        around = (values[lo % last] if closed else values[lo], values[hi])
        if values[i] < max(around) or 2 * values[i] - min(around) < top:
            continue
        top = max(top, _peak(height, lo / last, hi / last))
    return max(top, *values)


def _peak(height: Callable[[float], float], lo: float, hi: float) -> float:
    a, b = hi - _GOLDEN * (hi - lo), lo + _GOLDEN * (hi - lo)
    at_a, at_b = height(a), height(b)
    top = max(at_a, at_b)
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


def _conic_range(
    curve: BRepAdaptor_Curve, origin: Vector, direction: Vector
) -> tuple[float, float] | None:
    """The exact interior extremes of a circular or elliptical edge along
    *direction* (a mitre cut's rim), or ``None`` for any other curve.

    The height is ``c + p cos u + q sin u``: extreme ``c ± hypot(p, q)`` at
    ``atan2(q, p)`` and half a turn on, each counted only where the edge's own
    arc reaches it (``(inf, -inf)`` when it reaches neither)."""
    kind = curve.GetType()
    if kind == GeomAbs_Circle:
        conic = curve.Circle()
        major = minor = conic.Radius()
    elif kind == GeomAbs_Ellipse:
        conic = curve.Ellipse()
        major, minor = conic.MajorRadius(), conic.MinorRadius()
    else:
        return None

    def along(v: gp_Dir | gp_Pnt) -> float:
        return v.X() * direction.X + v.Y() * direction.Y + v.Z() * direction.Z

    centre = along(conic.Location()) - origin.dot(direction)
    p = major * along(conic.XAxis().Direction())
    q = minor * along(conic.YAxis().Direction())
    reach, top_at = math.hypot(p, q), math.atan2(q, p)
    first, last = curve.FirstParameter(), curve.LastParameter()

    def reached(u: float) -> bool:
        return (u - first) % math.tau <= last - first

    low = centre - reach if reached(top_at + math.pi) else math.inf
    high = centre + reach if reached(top_at) else -math.inf
    return low, high


def _axial_range(face: Face, origin: Vector, direction: Vector) -> tuple[float, float]:
    """How far a cylindrical *face* reaches along its axis, from *origin* (mm).

    The extremes are on the face's boundary. They are read from the boundary's
    3D curves (exactly, for lines, circles and ellipses), not the surface's UV
    box, which is several microns loose where the face meets another curved one
    (a cross hole through a shaft), and a joint sits on what this returns."""
    sampled: list[tuple[Callable[[float], float], bool]] = []
    low, high = math.inf, -math.inf
    for edge in face.edges():
        curve = BRepAdaptor_Curve(edge.wrapped)
        first, last = curve.FirstParameter(), curve.LastParameter()
        closed = curve.Value(first).Distance(curve.Value(last)) <= KERNEL_LINEAR_TOL_MM

        def height(
            t: float,
            curve: BRepAdaptor_Curve = curve,
            first: float = first,
            last: float = last,
            closed: bool = closed,
        ) -> float:
            u = t % 1.0 if closed else t
            p = curve.Value(first + (last - first) * u)
            return (
                (p.X() - origin.X) * direction.X
                + (p.Y() - origin.Y) * direction.Y
                + (p.Z() - origin.Z) * direction.Z
            )

        ends = (height(0.0), height(1.0))
        low, high = min(low, *ends), max(high, *ends)
        if edge.geom_type == GeomType.LINE or _is_level_circle(edge, direction):
            continue
        conic = _conic_range(curve, origin, direction)
        if conic is None:
            sampled.append((height, closed))
        else:
            low, high = min(low, conic[0]), max(high, conic[1])
    for curved, closed in sampled:
        values = [curved(i / _EXTENT_SAMPLES) for i in range(_EXTENT_SAMPLES + 1)]
        high = _raised(curved, values, high, closed)
        low = -_raised(partial(_negated, curved), [-v for v in values], -low, closed)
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
        "The hole or shaft this axis was picked on has moved or was removed. Pick "
        "the axis again."
    )


def resolve_cylinder_faces(
    body: BodyShape,
    signature: CylindricalFaceSignature,
    face_names: Sequence[str | None] | None = None,
    *,
    at: CylinderPoint | None = None,
) -> list[CylinderFace]:
    """The cylindrical face an assembly reference names, re-found on *body*.

    *at* is the point of the axis the caller will use (a joint sits there);
    ``None`` asks for the axis alone (a Concentric mate). Tiers, each only on an
    empty result from the one above:

    1. **exact**: the same axis line, side, radius and extent.
    2. **named**: the one face whose history-based name the reference stores,
       wherever it now is and whatever its size (a hole that moved, a shaft
       whose diameter and length both changed); failing that, when it was
       picked whole, the pieces an edit has since cut it into (those that
       still have the point *at* where it was, if any do). For the axis alone,
       a piece answers for the face it was cut from as well.
    3. **geometric**: the same axis line and side, and EITHER the same extent
       (the diameter was edited) OR the same radius over an overlapping extent,
       and then only if the point *at* is still where it was: a longer shaft and
       another piece of the same bore look alike, so nothing here may move a
       joint. For the axis alone the line and side are enough.

    A face *body* names differently from the reference is never taken, and an
    unnamed one is not while the named face is elsewhere (a pattern's copy
    standing where its seed was, :func:`_stands_in`), so a deleted or moved face
    never hands over to another one.

    Several faces are returned when they are pieces of one cylinder (an imported
    bore in two halves, a bore a slot crosses). They share one axis, so a mate
    may use any of them; whether they agree on an END is the caller's question.
    Each is oriented like the stored reference, so an edit that turns the axis
    does not exchange its start and end.

    Raises:
        SubshapeUnresolvedError: no face matches, the point *at* is gone, or the
            stored signature has no usable axis.
        SubshapeAmbiguousError: the matches are not on one axis.
    """
    return resolve_by_either(
        face_names,
        [signature.topo_name],
        lambda by: _cylinder_faces_by(body, signature, by, at),
        SubshapeUnresolvedError,
        SubshapeAmbiguousError,
    )


def _cylinder_faces_by(
    body: BodyShape,
    signature: CylindricalFaceSignature,
    face_names: Sequence[str | None] | None,
    at: CylinderPoint | None,
) -> tuple[list[CylinderFace], bool]:
    """:func:`resolve_cylinder_faces` by one set of names, and whether by the exact
    tier."""
    problem = signature.extent_problem()
    if (
        problem is not None
        or signature.axis_start is None
        or signature.axis_end is None
    ):
        raise SubshapeUnresolvedError(
            "The saved pick is damaged and cannot be used. Pick the face again."
        )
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
    axes = [cylinder_face_axis(face) for face in faces]

    exact: list[int] = []
    geometric: list[int] = []
    in_place: set[int] = set()
    moved = False
    measured: dict[int, CylinderFace] = {}
    for index, face in enumerate(faces):
        axis = axes[index]
        former = was_called(names, index, name)
        if axis is None or not (former or may_be(names, index, name)):
            continue
        radius = axis[2]
        if not _on_line(axis, want_start, want):
            continue
        if name is not None and not _stands_in(names, axes, index, name):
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
        off = {"start": low, "mid": (low + high - length) / 2, "end": high - length}
        if at is not None and abs(off[at]) <= KERNEL_LINEAR_TOL_MM:
            in_place.add(index)
        if same_radius and same_extent:
            exact.append(index)
        elif former:
            continue  # its old name is this face's only where the shape still fits
        elif at is None or same_extent:
            geometric.append(index)
        elif same_radius and overlaps:
            if index in in_place:
                geometric.append(index)
            else:
                moved = True

    def named() -> list[int]:
        if name is None:
            return []
        whole = [
            i for i, n in enumerate(names) if n is not None and answers_to(n, name)
        ]
        if whole or (at is not None and base_face_name(name) != name):
            return whole
        pieces = [
            i for i, n in enumerate(names) if n is not None and same_face_base(n, name)
        ]
        # A piece the body could not name is still a piece: leaving it out would
        # let the named ones answer for the whole face.
        first = next((axes[i] for i in pieces if axes[i] is not None), None)
        pieces += [
            i
            for i, n in enumerate(names)
            if n is None and first is not None and _same_cylinder(axes[i], first)
        ]
        return [i for i in pieces if i in in_place] or pieces

    chosen: list[CylinderFace] = []
    for index in exact or named() or geometric:
        found = measured.get(index) or cylinder_face(faces[index])
        if found is None or found.concave != signature.concave:
            continue
        if found.direction.dot(want) < -CENTROID_TOL_MM:
            found = replace(found, start=found.end, end=found.start)
        chosen.append(found)
    if not chosen:
        what = (
            f"{'bore' if signature.concave else 'cylindrical face'} "
            f"(Ø{2 * signature.radius_mm:g})"
        )
        if moved:
            where = "middle" if at == "mid" else "end"
            raise SubshapeUnresolvedError(
                f"The {what} this reference was picked on has changed, and the "
                f"{where} it was picked at is no longer there. Pick the face again."
            )
        raise SubshapeUnresolvedError(
            f"The {what} this reference was picked on no "
            "longer exists. Pick the face again."
        )
    if not all(_coaxial(chosen[0], other) for other in chosen[1:]):
        raise SubshapeAmbiguousError(
            f"{len(chosen)} cylindrical faces on different axes match this "
            "reference. Pick the face again."
        )
    return chosen, bool(exact)


def _on_line(axis: _Axis, point: Vector, along: Vector) -> bool:
    """Whether *axis* is the line through *point* along the unit *along*."""
    origin, direction, _radius = axis
    if 1.0 - abs(direction.dot(along)) > _AXIS_PARALLEL_TOL:
        return False
    delta = point - origin
    return (delta - direction * delta.dot(direction)).length <= KERNEL_LINEAR_TOL_MM


def _same_cylinder(axis: _Axis | None, other: _Axis) -> bool:
    return (
        axis is not None
        and abs(axis[2] - other[2]) <= CENTROID_TOL_MM
        and _on_line(axis, other[0], other[1])
    )


def _stands_in(
    names: Sequence[str | None], axes: Sequence[_Axis | None], index: int, name: str
) -> bool:
    """Whether the face at *index* may be the face stored as *name* although the
    body has no name for it. Not when another face answers to *name*, nor when a
    piece of that face is on another axis: the picked face is there, and this is
    a copy or a stranger standing where it was. A named face passes
    (:func:`~geometry.kernel.faces.may_be` has judged it)."""
    axis = axes[index]
    if names[index] is not None or axis is None:
        return True
    return not any(
        answers_to(held, name)
        or (
            same_face_base(held, name)
            and (other := axes[i]) is not None
            and not _on_line(other, axis[0], axis[1])
        )
        for i, held in enumerate(names)
        if held is not None
    )


def _coaxial(a: CylinderFace, b: CylinderFace) -> bool:
    return _on_line((a.start, a.direction, a.radius), b.start, b.direction)
