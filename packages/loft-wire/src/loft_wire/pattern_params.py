"""Feature-pattern params (linear / circular, the scope), split out of
:mod:`loft_wire.features` (FILE-SIZE-RATCHET).

:mod:`loft_wire.features` re-exports every name here, so ``from
loft_wire.features import PatternParamsV1`` keeps working and the generated
contracts are unchanged (pydantic names schemas by class, not module).

PATTERN-GRID (docs/RESEARCH.md §30) added, all additively with no
``param_version`` bump: a linear pattern's second direction, spacing-or-extent,
flip and symmetric per direction, skipped instances, and a circular pattern's
axis picked from a model edge, a cylindrical face or an origin axis.
"""

import uuid
from typing import Annotated, Any, Literal, Self, cast

from pydantic import BaseModel, Field, model_validator

from loft_wire.geometry import Vec3
from loft_wire.refs import FeatureRef
from loft_wire.signatures import CylindricalFaceSignature, EdgeSubshapeRef


def _drop_schema_default(schema: dict[str, Any]) -> None:
    """Strip ``default`` from a field's JSON schema so the TS client reads the
    field as optional (the :mod:`loft_wire.features` helper of the same name)."""
    schema.pop("default", None)


#: Ceiling on a pattern's TOTAL instance count (seed included). Every instance
#: past the seed is a rigid kernel copy feeding one variadic boolean fuse/cut —
#: unbounded ``count`` loops the kernel millions of times in one feature (audit
#: G2 hole 2). 500 matches the MAX_IMPORT_ASSEMBLY_PRODUCTS scale (one bounded
#: "instances per request" posture across the service) and dwarfs any real
#: bolt-circle / perforation array. A linear pattern with a second direction
#: or a symmetric side caps the PRODUCT of its per-direction instance counts at
#: this same ceiling, not each factor (PATTERN-GRID). The lower bound
#: (count >= 1) deliberately stays a rebuild-time ``pattern_bad_count`` (see
#: the pattern module note); only the DoS ceiling is parse-time.
MAX_PATTERN_COUNT = 500

#: Ceiling on the features one `features`-scope PATTERN may name
#: (docs/design/pattern-scope.md §2). The mirror's twin, and deliberately the same
#: number: each selected feature costs `count - 1` rigid placements plus one
#: boolean at rebuild, so a pattern's fan-out is ALREADY bounded by
#: MAX_PATTERN_COUNT on the other axis and this bounds the product's second
#: factor. Over the ceiling is a parse-time 422, never a kernel blow-up.
MAX_PATTERN_SCOPE_FEATURES = 500


# --- Pattern params (linear / circular) -----------------------------------------
#
# DESIGN DECISION (v1, BACKLOG #7 — recorded in docs/GEOMETRY-QA.md 2026-07-12):
# a pattern replicates the CURRENT evaluated body — everything modelled so far —
# and BOOLEAN-UNIONS the copies into the single body chain (design §7.6). This is
# option (B): "pattern the current body", NOT (A) "replicate an isolated source
# feature's solid delta". Instance 0 is the existing body (never double-counted);
# instances 1..count-1 are rigid copies transformed to each placement and fused
# in. A pattern operates on WHOLE features by tree position, never on picked
# sub-geometry, so — like revolve's axis — it is independent of topological
# naming (#1).
#
# Why (B): for the common case where the body IS the thing to array (a bare
# boss/prism), option (B) is a pure rigid transform + fuse — EXACT, with zero
# hidden inaccuracy (no solid-delta subtraction, which (A) needs and which can
# leave slivers). Its honest limitations (stated plainly, GEOMETRY-QA):
#   * it arrays the WHOLE body-so-far — any base is dragged to each placement.
#     Feature-scoped ADD patterning (replicating only one chosen boss's tool
#     solid onto a fixed base) needs per-feature tool tracking and is future
#     work (#7 follow-up), NOT this version.
#   * the copies must merge into ONE connected solid (§7.6 single body chain);
#     a pattern whose instances are disjoint is a per-feature `pattern_disjoint`
#     rebuild error until multi-body parts land.
#
# CUT-ARRAY EXTENSION (BACKLOG #3 / showcase F1 — recorded in docs/GEOMETRY-QA.md
# 2026-07-13, option (a)): a pattern also arrays a CUT (bolt-circle / lightening
# holes). NO schema change — the mode is INFERRED at rebuild from the
# immediately-preceding body-affecting feature (this envelope carries no
# FeatureRef; the dependency is tree order). When that source is an extrude-cut,
# the geometry service reconstructs its tool and REMOVES a copy at each
# placement, so one hole-cut + a pattern drills N holes. The DTO is unchanged;
# the whole decision lives in the geometry evaluator (geometry.features.evaluate)
# and geometry.kernel.pattern, keeping this boundary model add/cut-agnostic.
#
# All pattern VALUE validation (count, spacing, direction/axis magnitude, angle)
# lives at rebuild in geometry.kernel.pattern, surfacing as per-feature
# `pattern_*` errors under the strict-prefix rule — NOT as pydantic Field
# constraints. This is a deliberate departure from the extrude/revolve
# gt=0-at-parse idiom: pattern validity is partly CROSS-FIELD (a zero sweep is
# only wrong when count > 1; direction is a free vector whose magnitude no
# single-field bound can check), so v1 centralizes every check in one place for
# one uniform, legible per-feature error surface rather than splitting
# single-field checks to 422s and cross-field checks to rebuild errors. (A
# non-integer count is still a parse-time type error — `count` is typed ``int``.)
#
# ONE carve-out (engineering audit 2026-07-24 G2): the `count` DoS CEILING
# (`le=MAX_PATTERN_COUNT`) IS a parse-time 422. It is not a semantic validity
# check but a per-request work bound — an attacker's count=10_000_000 must be
# rejected before the kernel loops, exactly like the deflection floors — and it
# is single-field, so the cross-field rationale above does not apply. The
# kernel's `_check_count` re-checks the same ceiling as defense-in-depth for
# direct kernel callers.


