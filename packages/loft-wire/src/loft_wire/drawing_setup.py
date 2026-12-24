"""A sheet's size and scale, and how its views line up: what can be changed after a
drawing is laid out.

Split from :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from there.
Every field added to a stored or composed model is additive: a sheet that sets none
of them serializes and composes as it always did.
"""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from loft_wire.drawing_dims import SheetPoint
from loft_wire.drawing_house import ADDITIVE

#: Standard sheet sizes (ISO A-series + ANSI). What documents stores; the
#: composed artifact's physical extents are :data:`SHEET_MM_LANDSCAPE`.
SheetSize = Literal[
    "A4", "A3", "A2", "A1", "A0", "ANSI_A", "ANSI_B", "ANSI_C", "ANSI_D"
]

#: Sheet orientation.
SheetOrientation = Literal["landscape", "portrait"]

#: Width and height (mm) of each size, landscape.
SHEET_MM_LANDSCAPE: dict[SheetSize, tuple[float, float]] = {
    "A4": (297.0, 210.0),
    "A3": (420.0, 297.0),
    "A2": (594.0, 420.0),
    "A1": (841.0, 594.0),
    "A0": (1189.0, 841.0),
    "ANSI_A": (279.4, 215.9),
    "ANSI_B": (431.8, 279.4),
    "ANSI_C": (558.8, 431.8),
    "ANSI_D": (863.6, 558.8),
}


#: The drawing border's distance from the edge of the paper.
BORDER_MM = 10.0


def sheet_size_mm(
    size: SheetSize, orientation: SheetOrientation
) -> tuple[float, float]:
    """A sheet's (width, height) in millimetres."""
    long, short = SHEET_MM_LANDSCAPE[size]
    return (short, long) if orientation == "portrait" else (long, short)


#: A box round a point of the sheet: how far it reaches left, up, right and down (mm).
Reach = tuple[float, float, float, float]

_POINT: Reach = (0.0, 0.0, 0.0, 0.0)

#: Height of a note's text (mm), and the advance of a character: 0.62 of the height
#: and the 0.1 mm of letter spacing a note is set with.
NOTE_TEXT_MM = 3.2
_NOTE_ADVANCE_MM = NOTE_TEXT_MM * 0.62 + 0.1


def note_reach(text: str) -> Reach:
    """The box a note's text takes round its position (the start of its baseline)."""
    wide = len(text) * _NOTE_ADVANCE_MM
    return (0.0, NOTE_TEXT_MM, wide, NOTE_TEXT_MM / 2)


def held_on_paper(
    x: float, y: float, paper: tuple[float, float], reach: Reach
) -> tuple[float, float]:
    """The nearest point to ``x, y`` at which its box is inside the drawing border; a
    box too long for the sheet starts at the border."""

    def along(at: float, before: float, after: float, length: float) -> float:
        return max(min(at, length - BORDER_MM - after), BORDER_MM + before)

    left, up, right, down = reach
    return along(x, left, right, paper[0]), along(y, up, down, paper[1])


def point_on_new_paper(
    point: SheetPoint,
    was: tuple[float, float],
    now: tuple[float, float],
    reach: Reach = _POINT,
) -> SheetPoint:
    """Where a point of the sheet goes when the paper changes size: it keeps its place
    about the middle, but stops at the drawing border."""
    if was == now:
        return point
    x = point.x_mm + (now[0] - was[0]) / 2
    y = point.y_mm + (now[1] - was[1]) / 2
    x, y = held_on_paper(x, y, now, reach)
    return SheetPoint(x_mm=x, y_mm=y)


def moved_with_paper(
    point: SheetPoint,
    home: SheetPoint | None,
    was: tuple[float, float],
    now: tuple[float, float],
    reach: Reach = _POINT,
) -> tuple[SheetPoint, SheetPoint | None]:
    """:func:`point_on_new_paper`, remembering the place the border kept it from
    (``home``), so a larger sheet puts it back exactly."""
    if was == now:
        return point, home
    start = home or point
    wanted = SheetPoint(
        x_mm=start.x_mm + (now[0] - was[0]) / 2,
        y_mm=start.y_mm + (now[1] - was[1]) / 2,
    )
    held = point_on_new_paper(start, was, now, reach)
    return held, None if held == wanted else wanted


