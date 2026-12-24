"""Sketch DTOs — 2D entities, constraints, and the solved-sketch result.

Single source of truth (CLAUDE.md DRY rule) for the sketch shapes that cross
service boundaries, moved here from ``geometry.sketch.schemas`` by the
"Sketch model + solver API" item exactly as that module's docstring promised:
the documents service persists these shapes inside sketch feature params
(:mod:`loft_wire.features`), the geometry service solves them, and
``just gen`` exports them to ``packages/contracts`` / ``packages/ts-client``.
Pure pydantic models: no kernel (OCP/build123d) and no solver (planegcs)
types appear here.

Shapes follow the feature-tree design (docs/design/feature-tree.md §2.4/§6):
entities carry **sketch-local string ids** (``"e1"``, ``"e2"``, …) that
topological-naming selectors will address later, and the solved result is
the payload the ``FeatureResult.data`` extension (feature-tree §7.10)
returns per sketch feature.

Units: millimetres, matching the persisted feature params
(``loft_wire.geometry`` convention — units are fixed per field, never
tagged per value). Coordinates are 2D in the sketch plane; mapping the plane
into 3D is the sketch *feature's* job, not the solver's.
"""

import re
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, Field, model_validator

from loft_wire.in_context import InContextLink
from loft_wire.signatures import EdgeSubshapeRef

#: Sketch-local entity id — unique within one sketch, stable across edits.
EntityId = Annotated[
    str, Field(min_length=1, description="Sketch-local entity id, e.g. 'e1'")
]

# --- Per-request work bounds (engineering audit 2026-07-24 G2) -------------------
#
# The rate limiter caps request FREQUENCY; these constants cap the WORK one
# sketch definition / edit request can demand of the solver and the stateless
# edit ops. Sized an order of magnitude beyond any real sketch (the golden
# suite's densest sketches run tens of entities) so no user feels them, while
# an attacker cannot peg a worker with one request. Over-bound is a typed 422
# at parse, never a solver blow-up.

#: Ceiling on entities in one sketch (definition or stateless edit request).
#: Constraint-solve cost grows superlinearly with system size; a real
#: fully-dimensioned production sketch runs tens-to-low-hundreds of entities,
#: so 2000 is far beyond legitimate use.
MAX_SKETCH_ENTITIES = 2000

#: Ceiling on constraints in one sketch — sized at 2x the entity ceiling
#: (a fully-constrained sketch carries a low single-digit multiple of
#: constraints per entity; 2x entities matches the mates-per-instance posture
#: of MAX_ASSEMBLY_MATES).
MAX_SKETCH_CONSTRAINTS = 4000

#: Ceiling on one spline's fit points. Each fit point is an interpolation
#: condition on the B-spline build (and a potential solver point); real design
#: splines use a handful-to-dozens of fit points, so 500 is generous.
MAX_SPLINE_POINTS = 500


class Point2D(BaseModel):
    """A point in sketch-plane coordinates (mm)."""

    x: float
    y: float


# ---------------------------------------------------------------------------
# Entities
# ---------------------------------------------------------------------------


def _absent(value: object) -> bool:
    """``exclude_if``: an unset additive field is not serialized, so a dumped
    entity or constraint (the stored row, the rebuild-cache key) is
    byte-for-byte what it was before the field existed."""
    return value is None


class SketchProjection(BaseModel):
    """The body edge a projected entity is linked to (SKETCH-PROJECT-EDGES).

    Fusion 360's Project and SolidWorks' Convert Entities: the entity is the
    edge seen from the sketch plane, and it follows the edge when the body
    changes. ``edge`` is the same stage-1 :class:`EdgeSubshapeRef` a picked
    fillet edge stores; its ``feature_id`` is a feature dependency of the
    sketch. The entity's own coordinates are the last good projection, so a
    sketch whose edge no longer resolves keeps them, as Fusion does. The
    solver holds a projected entity fixed (0 DOF).

    Exactly one of ``edge`` and ``in_context`` is set. ``in_context`` links the
    entity to an edge of ANOTHER component of an assembly (ASM-A3-IN-CONTEXT,
    :class:`~loft_wire.in_context.InContextLink`); it names no feature of this
    part, so it adds no feature dependency.
    """

    edge: EdgeSubshapeRef | None = Field(
        default=None,
        exclude_if=_absent,
        description="The edge of this part's body (Project). Absent on an "
        "in-context projection.",
    )
    in_context: InContextLink | None = Field(
        default=None,
        exclude_if=_absent,
        description="The edge of another component of an assembly (Edit in "
        "Place). Absent on a same-part projection.",
    )

    @model_validator(mode="after")
    def _one_source(self) -> "SketchProjection":
        if (self.edge is None) == (self.in_context is None):
            raise ValueError(
                "A projection names either a body edge or an in-context edge"
            )
        return self


class SketchEntityBase(BaseModel):
    """Fields shared by every sketch entity: identity and the construction flag.

    ``construction`` marks **reference-only** geometry — centerlines, symmetry
    axes, diagonals. A construction entity participates fully in the constraint
    solve (it can be constrained to/from, and other geometry can reference it),
    but it is **excluded** from the closed-wire profile that body-affecting
    features (extrude, revolve, …) consume to build a solid. Marking a *real*
    profile edge construction therefore opens the loop — the profile check
    fails ``profile_not_closed``, which is the correct CAD semantics.

    Additive optional field (docs/design/feature-tree.md §1.3 — additive
    optional fields do **not** bump ``param_version``): sketches persisted
    before this field lack the key and read as ``construction=False`` via the
    pydantic default, so the upcast is the identity and totality holds (no
    stored sketch becomes unreadable).
    """

    id: EntityId
    construction: bool = Field(
        default=False,
        description=(
            "Reference-only geometry (centerlines, symmetry/mirror axes, "
            "diagonals): solves and can be constrained/referenced, but is "
            "excluded from the profile that gates extrude/revolve. Absent in "
            "pre-construction-field sketches, which read as False."
        ),
    )
    projection: SketchProjection | None = Field(
        default=None,
        exclude_if=_absent,
        description=(
            "The body edge this entity is projected from (Project / Convert "
            "Entities). Set, the entity is fixed and follows the edge on a "
            "rebuild; its coordinates are the last good projection. Every kind "
            "but a point. Absent on unlinked entities."
        ),
    )

    #: Whether this kind may carry a ``projection``: a body edge projects to a
    #: line, an arc, a circle or (an ellipse, a B-spline) a fitted spline.
    projectable: ClassVar[bool] = False

    @model_validator(mode="after")
    def _projection_is_a_curve(self) -> "SketchEntityBase":
        if self.projection is not None and not self.projectable:
            raise ValueError("A point cannot be projected")
        return self


class SketchPoint(SketchEntityBase):
    """A free point (construction geometry, arc centers to snap to, …)."""

    kind: Literal["point"]
    position: Point2D


class SketchLine(SketchEntityBase):
    """A line segment between two endpoints."""

    projectable: ClassVar[bool] = True

    kind: Literal["line"]
    start: Point2D
    end: Point2D


class SketchCircle(SketchEntityBase):
    """A full circle."""

    projectable: ClassVar[bool] = True

    kind: Literal["circle"]
    center: Point2D
    radius: float = Field(gt=0, description="Radius (mm)")