# --- PATTERN-GRID additions (RESEARCH §30) ---------------------------------------
#
# Every field below is ADDITIVE: it has a default that reads exactly as a pattern
# authored before it, is left out of the serialized params while it holds that
# default (``exclude_if``), and is optional in the generated client
# (``_drop_schema_default``). A stored pattern therefore validates, evaluates and
# re-serializes byte-identically, with no ``param_version`` bump.

#: How a direction's distance is read: ``spacing`` is the step between
#: neighbouring instances; ``extent`` is the distance from the seed to the last
#: instance (Fusion's Distance Type, SolidWorks' "Up to" spacing), so the step is
#: ``extent / (count - 1)``.
PatternDistanceType = Literal["spacing", "extent"]


def _is_spacing(value: object) -> bool:
    return value == "spacing"


def _is_false(value: object) -> bool:
    return value is False


def _is_none(value: object) -> bool:
    return value is None


def _is_empty(value: object) -> bool:
    return value == []


def _is_zero(value: object) -> bool:
    return value == 0


_DISTANCE_TYPE_DESCRIPTION = (
    "How `spacing_mm` is read: `spacing` (the default) is the step between "
    "neighboring instances; `extent` is the distance from the seed to the last "
    "instance on one side, so the step is `spacing_mm / (count - 1)`."
)
_FLIP_DESCRIPTION = (
    "Reverse the direction (the copies go the other way). Absent reads false."
)
_SYMMETRIC_DESCRIPTION = (
    "Place `count - 1` copies on EACH side of the seed (2 * count - 1 instances "
    "along this direction), Fusion's Symmetric direction type; `spacing_mm` is "
    "then per side. Absent reads false."
)


class LinearPatternDirection(BaseModel):
    """A linear pattern's SECOND direction (SolidWorks' Direction 2, the second
    axis of Fusion's Rectangular Pattern).

    The same fields as the first direction. Instances are the product of the two
    directions' instance sets: instance ``(i, j)`` sits at ``i`` steps along
    direction 1 plus ``j`` steps along this one. The total instance count (both
    directions, symmetric sides included) is capped at MAX_PATTERN_COUNT.
    """

    direction: Vec3 = Field(
        description="World-space direction of the second row; only its "
        "DIRECTION is used (a zero-length vector is a `pattern_bad_direction` "
        "rebuild error). It may be any direction not parallel to direction 1."
    )
    spacing_mm: float = Field(
        description="The spacing or extent along this direction (mm), per "
        "`distance_type`; must be > 0 (a `pattern_bad_spacing` rebuild error)."
    )
    count: int = Field(
        le=MAX_PATTERN_COUNT,
        description="Instances along this direction INCLUDING the seed's row; "
        ">= 1 (a `pattern_bad_count` rebuild error otherwise).",
    )
    distance_type: PatternDistanceType = Field(
        default="spacing",
        exclude_if=_is_spacing,
        json_schema_extra=_drop_schema_default,
        description=_DISTANCE_TYPE_DESCRIPTION,
    )
    flip: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description=_FLIP_DESCRIPTION,
    )
    symmetric: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description=_SYMMETRIC_DESCRIPTION,
    )


