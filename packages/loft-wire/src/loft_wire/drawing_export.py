"""What a drawing export may leave off the paper (DRAW-ERROR-PRINTS).

A dimension whose reference is lost has no number to print, and a view that could not
be drawn has no geometry. The app says so on screen, in its own words; those words are
never printed. So an export with such a gap is refused with :data:`DRAWING_INCOMPLETE`
until the caller says it knows, and then the gap is simply not drawn.
"""

from typing import Literal

from pydantic import BaseModel, Field

#: The 422 code of an export that would silently leave something off the sheet; its
#: ``details.left_off`` is a list of :class:`LeftOffPrint`.
DRAWING_INCOMPLETE = "drawing_incomplete"


class PrintPolicy(BaseModel):
    """The export's answer to a sheet with something missing."""

    allow_incomplete: bool = Field(
        default=False,
        description="Export even though a dimension or view on the sheet cannot be "
        "drawn: it is left off. False (default) refuses with `drawing_incomplete`, "
        "so nothing goes missing from a print unannounced.",
    )


class LeftOffPrint(BaseModel):
    """One thing on the sheet that an export would leave off."""

    kind: Literal["dimension", "view"]
    view: str = Field(description="The view's caption as the sheet shows it")
    dimension_id: str | None = Field(
        default=None, description="The dimension's id; null for a view"
    )
    message: str = Field(description="Why it cannot be drawn, for the person exporting")
