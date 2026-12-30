"""Assembly boundary DTOs — placement, mates, and the assembly CRUD contract.

Implements docs/design/assemblies.md §1.5 (the persisted shapes) — the single
source of truth (CLAUDE.md DRY rule): the documents service validates writes
and serves its assembly CRUD API with these models, the geometry service parses
the evaluation request with the SAME models (§4, a later item), and ``just gen``
exports them to ``packages/contracts`` / ``packages/ts-client``. Pure pydantic
only — kernel types never appear here (CLAUDE.md service boundaries).

An assembly is a GRAPH — a set of instances + a set of mates — not an ordered
single-body feature history (design §1.1). Mates name part geometry with the
EXACT stage-1 signature machinery topological naming already ships
(:class:`~loft_wire.features.PlanarFaceSignature` /
:class:`~loft_wire.features.EdgeSignature`, reused VERBATIM — a mate is not
a parallel taxonomy, design §1.5). Units are fixed per field, never tagged per
value: lengths are millimetres, encoded in field names (``distance_mm``) exactly
as :mod:`loft_wire.geometry` does.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from loft_wire.assembly_bom import AssemblyBomResponse as AssemblyBomResponse
from loft_wire.assembly_bom import BomLine as BomLine
from loft_wire.assembly_bom import IndentedBomLine as IndentedBomLine
from loft_wire.assembly_bom import RefDocumentKind as RefDocumentKind
from loft_wire.component_mirrors import (
    MAX_ASSEMBLY_MIRRORS,
    EvaluatedMirror,
    MirrorCopyRef,
    MirrorResponse,
    MirrorState,
)
from loft_wire.component_patterns import (
    MAX_ASSEMBLY_PATTERNS,
    EvaluatedPattern,
    PatternCopyRef,
    PatternCount,
    PatternResponse,
    explicit_copies,
)
from loft_wire.face_appearances import PartAppearances
from loft_wire.fasteners import FastenerInfo, fastener_field
from loft_wire.feature_envelope import drop_schema_default as _drop_schema_default
from loft_wire.features import (
    MAX_TREE_FEATURES,
    DocumentName,
    EdgeSignature,
    EvaluatedFeatureInput,
    FeatureError,
    PlanarFaceSignature,
    document_slug,
)
from loft_wire.folders import FOLDER_ID_DESCRIPTION
from loft_wire.geometry import (
    DEFAULT_ANGULAR_DEFLECTION,
    DEFAULT_LINEAR_DEFLECTION,
    EXPORT_FORMAT_DESCRIPTION,
    MESH_QUALITY_NOTE,
    MIN_ANGULAR_DEFLECTION,
    MIN_LINEAR_DEFLECTION,
    BoundingBox,
    ExportFormat,
    ShapeProperties,
    Vec3,
)
from loft_wire.in_context import MAX_IN_CONTEXT_LINKS, InContextStatus
from loft_wire.joints import JointMate, JointState
from loft_wire.materials import MaterialAssignment
from loft_wire.names import REFUSE_UNSAFE_NAME_CHARS
from loft_wire.omitted_occurrences import OmittedOccurrences
from loft_wire.signatures import CylindricalFaceSignature, WritesReferences
from loft_wire.units import (
    DECIMAL_PLACES_DESCRIPTION,
    DEFAULT_LENGTH_UNIT,
    MASS_UNIT_DESCRIPTION,
    DecimalPlaces,
    LengthUnit,
    MassUnit,
    decimal_places_of,
)


def _is_empty(value: object) -> bool:
    """``exclude_if`` predicate: an empty list is not serialized."""
    return value == []


def _is_none(value: object) -> bool:
    """``exclude_if`` predicate: an absent optional is not serialized."""
    return value is None


#: Upper bound for a user-facing assembly name ("Gearbox", "Bracket Stack").
ASSEMBLY_NAME_MAX_LENGTH = 200

# --- Per-request work bounds (engineering audit 2026-07-24 G2) -------------------
#
# The rate limiter caps request FREQUENCY; these constants cap the WORK one
# assembly compute request (evaluate / export / interference / drawing) can
# demand. Over-bound is a typed 422 at parse or at the handler, never a worker
# OOM/monopolization.

#: Ceiling on instances in one assembly compute request. Each instance costs a
#: part evaluation (deduped per unique part) + a tessellation + a mate-solve
#: variable block. 500 matches ``MAX_IMPORT_ASSEMBLY_PRODUCTS`` (the STEP-import
#: fan-out cap — one consistent "instances per request" scale across the
#: service) and is an order of magnitude beyond the assemblies this v1 targets.
MAX_ASSEMBLY_INSTANCES = 500

#: Ceiling on mates in one assembly compute request — 4x the instance cap: a
#: real mate graph carries a low single-digit number of mates per instance
#: (each mate is 1-3 solver constraint rows), so 2000 covers a fully-mated
#: 500-instance assembly while bounding the solve.
MAX_ASSEMBLY_MATES = 2000

#: TIGHTER instance ceiling for ``/assembly/interference`` specifically —
#: enforced in the geometry route handler (cross-route: the field-level
#: ``MAX_ASSEMBLY_INSTANCES`` still applies at parse). Interference is O(N^2)
#: exact OCCT booleans over bodied instances — N(N-1)/2 pairs: 200 instances is
#: ~19,900 pairwise booleans (the accepted worst case for one request), while
#: the schema-level 500 would allow ~124,750 — an order of magnitude past the
#: budget for a single call. The v2 AABB broad-phase pre-filter (module note in
#: ``geometry.assembly.interference``) is the path to raising this, not an
#: ad-hoc bump. Over the cap is a typed 422 ``interference_too_many_instances``.
MAX_INTERFERENCE_INSTANCES = 200

#: Upper bound for a per-instance name ("Bracket <1>", "Bolt <3>").
INSTANCE_NAME_MAX_LENGTH = 200

#: Non-empty (post-strip), bounded assembly name.
AssemblyName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=ASSEMBLY_NAME_MAX_LENGTH
    ),
    REFUSE_UNSAFE_NAME_CHARS,
]

#: Non-empty (post-strip), bounded instance name.
InstanceName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=INSTANCE_NAME_MAX_LENGTH
    ),
]


# --- occurrences: a part placed inside a sub-assembly ------------------------------
#
# A rigid sub-assembly is inserted as ONE instance, but its parts still have to be
# drawn, picked, clash-checked and exported one by one. Each such placed part is
# an OCCURRENCE, named by the chain of instance ids from the top-level instance
# down to the part instance (Onshape's occurrence path). Its id is that chain
# folded into one deterministic UUID, so an occurrence can stand anywhere an
# instance id stands (a joint origin, a clash pair, a result row) without a second
# id type on the wire. A part instanced directly in the assembly is its own
# occurrence: its occurrence id is its instance id.

#: How deep sub-assemblies may nest (a work bound, like the instance bound). A
#: bike is three levels; sixteen is far past any assembly this targets.
MAX_ASSEMBLY_DEPTH = 16


def nested_occurrence_id(
    instance_id: uuid.UUID, child_occurrence_id: uuid.UUID
) -> uuid.UUID:
    """The id of *child_occurrence_id* (an occurrence inside a sub-assembly) as
    seen from the assembly that instances that sub-assembly as *instance_id*.

    ``uuid5`` keyed on the parent instance, so two instances of one wheel give
    their rims two different, stable ids, and documents (validating a joint) and
    geometry (solving it) derive the same id without asking each other.
    """
    return uuid.uuid5(instance_id, str(child_occurrence_id))


def occurrence_id(path: Sequence[uuid.UUID]) -> uuid.UUID:
    """The occurrence id of an instance-id *path* (top-level instance first).

    ``[part_instance]`` is the instance itself; ``[wheel, rim]`` is the rim of that
    wheel; ``[bike, wheel, rim]`` nests once more.
    """
    if not path:
        raise ValueError("an occurrence path names at least one instance")
    current = path[-1]
    for instance_id in reversed(path[:-1]):
        current = nested_occurrence_id(instance_id, current)
    return current


# --- placement + orientation (§1.5) ---------------------------------------------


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


# --- CRUD / response DTOs (documents API + gateway aggregation) ------------------
#
# Mirror the feature-CRUD DTOs (FeatureCreate/FeatureResponse, …) including the
# `expected_version` optimistic-concurrency guard (422 on stale — the
# feature-tree.md §1.2 pattern applied to an assembly's `doc_version`).


class AssemblyCreate(BaseModel):
    """Create an assembly owned by the calling user (design §1.2)."""

    name: AssemblyName = Field(
        description="Assembly name; unique per FOLDER (#WS2), whitespace-trimmed, "
        f"1-{ASSEMBLY_NAME_MAX_LENGTH} characters"
    )
    folder_id: uuid.UUID | None = Field(
        default=None,
        description="File it into this folder on creation, or null (the default) "
        "to leave it unfiled at the root of its drawer. Present so filing inside "
        "a folder is ONE call: a create-then-move pair could fail between the "
        "two and leave the document somewhere the user did not put it. Must be "
        "the caller's own folder OF THIS DOCUMENT'S KIND.",
    )
    length_unit: LengthUnit = Field(
        default=DEFAULT_LENGTH_UNIT,
        description="Document display unit (docs/design/units.md §1); DISPLAY "
        "metadata only — storage stays canonical mm. Defaults to 'mm'.",
    )


class AssemblyUpdate(BaseModel):
    """Rename and/or re-unit an assembly. Bumps ``doc_version`` (any mutation
    bumps — §1.2).

    Both mutable fields are optional; at least one must be provided (mirroring
    :class:`InstanceUpdate`). Changing the display unit is a document edit
    (docs/design/units.md §U1) — metadata only, no stored ``*_mm`` value moves.
    """

    expected_version: int = Field(
        ge=0,
        description="Optimistic-concurrency guard: the doc_version the client "
        "last saw; a stale value is rejected 422 (design §1.2)",
    )
    name: AssemblyName | None = Field(default=None, description="New assembly name")
    length_unit: LengthUnit | None = Field(
        default=None, description="New document display unit (metadata only)"
    )
    mass_unit: MassUnit | None = Field(default=None, description=MASS_UNIT_DESCRIPTION)
    decimal_places: DecimalPlaces | None = Field(
        default=None, description=DECIMAL_PLACES_DESCRIPTION
    )


class InstanceCreate(BaseModel):
    """Add an instance referencing a part/sub-assembly by id (design §1.2).

    ``ref_document_id`` is a cross-document reference, not an FK (design §1.2):
    documents enforces its integrity at write time (existence, acyclicity), not
    the DB. ``placement`` defaults to identity; ``grounded`` fixes the instance
    at its placement (0 DOF) — the solver's anchor (v1 wants at least one
    grounded instance per assembly, §1.2). ``order_index`` is a stable
    display/BOM order, appended at the tip when omitted.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    ref_document_id: uuid.UUID = Field(
        description="The part / sub-assembly document this instance references"
    )
    ref_document_kind: RefDocumentKind = Field(
        description="'part' or 'assembly' (a rigid sub-assembly nests, §1.4)"
    )
    name: InstanceName = Field(description='Instance name ("Bracket <1>")')
    placement: Placement = Field(
        default=IDENTITY_PLACEMENT, description="Authored seed pose (§2.3)"
    )
    grounded: bool = Field(
        default=False,
        description="Fix this instance at its placement (0 DOF) — the solver "
        "anchor; v1 wants >= 1 grounded instance per assembly (§1.2)",
    )