class SketchArc(SketchEntityBase):
    """A circular arc traversed **counterclockwise** from start to end.

    The radius is implied by ``|start - center|``; the solver keeps start and
    end on the circle (they may move to satisfy constraints).
    """

    projectable: ClassVar[bool] = True

    kind: Literal["arc"]
    center: Point2D
    start: Point2D
    end: Point2D


class SketchSpline(SketchEntityBase):
    """A smooth **fit-point** curve — a C2 B-spline interpolating ``points``.

    The free-form/organic profile entity (the last hard Sketching capability
    gap): the curve passes **through** every fit point in order (an *interpolating*
    B-spline, OCCT ``GeomAPI_Interpolate`` via ``Edge.make_spline``), so a closed
    profile wire containing a spline edge can extrude/revolve. ``points`` are the
    ordered fit points (mm, sketch-plane); **at least two** are required (two fit
    points degenerate to a straight interpolant — still valid). Consecutive fit
    points must be distinct; a coincident pair is a degenerate spline the profile
    builder rejects (``profile_not_closed``, like the degenerate-arc precedent).

    Additive optional-free field-set (docs/design/feature-tree.md §1.3): this is
    a NEW entity **kind**, not a changed field. Persisted sketches are unaffected
    — the discriminated ``SketchEntity`` union keys on ``kind``, and no existing
    sketch carries ``kind: "spline"``, so every stored sketch still parses to the
    exact same entity it did before (totality holds; ``param_version`` unchanged).

    **Solver interaction — constrainable FIT POINTS (v1.1).** planegcs still has
    no spline *primitive*, so the CURVE itself carries no tangent/curvature
    constraints. What v1.1 adds is that each fit point is addressable as a solver
    point: a constraint may name it ``{"entity": <spline id>, "point": "fitN"}``
    (:data:`SplineFitPointName`), and the solver adds THAT fit point to the
    constraint system so it takes the point-level constraints any other point can
    (coincident, fixed, symmetric — and, via a coincident-linked line, distance /
    horizontal / vertical). After the solve the spline is rebuilt through the
    solved fit-point positions, so it reshapes to satisfy its constraints.

    A fit point contributes DOF **only when constrained**: a fit point no
    constraint references is left out of the constraint system entirely, so an
    UNCONSTRAINED spline still solves as fixed geometry (zero added DOF, fit
    points preserved bitwise) exactly as before. A reference to an out-of-range
    fit index (``"fit9"`` on a 3-point spline) is a malformed definition
    (``SketchDefinitionError``), like any unknown-point reference.

    **Spline tangency stays DEFERRED (honest limit):** a common tangent between a
    spline and its neighbouring edge (curvature-continuity at a fit point) needs a
    native spline primitive in the solver and is not offered here — only fit-point
    *position* constraints are. It remains behind the ``SketchSolver`` protocol
    for a future solver (or a planegcs spline extension).
    """

    projectable: ClassVar[bool] = True

    kind: Literal["spline"]
    points: list[Point2D] = Field(
        min_length=2,
        max_length=MAX_SPLINE_POINTS,
        description=(
            "Ordered fit points (mm) the curve interpolates through; at least "
            "two, at most MAX_SPLINE_POINTS (work bound, audit G2). "
            "Consecutive points must be distinct (a coincident pair is a "
            "degenerate spline, rejected at profile build)."
        ),
    )
    tangents: list[Point2D] | None = Field(
        default=None,
        min_length=2,
        max_length=2,
        exclude_if=_absent,
        description=(
            "The curve's directions (any length) at its first and last point. "
            "Set on a FITTED spline: a projected ellipse or B-spline edge, or "
            "the offset of one, whose points lie on that curve and are dense "
            "enough to hold it to 1e-7 mm. The kernel then clamps the ends "
            "to these directions. Its ends are named 'start' and 'end'. Absent "
            "on a drawn spline, which keeps its free ends."
        ),
    )

    @model_validator(mode="after")
    def _tangents_have_directions(self) -> "SketchSpline":
        if any(t.x == 0.0 and t.y == 0.0 for t in self.tangents or ()):
            raise ValueError("A spline's end tangent cannot be zero")
        return self


SketchEntity = Annotated[
    SketchPoint | SketchLine | SketchCircle | SketchArc | SketchSpline,
    Field(discriminator="kind"),
]


# ---------------------------------------------------------------------------
# Constraints
# ---------------------------------------------------------------------------

#: Named point of an entity. ``position`` addresses a point entity; ``start``/
#: ``end`` address line and arc endpoints; ``center`` addresses circle and arc
#: centers. These are the FIXED, named points every non-spline entity kind owns.
NamedPointName = Literal["start", "end", "center", "position"]

#: A spline's Nth **fit point**, addressed positionally: ``"fit0"`` is the first
#: fit point, ``"fit1"`` the second, … Zero-based, no leading zeros (``"fit00"``
#: / ``"fit01"`` are rejected). A spline has as many fit points as it has
#: ``points`` (:class:`SketchSpline`), so — unlike the fixed named points above —
#: the valid set is data-dependent and cannot be a closed ``Literal``. The index
#: is therefore bounds-checked against the target spline's fit-point count at
#: SOLVE time (an out-of-range ``"fit9"`` on a 3-point spline resolves to no
#: solver point → ``SketchDefinitionError``, the same clean malformed-reference
#: path as an unknown entity id), not by this per-field pattern, which cannot see
#: the referenced entity.
SplineFitPointName = Annotated[
    str,
    Field(
        pattern=r"^fit(?:0|[1-9][0-9]*)$",
        description="A spline fit point by zero-based index, e.g. 'fit0'.",
    ),
]

#: One point of one entity: either a fixed named point (:data:`NamedPointName`)
#: or a spline fit point (:data:`SplineFitPointName`). The fit-point form is
#: ADDITIVE (docs/design/feature-tree.md §1.3 — NO ``param_version`` bump): no
#: constraint persisted before splines became constrainable carries a ``"fit*"``
#: reference, so every existing line/circle/arc/point ref parses to the exact
#: same shape it did before (totality holds).
PointName = NamedPointName | SplineFitPointName

_FIT_POINT_RE = re.compile(r"^fit(0|[1-9][0-9]*)$")


def spline_fit_index(point: str) -> int | None:
    """Zero-based fit-point index a :data:`PointName` addresses, or ``None``.

    ``None`` for a fixed named point (``"start"``/``"end"``/``"center"``/
    ``"position"``); an ``int`` for a spline fit reference (``"fit0"`` → ``0``).
    The bounds check against a spline's actual fit-point count is the solver's
    job (this only decodes the index from the name).
    """
    match = _FIT_POINT_RE.match(point)
    return int(match.group(1)) if match else None


class EntityPointRef(BaseModel):
    """Names one point of one entity, e.g. ``{"entity": "e1", "point": "end"}``.

    ``point`` is a fixed named point (``start``/``end``/``center``/``position``)
    for a line/arc/circle/point entity, or a spline fit point (``"fit0"``,
    ``"fit1"``, …) for a :class:`SketchSpline` — a constraint addresses a
    spline's Nth fit point exactly as it addresses a line's endpoint. A
    spline's ``start`` and ``end`` name its first and last fit point.
    """

    entity: EntityId
    point: PointName


