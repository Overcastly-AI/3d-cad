"""Drafter-grade dimension pieces: placement, display precision and hole callouts.

DRAWINGS-DRAFTER (benchmark 2026-12 items 8/9). Split out of
:mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from there, so
``from loft_wire.drawings import DimensionPlacement`` keeps working.

* :class:`DimensionStyle` is the display half every dimension type shares. Today
  that is ``precision``: the number of decimal places stamped. ``"auto"`` is the
  drafting default (ISO 129-1 §5.4 / the SolidWorks ISO template): up to two
  places with trailing zeros dropped, so the plate reads ``100`` and the hole
  ``Ø6.6``, never ``100.000``; documents gives every NEW dimension ``"auto"``.
  An explicit precision stamps exactly that many places (``2`` gives
  ``100.00``), which is what a drafter sets for a toleranced size. ``None`` (a
  dimension stored before precision existed) keeps printing what it always did:
  three places for a length, one for an angle, zeros kept.
* :class:`HoleCalloutDimensionParams` is the hole callout every CAD drawing tool
  has (SolidWorks Hole Callout, Fusion "Hole and thread note", Onshape Hole
  callout): pick one rim of a hole, and the sheet says ``4X Ø9 THRU`` or
  ``Ø6.6 ↧ 10``. The count, diameter, depth and THRU-ness are measured off the
  current body (:class:`HoleCallout`), so the callout updates after a model edit
  like every other dimension.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from loft_wire.features import EdgeSignature


class SheetPoint(BaseModel):
    """A 2D point in SHEET space (mm), origin at the title-block corner (§9 q4).

    Sheet space is millimetres at 1:1; a view's scale maps model-mm → sheet-mm
    (design §9 open-q 4). Used for view placement, dimension text, and note
    positions. Full precision; a non-finite coordinate is a request-validation
    422 (``allow_inf_nan=False``), never a silently-defaulted position.
    """

    x_mm: float = Field(
        allow_inf_nan=False, description="X on the sheet, mm from the origin corner"
    )
    y_mm: float = Field(
        allow_inf_nan=False, description="Y on the sheet, mm from the origin corner"
    )


class DimensionPlacement(BaseModel):
    """Authored 2D placement of a dimension on the sheet (design §3.1).

    Placement is AUTHORED data (which side of the geometry the dimension line +
    witness lines sit, and the text position); the measured VALUE is always taken
    from the model, never typed (a v1 drawing dimension is driven-by-geometry,
    never driving — design §3.1). ``offset_mm`` is the signed distance of the
    dimension line from the geometry in the view plane; ``text_pos`` optionally
    overrides the text placement (for a diameter, radius or hole callout it is
    where the leader's text sits).
    """

    offset_mm: float = Field(
        default=0.0,
        allow_inf_nan=False,
        description="Signed offset of the dimension line from the geometry (mm)",
    )
    text_pos: SheetPoint | None = Field(
        default=None, description="Optional text-position override (sheet mm)"
    )


#: Decimal places a dimension stamps (0-4): the SolidWorks / Fusion precision list.
DimensionPrecision = Annotated[int, Field(ge=0, le=4)]


class DimensionStyle(BaseModel):
    """How a dimension's value is displayed — shared by every dimension type."""

    precision: DimensionPrecision | Literal["auto"] | None = Field(
        default=None,
        description="Decimal places to stamp (0-4), or 'auto' for the drafting "
        "default (ISO 129-1): up to 2 places with trailing zeros dropped ('100', "
        "'6.6'); new dimensions get 'auto'. An explicit value stamps exactly that "
        "many places ('100.00'). Null is a dimension stored before precision "
        "existed: 3 places for a length, 1 for an angle, as it always printed.",
    )


class HoleCalloutDimensionParams(DimensionStyle):
    """A hole callout on one rim of a hole: ``4X Ø9 THRU`` / ``Ø6.6 ↧ 10``.

    ``edge`` is the circular rim the user picked (any rim of the hole; the
    callout is a property of the cylindrical bore it bounds). Geometry measures
    the diameter, the depth or THRU, and the count of identical holes in the
    part (same diameter, same axis direction, same depth) off the current body.
    """

    type: Literal["hole_callout"] = "hole_callout"
    edge: EdgeSignature = Field(description="A circular rim of the hole")
    placement: DimensionPlacement = Field(
        default_factory=DimensionPlacement, description="Authored 2D placement"
    )


class HoleCallout(BaseModel):
    """What a hole callout measured off the body (the stamped text's facts).

    ``count`` is how many holes in the part share this hole's diameter, axis
    direction and depth (the ``4X``); ``thru`` is true when the bore runs out of
    the material at both ends, and ``depth_mm`` (null when ``thru``) is the
    bore's length along its axis otherwise (a Hole feature's depth from its
    face). A Hole feature's counterbore or countersink rides along, so the
    callout reads as the Hole Wizard's does.
    """

    count: int = Field(ge=1, description="Identical holes in the part (the 'NX')")
    diameter_mm: float = Field(description="Bore diameter (mm)")
    thru: bool = Field(description="True when the bore runs through the material")
    depth_mm: float | None = Field(
        default=None, description="Bore depth along its axis (mm); null when THRU"
    )
    cbore_diameter_mm: float | None = Field(
        default=None,
        description="Counterbore diameter (mm) of a Hole feature's counterbore; "
        "null when the hole has none",
    )
    cbore_depth_mm: float | None = Field(
        default=None, description="Counterbore depth from the face (mm), or null"
    )
    csink_diameter_mm: float | None = Field(
        default=None,
        description="Countersink mouth diameter (mm) of a Hole feature's "
        "countersink; null when the hole has none",
    )
    csink_angle_deg: float | None = Field(
        default=None, description="Countersink included angle (degrees), or null"
    )
