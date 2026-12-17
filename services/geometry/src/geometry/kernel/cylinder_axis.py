"""The axis of a picked cylindrical face, for a circular pattern (PATTERN-GRID).

The overlay reports each cylindrical face's :class:`CylindricalFaceSignature`;
a circular pattern stores it as its axis and resolves it here on every rebuild,
by the axis LINE alone (docs/RESEARCH.md §30).

OCP's surface adaptor is untyped to pyright; the directives scope that
relaxation to this file only, as ``geometry.sheet_metal.resolve`` does.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

from build123d import CenterOf, Face, GeomType, Vector
from loft_wire.geometry import Vec3
from loft_wire.signatures import CylindricalFaceSignature
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Cylinder

from geometry.kernel.faces import SubshapeUnresolvedError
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


def cylinder_face_signature(face: Face) -> CylindricalFaceSignature | None:
    """The overlay's signature of a cylindrical *face* (axis, radius, area
    centroid), or ``None`` for any other face; what a picked axis stores."""
    axis = cylinder_face_axis(face)
    if axis is None:
        return None
    origin, direction, radius = axis
    centroid = face.center(CenterOf.MASS)
    return CylindricalFaceSignature(
        axis_origin=Vec3(x=origin.X, y=origin.Y, z=origin.Z),
        axis_dir=Vec3(x=direction.X, y=direction.Y, z=direction.Z),
        radius_mm=radius,
        centroid=Vec3(x=centroid.X, y=centroid.Y, z=centroid.Z),
    )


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