class CoincidentConstraint(BaseModel):
    """Two named points share a location.

    With ``b_sharp`` set, ``b`` is an end of a line a fillet or chamfer trimmed
    and ``a`` sits at the **virtual sharp** instead: where ``b.entity`` and
    ``b_sharp`` meet. It keeps a centre rectangle's diagonals on its corners
    after they are rounded, as SolidWorks does.
    """

    kind: Literal["coincident"]
    a: EntityPointRef
    b: EntityPointRef
    b_sharp: EntityId | None = Field(
        default=None,
        exclude_if=_absent,
        description="Join `a` to the virtual sharp of the line `b.entity` and "
        "this line (where the two meet), not to `b` itself. Absent = to `b`.",
    )

    @model_validator(mode="after")
    def _sharp_is_a_corner(self) -> "CoincidentConstraint":
        if self.b_sharp is None:
            return self
        if self.b_sharp == self.b.entity:
            raise ValueError("A virtual sharp is where TWO different lines meet")
        if self.a.entity in (self.b.entity, self.b_sharp):
            raise ValueError("A line's own end is always on the line")
        if self.b.point not in ("start", "end"):
            raise ValueError("A virtual sharp stands in for a line's start or end")
        return self


class HorizontalConstraint(BaseModel):
    """A line is parallel to the sketch X axis."""

    kind: Literal["horizontal"]
    entity: EntityId


class VerticalConstraint(BaseModel):
    """A line is parallel to the sketch Y axis."""

    kind: Literal["vertical"]
    entity: EntityId


#: A dimension's optional reference NAME — a stable handle another dimension's
#: expression can reference (name ``"width"`` → ``height`` carries
#: ``expression="width/2"``). Identifier-like (a letter or underscore, then
#: letters/digits/underscores); uniqueness within a sketch is enforced on
#: :class:`SketchDefinition` (a per-field pattern cannot see its siblings).
DimensionName = Annotated[
    str,
    Field(
        pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        description="Dimension reference name: identifier-like, unique per sketch.",
    ),
]


class DimensionConstraint(BaseModel):
    """Shared fields of a **dimension** (distance, radius, angle, …): the
    optional expression, the optional reference name, and the driving/driven
    flag. The VALUE itself lives on the subclass, because dimensions do not all
    speak the same unit — see :attr:`value`.

    A dimension's value is EITHER a literal (``value_mm`` on a
    :class:`LinearDimensionConstraint`, ``value_deg`` on an
    :class:`AngleConstraint`) OR a math ``expression`` over other dimensions'
    names; when ``expression`` is present it SUPERSEDES the literal (which then
    holds the last resolved value, kept for display before the next solve).
    ``name`` gives the dimension a stable handle other expressions can
    reference. ``driving`` distinguishes a DRIVING dimension (its value is fed
    to the solver) from a DRIVEN one (excluded from the constraint system; its
    value is measured back from the solved geometry for read-only display — the
    solver never sees it, so it cannot over-constrain).

    Additive optional fields (docs/design/feature-tree.md §1.3 — NO
    ``param_version`` bump): a dimension persisted before these fields lacks the
    keys and reads as ``expression=None``, ``name=None``, ``driving=True`` — a
    plain literal driving dimension, exactly its former meaning. Totality holds:
    every stored sketch still parses and, since a literal driving dimension
    feeds the solver its value unchanged, solves byte-identically.

    **Why the value is not on this base.** A distance and a radius are lengths
    in mm; an angle is degrees. Carrying an angle in a field called ``value_mm``
    would hand every consumer a number whose name lies about its unit — the
    class of defect that produced a "12 mm dimension on an 8 mm line"
    (docs/AUDIT-ENGINEERING.md Pass 8 N1) in a different disguise. Instead each
    subclass declares its own unit-named field and exposes it through
    :attr:`value`, so unit-agnostic machinery (expression evaluation, the
    driving/driven split) reads one property while nothing ever prints a
    degree-valued number under an ``_mm`` label.
    """

    @property
    def value(self) -> float:
        """The authored literal, in this dimension's OWN unit.

        mm for :class:`LinearDimensionConstraint`, degrees for
        :class:`AngleConstraint`. Read by the expression evaluator and the
        solver wiring, which care about the number and not the unit; anything
        that DISPLAYS the number must know which subclass it came from.
        """
        raise NotImplementedError  # pragma: no cover — every subclass overrides

    expression: str | None = Field(
        default=None,
        max_length=256,
        description="Optional math expression over other dimension NAMES "
        '(`+ - * / ( )`, unary minus, decimals), e.g. `"width/2"`. When '
        "present it SUPERSEDES `value_mm` and the geometry service re-evaluates "
        "it each solve. A bare literal dimension leaves this None. Only "
        "*driving* dimensions may be referenced; a bad expression / unknown or "
        "driven reference / cycle / division-by-zero is a clean `sketch_invalid` "
        "error, never a crash. Capped at 256 chars: an expression is a short "
        "formula over dimension names (`(width+gap)/2`), never prose, and the "
        "cap bounds parser paren-depth (<=128) and evaluator AST-depth (<=128) "
        "well under Python's recursion limit, so a hostile deeply-nested / "
        "very-long string 422s at request validation BEFORE the recursive-"
        "descent parser runs — it can never reach the kernel as an uncaught "
        "RecursionError. The parser also carries its own depth guard (defense "
        "in depth) should this cap ever be raised.",
    )
    name: DimensionName | None = Field(
        default=None,
        description="Optional stable name so another dimension's `expression` "
        "can reference this one. Unique within a sketch (enforced on "
        "SketchDefinition). None = unnamed: still solves, just not referenceable.",
    )
    driving: bool | None = Field(
        default=None,
        description="Driving/driven flag. None (absent, the default) or True = "
        "DRIVING: the value is fed to the solver. False = DRIVEN: excluded from "
        "the constraint system; the value is measured back from the solved "
        "geometry for display (read-only, never fed as a constraint, so a driven "
        "dimension cannot over-constrain). Nullable+None-default (rather than a "
        "bare `bool`) keeps it an ADDITIVE optional field: a sketch persisted "
        "before it reads as None = driving, and the generated TS client leaves "
        "it optional. Read it through `is_driving`, never the raw tri-state.",
    )

    @property
    def is_driving(self) -> bool:
        """True unless the dimension is explicitly marked driven.

        Collapses the additive tri-state (`None`/`True`/`False`) to the boolean
        the solver wiring wants: absent/None (backward-compat default) and True
        both mean DRIVING; only an explicit `False` means DRIVEN.
        """
        return self.driving is not False


class LinearDimensionConstraint(DimensionConstraint):
    """A dimension whose value is a LENGTH in mm (distance, radius, diameter).

    Splits off :class:`DimensionConstraint` so that the angular dimension can
    sit beside these without inheriting a millimetre-named field (see that
    class's note). Every field a linear dimension had before the split is
    unchanged and in the same place on the wire.
    """

    value_mm: float = Field(
        gt=0,
        description="Resolved dimension value (mm). The literal value when "
        "`expression` is None; otherwise the last solved/resolved value (the "
        "expression supersedes it on the next solve, but a positive placeholder "
        "is still required so a pre-solve read has a value).",
    )

    @property
    def value(self) -> float:
        return self.value_mm