class PatternInstance(BaseModel):
    """One instance of a pattern by its indices, for ``skip``.

    ``i`` counts steps along direction 1 (a circular pattern's ``k``), ``j``
    along direction 2. A symmetric direction's far side has negative indices.
    ``(0, 0)`` is the seed, which cannot be skipped.
    """

    i: int = Field(description="Steps along direction 1 (or around the ring).")
    j: int = Field(
        default=0,
        exclude_if=_is_zero,
        json_schema_extra=_drop_schema_default,
        description="Steps along direction 2; absent reads 0.",
    )


def _check_skip(skip: list[PatternInstance], circular: bool) -> None:
    """The seed is not skippable and a skip names each instance once (422s)."""
    seen: set[tuple[int, int]] = set()
    for instance in skip:
        key = (instance.i, instance.j)
        if key == (0, 0):
            raise ValueError(
                "Pattern skip names instance (0, 0), the seed; the seed is the "
                "feature being repeated and cannot be skipped."
            )
        if circular and instance.j != 0:
            raise ValueError("A circular pattern's skipped instances have j = 0.")
        if key in seen:
            raise ValueError(f"Pattern skip names instance {key} more than once.")
        seen.add(key)


_SKIP_DESCRIPTION = (
    "Instances to leave out (SolidWorks' Instances to Skip, Fusion's "
    "suppressed instances), by index. Not the seed; each at most once (422s). An "
    "index past the current count names no instance and is ignored, so lowering "
    "the count never breaks the feature. Absent reads none."
)


def _sides(count: int, symmetric: bool) -> int:
    return 2 * count - 1 if symmetric else count


class AxisOriginRef(BaseModel):
    """``kind: "origin_axis"`` — a world origin axis (the part's datum axes)."""

    kind: Literal["origin_axis"]
    axis: Literal["X", "Y", "Z"] = Field(
        description="World axis through the origin to turn about (+X, +Y or +Z)."
    )


class CylinderFaceAxisRef(BaseModel):
    """``kind: "cylinder_face"`` — the AXIS of a picked cylindrical face.

    Fusion, SolidWorks and Onshape all take a hole's or shaft's cylindrical face
    as a circular pattern's axis. ``signature`` is the stage-1
    :class:`~loft_wire.signatures.CylindricalFaceSignature` the overlay reports
    for the face, resolved against the body on every rebuild (exactly one match,
    or ``subshape_unresolved`` / ``subshape_ambiguous``). ``anchor`` is the
    body-affecting feature the pick was made on; it joins the dependency graph
    like an edge reference's ``feature_id``.
    """

    kind: Literal["cylinder_face"]
    anchor: FeatureRef = Field(
        description="The body-affecting feature whose body the face was picked on."
    )
    signature: CylindricalFaceSignature = Field(
        description="The picked face's stage-1 cylinder signature (axis, radius, "
        "centroid)."
    )


#: Where a circular pattern's axis comes from, when it is picked: an origin axis,
#: a model edge (a straight edge is the axis; a circular edge's axis runs through
#: its centre, normal to its plane) or a cylindrical face's axis. Discriminated on
#: ``kind``.
PatternAxisRef = Annotated[
    AxisOriginRef | EdgeSubshapeRef | CylinderFaceAxisRef,
    Field(discriminator="kind"),
]


