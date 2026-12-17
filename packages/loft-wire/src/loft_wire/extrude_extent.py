"""How far an extrude reaches on each side of its sketch plane (EXTRUDE-SYMMETRIC).

``ExtrudeParamsV1.extent`` (:mod:`loft_wire.features`). ``one_side`` is the
extrude every stored row describes: the profile sweeps ``distance_mm`` from
the sketch plane, along the normal or against it (``direction``).
``symmetric`` sweeps from ``-distance_mm / 2`` to ``+distance_mm / 2`` about
the sketch plane, so the typed distance is the WHOLE length, split evenly:
SolidWorks' End Condition "Mid Plane", Onshape's "Symmetric" and Fusion 360's
Direction "Symmetric" with Measurement "Whole length". ``direction`` is
kept while symmetric: both senses build the same solid, and it names which
cap is ``start`` and which ``end`` exactly as one-sided, so a feature picked on
a cap stays on its side across the toggle, and switching back to ``one_side``
restores the side the user had.

Every extrude stored before the field existed is one-sided. Absent therefore
reads ``one_side``, and ``one_side`` is not serialized, so those rows, the
responses that carry them and their rebuild-cache keys stay byte-identical.
A future ``two_sides`` (Fusion's third Direction) joins this Literal.

EXTRUDE-EXTENTS adds the end conditions that are not a typed distance
(docs/RESEARCH.md §31); ``distance_mm`` is kept, unused, so switching back
restores it:

* ``through_all`` (CUT only): from the sketch plane along ``direction``
  through every body, Fusion's "All" and SolidWorks' "Through All". The depth
  is measured from the bodies at every rebuild, so a cut stays through when
  the part grows.
* ``through_all_both`` (CUT only): through everything on both sides of the
  sketch plane (SolidWorks' "Through All - Both").
* ``to_next``: along ``direction`` to the next face the profile meets
  (SolidWorks' "Up To Next"): an add stops where it first reaches a body, a
  cut where it first leaves material, so a cut from outside a tube opens
  its near wall only.
* ``to_face``: to the plane of ``ExtrudeParamsV1.to_face`` (a picked planar
  face, a datum or an origin plane; Fusion's "To Object" with faces extended,
  SolidWorks' "Up To Surface"), toward whichever side it lies on.
"""

from typing import Any, Literal

from pydantic import Field

#: The extrude extents (module docstring).
ExtrudeExtent = Literal[
    "one_side", "symmetric", "through_all", "through_all_both", "to_next", "to_face"
]

#: The extents only a CUT may take (an add has nothing to go through).
CUT_ONLY_EXTENTS: frozenset[str] = frozenset({"through_all", "through_all_both"})

#: The extents whose depth is not ``distance_mm``.
UNTIL_EXTENTS: frozenset[str] = frozenset(
    {"through_all", "through_all_both", "to_next", "to_face"}
)


def _is_one_side(value: object) -> bool:
    """``exclude_if`` predicate: the legacy ``one_side`` is not serialized."""
    return value == "one_side"


def _drop_schema_default(schema: dict[str, Any]) -> None:
    """Keep the field OPTIONAL in the generated ts-client, as
    :mod:`loft_wire.shell` does (a schema ``default`` would make every
    existing web extrude literal supply it)."""
    schema.pop("default", None)


#: ``ExtrudeParamsV1.extent``.
EXTRUDE_EXTENT_FIELD: Any = Field(
    default="one_side",
    exclude_if=_is_one_side,
    json_schema_extra=_drop_schema_default,
    description="How far the extrude reaches on each side of the sketch plane. "
    "`one_side` (absent; every extrude stored before the field existed) sweeps "
    "`distance_mm` along `direction`. `symmetric` sweeps `distance_mm / 2` each "
    "way, so the distance is the WHOLE length (SolidWorks Mid Plane, Onshape "
    "and Fusion Symmetric); `direction` then changes no geometry, only which "
    "cap is `start` and which `end` (as one-sided). `through_all` (cut only) "
    "cuts along `direction` through every body, `through_all_both` (cut only) "
    "through everything on both sides, both measured from the bodies at every "
    "rebuild; `to_next` runs along `direction` to the next face (an add stops "
    "on reaching a body, a cut on leaving material: `extent_no_next` when "
    "there is none); `to_face` runs to the plane of `to_face`, toward the side "
    "it lies on (`extent_face_unreachable` when the plane crosses the profile "
    "or is parallel to the extrusion). `distance_mm` is kept but unused by "
    "the last four. Not combinable with the legacy twist (422). `one_side` is "
    "not serialized, so stored rows stay byte-identical.",
)


def _is_none(value: object) -> bool:
    """``exclude_if`` predicate: an absent ``to_face`` is not serialized."""
    return value is None


#: ``ExtrudeParamsV1.to_face``.
TO_FACE_FIELD: Any = Field(
    default=None,
    exclude_if=_is_none,
    description='With `extent: "to_face"` (required then, refused '
    "otherwise): the plane the extrude runs to, as an origin datum plane, "
    "an earlier `datum` feature or a picked planar face (the midplane "
    "side's forms). A picked face is taken as its whole plane, as Fusion "
    "extends faces and Onshape takes a planar face's plane. Absent is not "
    "serialized.",
)


def check_extent(extent: str, operation: str, to_face: object) -> None:
    """Refuse the extent combinations no CAD package builds (a 422).

    Through All has nothing to go through on an add (Fusion and SolidWorks
    offer it for cuts only), and ``to_face`` is the target of the To Face
    extent and nothing else, so a stored row cannot carry a dangling one.
    """
    if extent in CUT_ONLY_EXTENTS and operation != "cut":
        raise ValueError(f"extent {extent} is for a cut only")
    if (extent == "to_face") != (to_face is not None):
        raise ValueError("to_face is required with extent to_face, and only with it")