class InstanceUpdate(BaseModel):
    """Re-place / rename / (un)ground an instance (design §1.2).

    Every field is optional; at least one must be provided. Any mutation bumps
    ``doc_version``. Re-pointing the referenced document is NOT an update — that
    is a delete + recreate (it changes the graph edge the acyclicity walk sees).
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    name: InstanceName | None = None
    placement: Placement | None = None
    grounded: bool | None = None
    order_index: int | None = Field(
        default=None,
        ge=0,
        description="New stable display/BOM position (reorder). Renumbered "
        "dense by the service.",
    )


class InstanceBatch(BaseModel):
    """Do one thing to several instances: one write and one undo step."""

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    instance_ids: list[uuid.UUID] = Field(
        min_length=1,
        max_length=MAX_ASSEMBLY_INSTANCES,
        description="The instances; one that is not in the assembly refuses all",
    )
    action: Literal["ground", "unground", "remove"] = Field(
        description="`remove` also takes the mates that name them"
    )


#: Where a copied instance lands when the request names no offset: +20 mm along
#: the assembly's X axis. A fixed nudge rather than one sized from the part's
#: bounding box, because the documents service never evaluates geometry; 20 mm
#: is enough to see the copy beside the source and Move puts it where it goes.
DEFAULT_INSTANCE_COPY_OFFSET_MM: tuple[float, float, float] = (20.0, 0.0, 0.0)

#: Bound on each offset component (100 m), the same as the joint length bound.
MAX_INSTANCE_COPY_OFFSET_MM = 100_000.0

#: One finite, bounded offset component (mm).
CopyOffsetComponent = Annotated[
    float,
    Field(
        allow_inf_nan=False,
        ge=-MAX_INSTANCE_COPY_OFFSET_MM,
        le=MAX_INSTANCE_COPY_OFFSET_MM,
    ),
]


class InstanceCopy(BaseModel):
    """Copy one instance within its assembly (Fusion's Copy and Paste).

    The copy references the same document as the source, keeps its
    orientation, and sits at the source's position plus ``offset`` (assembly
    axes, mm). It is never grounded, and mates and joints are not copied.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    offset: tuple[CopyOffsetComponent, CopyOffsetComponent, CopyOffsetComponent] = (
        Field(
            default=DEFAULT_INSTANCE_COPY_OFFSET_MM,
            json_schema_extra=_drop_schema_default,
            description="[x, y, z] mm added to the source's position, in the "
            "assembly's axes. Absent reads [20, 0, 0].",
        )
    )


