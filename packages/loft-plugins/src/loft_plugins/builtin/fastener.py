"""Fastener: one standard screw, bolt, nut or washer (FASTENER-LIBRARY, RESEARCH §36).

SolidWorks' Toolbox and Fusion's Insert > Fasteners. The assembly's Insert
fastener stores one part per size, holding just this feature; every hole of
that size instances the same part. Dimensions and their sources are
``loft_wire.fasteners``.

The part's frame is the seat: the face that bears on the clamped part lies on
XY at the origin, facing -Z, and the axis is Z. A shank runs from 0 down to
-L; the head, nut or washer fills 0 up to its height. The circle on the seat
plane (the shank under the head, or the bore) is what a hole's rim is jointed
to. A countersunk screw's seat plane is the flat top of its head instead, whose
edge is its seat circle: the head hangs below it, and L is measured from it.

Threads are cosmetic, as both reference tools draw them by default: a plain
shank at the nominal diameter, and a nut bored to the thread's minor diameter.
Heads leave out what the standard gives as a range or a tolerance: the fillet
under the head, the socket's cone and the washer face.

* a socket head cap screw is one revolve and a hexagon socket cut from the top;
* a countersunk screw is the same with a 90 degree cone for a head;
* a hex bolt is a hexagon, its corners turned off at 30 degrees, and a shank;
* a hex nut is a bored hexagon turned off at both ends;
* a washer is a ring.
"""

import math
from collections.abc import Iterable, Sequence

from loft_wire.fasteners import (
    COUNTERSUNK,
    FASTENER_PLUGIN_ID,
    FASTENER_PLUGIN_VERSION,
    HEX_BOLT,
    HEX_NUT,
    PLAIN_WASHER,
    SOCKET_HEAD,
    STANDARDS,
    THREADS,
    TITLES,
    FastenerSpec,
    spec_from,
)
from loft_wire.features import (
    DatumFeature,
    DatumOffsetParams,
    DatumPlaneRef,
    ExtrudeFeature,
    ExtrudeParamsV1,
    FeatureRef,
    RevolveFeature,
    RevolveParamsV1,
    SketchFeature,
    SketchParamsV1,
)
from loft_wire.plugins import (
    PLUGIN_INPUT_INVALID,
    ChoiceInput,
    ChoiceOption,
    LengthInput,
    PluginManifest,
    PluginMemberRole,
)
from loft_wire.revolve_axis import OriginAxis
from loft_wire.sketch import Point2D, SketchCircle, SketchEntity, SketchLine

from loft_plugins.api import ExpandInputs, Member, Plugin, PluginError

_TAN_30 = math.tan(math.radians(30.0))
#: The circle a hexagon's corners are turned off to, over its width across
#: flats: just inside the flats, so the cone crosses every flat cleanly.
CHAMFER_CIRCLE = 0.95
#: Outside the corners (which lie at 0.577 s), where the turning cut ends.
_CLEAR = 0.6

XY = DatumPlaneRef(kind="datum_plane", plane="XY")
XZ = DatumPlaneRef(kind="datum_plane", plane="XZ")


def _sketch(
    plane: DatumPlaneRef | FeatureRef, entities: Sequence[SketchEntity]
) -> SketchFeature:
    return SketchFeature(
        type="sketch",
        version=1,
        params=SketchParamsV1(plane=plane, entities=list(entities), constraints=[]),
    )


def _polygon(points: Sequence[tuple[float, float]], prefix: str) -> list[SketchEntity]:
    """A closed loop of lines through *points*."""
    corners = [Point2D(x=x, y=y) for x, y in points]
    return [
        SketchLine(
            id=f"{prefix}{i + 1}",
            kind="line",
            start=corner,
            end=corners[(i + 1) % len(corners)],
        )
        for i, corner in enumerate(corners)
    ]


def _hexagon(across_flats: float) -> list[SketchEntity]:
    """A hexagon about the origin, a corner on +X."""
    radius = across_flats / math.sqrt(3.0)
    return _polygon(
        [
            (
                radius * math.cos(math.radians(60.0 * i)),
                radius * math.sin(math.radians(60.0 * i)),
            )
            for i in range(6)
        ],
        "h",
    )


def _circle(diameter: float, name: str) -> SketchCircle:
    return SketchCircle(
        id=name, kind="circle", center=Point2D(x=0.0, y=0.0), radius=diameter / 2.0
    )


def _extrude(
    profile: FeatureRef, distance: float, *, cut: bool = False, reverse: bool = False
) -> ExtrudeFeature:
    return ExtrudeFeature(
        type="extrude",
        version=1,
        params=ExtrudeParamsV1(
            profile=profile,
            distance_mm=distance,
            operation="cut" if cut else "add",
            direction="reverse" if reverse else "normal",
        ),
    )


def _revolve(profile: FeatureRef, *, cut: bool = False) -> RevolveFeature:
    return RevolveFeature(
        type="revolve",
        version=1,
        params=RevolveParamsV1(
            profile=profile,
            axis=OriginAxis(kind="origin_axis", axis="Z"),
            operation="cut" if cut else "add",
        ),
    )


def _corner_cut(s: float, face: float, into: float) -> list[SketchEntity]:
    """The half-profile of the 30 degree cone that turns a hexagon's corners
    off at the end face Z = *face*; *into* (+1 or -1) points into the body."""
    inner, outer = CHAMFER_CIRCLE * s / 2.0, _CLEAR * s
    drop = into * (outer - inner) * _TAN_30
    return _polygon([(inner, face), (outer, face + drop), (outer, face)], "t")