class LinearPatternParamsV1(BaseModel):
    """A linear (row/grid-line) pattern along a world-space direction.

    ``count`` INCLUDES the seed (instance 0 = the existing body), so a row of
    N total bodies is ``count = N``; ``count = 1`` is a no-op (seed only).
    Copies are placed at ``spacing_mm * k`` along the unit ``direction`` for
    ``k = 1..count-1``. See the module design note above for what "the body"
    means and the connected-solid requirement.
    """

    kind: Literal["linear"] = "linear"
    direction: Vec3 = Field(
        description="World-space direction of the row; only its DIRECTION is "
        "used (magnitude ignored; a zero-length vector is a `pattern_bad_"
        "direction` rebuild error)"
    )
    spacing_mm: float = Field(
        description="Center-to-center step between consecutive instances along "
        "`direction` (mm); must be > 0 (a `pattern_bad_spacing` rebuild error "
        "otherwise). Validated at rebuild, not at parse (see module note)."
    )
    count: int = Field(
        le=MAX_PATTERN_COUNT,
        description="TOTAL instances INCLUDING the seed (instance 0); an "
        "integer >= 1, at most MAX_PATTERN_COUNT (work bound, audit G2 — over "
        "the ceiling is a parse-time 422). `count < 1` is a "
        "`pattern_bad_count` rebuild error; `count = 1` is a no-op (the body "
        "is unchanged).",
    )
    distance_type: PatternDistanceType = Field(
        default="spacing",
        exclude_if=_is_spacing,
        json_schema_extra=_drop_schema_default,
        description=_DISTANCE_TYPE_DESCRIPTION,
    )
    flip: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description=_FLIP_DESCRIPTION,
    )
    symmetric: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description=_SYMMETRIC_DESCRIPTION,
    )
    direction_2: LinearPatternDirection | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="A second direction, making a 2D grid (SolidWorks' "
        "Direction 2, Fusion's Rectangular Pattern). Absent reads a single row.",
    )
    skip: list[PatternInstance] = Field(
        default_factory=list[PatternInstance],
        max_length=MAX_PATTERN_COUNT,
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description=_SKIP_DESCRIPTION,
    )

    @model_validator(mode="after")
    def _bounded_grid_and_skip(self) -> Self:
        """The PRODUCT of the directions' instance counts is the work bound
        (the G2 note on MAX_PATTERN_COUNT), and ``skip`` is checked (422s)."""
        total = _sides(self.count, self.symmetric)
        if self.direction_2 is not None:
            total *= _sides(self.direction_2.count, self.direction_2.symmetric)
        if total > MAX_PATTERN_COUNT:
            raise ValueError(
                f"The pattern has {total} instances in all; at most "
                f"{MAX_PATTERN_COUNT} are allowed (per-request work bound)."
            )
        _check_skip(self.skip, circular=False)
        return self


class CircularPatternParamsV1(BaseModel):
    """A circular (ring) pattern about a world-space axis.

    ``count`` INCLUDES the seed. Instances are placed every ``angle_deg /
    count`` degrees about the axis for ``k = 1..count-1``, so the closing
    position at ``angle_deg`` is EXCLUSIVE (omitted): ``angle_deg = 360`` with
    ``count = 4`` yields a clean 4-up ring at 0/90/180/270° with no overlapping
    twin at 360° ≡ 0°. To place N instances INCLUSIVELY across a partial arc of
    ``a`` degrees (both ends occupied), set ``angle_deg = a * count / (count -
    1)``. See the module design note above for the connected-solid requirement.
    """

    kind: Literal["circular"] = "circular"
    axis_point: Vec3 = Field(
        description="A point on the world-space axis of rotation (mm)"
    )
    axis_direction: Vec3 = Field(
        description="Direction of the axis of rotation; only its DIRECTION is "
        "used (magnitude ignored; a zero-length vector is a `pattern_bad_axis` "
        "rebuild error)"
    )
    angle_deg: float = Field(
        description="TOTAL sweep about the axis (degrees). Instances are spaced "
        "`angle_deg / count`, so `angle_deg = 360` is a full ring; the closing "
        "instance at `angle_deg` is EXCLUSIVE. Must be in (0, 360] when count "
        "> 1 (a `pattern_bad_angle` rebuild error otherwise)."
    )
    count: int = Field(
        le=MAX_PATTERN_COUNT,
        description="TOTAL instances INCLUDING the seed; an integer >= 1, at "
        "most MAX_PATTERN_COUNT (work bound, audit G2 — over the ceiling is a "
        "parse-time 422). `count < 1` is a `pattern_bad_count` rebuild error; "
        "`count = 1` is a no-op.",
    )
    flip: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description="Turn the other way about the axis (negate its direction). "
        "Absent reads false.",
    )
    axis_ref: PatternAxisRef | None = Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="The picked axis: an origin axis, a model edge or a "
        "cylindrical face, resolved on every rebuild so the ring follows the "
        "part. When present it REPLACES `axis_point` / `axis_direction` (which "
        "then only record what the pick resolved to when it was made); a pick "
        "that no longer resolves is a rebuild error, never a fallback to them.",
    )
    skip: list[PatternInstance] = Field(
        default_factory=list[PatternInstance],
        max_length=MAX_PATTERN_COUNT,
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description=_SKIP_DESCRIPTION + " Ring instances are `i` = 1 .. count - 1.",
    )

    @model_validator(mode="after")
    def _valid_skip(self) -> Self:
        _check_skip(self.skip, circular=True)
        return self