class DistanceConstraint(LinearDimensionConstraint):
    """Dimension: the length of a line (mm). Driving by default; see
    :class:`DimensionConstraint` for the expression/name/driving fields.

    **Virtual sharps** (SKETCH-FILLET-KEEP-DIMS). Either end may be measured to
    a *virtual sharp* instead of the line's own endpoint: the point where the
    infinite supports of ``entity`` and another line meet. A sketch fillet or
    chamfer trims a leg back from its corner, and SolidWorks and Fusion 360 keep
    the leg's dimension to the corner that is gone, so the rectangle's typed W
    and H still drive its size and an R edit cannot grow the outline. Both
    fields are additive (absent = the endpoint, the former meaning), so every
    stored sketch parses, dumps and solves exactly as before.
    """

    kind: Literal["distance"]
    entity: EntityId
    start_sharp: EntityId | None = Field(
        default=None,
        exclude_if=_absent,
        description="Measure the START side to the virtual sharp of `entity` "
        "and this line (where their infinite supports meet) instead of to "
        "`entity`'s start point. None = the start point.",
    )
    end_sharp: EntityId | None = Field(
        default=None,
        exclude_if=_absent,
        description="Measure the END side to the virtual sharp of `entity` and "
        "this line instead of to `entity`'s end point. None = the end point.",
    )

    @model_validator(mode="after")
    def _sharp_is_another_line(self) -> "DistanceConstraint":
        if self.entity in (self.start_sharp, self.end_sharp):
            raise ValueError("A virtual sharp is where TWO different lines meet")
        return self


class DimensionPointRef(EntityPointRef):
    """One point operand of a point dimension: a named point, or a virtual sharp.

    With ``sharp`` absent this is exactly an :class:`EntityPointRef`. With
    ``sharp`` set, ``entity`` and ``sharp`` are two lines and the operand is
    their **virtual sharp** (where their infinite supports meet), named from
    ``entity``'s ``point`` end: the corner a sketch fillet or chamfer trimmed
    away. It is :class:`DistanceConstraint`'s ``start_sharp``/``end_sharp``
    applied to one point, so a dimension to a corner survives the fillet that
    removes the corner, as in SolidWorks and Fusion 360.

    Any entity's named points qualify, a projected edge's included
    (SKETCH-PROJECT-EDGES keeps projected geometry as ordinary entities), so no
    new kind is needed for them.
    """

    sharp: EntityId | None = Field(
        default=None,
        exclude_if=_absent,
        description="Measure to the virtual sharp of `entity` (a line) and this "
        "line instead of to the named point. `point` must then be `start` or "
        "`end`: the end of `entity` the sharp stands in for. None = the point.",
    )

    @model_validator(mode="after")
    def _sharp_is_a_line_end(self) -> "DimensionPointRef":
        if self.sharp is None:
            return self
        if self.sharp == self.entity:
            raise ValueError("A virtual sharp is where TWO different lines meet")
        if self.point not in ("start", "end"):
            raise ValueError("A virtual sharp stands in for a line's start or end")
        return self


#: How a point-to-point dimension measures, as Fusion 360 picks it from where the
#: label is placed: ``aligned`` is the straight-line distance, ``horizontal`` the
#: distance along the sketch X axis and ``vertical`` along the sketch Y axis.
PointDistanceDirection = Literal["aligned", "horizontal", "vertical"]


class PointDistanceConstraint(LinearDimensionConstraint):
    """Dimension: the distance between two points (mm).

    SKETCH-POINT-DISTANCE. Fusion 360's Sketch Dimension on two points gives the
    aligned distance, or the horizontal or vertical one depending on where the
    label is dropped; SolidWorks and Onshape do the same. ``direction`` records
    that choice.

    The horizontal and vertical forms hold a SIGNED offset whose sign is read
    from the geometry as submitted, so ``b`` stays on the side of ``a`` it was
    drawn on and typing a number never mirrors the sketch. The aligned form is
    a distance and has no side.
    """

    kind: Literal["point_distance"]
    a: DimensionPointRef
    b: DimensionPointRef
    direction: PointDistanceDirection = Field(
        default="aligned",
        description="`aligned` (straight-line distance), `horizontal` (along "
        "sketch X) or `vertical` (along sketch Y).",
    )

    @model_validator(mode="after")
    def _two_points(self) -> "PointDistanceConstraint":
        if self.a == self.b:
            raise ValueError("A point distance needs two different points")
        return self


class PointLineDistanceConstraint(LinearDimensionConstraint):
    """Dimension: the perpendicular distance from a point to a line (mm).

    SKETCH-POINT-DISTANCE. Fusion 360's Sketch Dimension on a point and a line
    gives the perpendicular distance to the line's infinite support; so do
    SolidWorks and Onshape. It is how a lip is held 1 mm inside a rim. Two
    parallel lines are dimensioned the same way, from an end of one to the
    other.

    The distance is SIGNED in the solver: the point stays on the side of the
    line it was drawn on, read from the geometry as submitted. planegcs's own
    point-to-line distance is unsigned, so without that a value edit could
    carry the point across the line and still report the typed number.
    """

    kind: Literal["point_line_distance"]
    point: DimensionPointRef
    line: EntityId

    @model_validator(mode="after")
    def _point_off_the_line(self) -> "PointLineDistanceConstraint":
        if self.line in (self.point.entity, self.point.sharp):
            raise ValueError(
                "A line's own end (or a sharp on it) is always on the line"
            )
        return self


class RadiusConstraint(LinearDimensionConstraint):
    """Dimension: the radius of a circle or arc (mm). Driving by default; see
    :class:`DimensionConstraint` for the expression/name/driving fields."""

    kind: Literal["radius"]
    entity: EntityId


class DiameterConstraint(LinearDimensionConstraint):
    """Dimension: the DIAMETER of a circle or arc (mm).

    Holes are specified by diameter on every drawing, every fastener table and
    every drill chart, so a sketcher that offers only a radius forces the
    engineer to halve the number they were given — and the number on screen then
    never matches the number on the drawing (docs/AUDIT-PRODUCT.md T-5).

    Internally this drives the SAME radius parameter a
    :class:`RadiusConstraint` does (planegcs's ``circle_diameter`` /
    ``arc_diameter`` constrain the radius against half the value), so the two are
    interchangeable as constraints and differ only in the number the user reads
    and types. That also means a diameter and a radius on one circle are
    redundant with each other, exactly as two radii would be.
    """

    kind: Literal["diameter"]
    entity: EntityId


class AngleConstraint(DimensionConstraint):
    """Dimension: the angle between two lines (DEGREES, not mm).

    The dimension every non-orthogonal feature needs — a gusset at 30°, a
    dovetail, a draft face — and the one whose absence meant such geometry could
    be *drawn* but never *driven*, so it drifted on every edit
    (docs/AUDIT-PRODUCT.md T-5). ``a`` and ``b`` are whole line entities by id,
    like :class:`ParallelConstraint`; both must be lines. Removes one rotational
    degree of freedom.

    **Which angle: the one at the shared corner.** Two lines subtend two
    supplementary angles, and picking the wrong one is the difference between an
    acute gusset and an obtuse one. The convention, which the solver and the
    readout both apply and the UI should display verbatim from
    :class:`SolvedAngle`:

    * If ``a`` and ``b`` are joined at an endpoint by ``coincident`` constraints
      (the ordinary case — two edges of a profile meeting at a corner), the
      angle is measured between the two lines' directions taken **away from that
      shared corner**. That is the INTERIOR angle a user sees and would type.
      The join is read from the sketch's coincidence constraints, symbolically —
      never from a coordinate-proximity test, which would need an epsilon
      (CLAUDE.md) and would silently change meaning as geometry moved.
    * Otherwise the lines' authored ``start -> end`` directions are used as-is.

    ``value_deg`` is unsigned and strictly between 0 and 180: 0 and 180 are the
    degenerate ends where the lines are parallel (use ``parallel``), and a
    single unsigned number cannot say which side of ``a`` the line ``b`` sits
    on. The SIDE is taken from the geometry as drawn — the solver holds the
    angle the author already has and only resizes it — so typing a number never
    flips a profile inside out.
    """

    kind: Literal["angle"]
    a: EntityId
    b: EntityId
    value_deg: float = Field(
        gt=0,
        lt=180,
        description="Resolved angle between the two lines, in DEGREES, "
        "measured at their shared corner when they have one. Strictly within "
        "(0, 180): the open ends are the parallel/anti-parallel degeneracies, "
        "which are the `parallel` constraint's job. The literal value when "
        "`expression` is None; otherwise the last resolved value.",
    )

    @property
    def value(self) -> float:
        return self.value_deg


