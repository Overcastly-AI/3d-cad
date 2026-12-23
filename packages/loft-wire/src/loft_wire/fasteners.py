"""The fastener library: metric coarse, M3 to M12 (FASTENER-LIBRARY, RESEARCH §34).

SolidWorks' Toolbox and Fusion's Insert > Fasteners: pick a standard and a
size, and the part is generated. This module is the one table of dimensions
and the wire types around it; ``loft_plugins.builtin.fastener`` turns a
:class:`FastenerSpec` into base features, and documents stores it as an
ordinary part (one per size, shared by every hole).

**Where each number comes from.** Every value is a plain dimension read from
the first source and checked against the second (and, for the head, nut and
washer sizes, Westfield Fasteners' product guides). The Bureau of Indian
Standards publishes ISO standards it adopted word for word, so its tables are
the ISO tables of that edition.

==============  ==============================  ===============================
Values          First source                    Second source
==============  ==============================  ===============================
ISO 4762        IS 2269:2006 (= ISO 4762:2004)  Farnell/TR datasheet 11699;
dk k s t b l    Table 1                         fasten.it DIN EN ISO 4762
ISO 4017        IS 1364-2:2002                  fasten.it DIN EN ISO 4017:2014;
s k l           (= ISO 4017:1999) Table 1       ISO 4017:1979 (iTeh sample)
ISO 4032        IS 1364-3:2002                  ISO 4032:1999 (iTeh sample);
s m             (= ISO 4032:1999) Table 1       fasten.it DIN EN ISO 4032 [1]_
ISO 7089        Westfield ISO 7089 guide        fasten.it DIN EN ISO 7089:2000
d1 d2 h         Table 1
ISO 273         IS 1821:1987 (= ISO 273:1979)   none: only suggests a size
clearance       clause 2
ISO 965-2       IS 14962-2:2001                 amesweb.info ISO 965-1 internal
6H minor, 6g    (= ISO 965-2:1998)              thread chart (6H minor)
==============  ==============================  ===============================

.. [1] fasten.it prints 5.0 for the M6 nut (the old DIN 934 height). Both
   copies of ISO 4032 print 5.2, which is used here.

Head heights and diameters are the nominal (for ISO 4762 the maximum of a
plain head, for ISO 4032 the maximum height) sizes, as Toolbox models them.
Threads are cosmetic: the shank is a plain cylinder at the nominal diameter,
and a nut's bore is the thread's basic minor diameter.
"""

import math
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Final, Literal, Self

from pydantic import BaseModel, Field, ValidationError, model_validator

from loft_wire.geometry import Vec3
from loft_wire.joints import JointOrigin
from loft_wire.signatures import EdgeSignature

#: What the library makes.
FastenerKind = Literal["socket_head_cap_screw", "hex_bolt", "hex_nut", "plain_washer"]
#: ISO metric coarse sizes of the first set.
FastenerSize = Literal["m3", "m4", "m5", "m6", "m8", "m10", "m12"]

#: The plugin that expands a fastener part, and its released version.
FASTENER_PLUGIN_ID: Final = "loft.fastener"
FASTENER_PLUGIN_VERSION: Final = "1.0.0"
#: The refusal of an edit to a library fastener's own feature.
FASTENER_READ_ONLY: Final = "fastener_read_only"


@dataclass(frozen=True)
class ThreadDims:
    """An ISO metric coarse thread and the holes made for it (mm)."""

    d: float
    pitch: float
    #: ISO 965-2, 6H minor diameter: minimum (= basic D1) and maximum.
    minor_min: float
    minor_max: float
    #: ISO 965-2, 6g major diameter, minimum: the smallest rod with this thread.
    major_min: float
    #: ISO 273 clearance holes: fine, medium, coarse.
    clearance: tuple[float, float, float]


THREADS: Final[dict[FastenerSize, ThreadDims]] = {
    "m3": ThreadDims(3.0, 0.5, 2.459, 2.599, 2.874, (3.2, 3.4, 3.6)),
    "m4": ThreadDims(4.0, 0.7, 3.242, 3.422, 3.838, (4.3, 4.5, 4.8)),
    "m5": ThreadDims(5.0, 0.8, 4.134, 4.334, 4.826, (5.3, 5.5, 5.8)),
    "m6": ThreadDims(6.0, 1.0, 4.917, 5.153, 5.794, (6.4, 6.6, 7.0)),
    "m8": ThreadDims(8.0, 1.25, 6.647, 6.912, 7.760, (8.4, 9.0, 10.0)),
    "m10": ThreadDims(10.0, 1.5, 8.376, 8.676, 9.732, (10.5, 11.0, 12.0)),
    "m12": ThreadDims(12.0, 1.75, 10.106, 10.441, 11.701, (13.0, 13.5, 14.5)),
}


