"""A rigid pose (assemblies.md section 2.3), used by every assembly type."""

from pydantic import BaseModel, Field

from loft_wire.geometry import Vec3


class Quat(BaseModel):
    """Unit quaternion — the solver's internal orientation representation (§2.3).

    Gimbal-free, minimal, and renormalizes cleanly under iteration (design
    §2.3), so no lossy Euler/matrix conversion crosses the boundary. All four
    components are required — a partial quaternion is a request-validation 422,
    never a silently-defaulted rotation. Identity is ``(0, 0, 0, 1)``; the
    solver renormalizes to the unit sphere, so an authored value need not be
    exactly unit-length.
    """

    x: float = Field(description="Vector part i-component (full precision)")
    y: float = Field(description="Vector part j-component (full precision)")
    z: float = Field(description="Vector part k-component (full precision)")
    w: float = Field(description="Scalar part (full precision); 1 for identity")


class Placement(BaseModel):
    """A rigid pose — translation + orientation — of an instance (design §2.3).

    ``position`` is the world-mm translation; ``orientation`` defaults to the
    identity quaternion so an authored instance with no rotation carries a
    minimal placement. On the wire everywhere (authored seed AND solved result,
    §4) so the solver never converts representation at the boundary.
    """

    position: Vec3 = Field(description="Translation, world mm")
    orientation: Quat = Field(
        default=Quat(x=0.0, y=0.0, z=0.0, w=1.0),
        description="Unit quaternion orientation; identity (0,0,0,1) by default",
    )


#: The identity placement — origin, unrotated. The default authored seed.
IDENTITY_PLACEMENT = Placement(position=Vec3(x=0.0, y=0.0, z=0.0))