class InstanceResponse(BaseModel):
    """An instance as stored (design §1.2)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    assembly_id: uuid.UUID
    ref_document_id: uuid.UUID
    ref_document_kind: RefDocumentKind
    ref_pinned_version: int | None = Field(
        description="Pinned referenced-document version, or null = track tip. "
        "NULL in v1 (design §1.3 — the schema is pin-ready)."
    )
    name: str
    placement: Placement
    grounded: bool
    order_index: int = Field(
        description="Stable display/BOM order (NOT an evaluation order — an "
        "assembly is a graph, design §1.1)"
    )
    created_at: datetime
    updated_at: datetime


class MateCreate(WritesReferences):
    """Add a mate to an assembly (design §1.2/§2.1).

    ``mate`` is the discriminated :data:`Mate` union; the instances it names
    (via :func:`mate_instance_ids`) must belong to this assembly (documents
    checks membership at write time). ``order_index`` is a stable order for
    determinism (§2.2), appended at the tip when omitted.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )
    mate: Mate = Field(description="The mate (discriminated on `type`)")

    @model_validator(mode="after")
    def _cylinders_have_an_axis(self) -> Self:
        """Refused here, not in the reference itself, so that a row stored any
        other way still loads, evaluates to a typed error and can be deleted."""
        if isinstance(self.mate, LockMate):
            return self
        for ref in (self.mate.a, self.mate.b):
            if isinstance(ref.signature, CylindricalFaceSignature):
                problem = ref.signature.extent_problem()
                if problem is not None:
                    raise ValueError(problem)
        return self


class MateResponse(BaseModel):
    """A mate as stored, with its params envelope reassembled (design §1.2)."""

    id: uuid.UUID
    assembly_id: uuid.UUID
    order_index: int = Field(
        description="Stable order (determinism, §2.2); relative position only"
    )
    mate: Mate


class AssemblyResponse(BaseModel):
    """An assembly as stored — identity, ownership, and its concurrency token.

    Mirrors :class:`~loft_wire.parts.PartResponse` plus the ``doc_version``
    OCC counter. The full instance/mate graph rides :class:`AssemblyGraphResponse`.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    owner_id: uuid.UUID = Field(description="Owning user id (gateway-verified)")
    folder_id: uuid.UUID | None = Field(default=None, description=FOLDER_ID_DESCRIPTION)
    length_unit: LengthUnit = Field(
        description="Document display unit (docs/design/units.md §1); DISPLAY "
        "metadata only — storage stays canonical mm."
    )
    mass_unit: MassUnit = Field(default="auto", description=MASS_UNIT_DESCRIPTION)
    decimal_places: DecimalPlaces = Field(
        default="auto", description=DECIMAL_PLACES_DESCRIPTION
    )
    doc_version: int = Field(
        description="Monotonic optimistic-concurrency counter (design §1.2)"
    )
    created_at: datetime
    updated_at: datetime

    @field_validator("decimal_places", mode="before")
    @classmethod
    def _auto_when_unset(cls, value: object) -> object:
        return decimal_places_of(value)


class AssemblyListResponse(BaseModel):
    """The caller's assemblies, oldest first (wrapper leaves room for paging)."""

    assemblies: list[AssemblyResponse]


