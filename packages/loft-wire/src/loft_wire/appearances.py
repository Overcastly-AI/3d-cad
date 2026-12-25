"""Body appearances (APPEARANCE): the colour and finish a body is drawn in.

Fusion's Appearance dialog and SolidWorks' appearances colour a body without
touching what it is made of, and so does Loft:

- An appearance is stored on the part as a :class:`BodyAppearance` keyed by the
  body's identity, the id of the feature (or plugin member) that created it, as
  a body rename and a per-body material are. So it follows the body through a
  rebuild, and a body the tree no longer makes simply keeps its appearance
  inert.
- A body with no entry is drawn in the default grey; a part saved before
  appearances existed reads as an empty list, so it loads unchanged.
- An appearance is DISPLAY metadata, never an input to geometry: changing one
  changes no shape, no mass and leaves the part's last evaluate current. It is
  not a material (density lives in :mod:`loft_wire.materials`), as Fusion keeps
  the two apart.
- A look (``look``) names one entry of the look library
  (``packages/design/src/looks.json``: brushed, anodized, painted and so on).
  It is optional and beside ``finish``, not a new value of it, so a Loft that
  does not know it still opens the part and draws ``finish`` and ``color``.
- The colour is stored even for a named finish, so every consumer (the STEP
  writer above all) reads one RGB value and needs no copy of the palette. The
  palette itself lives in ``packages/design`` tokens.
"""

import uuid
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

#: The named finishes the Appearance dialog offers, plus ``"custom"`` for a
#: colour the user picked. The finish says how the body is SHADED (a matte
#: plastic, a brushed metal); the colour says what colour it is.
AppearanceFinish = Literal["plastic", "aluminium", "steel", "rubber", "custom"]

#: An sRGB colour as ``#rrggbb``, lower case so one colour has one spelling.
HexColor = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, pattern=r"^#[0-9a-fA-F]{6}$"
    ),
]

#: A look's key in the look library. Any key is accepted, because a look is only
#: drawn: a Loft that does not have it draws the finish and the color instead.
LookName = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,63}$")]

#: The look, left out while there is none, so what was stored before looks
#: existed keeps its bytes.
OPTIONAL_LOOK = Field(
    default=None,
    exclude_if=lambda look: look is None,
    description="The look it is drawn with in the realistic display style, by "
    "its key in the look library ('aluminum_anodized'); left out, the finish "
    "says it. Never changes mass or shape.",
)

#: At most one appearance per body; a part has at most one body per feature, so
#: this is the body-name bound (``loft_wire.body_names.MAX_BODY_NAMES``).
MAX_BODY_APPEARANCES = 1500


class BodyAppearance(BaseModel):
    """One body's appearance, keyed by the body's identity (multi-body §MB-0)."""

    base_feature_id: uuid.UUID = Field(
        description="Id of the feature (or plugin member) that created the body"
    )
    finish: AppearanceFinish = Field(
        description="The named finish (how the body is shaded), or 'custom'"
    )
    color: HexColor = Field(
        description="The body's sRGB colour, '#rrggbb'. Stored for a named "
        "finish too, so a consumer (the STEP writer) needs no copy of the palette."
    )
    look: LookName | None = OPTIONAL_LOOK
    turned: bool | None = Field(
        default=None,
        exclude_if=lambda turned: not turned,
        description="The grain runs across the body instead of along its length",
    )
    material_look: bool | None = Field(
        default=None,
        exclude_if=lambda material_look: not material_look,
        description="The body has its material's look, and only 'turned' is its "
        "own: 'finish', 'color' and 'look' are not drawn and not exported. They "
        "are what a Loft from before this field draws.",
    )


def _one_per_body(entries: list[BodyAppearance]) -> list[BodyAppearance]:
    """Refuse two appearances for one body: "last wins" would make the colour
    depend on array order (RESEARCH §9)."""
    seen: set[uuid.UUID] = set()
    for entry in entries:
        if entry.base_feature_id in seen:
            raise ValueError(f"duplicate appearance for body {entry.base_feature_id}")
        seen.add(entry.base_feature_id)
    return entries


#: A part's appearances, at most one per body.
BodyAppearanceList = Annotated[
    list[BodyAppearance],
    Field(max_length=MAX_BODY_APPEARANCES),
    AfterValidator(_one_per_body),
]