@dataclass(frozen=True)
class SocketHeadDims:
    """ISO 4762: head diameter dk, head height k, socket across flats s and
    depth t, thread length b, the length range, and the longest length that is
    threaded to the head (above it the shank is plain for ``l - b``)."""

    dk: float
    k: float
    s: float
    t: float
    b: float
    lengths: tuple[float, float]
    full_thread_to: float


SOCKET_HEAD: Final[dict[FastenerSize, SocketHeadDims]] = {
    "m3": SocketHeadDims(5.5, 3.0, 2.5, 1.3, 18.0, (5.0, 30.0), 20.0),
    "m4": SocketHeadDims(7.0, 4.0, 3.0, 2.0, 20.0, (6.0, 40.0), 25.0),
    "m5": SocketHeadDims(8.5, 5.0, 4.0, 2.5, 22.0, (8.0, 50.0), 25.0),
    "m6": SocketHeadDims(10.0, 6.0, 5.0, 3.0, 24.0, (10.0, 60.0), 30.0),
    "m8": SocketHeadDims(13.0, 8.0, 6.0, 4.0, 28.0, (12.0, 80.0), 35.0),
    "m10": SocketHeadDims(16.0, 10.0, 8.0, 5.0, 32.0, (16.0, 100.0), 40.0),
    "m12": SocketHeadDims(18.0, 12.0, 10.0, 6.0, 36.0, (20.0, 120.0), 50.0),
}


@dataclass(frozen=True)
class HexBoltDims:
    """ISO 4017 (threaded to the head): across flats s, head height k, and the
    length range."""

    s: float
    k: float
    lengths: tuple[float, float]


HEX_BOLT: Final[dict[FastenerSize, HexBoltDims]] = {
    "m3": HexBoltDims(5.5, 2.0, (6.0, 30.0)),
    "m4": HexBoltDims(7.0, 2.8, (8.0, 40.0)),
    "m5": HexBoltDims(8.0, 3.5, (10.0, 50.0)),
    "m6": HexBoltDims(10.0, 4.0, (12.0, 60.0)),
    "m8": HexBoltDims(13.0, 5.3, (16.0, 80.0)),
    "m10": HexBoltDims(16.0, 6.4, (20.0, 100.0)),
    "m12": HexBoltDims(18.0, 7.5, (25.0, 120.0)),
}


@dataclass(frozen=True)
class HexNutDims:
    """ISO 4032 (style 1): across flats s, height m."""

    s: float
    m: float


HEX_NUT: Final[dict[FastenerSize, HexNutDims]] = {
    "m3": HexNutDims(5.5, 2.4),
    "m4": HexNutDims(7.0, 3.2),
    "m5": HexNutDims(8.0, 4.7),
    "m6": HexNutDims(10.0, 5.2),
    "m8": HexNutDims(13.0, 6.8),
    "m10": HexNutDims(16.0, 8.4),
    "m12": HexNutDims(18.0, 10.8),
}


@dataclass(frozen=True)
class WasherDims:
    """ISO 7089 (normal series): bore d1, outside diameter d2, thickness h."""

    d1: float
    d2: float
    h: float


PLAIN_WASHER: Final[dict[FastenerSize, WasherDims]] = {
    "m3": WasherDims(3.2, 7.0, 0.5),
    "m4": WasherDims(4.3, 9.0, 0.8),
    "m5": WasherDims(5.3, 10.0, 1.0),
    "m6": WasherDims(6.4, 12.0, 1.6),
    "m8": WasherDims(8.4, 16.0, 1.6),
    "m10": WasherDims(10.5, 20.0, 2.0),
    "m12": WasherDims(13.0, 24.0, 2.5),
}

#: The nominal lengths ISO 4762 and ISO 4017 share over this set's range; each
#: size takes the ones inside its ``lengths`` range.
STANDARD_LENGTHS_MM: Final[tuple[float, ...]] = (
    *(5.0, 6.0, 8.0, 10.0, 12.0, 16.0, 20.0, 25.0, 30.0, 35.0, 40.0),
    *(45.0, 50.0, 55.0, 60.0, 65.0, 70.0, 80.0, 90.0, 100.0, 110.0, 120.0),
)

STANDARDS: Final[dict[FastenerKind, str]] = {
    "socket_head_cap_screw": "ISO 4762",
    "hex_bolt": "ISO 4017",
    "hex_nut": "ISO 4032",
    "plain_washer": "ISO 7089",
}
TITLES: Final[dict[FastenerKind, str]] = {
    "socket_head_cap_screw": "Socket head cap screw",
    "hex_bolt": "Hex bolt",
    "hex_nut": "Hex nut",
    "plain_washer": "Plain washer",
}