class AssemblyGraphResponse(BaseModel):
    """An assembly plus its full instance + mate graph and concurrency token.

    The read model a client renders (design §1.2): the assembly header, its
    instances in ``order_index`` order, its mates in ``order_index`` order, and
    the ``doc_version`` the client echoes as its next ``expected_version``.
    """

    assembly: AssemblyResponse
    doc_version: int = Field(description="Echoed OCC token (== assembly.doc_version)")
    instances: list[InstanceResponse]
    mates: list[MateResponse]
    patterns: list[PatternResponse] = Field(
        default_factory=list["PatternResponse"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="The assembly's component patterns, in order (ASM-A3). "
        "Omitted while empty, so an assembly without patterns reads as before.",
    )
    mirrors: list[MirrorResponse] = Field(
        default_factory=list["MirrorResponse"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="The assembly's component mirrors, in order "
        "(ASM-MIRROR-COMPONENT). Omitted while empty.",
    )
    can_undo: bool = Field(
        description="True when an earlier history snapshot exists to restore "
        "(docs/design/undo-redo.md UR3) — lets the toolbar disable undo "
        "without a second call (the part tree's can_undo, applied here)"
    )
    can_redo: bool = Field(
        description="True when a later history snapshot exists to restore "
        "(the history cursor is below the ring's top)"
    )


class AssemblyUndoRedoRequest(BaseModel):
    """Restore the adjacent assembly history snapshot (undo-redo.md UR3).

    The assembly sibling of the part's
    :class:`~loft_wire.features.UndoRedoRequest`: undo/redo ARE document
    edits — each bumps ``doc_version`` under the same optimistic-concurrency
    guard as every other assembly write (stale → 422,
    ``stale_assembly_version``), and the response is the restored graph
    (instance/mate ids preserved VERBATIM — the load-bearing snapshot
    decision). At a boundary — undo at the ring's floor, redo at its top —
    the op is a CLEAN no-op, not an error: 200 with the current graph,
    version unchanged. ``can_undo``/``can_redo`` on
    :class:`AssemblyGraphResponse` let the UI disable the controls, so a
    click racing that state is harmless.
    """

    expected_version: int = Field(
        ge=0, description="Optimistic-concurrency guard (design §1.2)"
    )


class InstanceMutationResponse(BaseModel):
    """Result of a single-instance mutation: the instance + the new version."""

    instance: InstanceResponse
    doc_version: int


class MateMutationResponse(BaseModel):
    """Result of a single-mate mutation: the mate + the new version."""

    mate: MateResponse
    doc_version: int


# --- solve status + diagnosis (§2.4) --------------------------------------------
#
# THE boundary source of truth for the solve outcome (CLAUDE.md DRY rule): the
# geometry service's ``AssemblySolver`` (``geometry.assembly.protocol``) imports
# these back rather than defining a parallel copy, so the solver's status and the
# evaluation result's status are the SAME type. They mirror the sketch solver's
# ``SketchOverconstraintClass`` / ``SketchConstraintDiagnosis`` vocabulary so the
# UI and tests share one mental model across the 2D and 3D solvers (design §2.4).

#: Solve outcome, mirroring the sketch solver's status vocabulary (design §2.4).
#: Only ``conflicting`` / ``not_converged`` are fatal (a per-mate error at the
#: evaluation layer); ``under_constrained`` and ``over_constrained`` still return
#: a valid best-fit placement (an ungrounded assembly is a non-fatal
#: ``under_constrained`` by its 6 free rigid-body DOF, design §1.2).
AssemblySolveStatus = Literal[
    "well_constrained",
    "under_constrained",
    "over_constrained",
    "conflicting",
    "not_converged",
]

#: Over-constraint kind, mirroring ``SketchOverconstraintClass`` (design §2.4).
AssemblyOverconstraintClass = Literal["redundant", "conflicting"]


class AssemblySolveDiagnosis(BaseModel):
    """Structured diagnosis, mirroring ``SketchConstraintDiagnosis`` (design §2.4).

    Read by field, never a parsed message. ``remaining_dof`` is first-class for
    the under-constrained case; ``conflicting_mates`` / ``redundant_mates`` name
    offending mates by id for the over/conflict cases.
    """

    classification: AssemblyOverconstraintClass | None = Field(
        default=None,
        description="'redundant' (removable, still solves) or 'conflicting' "
        "(contradictory); None for a purely under-constrained diagnosis.",
    )
    remaining_dof: int = Field(
        default=0,
        ge=0,
        description="Degrees of freedom left free at the seed (0 = fully located).",
    )
    removable: bool = Field(
        default=False,
        description="True when the assembly still solves after removing the named "
        "redundant mates (the redundant case); False for a genuine conflict.",
    )
    conflicting_mates: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        description="Ids of mutually-unsatisfiable mates (conflicting case).",
    )
    redundant_mates: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        description="Ids of consistent-but-superfluous, removable mates.",
    )
    message: str = Field(description="Human-readable diagnosis.")
    suggested_fix: str | None = Field(
        default=None, description="Actionable hint, e.g. 'Remove mate <id>'."
    )


# --- §4 evaluation contract (documents → geometry → gateway → web) --------------
#
# Mirrors ``EvaluateTreeRequest`` / ``EvaluateTreeResult`` (feature-tree.md §4):
# one transport-agnostic request/response pair, pure pydantic (no kernel type
# crosses the boundary — CLAUDE.md). documents sends INTENT (each part's feature
# list + the mate graph), geometry is the sole evaluator, and the response is
# per-instance {content-addressed mesh + solved transform} + an analytic
# combined-property roll-up. The SOLVED transform is applied at RENDER time (a
# per-instance transform over a SHARED part mesh), never baked into the GLB
# (design §4) — two instances of one part share a single content-addressed mesh.


class EvaluatedMate(BaseModel):
    """One mate plus the persisted-row identity the solver + diagnosis need.

    ``mate_id`` names the mate in the diagnosis (offending / redundant sets) and
    in a per-mate resolution error; ``order_index`` fixes the deterministic
    processing order (design §2.2). ``mate`` is the discriminated
    :data:`Mate` union member. Mirrors :class:`MateResponse` minus the
    assembly id (the request already scopes one assembly).
    """

    mate_id: uuid.UUID = Field(description="Persisted mate id (names it in diagnosis)")
    order_index: int = Field(
        ge=0, description="Deterministic processing order (design §2.2)"
    )
    mate: Mate = Field(description="The mate (discriminated on `type`)")


class EvaluatedInstance(BaseModel):
    """One assembly instance as the evaluator sees it (design §4).

    ``part_key`` is the DEDUP key — ``f"{ref_document_id}@{version-or-tip}"`` —
    so two instances of the SAME part evaluate once and share one
    content-addressed mesh (the central perf win, design §4 step 1). ``features``
    is the part's ordered feature prefix (reuses the feature-tree §4 contract
    VERBATIM), so geometry stays the sole evaluator and documents sends intent,
    never a kernel body. ``placement`` is the authored seed pose the solver
    starts from; ``grounded`` fixes it at that pose (0 DOF — the solver anchor).
    """

    instance_id: uuid.UUID = Field(description="Instance identity (result keying)")
    part_key: str = Field(
        description="Dedup key f'{ref_document_id}@{version-or-tip}': instances "
        "sharing it evaluate once and share one content-addressed mesh (§4)"
    )
    name: InstanceName | None = Field(
        default=None,
        description="Human-readable instance name ('Bracket <1>'), threaded into "
        "the STEP export as the PRODUCT name so a Loft->STEP->Loft round trip "
        "preserves part identity instead of writing the instance UUID (FINDINGS "
        "#7). Optional: evaluate/interference ignore it; the export path falls "
        "back to the instance id when absent (a nameless request stays valid).",
    )
    features: list[EvaluatedFeatureInput] = Field(
        max_length=MAX_TREE_FEATURES,
        description="The part's ordered feature prefix (feature-tree §4 "
        "contract), bounded by MAX_TREE_FEATURES (work bound, audit G2)",
    )
    materials: MaterialAssignment | None = Field(
        default=None,
        description="The instanced PART's material assignment (docs/design/"
        "materials.md), forwarded verbatim into that part's evaluation so the "
        "assembly rolls up a real mass. Null = the part has no material, so it "
        "contributes no mass and the assembly total is null (never zero). Two "
        "instances share a part_key and therefore a part, so they share this.",
    )
    placement: Placement = Field(
        default=IDENTITY_PLACEMENT, description="Authored seed pose (§2.3)"
    )
    grounded: bool = Field(
        default=False,
        description="Fix this instance at its placement (0 DOF) — the solver "
        "anchor; an assembly with none grounded floats (under_constrained, §1.2)",
    )
    sub_assembly: "EvaluateAssemblyRequest | None" = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="Set when this instance is a RIGID SUB-ASSEMBLY: that "
        "assembly's own evaluation request (its instances and mates, nested to "
        "any depth). Geometry solves it in its own frame first, then places it "
        "as one rigid body (SolidWorks' rigid sub-assembly); its parts come back "
        "as occurrences (see `occurrence_id`). `features` is ignored and should "
        "be empty. Omitted for a part instance, so a request without "
        "sub-assemblies dumps exactly as before they existed.",
    )
    fastener: FastenerInfo | None = fastener_field()