#: Discriminated pattern-geometry union (linear vs circular), the RevolveAxis
#: `kind`-discriminator idiom: a future `path`/`mirror` variant joins additively
#: without a `param_version` bump.
PatternGeometry = Annotated[
    LinearPatternParamsV1 | CircularPatternParamsV1, Field(discriminator="kind")
]


# v2 — THE SCOPE (docs/design/pattern-scope.md, 2026-08-26). The v1 contract is ONE
# field (`pattern`) and the SEED is INFERRED from the body chain, in two places:
# `_pattern_cut_tools` (array the previous feature's removal tool only if that cut
# is the IMMEDIATE predecessor) and the kernel's VACUOUS-CUT FALLBACK (array the
# whole body when no placed tool copy can reach it). Each rule is individually
# defensible; together they mean the same dialog with the same numbers in it
# produces two different KINDS of result and reports `ok` either way. §1 of that
# design measures both flips: an unrelated fillet between the hole and the pattern
# turns 28984.0710 (three holes) into 50040.1770 (three PLATES, bbox X 40 -> 64),
# and moving `spacing_mm` from 8 to 12 on a hole near the +X face turns
# 30798.1512 into 40594.6904. Three product-audit passes have reported this.
#
# The ambiguity is in the INPUT, so `scope` removes it there — the SAME two-member
# `kind`-discriminated union :data:`MirrorScope` uses, with the words changed:
# `body` (the v1 reading, now NAMED) and `features` (an explicit, non-empty,
# TREE-ORDERED selection). SolidWorks ("Features to Pattern"), Fusion (Pattern ->
# Type: Features) and Onshape all ask exactly this question.
#
# Additive under feature-tree §1.4 (`param_version` stays 1): a persisted pattern
# with no `scope` key normalises to `{"kind": "body"}` through
# :meth:`PatternParamsV1._legacy_body_scope`, so every existing row and all four
# shipped pattern goldens validate AND evaluate on the unchanged v1 code path.
# There is deliberately NO "default to the tip" in the DTO (§2.2): the tip is not
# knowable here, and a default that rewrote the meaning of persisted rows would
# reintroduce the very property this removes. Pre-selecting the tip is the DIALOG's
# job, and the dialog sends `scope` explicitly.


#: ``whole`` on a pattern's or a mirror's ``body`` scope (PATTERN-BODY-AFTER-CUT,
#: RESEARCH §42). Left out of the serialized params while false, so a stored
#: feature keeps its meaning, its bytes and its cache keys.
WHOLE_BODY = Field(
    default=False,
    exclude_if=_is_false,
    json_schema_extra=_drop_schema_default,
    description="Copy the whole body, whatever came before. Send `true` on every "
    "new feature. Absent reads false, the older rule: a pattern right after a cut, "
    "or a mirror of a body with a cut, copies that cut instead of the body.",
)


class PatternBodyScope(BaseModel):
    """``scope: {"kind": "body", "whole": true}`` — repeat the CURRENT BODY.

    Without ``whole`` this is the v1 reading, NAMED rather than implied (design §2):
    both inference rules above run verbatim, on the same code path, producing the
    same bytes — so the shipped pattern goldens' byte identity is STRUCTURAL, not
    measured. That reading still flips as §1 measures, which is why the UI writes
    ``whole`` on every new pattern.
    """

    kind: Literal["body"] = "body"
    whole: bool = WHOLE_BODY