class FixedConstraint(BaseModel):
    """Anchor a named point at its current (input) coordinates.

    Every fully-constrained sketch needs an anchor — without one, a rigid
    solution still floats with two translational degrees of freedom.
    """

    kind: Literal["fixed"]
    point: EntityPointRef


class ParallelConstraint(BaseModel):
    """Two lines have equal direction.

    Relates two **whole** line entities (by id, not by endpoint) — contrast
    with :class:`CoincidentConstraint`, whose ``a``/``b`` name single points.
    Removes one rotational degree of freedom. Both entities must be lines.
    """

    kind: Literal["parallel"]
    a: EntityId
    b: EntityId


class PerpendicularConstraint(BaseModel):
    """Two lines are orthogonal (their directions differ by 90°).

    Relates two whole line entities by id; removes one rotational degree of
    freedom. Both entities must be lines.
    """

    kind: Literal["perpendicular"]
    a: EntityId
    b: EntityId


class TangentConstraint(BaseModel):
    """Two curves touch with a common tangent at the contact point.

    Relates a line and an arc/circle, or two arcs/circles, by whole-entity id.
    A line-and-line pair is not tangency-capable and is rejected at solve time.
    Order is immaterial (tangency is symmetric); the solver dispatches to the
    matching planegcs variant from the resolved entity kinds.

    **Endpoint tangency** (``a_point`` and ``b_point`` both set): the named end
    of ``a`` and the named end of ``b`` are ONE point, and the two curves share
    a tangent direction there — the join a sketch fillet leaves at each trimmed
    leg, and FreeCAD's endpoint-to-endpoint tangency (planegcs
    ``angle_via_point``). It already includes the coincidence, so a separate
    ``coincident`` between the same two points is redundant. Both curves must
    have ends (a line or an arc), and not both lines. With neither set, it is
    the whole-curve tangency above, unchanged: the contact point is free.
    """

    kind: Literal["tangent"]
    a: EntityId
    b: EntityId
    a_point: Literal["start", "end"] | None = Field(
        default=None,
        description="For an endpoint tangency: the end of `a` at the join. "
        "Set together with `b_point`, or not at all.",
    )
    b_point: Literal["start", "end"] | None = Field(
        default=None,
        description="For an endpoint tangency: the end of `b` at the join.",
    )

    @model_validator(mode="after")
    def _both_ends_or_neither(self) -> "TangentConstraint":
        if (self.a_point is None) != (self.b_point is None):
            raise ValueError("An endpoint tangent names an end of BOTH curves")
        return self


class EqualConstraint(BaseModel):
    """Two entities of the same class have equal size.

    Two lines get equal length; two circles, two arcs, or a circle-and-arc
    pair get equal radius. Relates two **whole** entities by id (order is
    immaterial — equality is symmetric); the solver dispatches to the matching
    planegcs variant from the resolved entity kinds. A mismatched pair
    (e.g. a line and a circle) has no equal-size relation and is rejected at
    solve time. Removes one degree of freedom.
    """

    kind: Literal["equal"]
    a: EntityId
    b: EntityId


class SymmetricConstraint(BaseModel):
    """Two points are mirror images about a line.

    ``a`` and ``b`` name single points (like :class:`CoincidentConstraint`);
    ``line`` is the whole line entity they are symmetric about — cleanest with
    a construction centerline, but any line works. Removes two degrees of
    freedom (the pair collapses to one point's worth of freedom plus a
    reflection). ``line`` must be a line entity.
    """

    kind: Literal["symmetric"]
    a: EntityPointRef
    b: EntityPointRef
    line: EntityId


class CollinearConstraint(BaseModel):
    """Two lines lie on ONE infinite line.

    How a stepped profile's faces are kept flush (docs/AUDIT-PRODUCT.md T-5):
    two edges that must read as one straight face, with a feature between them.
    Relates two WHOLE line entities by id like :class:`ParallelConstraint`, and
    is strictly stronger than one — parallel fixes only the direction, leaving
    the offset free, which is precisely the gap that lets a step reappear on the
    next edit.

    Removes two degrees of freedom (the direction and the offset), which is why
    it takes two planegcs constraints: ``b``'s two endpoints are each put on
    ``a``'s infinite line. That is deliberately asymmetric in the WIRING and
    symmetric in MEANING — two lines on one infinite line is the same relation
    read either way — so ``a``/``b`` order is immaterial to the solution.

    Both entities must be lines. A zero-length ``b`` is degenerate: its two
    endpoints are one point, so a single constraint is doing the work of two and
    the pair is underconstrained rather than collinear. The solver's own
    diagnosis reports that as the remaining degree of freedom it is.
    """

    kind: Literal["collinear"]
    a: EntityId
    b: EntityId


class MidpointConstraint(BaseModel):
    """A point sits at the MIDDLE of a line.

    The constraint that places a hole on the centre of an edge, and one of the
    four an incumbent sketcher has that this one did not
    (docs/AUDIT-PRODUCT.md T-5). ``point`` names a single point — a point
    entity's ``position``, a line's endpoint, a circle's or arc's ``center``, a
    spline fit point — exactly as :class:`CoincidentConstraint`'s ``a``/``b`` do;
    ``line`` is the whole line entity it is centred on.

    It is NOT the same as coincident-to-a-midpoint-vertex: a line has no
    midpoint vertex to reference, and the whole value of the constraint is that
    the point TRACKS the middle as the line's ends move. Removes two degrees of
    freedom (the point is fully determined by the line), which is why it takes
    two planegcs constraints — on the line, and on its perpendicular bisector —
    whose intersection is the midpoint exactly.
    """

    kind: Literal["midpoint"]
    point: EntityPointRef
    line: EntityId


class SymmetricLinesConstraint(BaseModel):
    """Two LINES are mirror images of each other about a third line.

    The selection an engineer makes first — two edges and a centreline — which
    :class:`SymmetricConstraint` refuses with "select two points and a line"
    (docs/AUDIT-PRODUCT.md T-5). SolidWorks and Onshape both accept it, and a
    symmetric profile is the commonest thing anyone draws about a centreline.

    ``a`` and ``b`` are whole line entities by id; ``line`` is the axis, cleanest
    as a construction centreline but any line works. Removes four degrees of
    freedom: ``b`` is completely determined by ``a`` and the axis.

    **Which end pairs with which is read off the geometry as DRAWN**, not from
    the order the ids happen to be in: ``a``'s endpoints are reflected in the
    axis and matched to ``b``'s by whichever of the two pairings is already the
    closer fit. A mirror reverses orientation, so an author tracing a profile
    around a loop draws the second edge running the OTHER way as often as not,
    and pairing by name would demand the line be flipped end-for-end — a jump
    across the solution manifold, not a refinement. The choice is a function of
    the submitted coordinates alone, so it is deterministic (RESEARCH §9), and
    it is made once and shared with the residual so both measure the same
    relation.

    Kept as its own ``kind`` rather than widening :class:`SymmetricConstraint`'s
    ``a``/``b`` to a point-or-entity union: the union would put a
    ``string | object`` on the wire and leave three of its four combinations to
    be rejected at solve time, where two exhaustive kinds are checked by the
    type system on both sides. A UI's single "Symmetric" button chooses between
    them from the selection, which is one branch.
    """

    kind: Literal["symmetric_lines"]
    a: EntityId
    b: EntityId
    line: EntityId