class EvaluateAssemblyRequest(BaseModel):
    """Evaluate an assembly graph to solved placements + shared meshes (§4).

    A rigid sub-assembly rides NESTED (``EvaluatedInstance.sub_assembly``):
    geometry solves it in its own frame, then moves it as one body. A mate may
    name a part inside a sub-assembly by its occurrence id (``occurrence_id``).
    Deterministic (RESEARCH §9): the same request yields an identical
    result — bitwise-stable mesh ids AND solved transforms — in-process and
    across an interpreter restart.
    """

    assembly_id: uuid.UUID
    version: int = Field(description="Echoed back; cache/correlation key")
    instances: list[EvaluatedInstance] = Field(
        max_length=MAX_ASSEMBLY_INSTANCES,
        description="The assembly's instances (result order preserved), bounded "
        "by MAX_ASSEMBLY_INSTANCES (work bound, audit G2)",
    )
    mates: list[EvaluatedMate] = Field(
        default_factory=list["EvaluatedMate"],
        max_length=MAX_ASSEMBLY_MATES,
        description="The mate graph; processed in order_index order "
        "(determinism), bounded by MAX_ASSEMBLY_MATES (work bound, audit G2)",
    )
    linear_deflection: float = Field(
        default=DEFAULT_LINEAR_DEFLECTION,
        ge=MIN_LINEAR_DEFLECTION,
        description="Presentation tessellation parameter (mm), never persisted. "
        "Floored at MIN_LINEAR_DEFLECTION (work bound, audit G2).",
    )
    patterns: list[EvaluatedPattern] = Field(
        default_factory=list["EvaluatedPattern"],
        max_length=MAX_ASSEMBLY_PATTERNS,
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Component patterns (ASM-A3), expanded after the solve in "
        "order_index order. Omitted while empty, so a request without patterns "
        "dumps exactly as before they existed.",
    )
    mirrors: list[EvaluatedMirror] = Field(
        default_factory=list["EvaluatedMirror"],
        max_length=MAX_ASSEMBLY_MIRRORS,
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Component mirrors (ASM-MIRROR-COMPONENT), placed after the "
        "patterns in order_index order. Omitted while empty.",
    )

    @model_validator(mode="after")
    def _bounded_nesting(self) -> Self:
        """Sub-assemblies count toward the work bounds by what they PLACE: the
        part occurrences across every level (each one is evaluated, drawn and
        clash-checked) and the nesting depth (each level is a solve)."""
        leaves = count_leaf_instances(self.instances, self.patterns, self.mirrors)
        if leaves > MAX_ASSEMBLY_INSTANCES:
            raise ValueError(
                f"the assembly places {leaves} parts across its sub-assemblies; "
                f"at most {MAX_ASSEMBLY_INSTANCES} are allowed per request"
            )
        depth = assembly_depth(self.instances)
        if depth > MAX_ASSEMBLY_DEPTH:
            raise ValueError(
                f"sub-assemblies nest {depth} levels deep; at most "
                f"{MAX_ASSEMBLY_DEPTH} are allowed"
            )
        return self


def count_leaf_instances(
    instances: Sequence[EvaluatedInstance],
    patterns: Sequence[EvaluatedPattern] = (),
    mirrors: Sequence[EvaluatedMirror] = (),
) -> int:
    """How many PART occurrences *instances* place, through every sub-assembly,
    counting the copies of the linear and circular *patterns* (a hole-driven
    pattern's count is only known to geometry, which bounds it on expansion)
    and the twin each of the *mirrors* places per seed."""
    leaves: dict[uuid.UUID, int] = {}
    for instance in instances:
        if instance.sub_assembly is None:
            leaves[instance.instance_id] = 1
        else:
            sub = instance.sub_assembly
            leaves[instance.instance_id] = count_leaf_instances(
                sub.instances, sub.patterns, sub.mirrors
            )
    total = sum(leaves.values())
    for evaluated in patterns:
        copies = explicit_copies(evaluated.pattern) or 0
        for seed in evaluated.pattern.seed_instance_ids:
            total += copies * leaves.get(seed, 0)
    for mirrored in mirrors:
        for seed in mirrored.mirror.seed_instance_ids:
            total += leaves.get(seed, 0)
    return total


def assembly_depth(instances: Sequence[EvaluatedInstance]) -> int:
    """Levels of assembly *instances* spans: 1 with no sub-assembly."""
    deepest = 1
    for instance in instances:
        if instance.sub_assembly is not None:
            deepest = max(deepest, 1 + assembly_depth(instance.sub_assembly.instances))
    return deepest


EvaluatedInstance.model_rebuild()
EvaluateAssemblyRequest.model_rebuild()


class InstancePlacementResult(BaseModel):
    """One instance's evaluation output: its shared mesh + solved pose (§4).

    ``part_mesh_glb_id`` is a content address SHARED across every instance of a
    part (the dedup contract, §4/§6.4) — ``None`` only when the instance's part
    produced no body (``error`` then explains why). ``placement`` is the SOLVED
    world pose (the authored seed for a failed / un-solved instance).
    ``properties`` are the part's OWN mass properties (for BOM / inspection).
    ``error`` is a typed per-instance failure inside a 200 (design §4, mirroring
    feature-tree §4.3) — e.g. the part's failing feature error — never a 4xx.
    """

    instance_id: uuid.UUID
    part_mesh_glb_id: str | None = Field(
        description="Content-addressed shared part mesh (sha256:<hex>), or null "
        "when the part produced no body"
    )
    placement: Placement = Field(description="SOLVED world pose (seed if unsolved)")
    properties: ShapeProperties | None = Field(
        default=None, description="The part's own mass properties (BOM/inspection)"
    )
    error: FeatureError | None = Field(
        default=None,
        description="Typed per-instance failure inside a 200 (the part's failing "
        "feature error / no_body), never a transport 4xx (design §4)",
    )
    incomplete: FeatureError | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="Set when the part HAS a body but some of its features failed "
        "or wait for one that did (`part_incomplete`): the mesh, the properties "
        "and any file show the part without them. Omitted for a whole part.",
    )
    path: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="For a part placed inside a sub-assembly: the instance ids "
        "from the top-level sub-assembly instance down to this part instance, "
        "and `instance_id` is then the occurrence id of that path. Omitted for "
        "a part instanced directly in the assembly.",
    )
    pattern: PatternCopyRef | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="Set when this row is a copy placed by one of THIS "
        "assembly's component patterns (for a copy of a sub-assembly seed, on "
        "each of its parts). Omitted otherwise.",
    )
    mirror: MirrorCopyRef | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="Set when this row is a twin placed by one of THIS "
        "assembly's component mirrors (for a twin of a sub-assembly seed, on "
        "each of its parts). Omitted otherwise.",
    )


