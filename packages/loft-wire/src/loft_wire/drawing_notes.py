"""The free text notes of a drawing sheet.

Split from :mod:`loft_wire.drawings` (FILE-SIZE-RATCHET) and re-exported from there.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from loft_wire.drawing_dims import SheetPoint
from loft_wire.drawing_house import ADDITIVE

#: Upper bound for a note annotation's text body.
NOTE_TEXT_MAX_LENGTH = 5000

#: Non-empty (post-strip), bounded note text.
NoteText = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=NOTE_TEXT_MAX_LENGTH
    ),
]


class NoteAnnotationParams(BaseModel):
    """A free text note placed on the sheet (design §2.2 v1 minimal).

    v1 ships the ``note`` kind only (text + sheet position); a ``leader`` (a note
    with a pointer) joins additively later — hence :data:`Annotation` is a plain
    alias today (pydantic forbids a single-member discriminated union), promoted
    to a ``type``-discriminated union when the second kind lands.
    """

    type: Literal["note"] = "note"
    text: NoteText = Field(description="The note body")
    position: SheetPoint = Field(description="Anchor position on the sheet (mm)")
    home: SheetPoint | None = Field(
        default=None,
        **ADDITIVE,
        description="Where the note would be if the sheet were large enough; set "
        "while a smaller sheet holds it at the border, so a larger one puts it back.",
    )


#: v1 annotation union — one member (``note``), so a plain alias (the same idiom
#: as :data:`~loft_wire.features.Selector`).
Annotation = NoteAnnotationParams

#: Plain alias for annotating validated values (symmetry with DimensionParams).
AnnotationParams = NoteAnnotationParams
