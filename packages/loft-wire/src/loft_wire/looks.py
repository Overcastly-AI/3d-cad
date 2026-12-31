"""The keys of the look library, ``packages/design/src/looks.json``.

A look is only drawn, so a look that is READ may be one this Loft does not have
(:data:`loft_wire.appearances.LookName`). One a person CHOOSES for a material of
their own is one of these; a test keeps them and the library the same.
"""

from typing import Annotated, Final

from pydantic import AfterValidator

from loft_wire.appearances import LookName

LOOK_KEYS: Final = frozenset(
    {
        "aluminum_anodized",
        "aluminum_brushed",
        "aluminum_cast",
        "aluminum_machined",
        "aluminum_polished",
        "asphalt_shingle",
        "brass_machined",
        "brass_polished",
        "concrete",
        "copper_polished",
        "fiber_cement",
        "foam_xps",
        "glass_clear",
        "glass_frosted",
        "glass_tinted",
        "gypsum",
        "iron_cast",
        "melamine",
        "paint_gloss",
        "paint_matte",
        "plastic_abs",
        "plastic_clear",
        "plastic_gloss",
        "plastic_molded",
        "plastic_nylon",
        "plastic_pla",
        "plastic_polypropylene",
        "plastic_pvc",
        "powder_coat",
        "rubber",
        "stainless_brushed",
        "stainless_polished",
        "steel_black_oxide",
        "steel_brushed",
        "steel_hot_rolled",
        "steel_machined",
        "steel_polished",
        "steel_zinc",
        "unassigned",
        "wood_cedar",
        "wood_fir",
        "wood_glulam",
        "wood_lvl",
        "wood_maple",
        "wood_oak",
        "wood_osb",
        "wood_plywood",
        "wood_spruce",
        "wood_treated",
        "wood_walnut",
    }
)


def _known(look: str) -> str:
    if look not in LOOK_KEYS:
        raise ValueError(f"There is no look {look!r}.")
    return look


#: A look being chosen now.
KnownLook = Annotated[LookName, AfterValidator(_known)]