def _socket_head(ref: ExpandInputs, spec: FastenerSpec) -> Iterable[Member]:
    dims, r = SOCKET_HEAD[spec.size], THREADS[spec.size].d / 2.0
    length, head = spec.length_mm or 0.0, dims.dk / 2.0
    yield Member(
        "profile",
        0,
        _sketch(
            XZ,
            _polygon(
                [
                    (0.0, -length),
                    (r, -length),
                    (r, 0.0),
                    (head, 0.0),
                    (head, dims.k),
                    (0.0, dims.k),
                ],
                "p",
            ),
        ),
    )
    yield Member("body", 0, _revolve(ref.ref("profile", 0)))
    yield Member(
        "plane",
        0,
        DatumFeature(
            type="datum",
            version=1,
            params=DatumOffsetParams(kind="offset", base="XY", offset_mm=dims.k),
        ),
    )
    yield Member("profile", 1, _sketch(ref.ref("plane", 0), _hexagon(dims.s)))
    yield Member(
        "socket", 0, _extrude(ref.ref("profile", 1), dims.t, cut=True, reverse=True)
    )


def _countersunk(ref: ExpandInputs, spec: FastenerSpec) -> Iterable[Member]:
    dims, r = COUNTERSUNK[spec.size], THREADS[spec.size].d / 2.0
    length = spec.length_mm or 0.0
    half = [
        (0.0, -length),
        (r, -length),
        (r, -dims.k),
        (dims.dk / 2.0, 0.0),
        (0.0, 0.0),
    ]
    yield Member("profile", 0, _sketch(XZ, _polygon(half, "p")))
    yield Member("body", 0, _revolve(ref.ref("profile", 0)))
    yield Member("profile", 1, _sketch(XY, _hexagon(dims.s)))
    yield Member(
        "socket", 0, _extrude(ref.ref("profile", 1), dims.t, cut=True, reverse=True)
    )


def _hex_bolt(ref: ExpandInputs, spec: FastenerSpec) -> Iterable[Member]:
    dims = HEX_BOLT[spec.size]
    yield Member("profile", 0, _sketch(XY, _hexagon(dims.s)))
    yield Member("body", 0, _extrude(ref.ref("profile", 0), dims.k))
    yield Member("profile", 1, _sketch(XZ, _corner_cut(dims.s, dims.k, -1.0)))
    yield Member("corners", 0, _revolve(ref.ref("profile", 1), cut=True))
    yield Member("profile", 2, _sketch(XY, [_circle(THREADS[spec.size].d, "c1")]))
    yield Member(
        "shank",
        0,
        _extrude(ref.ref("profile", 2), spec.length_mm or 0.0, reverse=True),
    )


def _hex_nut(ref: ExpandInputs, spec: FastenerSpec) -> Iterable[Member]:
    dims = HEX_NUT[spec.size]
    bore = _circle(THREADS[spec.size].minor_min, "c1")
    yield Member("profile", 0, _sketch(XY, [*_hexagon(dims.s), bore]))
    yield Member("body", 0, _extrude(ref.ref("profile", 0), dims.m))
    # One revolve per end: a revolve takes one closed region.
    for i, (face, into) in enumerate(((dims.m, -1.0), (0.0, 1.0))):
        yield Member("profile", i + 1, _sketch(XZ, _corner_cut(dims.s, face, into)))
        yield Member("corners", i, _revolve(ref.ref("profile", i + 1), cut=True))


def _washer(ref: ExpandInputs, spec: FastenerSpec) -> Iterable[Member]:
    dims = PLAIN_WASHER[spec.size]
    ring = [_circle(dims.d2, "c1"), _circle(dims.d1, "c2")]
    yield Member("profile", 0, _sketch(XY, ring))
    yield Member("body", 0, _extrude(ref.ref("profile", 0), dims.h))


_BUILD = {
    "socket_head_cap_screw": _socket_head,
    "countersunk_screw": _countersunk,
    "hex_bolt": _hex_bolt,
    "hex_nut": _hex_nut,
    "plain_washer": _washer,
}


def expand_v1(inputs: ExpandInputs) -> Iterable[Member]:
    try:
        spec = spec_from(inputs.values)
    except ValueError as exc:
        raise PluginError(PLUGIN_INPUT_INVALID, str(exc), input="length_mm") from exc
    return _BUILD[spec.kind](inputs, spec)


MANIFEST_V1 = PluginManifest(
    id=FASTENER_PLUGIN_ID,
    version=FASTENER_PLUGIN_VERSION,
    title="Fastener",
    description="A standard metric coarse fastener, M3 to M12: socket head cap "
    "screw, countersunk screw, hex bolt, hex nut or plain washer.",
    group="fastener",
    inputs=[
        ChoiceInput(
            kind="choice",
            name="kind",
            label="Type",
            options=[
                ChoiceOption(value=kind, label=f"{TITLES[kind]} ({standard})")
                for kind, standard in STANDARDS.items()
            ],
            default="socket_head_cap_screw",
        ),
        ChoiceInput(
            kind="choice",
            name="size",
            label="Size",
            options=[ChoiceOption(value=size, label=size.upper()) for size in THREADS],
            default="m6",
        ),
        LengthInput(
            kind="length",
            name="length_mm",
            label="Length",
            description="Length under the head (over all, for a countersunk "
            "screw), from the standard's list. Unused by a nut or washer.",
            default=20.0,
            minimum=0.0,
        ),
    ],
    members=[
        PluginMemberRole(role="profile", title="Profiles"),
        PluginMemberRole(role="plane", title="Head top plane"),
        PluginMemberRole(role="body", title="Body"),
        PluginMemberRole(role="corners", title="Turned corners"),
        PluginMemberRole(role="socket", title="Socket"),
        PluginMemberRole(role="shank", title="Shank"),
    ],
)

FASTENER_V1 = Plugin(MANIFEST_V1, expand_v1)