def standard_lengths(kind: FastenerKind, size: FastenerSize) -> tuple[float, ...]:
    """The lengths the standard lists for this size; empty for a nut or washer."""
    if kind == "socket_head_cap_screw":
        low, high = SOCKET_HEAD[size].lengths
    elif kind == "hex_bolt":
        low, high = HEX_BOLT[size].lengths
    else:
        return ()
    return tuple(n for n in STANDARD_LENGTHS_MM if low <= n <= high)


def height_above_seat(kind: FastenerKind, size: FastenerSize) -> float:
    """The head, nut or washer height (mm)."""
    if kind == "socket_head_cap_screw":
        return SOCKET_HEAD[size].k
    if kind == "hex_bolt":
        return HEX_BOLT[size].k
    if kind == "hex_nut":
        return HEX_NUT[size].m
    return PLAIN_WASHER[size].h


def seat_diameter(kind: FastenerKind, size: FastenerSize) -> float:
    """The circle on the seat plane a joint is made to: the shank where it
    leaves the head, or the bore of a nut or washer."""
    if kind == "hex_nut":
        return THREADS[size].minor_min
    if kind == "plain_washer":
        return PLAIN_WASHER[size].d1
    return THREADS[size].d


# --- wire types ----------------------------------------------------------------


class FastenerSpec(BaseModel):
    """One fastener of the library: a type, a size and, for a screw or bolt, a
    length its standard lists."""

    kind: FastenerKind
    size: FastenerSize
    length_mm: float | None = Field(
        default=None,
        allow_inf_nan=False,
        description="Nominal length under the head (mm), one the standard lists "
        "for the size. Required for a screw or bolt; null for a nut or washer.",
    )

    @model_validator(mode="after")
    def _length_is_listed(self) -> Self:
        lengths = standard_lengths(self.kind, self.size)
        if not lengths:
            if self.length_mm is not None:
                raise ValueError(f"a {TITLES[self.kind].lower()} has no length")
        elif self.length_mm not in lengths:
            listed = ", ".join(f"{n:g}" for n in lengths)
            raise ValueError(
                f"{STANDARDS[self.kind]} lists {self.size.upper()} in lengths of "
                f"{listed} mm"
            )
        return self


def fastener_inputs(spec: FastenerSpec) -> dict[str, str | float]:
    """The ``loft.fastener`` inputs that build this fastener."""
    return {
        "kind": spec.kind,
        "size": spec.size,
        "length_mm": spec.length_mm or 0.0,
    }


def spec_of_inputs(inputs: Mapping[str, object]) -> FastenerSpec | None:
    """The fastener a ``loft.fastener`` feature's inputs describe, or None when
    they describe none (its expansion refuses them with the reason)."""
    try:
        return spec_from(inputs)
    except ValueError:
        return None


def spec_from(inputs: Mapping[str, object]) -> FastenerSpec:
    """As :func:`spec_of_inputs`, raising the reason as a ``ValueError``."""
    has_length = inputs.get("kind") in ("socket_head_cap_screw", "hex_bolt")
    try:
        return FastenerSpec.model_validate(
            {
                "kind": inputs.get("kind"),
                "size": inputs.get("size"),
                "length_mm": inputs.get("length_mm") if has_length else None,
            }
        )
    except ValidationError as exc:
        reason = str(exc.errors()[0]["msg"]).removeprefix("Value error, ")
        raise ValueError(reason) from exc


def designation(spec: FastenerSpec) -> str:
    """What the parts list prints and a buyer orders: "ISO 4762 M6 x 20"."""
    text = f"{STANDARDS[spec.kind]} {spec.size.upper()}"
    return text if spec.length_mm is None else f"{text} x {spec.length_mm:g}"


def seat_origin(spec: FastenerSpec, instance_id: uuid.UUID) -> JointOrigin:
    """The fastener's side of its joint: the centre of its seat circle, flipped
    because a joint lines the two Z axes up the same way and both point out of
    their own bodies (seat down, hole face up)."""
    radius = seat_diameter(spec.kind, spec.size) / 2.0
    seam = Vec3(x=radius, y=0.0, z=0.0)
    return JointOrigin(
        instance_id=instance_id,
        kind="circle_centre",
        signature=EdgeSignature(
            curve="circle",
            end_a=seam,
            end_b=seam,
            midpoint=Vec3(x=-radius, y=0.0, z=0.0),
            length_mm=2.0 * math.pi * radius,
        ),
        flip=True,
    )


class FastenerThread(BaseModel):
    """A library fastener's thread, in its part's own frame (axis Z through the
    origin): what the clash check needs to tell a threaded engagement from a
    collision (ASM-FASTENER-CLASH)."""

    external: bool = Field(description="True on a screw's shank, false in a nut.")
    nominal_diameter_mm: float = Field(gt=0)
    pitch_mm: float = Field(gt=0)
    minor_min_mm: float = Field(gt=0, description="Smallest 6H bore (ISO 965-2).")
    minor_max_mm: float = Field(gt=0, description="Largest 6H bore (ISO 965-2).")
    major_min_mm: float = Field(gt=0, description="Smallest 6g rod (ISO 965-2).")
    z_min_mm: float = Field(description="Where the thread starts along Z.")
    z_max_mm: float = Field(description="Where the thread ends along Z.")