class SubAssemblyPlacement(BaseModel):
    """A top-level sub-assembly instance's SOLVED pose (the frame its parts
    move with)."""

    instance_id: uuid.UUID = Field(description="The sub-assembly instance")
    placement: Placement = Field(description="SOLVED world pose (seed if unsolved)")


class MateEvaluationError(BaseModel):
    """A per-mate resolution failure inside a 200 (design §4).

    A mate whose geometry could not be resolved against the evaluated bodies —
    ``subshape_unresolved`` / ``subshape_ambiguous`` (from the reused stage-1
    resolver, #3's chained error) or a reference to an unavailable instance — is
    reported here and DROPPED from the solve (the assembly still renders every
    instance it can place, degrading to under-constrained rather than failing
    the whole evaluation, design §4). A CONFLICTING (unsatisfiable) mate is not
    here — it is named in :attr:`AssemblySolveDiagnosis.conflicting_mates`.
    """

    mate_id: uuid.UUID
    error: FeatureError = Field(description="Typed per-mate failure (code + message)")


class SubAssemblyFault(BaseModel):
    """A sub-assembly occurrence whose OWN mates or patterns did not hold.

    A rigid sub-assembly is solved in its own frame, so the containing
    assembly's ``status``, ``diagnosis`` and ``mate_errors`` speak of its own
    mates only. Its parts are misplaced all the same when a mate inside it is
    dropped or cannot be met, so each such sub-assembly is listed, at any depth
    (ASM-SUB-MATE-ERRORS). A free or redundant one is not a fault.
    """

    path: list[uuid.UUID] = Field(
        min_length=1,
        description="Instance ids from the top-level sub-assembly instance down "
        "to the faulty one",
    )
    status: AssemblySolveStatus = Field(description="That sub-assembly's own solve")
    conflicting_mates: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        description="Its mutually-unsatisfiable mates",
    )
    mate_errors: list[MateEvaluationError] = Field(
        default_factory=list["MateEvaluationError"],
        description="Its mates that did not resolve and were dropped",
    )
    pattern_errors: list[PatternCount] = Field(
        default_factory=list["PatternCount"],
        description="Its component patterns that placed nothing, and why",
    )


class InstanceEvaluationError(BaseModel):
    """A per-instance evaluation failure inside a 200, keyed by instance (design §4).

    The instance analog of :class:`MateEvaluationError`: an instance whose part
    produced no body (its failing feature error, or an honest ``no_body``) is
    reported here and DROPPED from the placed set, so the assembly still renders /
    projects every instance it can (degrading rather than failing whole, design §4).
    Distinct from :class:`InstancePlacementResult.error` (which folds the same
    failure into a per-instance mesh+placement row): this is the lean {instance, error}
    shape a consumer that carries no mesh — e.g. an assembly DRAWING projection — needs,
    mirroring ``MateEvaluationError``'s lean {mate, error}.
    """

    instance_id: uuid.UUID
    error: FeatureError = Field(
        description="Typed per-instance failure (the part's failing feature error / "
        "no_body)"
    )