class ConcentricConstraint(BaseModel):
    """Two circles/arcs share a center point.

    Relates two whole circle/arc entities by id (order immaterial); the solver
    ties their centers together (there is no separate radius relation — use
    :class:`EqualConstraint` for that). Removes two degrees of freedom. Both
    entities must be a circle or an arc; a line has no center and is rejected.
    """

    kind: Literal["concentric"]
    a: EntityId
    b: EntityId


class OffsetConstraint(LinearDimensionConstraint):
    """An ASSOCIATIVE offset of a chain of curves (SKETCH-OFFSET-CHAIN).

    SolidWorks' Offset Entities and Fusion 360's Offset: ``entities`` are
    parallel copies of the chain ``source`` at the distance ``value_mm`` (a
    driving dimension: it takes an expression and a name like any other), one
    per source curve in the same order, and they follow the chain on every
    solve. The offset entities are held fixed by the solver (0 DOF), like a
    projected entity; the offset pass places them from the solved chain. A
    source may be a projected entity (the lip case: project the rim, offset
    it).

    ``source`` is the chain in order, each curve joined end to end to the next
    (and the last to the first when the chain is closed; a lone circle is a
    closed chain of one). Lines, arcs and circles only.

    Sides: an OPEN chain offsets to the left of its direction (the first
    source curve's direction as it runs into the second; a lone line or arc
    its own start to end); a CLOSED chain offsets OUTWARD. ``flip`` takes the
    other side. Joins follow SolidWorks and Fusion 360: where two curves meet
    tangent their offsets still meet; at a sharp corner both offsets are
    extended or trimmed to where they cross, so a rectangle offsets to a
    rectangle; an arc offsets to a concentric arc. When the offset cannot be
    built (an arc or a segment collapses, two offsets never meet, the chain is
    no longer joined) the offset entities keep their last positions and the
    solved payload's ``offsets`` says why: the sketch never fails for it.
    """

    kind: Literal["offset"]
    source: list[EntityId] = Field(
        min_length=1,
        max_length=MAX_SKETCH_ENTITIES,
        description="The chain to offset, in chain order.",
    )
    entities: list[EntityId] = Field(
        min_length=1,
        max_length=MAX_SKETCH_ENTITIES,
        description="The offset curves, one per source curve, in the same order.",
    )
    flip: bool = Field(
        default=False,
        description="Offset to the other side: right of an open chain, inward "
        "for a closed one.",
    )

    @model_validator(mode="after")
    def _one_per_source(self) -> "OffsetConstraint":
        if len(self.source) != len(self.entities):
            raise ValueError("An offset has one curve per source curve")
        ids = [*self.source, *self.entities]
        if len(set(ids)) != len(ids):
            raise ValueError("An offset names each curve once, source or copy")
        if self.driving is False:
            raise ValueError("An offset's distance is always driving")
        return self


SketchConstraint = Annotated[
    CoincidentConstraint
    | HorizontalConstraint
    | VerticalConstraint
    | DistanceConstraint
    | PointDistanceConstraint
    | PointLineDistanceConstraint
    | RadiusConstraint
    | DiameterConstraint
    | AngleConstraint
    | FixedConstraint
    | ParallelConstraint
    | PerpendicularConstraint
    | TangentConstraint
    | EqualConstraint
    | SymmetricConstraint
    | SymmetricLinesConstraint
    | ConcentricConstraint
    | MidpointConstraint
    | CollinearConstraint
    | OffsetConstraint,
    Field(discriminator="kind"),
]


# ---------------------------------------------------------------------------
# Solver input / output
# ---------------------------------------------------------------------------


class SketchDefinition(BaseModel):
    """Solver input: entities (with starting positions) plus constraints.

    Entity positions double as the solver's starting guess — the solved
    result stays near where the user drew. Both lists are **ordered**;
    solvers must process them in list order (determinism, RESEARCH §9).
    ``SketchParamsV1`` (:mod:`loft_wire.features`) extends this model
    with the sketch plane, so persisted sketch params ARE valid solver input.
    """

    entities: list[SketchEntity] = Field(
        max_length=MAX_SKETCH_ENTITIES,
        description="The sketch's entities, bounded by MAX_SKETCH_ENTITIES "
        "(work bound, audit G2)",
    )
    constraints: list[SketchConstraint] = Field(
        max_length=MAX_SKETCH_CONSTRAINTS,
        description="The sketch's constraints, bounded by "
        "MAX_SKETCH_CONSTRAINTS (work bound, audit G2)",
    )

    @model_validator(mode="after")
    def _unique_entity_ids(self) -> "SketchDefinition":
        seen: set[str] = set()
        for entity in self.entities:
            if entity.id in seen:
                raise ValueError(f"Duplicate sketch entity id: {entity.id!r}")
            seen.add(entity.id)
        return self

    @model_validator(mode="after")
    def _unique_dimension_names(self) -> "SketchDefinition":
        # A dimension NAME must be unique within a sketch so an expression's
        # reference resolves unambiguously (``height="width/2"``). Enforced here
        # rather than per-field because a field validator cannot see sibling
        # constraints. Unnamed dimensions (name=None) are unconstrained.
        seen: set[str] = set()
        for constraint in self.constraints:
            name = getattr(constraint, "name", None)
            if name is None:
                continue
            if name in seen:
                raise ValueError(f"Duplicate sketch dimension name: {name!r}")
            seen.add(name)
        return self


#: Outcome of a solve, in precedence order (a conflicting sketch is reported
#: ``conflicting`` even if it is also over- or underconstrained):
#:
#: - ``conflicting``      — constraints are mutually unsatisfiable.
#: - ``overconstrained``  — a constraint is redundant (consistent but
#:                          superfluous); a solution may still be returned.
#: - ``diverged``         — the numeric solve failed with no diagnosed
#:                          conflict (bad starting guess, degenerate input).
#: - ``underconstrained`` — solved, but degrees of freedom remain.
#: - ``converged``        — solved and fully constrained.
SketchSolveStatus = Literal[
    "converged",
    "underconstrained",
    "overconstrained",
    "conflicting",
    "diverged",
]


class SolvedDimensionBase(BaseModel):
    """Fields shared by every per-dimension readout, whatever its unit.

    ``constraint_index`` points into the sketch's input constraint list, so the
    UI can line each readout up with the constraint the user authored.
    ``driving`` says where the number came from:

    * **driving** — the evaluated literal/expression value that was fed to the
      solver (e.g. ``height="width/2"`` with ``width=20`` reports ``10``).
    * **driven** — the value MEASURED back from the solved geometry: the
      read-only readout that updates as the geometry it dimensions moves.
    """

    constraint_index: int = Field(
        ge=0, description="Index into the sketch's input constraint list."
    )
    name: str | None = Field(
        default=None, description="The dimension's reference name, if it has one."
    )
    driving: bool = Field(
        description="True = driving (value fed to the solver); False = driven "
        "(value measured back from the solved geometry)."
    )
    expression: str | None = Field(
        default=None,
        description="The dimension's source expression, echoed for the UI "
        "(None for a bare literal dimension).",
    )


