"""The section view's cutting plane and its cutting line (drawings-section.md §1).

Split out of :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from
there, so ``from loft_wire.drawings import SectionViewParams`` keeps working.

A section is cut one of two ways:

* by a DATUM (``plane``): one of the origin planes or an axis-aligned datum
  feature, the original v1 path; or
* by a CUTTING LINE drawn on a parent view (``cut_line``), the way SolidWorks'
  Section View tool, Fusion's Section View and Onshape's Section view all work
  (DRAWINGS-DRAFTER, benchmark 2026-12 item 9). The line lies in the parent
  view's plane, at any position, and the cutting plane is the plane through it
  along the parent's line of sight. The composer draws the line on the parent
  with its arrows and letters, and captions the section ``SECTION A-A``.
"""

import json
import uuid
from typing import Annotated, Literal, Self, cast

from pydantic import BaseModel, Field, StringConstraints, model_validator

from loft_wire.drawing_house import ADDITIVE
from loft_wire.features import EdgeSignature, GeomRef

#: The views a cutting line can be drawn on: the orthographic standard views
#: (an isometric view has no true-size plane to draw a cut in).
SectionParentView = Literal["front", "top", "right"]

#: A section's letter: "A" for SECTION A-A. One or two capitals (after Z, AA).
SectionLabel = Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,2}$")]


#: Marks the section half of a cut edge's ``topo_name`` (DRAW-SECTION-DIM). An edge
#: the cutting plane makes has one model face beside it and the cut on the other
#: side, so its name pairs that face's name with a ``section:...`` token. No model
#: face can have such a name, so it never resolves to an edge of the whole part.
SECTION_CUT_TOKEN = "section:"


def section_cut_name(name: str | None) -> tuple[str, str] | None:
    """``(face name, section token)`` of a cut edge's ``topo_name``, or ``None`` for
    the name of an edge of the part."""
    if name is None or SECTION_CUT_TOKEN not in name:
        return None
    try:
        pair = json.loads(name)
    except ValueError:
        return None
    if (
        not isinstance(pair, list)
        or len(cast("list[object]", pair)) != 2
        or not all(isinstance(half, str) for half in cast("list[object]", pair))
    ):
        return None
    a, b = cast("list[str]", pair)
    if b.startswith(SECTION_CUT_TOKEN):
        return a, b
    return (b, a) if a.startswith(SECTION_CUT_TOKEN) else None


def is_section_cut_edge(edge: EdgeSignature) -> bool:
    """Whether *edge* is one the cutting plane made (named by a section token)."""
    return section_cut_name(edge.topo_name) is not None


class SectionLinePoint(BaseModel):
    """A point in a parent view's plane, in MODEL millimetres (scale 1:1).

    The parent view's own frame (x right, y up, the frame its projected edges use
    divided by the view scale), so a cutting line stays put when the sheet's
    scale changes.
    """

    x_mm: float = Field(allow_inf_nan=False, description="X in the parent view (mm)")
    y_mm: float = Field(allow_inf_nan=False, description="Y in the parent view (mm)")


class SectionCutLine(BaseModel):
    """A cutting line drawn on a parent view (benchmark 2026-12 item 9).

    ``a`` and ``b`` are the line's two ends in the parent's plane. The cutting
    plane contains the line and the parent's line of sight. v1 sections are
    horizontal or vertical in the parent (the default of every CAD section tool),
    so the plane is a principal plane at any offset; a slanted line is the typed
    ``section_plane_not_principal`` error.

    ``through`` is the circular rim of a hole the line was snapped through. It is
    re-resolved on every rebuild, so the section follows the hole when a model
    edit moves it (the line keeps its direction and passes through the hole's
    current centre). Null for a line placed freely.
    """

    parent: SectionParentView = Field(description="The view the line is drawn on")
    a: SectionLinePoint = Field(description="First end of the cutting line")
    b: SectionLinePoint = Field(description="Second end of the cutting line")
    through: EdgeSignature | None = Field(
        default=None,
        description="A hole rim the line passes through the centre of; the line "
        "follows that hole after a model edit. Null for a free line.",
    )


