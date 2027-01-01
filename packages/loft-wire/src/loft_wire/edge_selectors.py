"""Edge selectors for fillet and chamfer: predicates, picks and RULES.

Body-modifying features (fillet, chamfer) name edges of the body at their point
in the tree. Three families, one ``kind``-discriminated union
(:data:`EdgeSelector`):

* **Predicates** (``all_edges``, ``axis_parallel``): a geometric filter over
  every edge, re-run each rebuild.
* **Picks** (``edges``): specific clicked edges, each a stage-1
  :class:`EdgeSubshapeRef` resolved against the body (topological naming §10).
  ``tangent_chain`` extends each pick along its tangent neighbours on every
  rebuild, as SolidWorks' "Tangent propagation" and Fusion's "Tangent chain" do.
* **Rules** (``feature_edges``, ``between``): Fusion 360's rule fillet. The
  edges of a feature's faces, or the edges where one set of faces/features
  meets another ("ribs x floor"). They are stored as the RULE, never as the
  edges it found, so they re-resolve after an upstream edit: a fifth rib adds
  its root edges to the fillet with no re-pick. A rule that finds no edge is
  an ``ok`` feature that leaves the body unchanged and carries a
  ``rule_no_edges`` warning (never a silent no-op).

Which feature owns a face is the per-face provenance the viewport already uses
to highlight a selected feature's faces (``geometry.kernel.provenance``): the
earliest feature after which the face's supporting surface existed. So "the
faces of Extrude3" in a rule are exactly the faces the app lights when Extrude3
is selected in the tree.

Every new member is ADDITIVE: persisted ``all_edges`` / ``axis_parallel`` /
``edges`` selectors validate and evaluate byte-identically (``tangent_chain``
absent reads ``False``, the old behaviour), so fillet/chamfer stay at
``param_version`` 1.
"""

from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.refs import FeatureRef, SubshapeRef
from loft_wire.signatures import EdgeSubshapeRef

#: Ceiling on picked-subshape refs in one edge/face selector. Each ref is one
#: signature resolution against the current body plus one edge/face fed to a
#: single fillet/chamfer/shell — 500 picked edges is beyond any real selection
#: while bounding the resolve + kernel-op fan-out of one feature.
MAX_SELECTOR_REFS = 500


def _drop_schema_default(schema: dict[str, Any]) -> None:
    """Make a defaulted field OPTIONAL in the generated TS client.

    The same idiom as ``loft_wire.features._drop_schema_default``: a schema
    ``default`` makes openapi-typescript mark the property required, which
    would force every existing selector literal in the web app to carry it.
    """
    schema.pop("default", None)


class AllEdgesSelector(BaseModel):
    """Every edge of the target body (the whole-body round-over)."""

    kind: Literal["all_edges"]


class AxisParallelEdgesSelector(BaseModel):
    """Every straight edge parallel to a world axis (e.g. Z = the vertical
    edges of an upright prism). Curved edges never match — an arc has no
    single direction. Deterministic and rebuild-stable: a geometric predicate,
    not a stored edge id."""

    kind: Literal["axis_parallel"]
    axis: Literal["X", "Y", "Z"]


class PickedEdgesSelector(BaseModel):
    """SPECIFIC picked edges, named by stage-1 :class:`EdgeSignature` refs.

    The topological-naming variant (design §2.4/§10) — the "the edge I clicked"
    selection the predicates structurally cannot express. Each ref is an
    :class:`EdgeSubshapeRef` the geometry service resolves against the current
    body — nearest-within-tolerance, exactly one or an honest error. At least
    one ref (an empty pick is a request-validation 422, never a silent no-op).

    ``tangent_chain`` extends every resolved pick along its tangent neighbors
    (edges that continue it with no kink at a shared vertex) on EVERY rebuild,
    so the chain is a rule: if an edit adds a tangent arc to the loop, the
    fillet follows it. OCCT's blend propagates along a tangent chain whatever
    the edge list says (ChFi3d), so ``false`` cannot stop a round at a tangent
    vertex; what ``true`` adds is that the chain is IN the selection, which is
    what the dialog previews and what the fillet's face names are built from.
    Absent reads ``false``, so a persisted pick rebuilds exactly as before.
    """

    kind: Literal["edges"]
    refs: list[EdgeSubshapeRef] = Field(
        min_length=1,
        max_length=MAX_SELECTOR_REFS,
        description="The specific picked edges (>= 1, bounded by "
        "MAX_SELECTOR_REFS — work bound, audit G2), each a stage-1 "
        "EdgeSignature reference resolved against the current body",
    )
    tangent_chain: bool = Field(
        default=False,
        description="Extend each picked edge along its tangent neighbors on "
        "every rebuild (SolidWorks' Tangent propagation, Fusion's Tangent "
        "chain). Absent reads false: the picked edges alone, as before.",
        json_schema_extra=_drop_schema_default,
    )