class SolvedDimension(SolvedDimensionBase):
    """The computed value of one LINEAR dimension (distance/radius/diameter).

    Reported per dimension so the sketcher can show the number next to each
    dimension WITHOUT re-parsing expressions itself. Angular dimensions are
    reported separately, on :attr:`SolvedSketch.angles`, so that no consumer can
    read a degree value out of a field named ``value_mm``.
    """

    value_mm: float = Field(
        description="Computed value (mm): the evaluated expression/literal for a "
        "driving dimension, or the measured geometry value for a driven one."
    )


class SolvedAngle(SolvedDimensionBase):
    """The computed value of one ANGULAR dimension, in degrees.

    The angle counterpart of :class:`SolvedDimension`, kept as its own list on
    :class:`SolvedSketch` rather than widened into that one: ``value_mm`` is a
    required field of the linear readout that every existing consumer reads
    unconditionally, and there is no honest millimetre value for an angle. A
    separate list is purely ADDITIVE (a caller that never looks at ``angles``
    behaves exactly as before) and leaves both numbers named after their real
    unit. Keyed by the same ``constraint_index`` space, so a UI that wants one
    readout per constraint merges the two lists by index.
    """

    value_deg: float = Field(
        description="Computed value (DEGREES): the evaluated expression/literal "
        "for a driving angle, or the angle measured back from the solved "
        "geometry for a driven one — measured at the two lines' shared corner "
        "when they have one (see AngleConstraint)."
    )


#: Why an offset could not follow its chain on this solve (SKETCH-OFFSET-CHAIN).
#: ``collapsed``: an offset arc's radius or an offset segment shrank to nothing
#: or turned inside out; ``no_corner``: two neighbouring offsets never meet;
#: ``not_a_chain``: the source curves are no longer joined end to end (or a
#: circle sits in a longer chain); ``unsupported``: a source is not a line, an
#: arc or a circle, or an offset curve is not the kind of its source;
#: ``not_converged``: the chain kept moving after the offsets were placed.
SketchOffsetReason = Literal[
    "collapsed", "no_corner", "not_a_chain", "unsupported", "not_converged"
]


class SketchOffsetStatus(BaseModel):
    """How one offset (an :class:`OffsetConstraint`) followed its chain.

    ``sick`` mirrors a sick projection: the offset curves keep their stored
    coordinates, the sketch stays solved, and ``reason`` says why.
    """

    constraint_index: int = Field(
        description="Index of the offset constraint in the sketch's constraints."
    )
    state: Literal["ok", "sick"]
    reason: SketchOffsetReason | None = Field(
        default=None, description="Why the offset is sick; None when ok."
    )


def _no_offsets(value: list["SketchOffsetStatus"]) -> bool:
    return not value


class SolvedSketch(BaseModel):
    """Solver output: solved geometry plus diagnosis.

    This is the payload the per-feature solved-sketch ``FeatureResult.data``
    extension (feature-tree §7.10) carries for sketch features, via
    :class:`loft_wire.features.SolvedSketchData`.
    """

    status: SketchSolveStatus
    entities: list[SketchEntity] = Field(
        description=(
            "Same entities (ids, kinds, order) as the input. Positions are "
            "solved when the numeric solve succeeded (converged, "
            "underconstrained, and consistent overconstrained cases); for "
            "conflicting/diverged sketches the input positions are returned "
            "unchanged."
        )
    )
    dof: int | None = Field(
        default=None,
        description=(
            "Remaining degrees of freedom (0 = fully constrained); None when "
            "the diagnosis cannot determine it (e.g. conflicting systems)."
        ),
    )
    conflicting_constraints: list[int] = Field(
        default_factory=list[int],
        description="Indices into the input constraint list that conflict.",
    )
    redundant_constraints: list[int] = Field(
        default_factory=list[int],
        description="Indices into the input constraint list that are redundant.",
    )
    dimensions: list[SolvedDimension] = Field(
        default_factory=list["SolvedDimension"],
        description="Per-dimension computed values for the LINEAR dimensions "
        "(driving = evaluated expression/literal; driven = measured from the "
        "solved geometry). One entry per distance/radius/diameter constraint, in "
        "input order. Empty for a sketch with no linear dimensions; additive "
        "(pre-expression callers ignore it).",
    )
    angles: list[SolvedAngle] = Field(
        default_factory=list["SolvedAngle"],
        description="Per-dimension computed values for the ANGULAR dimensions, "
        "in DEGREES. One entry per angle constraint, in input order — the same "
        "`constraint_index` space as `dimensions`, so a UI merges the two lists "
        "by index. Empty for a sketch with no angle dimensions; additive.",
    )
    offsets: list[SketchOffsetStatus] = Field(
        default_factory=list["SketchOffsetStatus"],
        exclude_if=_no_offsets,
        description="One status per offset constraint, in constraint order: "
        "whether its curves followed the chain on this solve, and why not when "
        "sick. Absent for a sketch with no offsets.",
    )


#: Over-constraint severity (BACKLOG #6). The solver already computes both the
#: conflicting and redundant constraint sets (:class:`SolvedSketch`); this names
#: which KIND of over-constraint a sketch has:
#:
#: - ``redundant``   — the named constraints are superfluous but CONSISTENT: the
#:                     sketch still solves once they are removed (removable).
#: - ``conflicting`` — the named constraints are mutually CONTRADICTORY: no
#:                     solution exists until one is removed or relaxed.
SketchOverconstraintClass = Literal["redundant", "conflicting"]


class SketchConstraintDiagnosis(BaseModel):
    """Typed classification of an over-constrained sketch (BACKLOG #6).

    Exposes the solver's already-computed redundant/conflicting constraint sets
    (:class:`SolvedSketch`) as a STRUCTURED diagnosis a caller reads by field —
    never a message string the frontend has to parse. It distinguishes the two
    over-constraint kinds a working engineer must tell apart (VISION.md
    Sketching row): a REDUNDANT constraint is removable and the sketch still
    solves, whereas a CONFLICTING constraint makes the sketch unsolvable until
    one is relaxed. Built by :func:`classify_overconstraint`; carried on the
    :class:`loft_wire.features.FeatureError` (the ``sketch_conflicting``
    error path) and on the solved-sketch feature payload (the redundant-but-
    solvable path), so BOTH cases surface the same typed shape.
    """

    classification: SketchOverconstraintClass = Field(
        description="Over-constraint kind: 'redundant' (removable, still solves) "
        "or 'conflicting' (contradictory, unsolvable until relaxed)."
    )
    removable: bool = Field(
        description="True when the sketch still solves after removing the named "
        "constraints (the redundant case); False when a genuine conflict remains "
        "(the sketch is unsolvable). Mirrors `classification` for callers that "
        "prefer a boolean over the enum."
    )
    conflicting_constraints: list[int] = Field(
        default_factory=list[int],
        description="Indices (into the sketch's input constraint list) of the "
        "CONTRADICTORY constraints — empty for a purely redundant over-constraint.",
    )
    redundant_constraints: list[int] = Field(
        default_factory=list[int],
        description="Indices (into the sketch's input constraint list) of the "
        "REDUNDANT (consistent-but-superfluous, removable) constraints.",
    )
    message: str = Field(
        description="Human-readable diagnosis (kernel/solver detail sanitized)."
    )
    suggested_fix: str | None = Field(
        default=None,
        description="Actionable hint naming a constraint to remove/relax, e.g. "
        "'Remove constraint 3'. None when no single-constraint fix is offered.",
    )


