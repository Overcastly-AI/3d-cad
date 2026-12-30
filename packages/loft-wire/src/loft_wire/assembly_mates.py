"""The mates of an assembly on the wire: how one names part geometry, and the
kinds there are (docs/design/assemblies.md §2.1). Split out of
:mod:`loft_wire.assemblies`, which re-exports all of it.
"""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from loft_wire.features import EdgeSignature, PlanarFaceSignature
from loft_wire.joints import JointMate
from loft_wire.signatures import CylindricalFaceSignature

# --- how a mate names part geometry (§2.1) --------------------------------------


class MateFaceRef(BaseModel):
    """A planar face of an instance's part body (design §1.5/§2.1).

    ``signature`` is the SAME :class:`~loft_wire.features.PlanarFaceSignature`
    the ``on_face`` datum resolves (topological-naming.md §9) — reused verbatim,
    not a parallel taxonomy. ``instance_id`` scopes the face to one instance's
    resolved part body (the geometry service resolves the signature against that
    body in the part's local frame, §4).
    """

    kind: Literal["face"] = "face"
    instance_id: uuid.UUID = Field(
        description="The instance whose part body carries this face"
    )
    signature: PlanarFaceSignature = Field(
        description="Stage-1 planar-face signature (reused from features)"
    )


class MateAxisRef(BaseModel):
    """An axis of an instance's part body: a circular edge's or a cylinder's.

    ``signature`` is either a circular edge (``curve == "circle"``, a hole or
    shaft rim), whose center and plane give the axis, or a cylindrical face (a
    bore or a shaft; ASM-CYL-FACE-ORIGIN), whose own axis it is. The two shapes
    share no required field, so rows stored with an edge load unchanged.
    """

    kind: Literal["axis"] = "axis"
    instance_id: uuid.UUID = Field(
        description="The instance whose part body carries this axis"
    )
    signature: EdgeSignature | CylindricalFaceSignature = Field(
        description="Stage-1 signature of a circular edge (curve == 'circle') "
        "or of a cylindrical face; its axis is the mate's"
    )


#: Discriminated mate-geometry reference: a planar face OR an axis.
MateGeometryRef = Annotated[MateFaceRef | MateAxisRef, Field(discriminator="kind")]


# --- the v1 mate set (§2.1) -----------------------------------------------------
#
# The schema carries ALL FIVE mate kinds even though the v1 solver ships three
# (`lock`, `coincident`, `concentric` — design §2.1): `distance`/`angle` are the
# immediate fast-follow (§5, "the same solver, one extra scalar"), so they live
# in the discriminated union now and join the solver additively with no schema
# churn (the feature-tree.md §1.4 additive-union discipline). A mate names part
# geometry ONLY through the reused signature refs — no kernel type appears.


class CoincidentMate(BaseModel):
    """Two planar faces made coplanar + flush (design §2.1/§2.3).

    ``flush`` chooses the normal sense: ``True`` = normals anti-parallel (the
    mating faces touch, the common bolted-flush case); ``False`` = normals
    parallel (faces back-to-back). The residual is a coplanar gap of zero plus
    the (anti)parallel normal constraint (§2.3).
    """

    type: Literal["coincident"] = "coincident"
    a: MateFaceRef = Field(description="First planar face")
    b: MateFaceRef = Field(description="Second planar face")
    flush: bool = Field(
        default=True,
        description="True = normals anti-parallel (mating faces touch); False = "
        "normals parallel (back-to-back)",
    )


class ConcentricMate(BaseModel):
    """Two axes (circular edges or cylindrical faces, mixed freely) made collinear.

    The bolt/pin half of the canonical joint: hole and shaft axes aligned. The
    residual makes the two directions parallel and the two lines coincident
    (§2.3).
    """

    type: Literal["concentric"] = "concentric"
    a: MateAxisRef = Field(description="First axis")
    b: MateAxisRef = Field(description="Second axis")


class DistanceMate(BaseModel):
    """Two planar faces held a fixed distance apart (fast-follow, design §5).

    ``coincident`` with a non-zero offset in the residual (§2.3) — the same
    solver, one extra scalar. In the schema now so it joins the solver
    additively; not v1-solver scope.
    """

    type: Literal["distance"] = "distance"
    a: MateFaceRef = Field(description="First planar face")
    b: MateFaceRef = Field(description="Second planar face")
    distance_mm: float = Field(
        allow_inf_nan=False,
        description="Signed gap between the two faces along the normal (mm)",
    )


class AngleMate(BaseModel):
    """Two planar faces held at a fixed angle (fast-follow, design §5).

    The angular sibling of :class:`DistanceMate`: the coincident residual with
    the angle between the two normals targeted at ``angle_deg`` (§2.3). In the
    schema now; not v1-solver scope.
    """

    type: Literal["angle"] = "angle"
    a: MateFaceRef = Field(description="First planar face")
    b: MateFaceRef = Field(description="Second planar face")
    angle_deg: float = Field(
        allow_inf_nan=False,
        description="Target angle between the two face normals (degrees)",
    )


class LockMate(BaseModel):
    """Rigidly fix two instances' relative pose — 0 DOF (design §2.1/§2.3).

    Trivial for the solver (it fixes a relative pose, 0 iterative work) and
    covers weldments/press-fits. References two instances directly by id (no
    picked geometry) — the relative-pose residual drives ``b``'s pose to a fixed
    transform of ``a``'s (§2.3).
    """

    type: Literal["lock"] = "lock"
    a_instance_id: uuid.UUID = Field(description="First (anchor) instance")
    b_instance_id: uuid.UUID = Field(description="Second (locked) instance")


#: Discriminated mate union (design §1.5). The five legacy kinds, plus the
#: ``joint`` (:mod:`loft_wire.joints`), which joined additively (the
#: feature-tree.md §1.4 rule): legacy rows parse and dump unchanged.
Mate = Annotated[
    CoincidentMate | ConcentricMate | DistanceMate | AngleMate | LockMate | JointMate,
    Field(discriminator="type"),
]

#: Plain (non-annotated) union alias for type annotations of validated values.
MateParams = (
    CoincidentMate | ConcentricMate | DistanceMate | AngleMate | LockMate | JointMate
)


def mate_instance_ids(mate: MateParams) -> tuple[uuid.UUID, ...]:
    """The instance ids a mate constrains — for write-time membership checks.

    A :class:`LockMate` names two instances directly; every geometry-ref mate
    names them through its two :class:`MateGeometryRef` slots, and a
    :class:`~loft_wire.joints.JointMate` through its two origins. Centralised here
    (beside the schema) so documents validates mate membership from one place
    and can never drift from a new mate kind's shape.
    """
    if isinstance(mate, LockMate):
        return (mate.a_instance_id, mate.b_instance_id)
    # JointOrigin and both MateGeometryRef kinds all carry `instance_id`.
    return (mate.a.instance_id, mate.b.instance_id)