#: Which edges a rule keeps by the angle its two faces make, as Fusion's rule
#: fillet "Topology" and SolidWorks' FilletXpert do. ``concave``: an inside
#: corner, where material fills more than half the space round the edge (a rib
#: root, a boss root). ``convex``: an outside corner (a rib top). ``all``:
#: either. An edge where the two faces meet tangentially (the boundary of an
#: earlier fillet) has no corner to round and is never taken by a rule.
EdgeConvexity = Literal["all", "concave", "convex"]

_CONVEXITY_DESCRIPTION = (
    "Keep only inside corners (concave: roots), only outside corners (convex: "
    "tops), or both (all). Tangent (smooth) edges are never taken. Absent "
    "reads all."
)


class EdgeRuleSide(BaseModel):
    """A set of faces a rule is about: the faces of whole features, plus
    picked faces. The two are unioned.

    ``features``: every face of the body that the per-face provenance gives to
    one of these features (the faces the tree lights when the feature is
    selected). Naming a pattern names its copies; name the seed feature too
    for the original.

    ``faces``: picked planar faces. A picked face stands for every face of
    the body on the SAME plane, facing the same way, so a floor that later
    ribs split into pieces is still the whole floor. Each is resolved as any
    picked face is (history name first, then the signature tiers). A face
    known by name that is gone is an error; one saved without a name stands for
    the plane it was picked in.
    """

    features: list[FeatureRef] = Field(
        default_factory=list[FeatureRef],
        max_length=MAX_SELECTOR_REFS,
        description="Earlier body-affecting features whose faces this side "
        "takes (per-face provenance).",
    )
    faces: list[SubshapeRef] = Field(
        default_factory=list[SubshapeRef],
        max_length=MAX_SELECTOR_REFS,
        description="Picked planar faces; each takes every face of the body "
        "on its plane (a floor split by ribs stays one floor).",
    )

    @model_validator(mode="after")
    def _not_empty(self) -> Self:
        if not self.features and not self.faces:
            raise ValueError("a rule side names at least one feature or face")
        return self


class FeatureEdgesSelector(BaseModel):
    """ALL EDGES OF A FEATURE: every edge with at least one face in ``source``.

    Fusion 360's rule fillet "All edges" of a selected feature, with the
    concave/convex filter of its Topology option: ``concave`` rounds a rib's
    roots, ``convex`` its top edges. Re-resolved each rebuild.
    """

    kind: Literal["feature_edges"]
    source: EdgeRuleSide = Field(description="The features/faces whose edges are taken")
    convexity: EdgeConvexity = Field(
        default="all",
        description=_CONVEXITY_DESCRIPTION,
        json_schema_extra=_drop_schema_default,
    )


class BetweenEdgesSelector(BaseModel):
    """BETWEEN FEATURES / FACES: every edge with one face in ``a`` and the
    other in ``b``.

    Fusion 360's rule fillet "Between faces/features" (ribs x floor, boss x
    wall). Re-resolved each rebuild, so adding a rib adds its root edges.
    """

    kind: Literal["between"]
    a: EdgeRuleSide = Field(description="First set (e.g. the rib features)")
    b: EdgeRuleSide = Field(description="Second set (e.g. the floor face)")
    convexity: EdgeConvexity = Field(
        default="all",
        description=_CONVEXITY_DESCRIPTION,
        json_schema_extra=_drop_schema_default,
    )


#: Discriminated edge-selection union for body-modifying features. Every member
#: after the two predicates is ADDITIVE; persisted selectors are unchanged, so
#: fillet/chamfer ``param_version`` stays 1.
EdgeSelector = Annotated[
    AllEdgesSelector
    | AxisParallelEdgesSelector
    | PickedEdgesSelector
    | FeatureEdgesSelector
    | BetweenEdgesSelector,
    Field(discriminator="kind"),
]

#: The rule members of :data:`EdgeSelector` (stored as a rule, re-resolved per
#: rebuild, and an empty result is a warning rather than an error).
EdgeRuleSelector = FeatureEdgesSelector | BetweenEdgesSelector


class FeatureWarning(BaseModel):
    """A non-fatal finding on an ``ok`` feature, for the tree and the dialog.

    ``rule_no_edges``: a fillet/chamfer rule found no edge on this rebuild, so
    the feature left the body unchanged. Expected after some edits (the ribs it
    named were deleted), and never silent.
    """

    code: Literal["rule_no_edges"]
    message: str
