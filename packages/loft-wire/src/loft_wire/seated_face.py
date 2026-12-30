"""Where the face a plane is seated on lies on this rebuild.

An ``on_face`` datum keeps its zero at the point of the face that was picked,
so a sketch on it stays put when the face is resized or moved. The face's own
center does not stay there, and a client that wants it must be told.
"""

from pydantic import BaseModel, Field

from loft_wire.geometry import Vec3
from loft_wire.twist import is_none


class SeatedFace(BaseModel):
    """The plane of an ``on_face`` datum and the center of its face, now."""

    origin: Vec3 = Field(
        description="The plane's zero, world mm: the picked point carried onto "
        "the face as it is now, plus the datum's offset"
    )
    normal: Vec3 = Field(description="The face's outward unit normal")
    center: Vec3 = Field(
        description="The face's area center as it is now, world mm. Equal to the "
        "origin (offset aside) until the face is resized or moved"
    )


#: ``FeatureResult.seated_face``: left out for every other feature.
SEATED_FACE = Field(
    default=None,
    exclude_if=is_none,
    description="For an ok on_face datum: where its plane and its face are on "
    "this rebuild. Absent for every other feature.",
)