class ViewScale(BaseModel):
    """A view's drawing scale as an exact rational ``numerator:denominator``.

    Stored as two integers (design §2.2 ``scale_num``/``scale_den``) so the scale
    is EXACT — 1:2 is ``1/2``, never a lossy float. A model-mm length maps to
    ``length * numerator / denominator`` sheet-mm. Both are >= 1.
    """

    numerator: int = Field(ge=1, description="Scale numerator (1 for 1:N)")
    denominator: int = Field(ge=1, description="Scale denominator (N for 1:N)")


#: The default view scale — full size (1:1).
DEFAULT_VIEW_SCALE = ViewScale(numerator=1, denominator=1)

#: ISO 5455 scales, largest first: what a fit picks from (the web's scale list).
STANDARD_SCALES: tuple[ViewScale, ...] = tuple(
    ViewScale(numerator=n, denominator=d)
    for n, d in (
        *((5, 1), (2, 1), (1, 1), (1, 2), (1, 5), (1, 10), (1, 20), (1, 50)),
        *((1, 100), (1, 200), (1, 500), (1, 1000)),
    )
)

#: ``aligned`` on a view: does it stay in line with the view it projects from?
AlignedField = Annotated[
    bool | None,
    Field(
        **ADDITIVE,
        description="True: the view stays in line with the view it projects from (top "
        "and right with front, a section with its cutting line) and moves only away "
        "from or towards it. False: the user broke the alignment. Null: placed "
        "before alignment existed, so it stays exactly where it was.",
    ),
]

#: ``EvaluateDrawingViewsRequest.view_scales``.
ViewScalesField = Annotated[
    dict[int, ViewScale],
    Field(
        **ADDITIVE,
        description="The scale of each view that has its own, keyed by its index in "
        "`views`; every other view is drawn at `scale`.",
    ),
]


class SheetScaleField(BaseModel):
    """The sheet's own scale."""

    scale: ViewScale | None = Field(
        default=None,
        **ADDITIVE,
        description="The sheet's scale, printed in the title block; a view at another "
        "scale prints its own beside its name. Null (a sheet stored before it had "
        "one): the first view's.",
    )


class ViewEdit(BaseModel):
    """One view's part of a sheet edit; an omitted field is left as it is."""

    view_id: uuid.UUID
    position: SheetPoint | None = None
    auto_place: bool | None = None
    aligned: bool | None = Field(
        default=None, description="False breaks the view's alignment, true restores it"
    )
    scale: ViewScale | None = Field(default=None, description="The view's own scale")


class DimensionTextEdit(BaseModel):
    """Attach a dimension's hand-placed text to what it measures."""

    dimension_id: uuid.UUID
    text_offset: SheetPoint = Field(
        description="`DimensionPlacement.text_offset`; replaces its `text_pos`"
    )


class SheetSetupUpdate(BaseModel):
    """Changing a laid-out sheet: one request, so one edit to undo."""

    scale: ViewScale | None = Field(
        default=None,
        description="The sheet's scale. Every view drawn at the old one follows; a "
        "view with its own scale keeps it.",
    )
    views: list[ViewEdit] | None = Field(
        default=None,
        max_length=32,
        description="Views to move, re-scale, align or free in the same edit, applied "
        "after the sheet's own size and scale",
    )
    dimension_texts: list[DimensionTextEdit] | None = Field(
        default=None,
        max_length=500,
        description="Hand-placed dimension texts to attach to their geometry, so they "
        "follow it",
    )


class ComposedViewSetup(BaseModel):
    """What a placed view says about its scale and alignment."""

    scale_label: str | None = Field(
        default=None,
        **ADDITIVE,
        description="The view's scale ('1:2') when it is not the sheet's; it is "
        "printed in the caption",
    )
    aligned_axis: Literal["x", "y"] | None = Field(
        default=None,
        **ADDITIVE,
        description="The sheet axis on which the view is held in line with the view "
        "it projects from; null = it can be moved freely",
    )


class SheetFitOption(BaseModel):
    """A sheet setup on which nothing overlaps and nothing leaves the border."""

    size: SheetSize
    scale: ViewScale
    relayout: bool = Field(
        description="True when the views only fit after Lay out places them again; "
        "false when they keep the places they have"
    )


class SheetFitResult(BaseModel):
    """The two ways to make a sheet's views fit; the user picks one."""

    fits: bool = Field(description="True when the sheet as it is has no layout issue")
    by_size: SheetFitOption | None = Field(
        description="Smallest sheet at the scale it has; null when none is big enough"
    )
    by_scale: SheetFitOption | None = Field(
        description="Largest standard scale on the sheet it has; null when none fits"
    )