def fastener_thread(spec: FastenerSpec) -> FastenerThread | None:
    """The spec's thread in its part frame (seat plane at Z 0, shank down), or
    None for a washer. An ISO 4762 screw longer than its ``full_thread_to`` is
    threaded over its last ``b`` only."""
    if spec.kind == "plain_washer":
        return None
    thread = THREADS[spec.size]
    if spec.kind == "hex_nut":
        z_min, z_max = 0.0, HEX_NUT[spec.size].m
    else:
        length = spec.length_mm or 0.0
        z_min, z_max = -length, 0.0
        if spec.kind == "socket_head_cap_screw":
            dims = SOCKET_HEAD[spec.size]
            if length > dims.full_thread_to:
                z_max = dims.b - length
    return FastenerThread(
        external=spec.kind != "hex_nut",
        nominal_diameter_mm=thread.d,
        pitch_mm=thread.pitch,
        minor_min_mm=thread.minor_min,
        minor_max_mm=thread.minor_max,
        major_min_mm=thread.major_min,
        z_min_mm=z_min,
        z_max_mm=z_max,
    )


class FastenerInfo(BaseModel):
    """What a library fastener part is: read from its feature tree, never
    stored beside it, so it cannot disagree with the body."""

    spec: FastenerSpec
    designation: str
    thread: FastenerThread | None = Field(
        default=None, description="Null for a washer, which has none."
    )


def fastener_info(spec: FastenerSpec) -> FastenerInfo:
    return FastenerInfo(
        spec=spec, designation=designation(spec), thread=fastener_thread(spec)
    )


def _is_none(value: object) -> bool:
    return value is None


def _drop_schema_default(schema: dict[str, Any]) -> None:
    schema.pop("default", None)


def fastener_field() -> Any:
    """The ``fastener`` field of a part's tree and of an evaluated instance:
    omitted unless the part is a library fastener, so every other payload is
    unchanged."""
    return Field(
        default=None,
        exclude_if=_is_none,
        json_schema_extra=_drop_schema_default,
        description="Set when the part is a library fastener "
        "(FASTENER-LIBRARY): its designation and thread. Omitted otherwise.",
    )


class FastenerSizeInfo(BaseModel):
    """One size of one fastener type, as the insert dialog offers it."""

    size: FastenerSize
    label: str = Field(description="'M6'")
    lengths_mm: list[float] = Field(
        description="The standard's lengths; empty for a nut or washer."
    )
    height_mm: float = Field(
        description="Height above the seat: the head, the nut or the washer."
    )


class FastenerTypeInfo(BaseModel):
    kind: FastenerKind
    title: str
    standard: str
    sizes: list[FastenerSizeInfo]


class FastenerHoleSizes(BaseModel):
    """The holes made for one thread size: what the dialog reads a picked
    hole's diameter against."""

    size: FastenerSize
    nominal_diameter_mm: float
    pitch_mm: float
    clearance_fine_mm: float = Field(description="ISO 273, fine")
    clearance_medium_mm: float = Field(description="ISO 273, medium")
    clearance_coarse_mm: float = Field(description="ISO 273, coarse")
    tapped_min_mm: float = Field(description="Smallest 6H bore (ISO 965-2)")
    tapped_max_mm: float = Field(description="Largest 6H bore (ISO 965-2)")


class FastenerCatalog(BaseModel):
    """The library (``GET /api/v1/fasteners``): served so no client holds a
    second copy of the table."""

    types: list[FastenerTypeInfo]
    holes: list[FastenerHoleSizes]


def fastener_catalog() -> FastenerCatalog:
    return FastenerCatalog(
        types=[
            FastenerTypeInfo(
                kind=kind,
                title=TITLES[kind],
                standard=standard,
                sizes=[
                    FastenerSizeInfo(
                        size=size,
                        label=size.upper(),
                        lengths_mm=list(standard_lengths(kind, size)),
                        height_mm=height_above_seat(kind, size),
                    )
                    for size in THREADS
                ],
            )
            for kind, standard in STANDARDS.items()
        ],
        holes=[
            FastenerHoleSizes(
                size=size,
                nominal_diameter_mm=thread.d,
                pitch_mm=thread.pitch,
                clearance_fine_mm=thread.clearance[0],
                clearance_medium_mm=thread.clearance[1],
                clearance_coarse_mm=thread.clearance[2],
                tapped_min_mm=thread.minor_min,
                tapped_max_mm=thread.minor_max,
            )
            for size, thread in THREADS.items()
        ],
    )