class SectionViewParams(BaseModel):
    """The cutting plane + half selection of a section view (drawings-section.md §1).

    Exactly one of ``plane`` and ``cut_line`` is set. ``plane`` is the shipped
    :data:`~loft_wire.features.GeomRef` (``DatumPlaneRef`` for one of the XY/XZ/YZ
    origin planes, or a ``FeatureRef`` to an axis-aligned offset / midplane datum
    FEATURE in the referenced part) — the EXACT union a sketch's plane reference
    uses. ``cut_line`` is a line drawn on a parent view (:class:`SectionCutLine`).

    ``flip`` chooses which half is removed (§4). For a datum section, ``false``
    (default) removes the eye-side material, ``true`` the far side. For a cutting
    line it reverses the arrows: by default a horizontal line looks up the parent
    sheet and a vertical one looks left (the section placed below / right of its
    parent in third angle), and the material between the viewer and the line is
    removed.
    """

    plane: GeomRef | None = Field(
        default=None,
        description="The cutting plane, as a datum reference (reused GeomRef): a "
        "DatumPlaneRef (XY/XZ/YZ) or a FeatureRef to an axis-aligned offset/midplane "
        "datum. Null when the section is cut by `cut_line`.",
    )
    cut_line: SectionCutLine | None = Field(
        default=None,
        description="A cutting line drawn on a parent view; null for a datum section",
    )
    label: SectionLabel | None = Field(
        default=None,
        description="The section letter: 'A' captions SECTION A-A. Null (a section "
        "stored before labels) is given the next free letter in sheet order when "
        "the drawing is read (A, B, C ..., skipping I, O and Q).",
    )
    flip: bool = Field(
        default=False,
        description="Which half is removed (§4): false (default) removes the eye-side "
        "material; true the far side. For a cutting line, it reverses the arrows.",
    )

    @model_validator(mode="after")
    def _one_cutter(self) -> Self:
        if (self.plane is None) == (self.cut_line is None):
            raise ValueError(
                "A section view is cut by exactly one of `plane` (a datum) or "
                "`cut_line` (a line drawn on a parent view)."
            )
        return self


class SectionLineResult(BaseModel):
    """The cutting line a section view echoes for its parent view to draw.

    In the parent's PROJECTED frame (model mm x view scale, the frame of its
    :class:`~loft_wire.drawings.ProjectedViewEdge` coordinates), after the
    ``through`` hole was re-resolved. ``sight_x``/``sight_y`` is the unit
    direction the arrows point (the direction of sight) in that frame.
    """

    parent: SectionParentView
    label: SectionLabel
    ax: float
    ay: float
    bx: float
    by: float
    sight_x: float
    sight_y: float


class SectionStroke(BaseModel):
    """One straight stroke of a placed cutting line (sheet-SVG mm)."""

    x1: float
    y1: float
    x2: float
    y2: float


class SectionSheetPoint(BaseModel):
    """A point of a placed cutting line (sheet-SVG mm)."""

    x: float
    y: float


class ComposedSectionLine(BaseModel):
    """A cutting line placed on its parent view (ISO 128-40 / ASME Y14.3).

    ``chain`` is the thin chain line along the cut (long dash, short dash);
    ``thick`` the two thick end strokes; ``arrows`` the two filled arrowheads at
    the ends, pointing in the direction of sight, each on a thin shaft in
    ``shafts``; ``letters`` where the section letter is stamped beside each arrow.
    Everything is in final sheet-SVG space (mm, y down).
    """

    label: SectionLabel
    chain: list[SectionStroke] = Field(description="Thin chain-line dashes")
    thick: list[SectionStroke] = Field(description="Thick strokes at the ends")
    shafts: list[SectionStroke] = Field(description="Thin arrow shafts")
    arrows: list[list[SectionSheetPoint]] = Field(
        description="Filled arrowhead triangles (three points each)"
    )
    letters: list[SectionSheetPoint] = Field(
        description="Where the section letter is stamped (text centre)"
    )


#: ``DrawingViewResult.section_line`` (aliased here to keep drawings.py's size).
SectionLineField = Annotated[
    SectionLineResult | None,
    Field(description="A cut-line section's line, for its parent view to draw"),
]
#: ``DrawingViewResult.section_label``: the letter a section view captions.
SectionLabelField = Annotated[
    SectionLabel | None,
    Field(description="A section view's letter (SECTION A-A); null for other views"),
]

#: Which stored view this is, so that a sheet can hold several sections. Null on a
#: request without ids: then the projection alone names the view.
ViewIdField = Annotated[
    uuid.UUID | None,
    Field(
        **ADDITIVE,
        description="The stored view's id; several sections share one projection, "
        "and this tells them apart. Null: the projection alone names the view.",
    ),
]
#: ``EvaluateDrawingViewsRequest.view_ids``.
ViewIdsField = Annotated[
    list[uuid.UUID],
    Field(
        max_length=32,
        **ADDITIVE,
        description="The stored ids of `views`, in the same order; each result echoes "
        "its own as `view_id`. Empty: the projection alone names a view.",
    ),
]