class EvaluateAssemblyResult(BaseModel):
    """Per-instance shared-mesh + solved transform, plus the analytic roll-up (§4).

    The output is per-instance ``{content-addressed mesh, solved transform}``,
    NOT a baked combined GLB (design §4): the viewport instances the shared part
    meshes with the solved transforms (r3f instancing). ``properties`` /
    ``bounding_box`` are a closed-form roll-up over instances (Σ volumes,
    mass-weighted centroid, transformed-bbox union — no re-meshing, no boolean),
    ``None`` when no instance produced a body. A feature/mate failure is a 200
    with typed per-entry errors; the envelope stays reserved for
    transport/validation failures (design §4).
    """

    assembly_id: uuid.UUID
    version: int
    instances: list[InstancePlacementResult] = Field(
        description="One row per placed part, in request order; a sub-assembly "
        "contributes a row per part inside it (with a `path`), depth first"
    )
    status: AssemblySolveStatus = Field(description="Assembly-level solve outcome")
    diagnosis: AssemblySolveDiagnosis | None = Field(
        default=None,
        description="Remaining DOF + offending mate ids; None for a clean "
        "well_constrained solve (design §2.4)",
    )
    mate_errors: list[MateEvaluationError] = Field(
        default_factory=list["MateEvaluationError"],
        description="Per-mate resolution failures (dropped from the solve, §4)",
    )
    properties: ShapeProperties | None = Field(
        default=None, description="Combined assembly mass properties (roll-up, §4)"
    )
    bounding_box: BoundingBox | None = Field(
        default=None, description="Combined assembly AABB (transformed-bbox union)"
    )
    joint_states: list[JointState] = Field(
        default_factory=list["JointState"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Solved position of each joint mate. Omitted while empty, "
        "so an assembly without joints dumps exactly as before joints existed.",
    )
    sub_assemblies: list[SubAssemblyPlacement] = Field(
        default_factory=list["SubAssemblyPlacement"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Solved pose of each top-level sub-assembly instance; its "
        "parts are in `instances` with a `path`. Omitted while empty.",
    )
    sub_assembly_faults: list[SubAssemblyFault] = Field(
        default_factory=list["SubAssemblyFault"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Sub-assemblies, at any depth, whose own mates or "
        "patterns failed: `status` and `mate_errors` cover this assembly's own "
        "mates only, so a `well_constrained` assembly with an entry here is not "
        "sound. Omitted while empty.",
    )
    pattern_states: list[PatternCount] = Field(
        default_factory=list["PatternCount"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Each component pattern of this assembly: how many it "
        "placed per seed, or why it placed none. Omitted while empty.",
    )
    mirror_states: list[MirrorState] = Field(
        default_factory=list["MirrorState"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Each component mirror of this assembly: the twins it "
        "placed, which copies are not mirror images, or why it placed none. "
        "Omitted while empty.",
    )
    in_context: list[InContextStatus] = Field(
        default_factory=list["InContextStatus"],
        max_length=MAX_IN_CONTEXT_LINKS,
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Each in-context link whose context is this assembly "
        "(ASM-A3-IN-CONTEXT): resolved, or why not. The meshes above already "
        "use the resolved values. Omitted while empty.",
    )
    omitted: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="The parts that produced no body, by part, with how many "
        "occurrences each — exactly those an export of this assembly leaves out "
        "(ASM-FAILED-PART-API). Omitted when every occurrence has a body.",
    )
    incomplete: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="The parts that are placed WITHOUT some of their features, "
        "which failed, by part, with how many occurrences each. Omitted when "
        "every placed part is whole.",
    )


class AssemblyExtentsResponse(BaseModel):
    """How big is this assembly, SOLVED — the one number a sheet needs (§4).

    The projection of :class:`EvaluateAssemblyResult` down to the question a
    caller who only has an ``assembly_id`` can otherwise not ask: a drawing
    fitting its scale, a sheet sizing its cells, a viewport framing a camera.
    Served by ``GET /api/v1/assemblies/{assembly_id}/extents`` on the gateway,
    which resolves the graph through documents and solves it through geometry —
    the assembly twin of the ``bounding_box`` a part caller reads off
    ``POST /parts/{id}/evaluate``.

    **The extents are of the SOLVED compound, and that is the whole point.**
    ``bounding_box`` is the roll-up over the instances' MATE-SOLVED world poses,
    never their authored seeds; on an assembly whose instances were seeded apart
    and then mated the two differ by however far the solver moved things, which
    is exactly the error that makes an unfitted assembly sheet overflow its
    frame. ``None`` means no instance produced a body (nothing to fit), never
    zero.

    ``status`` travels with the numbers because an under-constrained or
    conflicting solve still returns a best-fit placement (§2.4) — the extents
    are then honest about a pose the solver chose rather than one the mates
    determined, and a caller may want to say so rather than silently scale to
    it. Deliberately NOT carried: per-instance meshes, placements and mass
    properties, all of which the caller with a real assembly graph in hand
    already gets from ``POST /api/v1/geometry/assembly/evaluate``.
    """

    assembly_id: uuid.UUID
    version: int = Field(
        description="The assembly's `doc_version` the extents were solved from "
        "(cache/correlation key — a later edit bumps it)"
    )
    bounding_box: BoundingBox | None = Field(
        description="World-mm AABB of the SOLVED compound (union of each "
        "instance's part bbox at its solved pose); null when no instance "
        "produced a body"
    )
    status: AssemblySolveStatus = Field(
        description="The solve these extents came out of. Anything other than "
        "`well_constrained` means the poses are a best fit, not a determined "
        "result (§2.4)"
    )
    conflicting_mates: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Ids of mutually-unsatisfiable mates (the solve's "
        "`diagnosis.conflicting_mates`). Omitted while empty. A drawing of this "
        "assembly reads it, with `mate_errors`, to say its parts are not where "
        "the mates put them.",
    )
    mate_errors: list[MateEvaluationError] = Field(
        default_factory=list["MateEvaluationError"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Mates the solve could not resolve and dropped, as on "
        "EvaluateAssemblyResult. Omitted while empty, so a solve that honored "
        "every mate dumps exactly as before either field existed.",
    )
    sub_assembly_faults: list[SubAssemblyFault] = Field(
        default_factory=list["SubAssemblyFault"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Sub-assemblies whose own mates or patterns failed, as "
        "on EvaluateAssemblyResult. Omitted while empty.",
    )
    pattern_errors: list[PatternCount] = Field(
        default_factory=list["PatternCount"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="This assembly's component patterns that placed nothing, so "
        "their copies are in no view. Omitted while empty.",
    )
    omitted: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="The parts that produced no body, as on "
        "EvaluateAssemblyResult. A drawing of this assembly reads it to say "
        "which parts its views leave out. Omitted when every part built.",
    )
    incomplete: OmittedOccurrences | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="The parts drawn without some of their features, as on "
        "EvaluateAssemblyResult. Omitted when every drawn part is whole.",
    )


# --- §interference contract (documents → geometry → gateway → web) --------------
#
# The clash-detection sibling of the evaluate contract: the SAME
# ``EvaluateAssemblyRequest`` graph (so an assembly that evaluates can always be
# checked — the ShapeRequest → derived-request discipline), run through the
# identical solve, then a pairwise B-rep intersection over the solved
# world-placed instance bodies. Pure pydantic — the clash list is plain
# floats/uuids, no kernel type crosses the boundary (CLAUDE.md). Never-500: a
# bad part/mate/solve is the same typed status/diagnosis as ``evaluate_assembly``
# with an empty (or partial) clash list, never a 4xx/5xx (design §4).


class ClashPair(BaseModel):
    """One interfering instance pair + the volume of their B-rep overlap (§4).

    ``instance_a`` / ``instance_b`` are the two clashing instances — reported as
    an UNORDERED pair exactly once (``instance_a`` precedes ``instance_b`` in the
    request's instance order, so the same physical clash is never double-listed).
    ``overlap_volume_mm3`` is the exact volume of the solved-world intersection
    solid (``BRepAlgoAPI_Common``), always positive and above the kernel-tolerance
    floor (a merely-touching, coincident-face pair reports NO clash, §4).

    ``unresolved`` distinguishes a MEASURED clash from one the kernel boolean
    could not resolve. The exact intersection can *fail* on two deeply
    interpenetrating solids (an OCCT robustness limit that shares an exception
    surface with a harmless grazing degeneracy); reporting such a pair as "clear"
    would be a dangerous false negative for a collision check, so when the boolean
    fails but the two solved-world bounding boxes overlap, the pair is surfaced as
    ``unresolved: true`` for the user to inspect. For an unresolved pair
    ``overlap_volume_mm3`` is a COARSE magnitude hint (the overlapping-AABB volume,
    which bounds the true overlap from above), NOT an exact clash volume. A normal
    measured clash carries ``unresolved: false`` (the default) and an exact volume.
    """

    instance_a: uuid.UUID = Field(description="First clashing instance (request order)")
    instance_b: uuid.UUID = Field(
        description="Second clashing instance (later in request order)"
    )
    overlap_volume_mm3: float = Field(
        ge=0.0,
        description="Overlap magnitude (mm³): the EXACT intersection-solid volume "
        "for a measured clash (above the kernel-tolerance floor), or — when "
        "`unresolved` — the coarse overlapping-AABB volume as a hint",
    )
    unresolved: bool = Field(
        default=False,
        description="True when the exact B-rep boolean FAILED but the two "
        "solved-world bounding boxes overlap, so a real interference is possible "
        "but could not be measured — surfaced for inspection, never reported as "
        "clear. False (default) for a normally-measured clash.",
    )


class InterferenceResult(BaseModel):
    """Pairwise clash list over a solved assembly's instances (§4).

    The output of ``POST /api/v1/assembly/interference``: the SAME solve as
    ``evaluate_assembly`` (so ``status`` / ``diagnosis`` / ``mate_errors`` carry
    the identical solve context — why the instances sit where they do), plus the
    ``clashes`` — every unordered instance pair whose solved-world part bodies
    interfere with non-trivial volume. A non-overlapping assembly is
    ``clashes: []``. Deterministic (RESEARCH §9): the pairwise scan runs in a
    fixed request-instance order over the BLAS-pinned solve, so identical graphs
    yield an identical clash list. A bad part/mate/solve is a typed per-entry
    error or a non-``well_constrained`` status inside a 200 (never a 4xx/5xx),
    consistent with ``evaluate_assembly``; the envelope stays reserved for
    transport/validation failures of the call itself.
    """

    assembly_id: uuid.UUID
    version: int
    clashes: list[ClashPair] = Field(
        description="Interfering instance pairs (request-order, each pair once); "
        "empty for a clash-free assembly. Includes any `unresolved` pairs whose "
        "exact boolean failed but whose bounding boxes overlap (surfaced, not "
        "hidden as clear)."
    )
    engagements: list[ClashPair] = Field(
        default_factory=list[ClashPair],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Threaded engagements (ASM-FASTENER-CLASH): a library "
        "fastener's thread in the hole tapped for it, or in its nut. Intended, "
        "so never in `clashes`. Omitted while empty.",
    )
    status: AssemblySolveStatus = Field(description="Assembly-level solve outcome")
    diagnosis: AssemblySolveDiagnosis | None = Field(
        default=None,
        description="Remaining DOF + offending mate ids; None for a clean "
        "well_constrained solve (design §2.4)",
    )
    mate_errors: list[MateEvaluationError] = Field(
        default_factory=list["MateEvaluationError"],
        description="Per-mate resolution failures (dropped from the solve, §4)",
    )


# --- assembly export contract (documents → geometry → gateway → web) ------------
#
# The interop sibling of the part-level ``ExportRequest`` (schemas.geometry): the
# SAME evaluate-assembly graph, exported to ONE multi-instance CAD file instead of
# per-instance meshes. Reuses ``EvaluateAssemblyRequest`` VERBATIM (the solver runs
# the identical pipeline) and only adds the export ``format`` + the STL faceting
# knob, so a request that evaluates can always be exported (the ShapeRequest →
# ExportRequest discipline, applied to assemblies). STEP writes AP214 product
# structure — each instance is a named PRODUCT at its SOLVED world placement
# (RESEARCH §10/§11); STL bakes the placements into one faceted compound.


class ExportAssemblyRequest(EvaluateAssemblyRequest):
    """Evaluate an assembly graph and export it as one multi-instance CAD file.

    Extends :class:`EvaluateAssemblyRequest` (the solver runs the identical
    evaluate pipeline — same solved world placements), adding only the export
    ``format`` and the STL faceting parameter. STEP exports the exact B-rep as
    **AP214 product structure**: every instance that produced a body becomes a
    named PRODUCT positioned at its SOLVED world placement, so a downstream tool
    (or a re-import) recovers each part traceable to its instance. The three
    mesh formats bake the solved placements in, and differ in how much of the
    structure survives: **3MF keeps one NAMED OBJECT per instance** (the closest
    a mesh format gets to the STEP product structure), while STL and GLB flatten
    to a single faceted compound. Byte-deterministic for identical requests
    (RESEARCH §9): the STEP creation timestamp is pinned kernel-side, the
    assembly's per-occurrence ids are canonicalized, and 3MF's per-object UUIDs
    are pinned, so the same graph in yields identical bytes out, in-process and
    across an interpreter restart.
    """

    format: ExportFormat = Field(description=EXPORT_FORMAT_DESCRIPTION)
    angular_deflection: float = Field(
        default=DEFAULT_ANGULAR_DEFLECTION,
        ge=MIN_ANGULAR_DEFLECTION,
        description="Facet angular deflection (rad) between adjacent segments "
        f"for STL and 3MF; {MESH_QUALITY_NOTE}, and fixed service-wide for "
        "GLB. Floored at MIN_ANGULAR_DEFLECTION (work bound, audit G2).",
    )
    name: DocumentName | None = Field(
        default=None,
        description="The assembly's human-readable document name. Names the "
        "exported STEP's ROOT PRODUCT and the download filename; omitted / null "
        "falls back to the assembly id. Export-only (see DocumentName): a name "
        "must never be an input to the solve.",
    )
    part_appearances: list[PartAppearances] = Field(
        default_factory=list[PartAppearances],
        max_length=MAX_ASSEMBLY_INSTANCES,
        exclude_if=lambda entries: not entries,
        description="The colors of the parts (APPEARANCE-ASSEMBLY-MIXED), one "
        "entry per part_key, at any depth. Parts left out carry no color. The "
        "gateway fills it in from the stored parts when it is omitted.",
    )


def assembly_export_root_name(request: ExportAssemblyRequest) -> str:
    """The name the exported STEP's ROOT PRODUCT carries.

    The assembly-level twin of the instance names already in the file (audit
    N4/#7): before this, every assembly export was ``PRODUCT('<assembly uuid>')``
    at the root, so a receiving shop could read the components and not the thing
    they add up to. Falls back to the assembly id, which is at least unique.
    """
    return request.name if request.name is not None else str(request.assembly_id)


def assembly_export_filename(request: ExportAssemblyRequest) -> str:
    """Deterministic download filename for an assembly export (Content-Disposition).

    Named after the ASSEMBLY (``motor-mount-assembly.step``) when the request
    carries the document name. The fallback is ``assembly-<id>.<format>``, NOT
    the old constant ``assembly.<format>``: that named every assembly's download
    identically, so exporting two of them silently overwrote the first (audit
    N4). Shares the one slug rule with the part and drawing downloads
    (:func:`~loft_wire.features.document_slug`).
    """
    slug = document_slug(request.name) if request.name is not None else ""
    return f"{slug or f'assembly-{request.assembly_id}'}.{request.format}"