class PatternFeaturesScope(BaseModel):
    """``scope: {"kind": "features", "features": [...]}`` — repeat these features.

    The v2 reading (design §2/§3): each selected feature's RECORDED RIGID TOOL
    SOLID(S) are PLACED at the pattern's ``k = 1 .. count-1`` placements and that
    feature's OWN operation (``fuse``/``cut``) is re-applied to the active body, in
    TREE order — never array order (§6: array order is UI-incidental, so honoring
    it would make identical models tessellate to different bytes). The placements
    come from the SAME kernel helpers the ``body`` path calls, so what a selection
    repeats can never drift from what a pattern applies.

    ``features`` names :class:`FeatureRef`s rather than bare UUIDs so each selection
    materializes into ``feature_dependencies`` for free (feature-tree §2.3): deleting
    a patterned feature is a 409-with-dependents, a reorder re-checks the
    strict-backward rule, and a forward/self reference is a write-time 422. A
    non-body-affecting or non-repeatable kind (``sketch``/``datum``, and every
    MODIFIER — fillet/chamfer/shell/draft and the sheet-metal family, which have a
    RESULT and no tool) is refused with the typed per-feature
    ``pattern_feature_unsupported`` at rebuild.

    ``min_length=1`` because an empty selection is authoring nonsense, not a no-op
    pattern, and duplicate ids are a 422 rather than silently deduplicated — naming
    a feature twice leaves the intent (twice? once?) unstated, which is the mistake
    v1 made.
    """

    kind: Literal["features"]
    features: list[FeatureRef] = Field(
        min_length=1,
        max_length=MAX_PATTERN_SCOPE_FEATURES,
        description="The features to repeat, each a `FeatureRef` to an earlier "
        "body-affecting feature of this tree. Applied in TREE order (the array "
        "order is ignored — design §6); at least one, at most "
        "MAX_PATTERN_SCOPE_FEATURES (work bound); duplicates are a 422.",
    )

    @model_validator(mode="after")
    def _reject_duplicate_features(self) -> Self:
        """Duplicate selected ids are a 422 (design §2), never deduplicated."""
        seen: set[uuid.UUID] = set()
        for ref in self.features:
            if ref.feature_id in seen:
                raise ValueError(
                    f"Pattern scope names feature {ref.feature_id} more than once; "
                    "a feature is repeated exactly once per instance, so a "
                    "duplicate leaves the intent unstated. Remove the repeat."
                )
            seen.add(ref.feature_id)
        return self


#: The pattern's SCOPE union (design §2), discriminated on ``kind``: `body` (v1) or
#: `features` (v2) — the :data:`MirrorScope` idiom, and a discriminated union rather
#: than ``features: list[FeatureRef] | None`` for the same reason: ``None`` and
#: "repeat the body" would be two spellings of one meaning, the exact smell that
#: made v1's semantic implicit. A future third reading (``kind: "bodies"``,
#: multi-body selection) joins additively with no ``param_version`` bump.
PatternScope = Annotated[
    PatternBodyScope | PatternFeaturesScope, Field(discriminator="kind")
]


class PatternParamsV1(BaseModel):
    """Repeat the current single body into a linear row or circular ring.

    Wraps the discriminated :data:`PatternGeometry` under ``pattern`` (the
    nested-discriminator idiom of :class:`RevolveParamsV1`'s ``axis``). In the
    ``body`` scope a pattern carries NO ``FeatureRef``: it operates on the implicit
    single body chain that exists at its point in the tree (design §7.6), so its
    dependency on the prior body-affecting feature is tree order, not a reference.
    See the module-level DESIGN DECISION note for the v1 "pattern the whole body +
    union" semantics and its stated limitations.

    ``scope`` (v2, docs/design/pattern-scope.md) states WHAT is repeated — the whole
    ``body`` (the reading above, kept verbatim) or an explicit selection of
    ``features``, which DOES materialize ``feature_dependencies``. It defaults to
    ``body`` and a persisted params blob with no ``scope`` key reads as ``body``
    (:meth:`_legacy_body_scope`), so every pattern authored before v2 evaluates on
    unchanged code.
    """

    pattern: PatternGeometry = Field(
        description="Linear or circular pattern geometry (discriminated on `kind`)"
    )
    scope: PatternScope = Field(
        default_factory=PatternBodyScope,
        description="WHAT to repeat (discriminated on `kind`): `body` repeats the "
        "current body (the v1 reading — cut-aware, with the vacuous-cut fallback), "
        "`features` places the recorded tool solids of an explicit tree-ordered "
        "selection and re-applies each feature's own boolean. Absent reads `body`, "
        "so pre-v2 patterns are unchanged (design §2.1).",
        json_schema_extra=_drop_schema_default,
    )

    @model_validator(mode="before")
    @classmethod
    def _legacy_body_scope(cls, data: Any) -> Any:
        """Read a scope-less (or explicitly null) params blob as the ``body`` scope.

        The v2 additive migration (design §2.1), the SAME idiom
        :meth:`MirrorParamsV1._legacy_body_scope` uses: params persisted before
        ``scope`` existed carry only ``{pattern}``, so normalising the missing key to
        ``{"kind": "body"}`` keeps them valid with NO stored-shape change and NO
        ``param_version`` bump. ``scope: null`` is normalised too, so a client that
        round-trips an omitted optional as an explicit null is not a 422.
        """
        if not isinstance(data, dict):
            return data
        fields = cast("dict[str, Any]", data)
        if fields.get("scope") is not None:
            return fields
        return {**fields, "scope": {"kind": "body"}}
