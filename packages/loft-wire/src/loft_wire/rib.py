"""Rib and Web: thin walls grown from open sketch lines to the body (RIB-WEB).

Fusion 360's *Rib* and *Web* and SolidWorks' *Rib* as one feature. The sketch
holds the rib's lines (lines, arcs, chains of them; construction geometry is
ignored), never a closed profile, and ``direction`` says how they are seen:

* ``parallel`` (Fusion's Rib): from the side. Each line is the top edge of a
  rib that grows IN the sketch plane, square to its chord: toward the sketch's
  -y for a line that runs left to right, whichever way it was drawn.
  ``thickness_mm`` is across the sketch plane.
* ``normal`` (Fusion's Web): from above. The lines grow against the sketch
  normal, down to the body, and may cross and branch. ``thickness_mm`` is
  across each line, in the sketch.

``extent`` ``to_next`` (the default, as in both programs) fills down to the
body, whatever its shape; ``distance`` stops ``distance_mm`` from the line.
Either way the line's ends run on until they meet a wall (or, for a web,
another web), so a line need not be drawn to the wall.

``draft_angle_deg`` leans both flanks outward, so the rib is thinnest at its line
and widens toward the wall or floor it lands on, as a mould needs. The draft runs
the way the rib grows: against the sketch normal for ``normal``; square to the
line's chord for ``parallel``, from the line's highest point. ``thickness_at``
says where ``thickness_mm`` is measured (Fusion's *Start: From Top / From Bottom*,
SolidWorks' *At Sketch Plane / At Wall Interface*). ``base`` is the deepest point
a rib of that thickness reaches, so no part of the drafted rib is thicker.

A rib always joins the ACTIVE body (there is no New Body or Cut rib), and it
is refused rather than built partly: ``rib_line_closed``,
``rib_line_unsupported``, ``rib_ends_open`` (an end runs past the body),
``rib_misses_body``, ``rib_no_room`` (the line is inside the body),
``rib_draft_too_steep`` (the draft leaves no thickness at the line),
``no_prior_body``.
"""

from typing import Literal

from pydantic import BaseModel, Field

from loft_wire.feature_envelope import FeatureEnvelopeBase
from loft_wire.refs import FeatureRef

#: The steepest draft a rib takes (degrees); moulds use 0.5 to 3.
MAX_RIB_DRAFT_DEG = 30.0


class RibParamsV1(BaseModel):
    """A rib or web on the open lines of an earlier sketch (module docstring)."""

    profile: FeatureRef = Field(
        description="The EARLIER sketch whose open lines and arcs the rib grows from."
    )
    direction: Literal["parallel", "normal"] = Field(
        default="parallel",
        description="`parallel`: the line is the rib's top edge seen from the "
        "side and the rib grows in the sketch plane (Fusion's Rib). `normal`: "
        "the lines are seen from above and grow against the sketch normal, and "
        "may cross (Fusion's Web).",
    )
    thickness_mm: float = Field(
        gt=0, allow_inf_nan=False, description="Whole thickness of the rib (mm)."
    )
    side: Literal["symmetric", "one_side", "other_side"] = Field(
        default="symmetric",
        description="Where the thickness lies about the line: half each side; or "
        "all on one side: the sketch normal's side for `parallel`; the left of a "
        "line taken left to right (its +y side) for `normal`. `other_side` is "
        "the opposite one.",
    )
    extent: Literal["to_next", "distance"] = Field(
        default="to_next",
        description="`to_next` fills down to the body; `distance` stops "
        "`distance_mm` from the line (or at the body, when that is nearer).",
    )
    distance_mm: float = Field(
        default=10.0,
        gt=0,
        allow_inf_nan=False,
        description="Depth from the line (mm) with extent `distance`; kept but "
        "unused with `to_next`, so switching back restores it.",
    )
    flip: bool = Field(
        default=False, description="Grow the rib the opposite way from the line."
    )
    draft_angle_deg: float = Field(
        default=0.0,
        ge=0,
        le=MAX_RIB_DRAFT_DEG,
        allow_inf_nan=False,
        description="Lean of each flank (degrees): the rib widens from its line "
        "toward the wall or floor it lands on. 0 is a plain rib.",
    )
    thickness_at: Literal["top", "base"] = Field(
        default="top",
        description="Where `thickness_mm` is measured when there is a draft: "
        "`top`, at the sketch line; `base`, at the deepest point of the rib. "
        "Kept but unused without a draft.",
    )


class RibFeature(FeatureEnvelopeBase):
    """``{"type": "rib", "version": 1, "params": {...}}`` envelope."""

    type: Literal["rib"]
    version: Literal[1]
    params: RibParamsV1
