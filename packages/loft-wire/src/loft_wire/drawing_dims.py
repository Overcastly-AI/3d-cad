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

from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, field_validator, model_validator

from loft_wire.drawing_house import ADDITIVE
from loft_wire.drawing_tolerance import (
    BasicTolerance,
    DimensionAffix,
    DimensionTolerance,
    ReferenceTolerance,
    validate_dimension_text,
)
from loft_wire.features import EdgeSignature


class SheetPoint(BaseModel):
    """A 2D point in SHEET space (mm), origin at the title-block corner (§9 q4).

    Sheet space is millimeters at 1:1; a view's scale maps model-mm → sheet-mm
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


class ComposedPoint(BaseModel):
    """A 2D point in FINAL sheet-SVG space (mm, y-DOWN, top-left origin)."""

    x_mm: float = Field(description="X on the sheet (mm, SVG space)")
    y_mm: float = Field(description="Y on the sheet (mm, SVG space, y-down)")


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
    offset_toward: SheetPoint | None = Field(
        default=None,
        **ADDITIVE,
        description="The way a positive `offset_mm` goes on the paper: a direction "
        "(x right, y down), of which only the side of the dimension line counts. "
        "Null: away from the view's centre, which is no answer for a size whose "
        "middle is that centre.",
    )
    text_pos: SheetPoint | None = Field(
        default=None, description="Optional text-position override (sheet mm)"
    )
    text_offset: SheetPoint | None = Field(
        default=None,
        **ADDITIVE,
        description="Where the text sits from what it measures: millimeters of paper "
        "(x right, y down) from the circle's center, from an angle's corner, or from "
        "where a linear value sits by itself. It follows the view when the view moves "
        "or changes scale, and wins over `text_pos`, which is a fixed point of the "
        "sheet.",
    )
    text_home: SheetPoint | None = Field(
        default=None,
        **ADDITIVE,
        description="Where `text_pos` would be if the sheet were large enough; set "
        "while a smaller sheet holds it at the border, so a larger one puts it back.",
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
    tolerance: DimensionTolerance | None = Field(
        default=None,
        **ADDITIVE,
        description="The tolerance the user set on this dimension; null = none, so "
        "the sheet's general tolerance (when it states one) applies.",
    )
    prefix: DimensionAffix | None = Field(
        default=None, **ADDITIVE, description="Text before the value ('2X')"
    )
    suffix: DimensionAffix | None = Field(
        default=None, **ADDITIVE, description="Text after the value ('TYP')"
    )

    @field_validator("prefix", "suffix")
    @classmethod
    def _affix_prints(cls, value: str | None) -> str | None:
        return validate_dimension_text(value)

    @model_validator(mode="after")
    def _tolerance_suits_the_dimension(self) -> Self:
        """Degrees on an angle only; an ISO 286 fit on a size only."""
        tol = self.tolerance
        if tol is None or isinstance(tol, BasicTolerance | ReferenceTolerance):
            return self
        kind: str = getattr(self, "type", "")
        if tol.type == "fit":
            if kind not in ("linear", "diameter", "hole_callout"):
                raise ValueError("A fit applies to a length or a diameter.")
        elif (tol.unit == "deg") != (kind == "angular"):
            raise ValueError(
                "An angle's tolerance is in degrees; a length's in mm or inches."
            )
        return self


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


class ComposedTextRun(BaseModel):
    """One piece of a dimension's text, centered on (dx, dy) from the text's center
    before the text is turned by its angle (dx along it, dy down)."""

    dx: float
    dy: float
    size_mm: float = Field(description="Text height (mm)")
    text: str


class ComposedDimText(BaseModel):
    """A placed dimension's stamped value — position, upright angle, label string."""

    x: float
    y: float
    angle: float = Field(description="Upright text angle (degrees)")
    value: str = Field(description="Stamped label ('Ø10.000' / '~40.000' / '90.0°')")
    runs: list[ComposedTextRun] = Field(
        default_factory=list[ComposedTextRun],
        **ADDITIVE,
        description="The label's pieces when it is not one line of text (stacked "
        "deviations or limits): draw these instead of `value`, which stays the plain "
        "reading ('40 +0.1/-0.05')",
    )
    raised_places: int | None = Field(
        default=None,
        **ADDITIVE,
        description="The decimals the size is printed with, when its tolerance needs "
        "more than the dimension's chosen precision (40.05 ±0.05 at 1 place)",
    )


class ComposedDimLine(BaseModel):
    """One straight rule of a placed dimension (extension or dimension line)."""

    x1: float
    y1: float
    x2: float
    y2: float
    role: Literal["extension", "dimension", "box"] = Field(
        description="`extension` = thin witness line; `dimension` = arrowed measure; "
        "`box` = the frame round a basic size, drawn over the paper behind its text"
    )


class ThreadCalloutRow(BaseModel):
    """One line of the thread schedule — a designation, its count, its tap drill."""

    designation: str = Field(
        description='Drawing designation, ASCII ("M6x1") — the kernel\'s '
        "`format_designation`, never re-derived here"
    )
    quantity: int = Field(
        ge=1, description="How many holes in the part carry this designation"
    )
    tap_drill_mm: float = Field(
        gt=0,
        description="ISO recommended tap drill (nominal - pitch, mm) — the "
        "diameter the kernel actually bored, and what the shop sets up",
    )