def classify_overconstraint(solved: SolvedSketch) -> SketchConstraintDiagnosis | None:
    """Classify an over-constrained solve into a typed diagnosis.

    Produces a :class:`SketchConstraintDiagnosis` (or ``None``).

    Pure function of the solver's already-computed output (BACKLOG #6 EXPOSES
    the existing ``conflicting``/``redundant`` sets — it derives no new math).
    Returns ``None`` for a solve with no over-constraint (converged /
    underconstrained / diverged). Otherwise the solver ``status`` decides the
    kind (its documented precedence — ``conflicting`` dominates ``redundant``):

    * ``conflicting`` — some constraints are mutually unsatisfiable, so the
      sketch is UNSOLVABLE (``removable=False``). Both the conflicting ids and
      any redundant ids planegcs also reported are named; the fix relaxes a
      conflicting one.
    * ``overconstrained`` — the extra constraints are CONSISTENT, so the sketch
      still solves after dropping them (``removable=True``); the fix removes a
      redundant one.
    """
    if solved.status == "conflicting":
        conflicting = list(solved.conflicting_constraints)
        redundant = list(solved.redundant_constraints)
        named = conflicting or redundant
        fix = f"Remove or relax constraint {named[0]}" if named else None
        detail = (
            f"constraint(s) {conflicting} conflict"
            if conflicting
            else "constraints conflict"
        )
        return SketchConstraintDiagnosis(
            classification="conflicting",
            removable=False,
            conflicting_constraints=conflicting,
            redundant_constraints=redundant,
            message=(
                f"Sketch constraints are mutually unsatisfiable: {detail}. No "
                "solution exists until one is removed or relaxed."
            ),
            suggested_fix=fix,
        )
    if solved.status == "overconstrained":
        redundant = list(solved.redundant_constraints)
        fix = f"Remove constraint {redundant[0]}" if redundant else None
        return SketchConstraintDiagnosis(
            classification="redundant",
            removable=True,
            conflicting_constraints=[],
            redundant_constraints=redundant,
            message=(
                f"Sketch is over-constrained but consistent: constraint(s) "
                f"{redundant} are redundant and can be removed; the sketch still "
                "solves."
            ),
            suggested_fix=fix,
        )
    return None


# ---------------------------------------------------------------------------
# Sketch editing — trim / extend (BACKLOG #2, backend)
# ---------------------------------------------------------------------------
#
# Trim and extend are **server-side geometry operations** (RESEARCH §3 +
# CLAUDE.md service boundaries): 2D curve intersection/trimming is kernel-owned
# geometry logic and must NOT be reimplemented in the frontend (that would be
# WET and a boundary breach). The geometry service serves them at
# ``POST /api/v1/sketch/trim`` and ``POST /api/v1/sketch/extend``; the gateway
# proxies them auth-gated at ``/api/v1/geometry/sketch/{trim,extend}``. Both
# share one request/response pair — DRY (CLAUDE.md): the contract is "the whole
# entity set + a target + a pick point in, the modified entity set out". The
# operations are **stateless** (nothing persisted) and **deterministic**
# (RESEARCH §9): identical input yields byte/coordinate-identical output.
#
# Constraints are deliberately NOT part of this contract. The geometry service
# is stateless and does not own the constraint graph; trim/extend operate on
# geometry alone and return the new entity list. Re-mapping any constraints
# that referenced a split/removed entity id is the caller's job (the sketch-UI
# / documents layer, item #2b). Splitting an entity keeps the target's id on
# the piece that survives from the target's start; any additional piece gets a
# fresh deterministic id ``f"{target}.{n}"`` (see :class:`SketchEditResult`).


class SketchEditRequest(BaseModel):
    """Input for a sketch trim or extend edit (stateless, one-shot).

    ``entities`` is the whole sketch's entity list (same shapes the solver
    consumes — a construction entity is trimmed/extended like any other).
    ``target`` names the entity being edited; it MUST be present in
    ``entities`` (else a 422 ``sketch_target_not_found``). ``pick`` is the
    2D sketch-plane point the user clicked:

    * **trim** — ``pick`` selects WHICH segment of ``target`` to delete: the
      target curve is cut at its nearest intersection(s) with the other
      entities on each side of the pick, and the segment containing the pick
      is removed (standard Onshape/Fusion "cut at intersection" gesture). With
      no intersection bounding a side, that side runs to the curve's end; with
      no intersection at all, the whole target is deleted. The pick must
      project onto the target's drawn extent (else 422
      ``sketch_pick_not_on_target``).
    * **extend** — ``pick`` selects WHICH END of ``target`` to lengthen (the
      nearer endpoint): the curve grows along its own supporting line/circle
      from that end to the nearest neighboring entity it meets in that
      direction (else 422 ``sketch_extend_no_target``).

    Units are millimetres (:mod:`loft_wire.sketch` convention).
    """

    entities: list[SketchEntity] = Field(
        max_length=MAX_SKETCH_ENTITIES,
        description="The whole sketch's entities (the edit rewrites this set), "
        "bounded by MAX_SKETCH_ENTITIES (work bound, audit G2).",
    )
    target: EntityId = Field(
        description="Id of the entity to trim/extend; must be in `entities`."
    )
    pick: Point2D = Field(
        description="Sketch-plane pick point (mm): the segment to delete (trim) "
        "or the end to lengthen (extend, nearest endpoint wins)."
    )

    @model_validator(mode="after")
    def _unique_entity_ids(self) -> "SketchEditRequest":
        seen: set[str] = set()
        for entity in self.entities:
            if entity.id in seen:
                raise ValueError(f"Duplicate sketch entity id: {entity.id!r}")
            seen.add(entity.id)
        return self


class SketchEditResult(BaseModel):
    """Output of a trim/extend edit: the rewritten entity list.

    Order is preserved: unedited entities keep their position and id; the
    target is replaced **in place** by its resulting piece(s). Trim may leave
    the target shortened (one piece, id unchanged), split it into two (the
    piece from the target's start keeps the id; the second piece gets a fresh
    deterministic id ``f"{target}.{n}"``, the lowest ``n`` >= 2 not already in
    use), convert a trimmed circle into a single arc (id unchanged), or delete
    it entirely (target absent from the result). Extend returns the target
    lengthened (id unchanged). Deterministic: identical input yields identical
    output entities, coordinates included (RESEARCH §9).
    """

    entities: list[SketchEntity] = Field(
        description="The sketch entities after the edit (see class docstring "
        "for how the target is rewritten and how split ids are assigned)."
    )

    @model_validator(mode="after")
    def _unique_entity_ids(self) -> "SketchEditResult":
        # Defense in depth: a split-piece id must never collide with an
        # existing entity id. The edit op seeds its id generator from the whole
        # sketch to guarantee this; enforcing it on the result too means a
        # regression fails loudly at the boundary instead of silently
        # corrupting the sketch (the frontend diffs these ids to reconcile
        # constraints, so a duplicate would make that diff ambiguous).
        seen: set[str] = set()
        for entity in self.entities:
            if entity.id in seen:
                raise ValueError(f"Duplicate sketch entity id: {entity.id!r}")
            seen.add(entity.id)
        return self
