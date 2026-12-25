"""Deck: a framed lumber deck from a few inputs (DECK, RESEARCH §23).

What SketchUp's Medeek Deck and Chief Architect's deck tool build, in their
order: a ledger on the house (or a freestanding deck's house-side rim and
beam), joists at a spacing with both end joists flush, a rim joist, a built-up
beam of plies (dropped under the joists, or flush with them), posts under the
beam at both ends and no more than a spacing apart, decking boards across the
joists with a gap and an overhang, optional mid-span blocking, and an optional
guard on the open sides. ``docs/reference-parts/buildings.md`` B1 is the
default deck exactly.

This is a FRAMING MODEL with a cut list, not a structural design: no span
table, load or code check is implied (buildings.md).

**Members.** Each member is one body: a plan rectangle sketched on a level
(an ``XY`` datum at the member's bottom elevation, shared by every member that
starts there) and extruded up its depth as a new body (``merge: false``).
Members never fuse, so the cut list measures each one and the kernel never
runs a whole-body boolean (RESEARCH §23). Each body's member carries its role,
its profile's nominal name and its material, so the cut list and mass read
them (``MemberMetadata``); documents applies the material to the body.

**Frame.** World X runs along the house, Y away from it, Z up; the deck
occupies X 0..width, Y 0..projection, with the decking top at ``height`` above
grade (Z 0). Framing is laid out in a local frame: ``a`` along the beams and
the ledger, ``b`` along the joists. Joists that run away from the house map
``a -> X, b -> Y``; joists along the house (freestanding only) map
``a -> Y, b -> X``.

**Decisions** (Medeek Deck, Chief Architect and IRC R507 prescriptive
practice; noted in RESEARCH §23):

* A ledger carries joist ends, so joists along the house need a freestanding
  deck; that combination is ``plugin_input_unsupported``.
* The ledger and rim joists are cut from the joist profile, top flush with the
  joists. A freestanding deck replaces the ledger with a house-side rim and a
  second beam line, set back from the house side as the outer one is from the
  rim.
* The beam setback is from the deck's outer edge to the beam's centre line
  (the joist cantilever). A dropped beam's top bears the joists; a flush
  beam's top is flush with them and the joists are cut at it and hung.
* Posts are the beam's supports, from grade to the beam's underside: their
  height follows from the deck height, the joist depth and the beam (Medeek
  derives it the same way).
* Footings (1.2.0, DECK-FOOTINGS): Chief Architect's deck room places a post
  footing under every automatic post (Deck Room Defaults), and US deck
  builders pour round piers from 80 lb bags. Each post stands on a round pier
  footing centred under it, its top at grade (Z 0), *Footing diameter* across
  (16 in) and *Footing depth* deep (12 in), one concrete body per pier. The
  cut list lists the piers under Foundation and buys them in whole 80 lb bags
  over their total volume with the waste allowance (ready-mix a choice,
  :mod:`loft_wire.foundation`), and each pier lists the post base (ABU class,
  by post size) that ties its post down. Two piers that would overlap are
  refused.
* Decking runs across the joists. Boards are whole (never ripped) and start
  at the house side (``b = 0``) with the gap between them; the count is the
  fewest that cover the projection plus the overhang, so the last board may
  overhang more (B1: 2.125 in). The overhang also extends the boards past the
  end joists at both ends.
* The guard (optional) stands on the decking along the open sides (three for
  an attached deck, four freestanding): 4x4 posts at every corner, including
  where a side meets the house, no more than 6 ft apart on centres; 2x4 top
  and bottom rails on edge between the posts, the top 36 in above the
  decking and the bottom 3.5 in above it; 2x2 balusters between the rails,
  equally spaced with no clear gap over 4 in (IRC R312).
* The guard opens at a stair (1.3.0, DECK-GUARD-OPENING), as Chief
  Architect's deck railing breaks where a stair lands: a ``loft.stair`` that
  picks the deck offers it its inputs (``ExpandInputs.hosted``, as a window
  is hosted in a wall), and the side it lands on is broken between the
  stair's outer stringer faces (its position less and plus half its
  width). Each run either side is laid out as a whole side is, a post at
  both ends (so one each side of the stair, its face on the stringer's
  face) and no more than 6 ft apart; its rails and balusters fill its bays.
  A run from a corner too short for two posts (under 7 in, a stair flush
  with the corner included) is the corner post alone, which is then the
  opening's post on that side; one between two stairs is refused. A bay no
  wider than 4 in (IRC R312.1.3's sphere) is closed by its posts and takes
  no rail. The deck reads only the
  stair's inputs, and the stair only the deck's, so neither expansion
  depends on the other's. With no stair, 1.3.0 is 1.2.0 member for member.

Inputs are millimetres on the wire (their names end ``_mm``, so a §20 formula
drives them) and inches inside; every inch value is rounded to 1e-9 in so a
round trip through millimetres gives back the exact spec value.
"""

import itertools
import math
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from typing import Literal

from loft_wire.features import (
    DatumFeature,
    DatumOffsetParams,
    DatumPlaneRef,
    ExtrudeFeature,
    ExtrudeParamsV1,
    FeatureRef,
    SketchFeature,
    SketchParamsV1,
)
from loft_wire.foundation import (
    DEFAULT_CONCRETE_WASTE_PERCENT,
    FOUNDATION_ITEMS_BY_KEY,
    MAX_CONCRETE_WASTE_PERCENT,
    ConcreteItemKey,
    ConcretePour,
    PostBaseKey,
)
from loft_wire.lumber import (
    MM_PER_INCH,
    LumberProfile,
    LumberProfileKey,
    lumber_profile,
)
from loft_wire.materials import MaterialKey
from loft_wire.plugins import (
    PLUGIN_INPUT_UNSUPPORTED,
    ChoiceInput,
    ChoiceOption,
    CountInput,
    LengthInput,
    MaterialInput,
    MemberMetadata,
    PluginManifest,
    PluginMemberRole,
)
from loft_wire.sketch import Point2D, SketchCircle, SketchEntity, SketchLine

from loft_plugins.api import ExpandInputs, Member, Plugin, PluginError, lumber_options
from loft_plugins.builtin.addons import CONSTRUCTION

#: Spec defaults (B1) and guard rules, in inches.
GUARD_HEIGHT = 36.0
GUARD_POST_SPACING = 72.0
GUARD_BOTTOM_GAP = 3.5
BALUSTER_MAX_GAP = 4.0
#: 1.3.0: the least clear span between guard posts that takes rails; a
#: narrower gap passes no 4 in sphere (IRC R312.1.3), so its posts close it.
MIN_RAIL_CLEAR = BALUSTER_MAX_GAP
#: Rounding of an input's inch value (see the module docstring).
_INCH_DIGITS = 9
#: Float slack when counting bays and boards (in): far below a real length.
_EPS = 1e-9

_PT_PINE: MaterialKey = "southern_pine_pt"
#: The plugin whose features open the guard (1.3.0), and the edges it names.
STAIR_PLUGIN = "loft.stair"
_STAIR_EDGES = frozenset({"front", "left", "right"})


def _mm(inches: float) -> float:
    return inches * MM_PER_INCH


def _inches(name: str, inputs: ExpandInputs) -> float:
    return round(inputs.number(name) / MM_PER_INCH, _INCH_DIGITS)


def _length(
    name: str,
    label: str,
    default_in: float,
    low_in: float,
    high_in: float,
    description: str,
    *,
    exclusive: bool = False,
    superseded_by: str | None = None,
    superseded_unless: str | None = None,
) -> LengthInput:
    return LengthInput(
        kind="length",
        name=name,
        label=label,
        description=description,
        default=_mm(default_in),
        minimum=_mm(low_in),
        maximum=_mm(high_in),
        exclusive_minimum=exclusive,
        superseded_by=superseded_by,
        superseded_unless=superseded_unless,
    )


def _choice(
    name: str, label: str, options: list[tuple[str, str]], description: str
) -> ChoiceInput:
    return ChoiceInput(
        kind="choice",
        name=name,
        label=label,
        description=description,
        options=[ChoiceOption(value=v, label=t) for v, t in options],
        default=options[0][0],
    )


def _profiles(
    name: str,
    label: str,
    keys: list[LumberProfileKey],
    default: LumberProfileKey,
    description: str,
) -> ChoiceInput:
    return ChoiceInput(
        kind="choice",
        name=name,
        label=label,
        description=description,
        options=lumber_options(keys),
        default=default,
    )


def _material(name: str, label: str) -> MaterialInput:
    return MaterialInput(
        kind="material",
        name=name,
        label=label,
        default=_PT_PINE,
        description="Library material of these members (their mass and cut list).",
    )


_FRAMING: list[LumberProfileKey] = ["us_2x6", "us_2x8", "us_2x10", "us_2x12"]

MANIFEST_V1 = PluginManifest(
    id="loft.deck",
    version="1.0.0",
    title="Deck",
    addon=CONSTRUCTION,
    description="A framed lumber deck: ledger, beam, posts, joists, rim and "
    "decking, with a cut list (Medeek Deck, Chief Architect).",
    inputs=[
        _length(
            "width_mm",
            "Width",
            192.0,
            48.0,
            480.0,
            "Along the house (X), outside of the framing.",
        ),
        _length(
            "depth_mm",
            "Projection",
            144.0,
            48.0,
            288.0,
            "Away from the house (Y), to the outside of the rim.",
        ),
        _length(
            "height_mm",
            "Height",
            30.0,
            12.0,
            144.0,
            "Top of the decking above grade; the posts run from grade to the beam.",
        ),
        _choice(
            "attachment",
            "Support",
            [("ledger", "Ledger on the house"), ("freestanding", "Freestanding")],
            "A ledger carries the joists at the house; a freestanding deck "
            "has a second beam on posts instead.",
        ),
        _profiles("joist_profile", "Joists", _FRAMING, "us_2x10", "Joist size."),
        _length(
            "joist_spacing_mm",
            "Joist spacing",
            16.0,
            8.0,
            24.0,
            "On center, from the first end joist; both end joists sit flush.",
        ),
        _choice(
            "joist_direction",
            "Joist direction",
            [("away", "Away from the house"), ("along", "Along the house")],
            "Joists along the house need a freestanding deck.",
        ),
        _choice(
            "rim_joists",
            "Rim joists",
            [("yes", "Yes"), ("no", "No")],
            "A rim (band) joist across the joist ends.",
        ),
        _choice(
            "blocking",
            "Blocking",
            [("none", "None"), ("midspan", "At mid-span")],
            "A row of solid blocking between the joists halfway along their span.",
        ),
        _profiles("beam_profile", "Beam plies", _FRAMING, "us_2x10", "Ply size."),
        CountInput(
            kind="count",
            name="beam_plies",
            label="Beam ply count",
            description="Plies nailed side by side into one built-up beam.",
            default=2,
            minimum=1,
            maximum=4,
        ),
        _choice(
            "beam_position",
            "Beam",
            [("dropped", "Dropped (under the joists)"), ("flush", "Flush")],
            "A dropped beam bears the joists; a flush beam's top is level "
            "with theirs and the joists hang from it.",
        ),
        _length(
            "beam_setback_mm",
            "Beam setback",
            18.0,
            0.0,
            72.0,
            "From the deck's outer edge to the beam's center: the joist cantilever.",
        ),
        _profiles(
            "post_profile",
            "Posts",
            ["us_4x4", "us_4x6", "us_6x6"],
            "us_6x6",
            "Post size.",
        ),
        _length(
            "post_spacing_mm",
            "Post spacing",
            96.0,
            24.0,
            192.0,
            "Most on center; posts sit at both ends of the beam, equally spaced.",
        ),
        _profiles(
            "decking_profile",
            "Decking",
            ["us_5_4x6", "us_2x4", "us_2x6"],
            "us_5_4x6",
            "Board size.",
        ),
        _length(
            "decking_gap_mm",
            "Decking gap",
            0.125,
            0.0,
            0.5,
            "Between boards.",
        ),
        _length(
            "decking_overhang_mm",
            "Decking overhang",
            0.0,
            0.0,
            3.0,
            "Past the end joists and, at least, past the rim.",
        ),
        _choice(
            "guard",
            "Guard",
            [("none", "None"), ("open_sides", "On the open sides")],
            "4x4 posts, 2x4 rails and 2x2 balusters, 36 in above the decking.",
        ),
        _material("framing_material", "Framing material"),
        _material("beam_material", "Beam material"),
        _material("post_material", "Post material"),
        _material("decking_material", "Decking material"),
        _material("guard_material", "Guard material"),
    ],
    members=[
        PluginMemberRole(role="level", title="Level"),
        PluginMemberRole(role="section", title="Section"),
        PluginMemberRole(role="ledger", title="Ledger"),
        PluginMemberRole(role="rim", title="Rim"),
        PluginMemberRole(role="beam", title="Beam"),
        PluginMemberRole(role="joist", title="Joist"),
        PluginMemberRole(role="blocking", title="Blocking"),
        PluginMemberRole(role="post", title="Post"),
        PluginMemberRole(role="deck", title="Deck"),
        PluginMemberRole(role="guard_post", title="Guard post"),
        PluginMemberRole(role="rail", title="Rail"),
        PluginMemberRole(role="baluster", title="Baluster"),
    ],
)


# --- Layout (pure, inches) ---------------------------------------------------------


def joist_centres(length: float, spacing: float, thickness: float) -> list[float]:
    """Joist centres along the beam (in): both end joists flush with the ends,
    the layout on *spacing* from the first end between them; a layout joist
    that would overlap the far end joist is dropped (buildings.md B1/B2)."""
    first, last = thickness / 2, length - thickness / 2
    inner: list[float] = []
    n = 1
    while spacing * n <= last - thickness + _EPS:
        inner.append(spacing * n)
        n += 1
    return [first, *inner, last]


def equal_centres(length: float, size: float, most: float) -> list[float]:
    """Centres of members of *size* at both ends of *length*, equally spaced,
    no more than *most* apart (posts on a beam, guard posts on a side)."""
    first, last = size / 2, length - size / 2
    bays = max(1, math.ceil((last - first) / most - _EPS))
    # The last centre is `last` exactly: `first + (last - first)` can land one
    # ulp off it, and a guard corner post shared by two sides must coincide.
    return [
        last if n == bays else first + (last - first) * n / bays
        for n in range(bays + 1)
    ]


def board_count(depth: float, overhang: float, board: float, gap: float) -> int:
    """The fewest whole boards, from ``b = 0`` with *gap* between, whose far
    edge reaches *depth* + *overhang*."""
    return max(1, math.ceil((depth + overhang + gap) / (board + gap) - _EPS))


def baluster_count(clear: float, size: float = 1.5) -> int:
    """Fewest balusters of *size* in a *clear* bay leaving no gap over 4 in."""
    if clear <= BALUSTER_MAX_GAP + _EPS:
        return 0
    return math.ceil((clear - BALUSTER_MAX_GAP) / (size + BALUSTER_MAX_GAP) - _EPS)


# --- Emission ----------------------------------------------------------------------

Rect = tuple[float, float, float, float]  # world x0, x1, y0, y1 (in)
#: The world axis a guard side runs along.
Axis = Literal["x", "y"]
#: 1.3.0's guard openings: a guarded side's name -> the stairs that land on
#: it, as (low, high, stair name) along the side (in), sorted.
Openings = Mapping[str, list[tuple[float, float, str]]]


def _rectangle(rect: Rect) -> list[SketchLine]:
    x0, x1, y0, y1 = rect
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return [
        SketchLine(
            id=f"e{i + 1}",
            kind="line",
            start=Point2D(x=_mm(corners[i][0]), y=_mm(corners[i][1])),
            end=Point2D(x=_mm(corners[(i + 1) % 4][0]), y=_mm(corners[(i + 1) % 4][1])),
        )
        for i in range(4)
    ]


def level_name(z: float) -> str:
    """A 1.1.0 level's name: its elevation (in) printed to 9 places without
    trailing zeros (``z/38.75``)."""
    return "z/" + f"{z:.9f}".rstrip("0").rstrip(".")


class _Emitter:
    """Levels, section sketches and member extrudes, with running indices.

    A ``named`` emitter (1.1.0, WALL-MEMBER-RENUMBER) names every member by
    its place: the member by the name its caller gives, its section by
    ``<role>/<name>`` and each level by its height, so no id depends on how
    many members came before it."""

    def __init__(self, inputs: ExpandInputs, named: bool = False) -> None:
        self.inputs = inputs
        self.named = named
        self.levels: dict[float, int] = {}
        self.sections = 0
        self.counts: dict[str, int] = {}

    def member(
        self,
        role: str,
        profile: LumberProfile,
        material: MaterialKey | None,
        rect: Rect,
        z0: float,
        z1: float,
        name: str = "",
    ) -> Iterator[Member]:
        """One body: *rect* in plan from *z0* up to *z1* (inches), called
        *name* within its role when the emitter is named."""
        yield from self.body(
            role,
            list(_rectangle(rect)),
            MemberMetadata(profile=profile.name, material=material),
            z0,
            z1,
            name,
        )

    def body(
        self,
        role: str,
        entities: list[SketchEntity],
        metadata: MemberMetadata,
        z0: float,
        z1: float,
        name: str = "",
    ) -> Iterator[Member]:
        """One body: the plan *entities* from *z0* up to *z1* (inches)."""
        key = name if self.named else None
        plane: DatumPlaneRef | FeatureRef
        if z0 == 0.0:
            plane = DatumPlaneRef(kind="datum_plane", plane="XY")
        else:
            # 1.1.0 shares a level by its height to 1e-9 in, as the wall does
            # (WALL-LEVEL-EQ): two sums one ulp apart are one datum and one
            # name. 1.0.0 keys the exact float, as released.
            at = round(z0, _INCH_DIGITS) + 0.0 if self.named else z0
            level_key = level_name(at) if self.named else None
            level = self.levels.get(at)
            if level is None:
                level = self.levels[at] = len(self.levels)
                yield Member(
                    "level",
                    level,
                    DatumFeature(
                        type="datum",
                        version=1,
                        params=DatumOffsetParams(base="XY", offset_mm=_mm(z0)),
                    ),
                    name=level_key,
                )
            plane = self.inputs.ref("level", level, level_key)
        section = self.sections
        self.sections += 1
        section_key = None if key is None else f"{role}/{key}"
        yield Member(
            "section",
            section,
            SketchFeature(
                type="sketch",
                version=1,
                params=SketchParamsV1(plane=plane, entities=entities, constraints=[]),
            ),
            name=section_key,
        )
        index = self.counts.get(role, 0)
        self.counts[role] = index + 1
        yield Member(
            role,
            index,
            ExtrudeFeature(
                type="extrude",
                version=1,
                params=ExtrudeParamsV1(
                    profile=self.inputs.ref("section", section, section_key),
                    distance_mm=_mm(z1 - z0),
                    operation="add",
                    merge=False,
                ),
            ),
            metadata,
            name=key,
        )


def _unsupported(message: str, input_name: str) -> PluginError:
    return PluginError(PLUGIN_INPUT_UNSUPPORTED, message, input=input_name)


@dataclass(frozen=True)
class _Beam:
    centre: float  # b (in)
    lo: float
    hi: float


def _ordinal(k: int, count: int) -> str:
    """1.1.0's name for the *k*-th of *count* equally spaced members (posts,
    guard posts, bays): the far one is ``end``, so widening keeps the end
    member's name. The others move when the length is shared out again, so
    their roles are also guarded (``renumbered_roles``)."""
    return "end" if k == count - 1 else str(k)


def joist_names(count: int) -> list[str]:
    """The 1.1.0 names of :func:`joist_centres`' *count* joists, in order:
    the start end joist, ``slot/n`` for the layout joist at ``n x spacing``,
    and the far end joist. Widening the deck adds slots and moves the end
    joist, but never renames a joist."""
    return ["start", *(f"slot/{n}" for n in range(1, count - 1)), "end"]


@dataclass(frozen=True)
class _Footings:
    """1.2.0's pier footings (module docstring), in inches."""

    diameter: float
    depth: float
    concrete: ConcreteItemKey
    waste_percent: int
    post_bases: bool


def _footings(inputs: ExpandInputs) -> _Footings | None:
    if inputs.choice("footings") == "none":
        return None
    return _Footings(
        diameter=_inches("footing_diameter_mm", inputs),
        depth=_inches("footing_depth_mm", inputs),
        concrete="ready_mix"
        if inputs.choice("footing_concrete") == "ready_mix"
        else "concrete_bag_80",
        waste_percent=inputs.count("footing_waste_percent"),
        post_bases=inputs.choice("post_bases") == "yes",
    )


def _post_base(post: LumberProfile) -> PostBaseKey:
    """The post base a post of *post*'s size stands in (ABU44, ABU46, ABU66)."""
    bases: dict[str, PostBaseKey] = {
        "us_4x4": "post_base_4x4",
        "us_4x6": "post_base_4x6",
        "us_6x6": "post_base_6x6",
    }
    return bases[post.key]


def _circle(cx: float, cy: float, radius: float) -> list[SketchEntity]:
    return [
        SketchCircle(
            id="c1",
            kind="circle",
            center=Point2D(x=_mm(cx), y=_mm(cy)),
            radius=_mm(radius),
        )
    ]


def expand(inputs: ExpandInputs) -> Iterator[Member]:
    """1.0.0: members numbered in emission order."""
    yield from _expand(inputs, named=False)


def expand_v1_1(inputs: ExpandInputs) -> Iterator[Member]:
    """1.1.0: 1.0.0's members in 1.0.0's order, each named by its place
    (WALL-MEMBER-RENUMBER): a joist by its layout slot, a ply by its beam
    line, a board by its row, a guard member by its side and bay."""
    yield from _expand(inputs, named=True)


def expand_v1_2(inputs: ExpandInputs) -> Iterator[Member]:
    """1.2.0: 1.1.0's members, named as 1.1.0 names them, and a pier footing
    under each post (DECK-FOOTINGS), named as its post, after the posts."""
    yield from _expand(inputs, named=True, footings=_footings(inputs))


def expand_v1_3(inputs: ExpandInputs) -> Iterator[Member]:
    """1.3.0: 1.2.0's members, and the guard open at each stair that picks
    the deck (DECK-GUARD-OPENING): a side a stair lands on is laid out as
    runs either side of it, a post at each end of each run. With no stair it
    is 1.2.0 member for member."""
    yield from _expand(
        inputs,
        named=True,
        footings=_footings(inputs),
        openings=stair_openings(inputs),
    )


def _expand(
    inputs: ExpandInputs,
    named: bool,
    footings: _Footings | None = None,
    openings: Openings | None = None,
) -> Iterator[Member]:
    width = _inches("width_mm", inputs)
    depth = _inches("depth_mm", inputs)
    height = _inches("height_mm", inputs)
    attached = inputs.choice("attachment") == "ledger"
    along = inputs.choice("joist_direction") == "along"
    if attached and along:
        raise _unsupported(
            "Joists along the house need a freestanding deck: a ledger carries "
            "joist ends.",
            "joist_direction",
        )
    joist = inputs.lumber("joist_profile")
    spacing = _inches("joist_spacing_mm", inputs)
    rims = inputs.choice("rim_joists") == "yes"
    blocking = inputs.choice("blocking") == "midspan"
    beam = inputs.lumber("beam_profile")
    plies = inputs.count("beam_plies")
    flush = inputs.choice("beam_position") == "flush"
    setback = _inches("beam_setback_mm", inputs)
    post = inputs.lumber("post_profile")
    post_spacing = _inches("post_spacing_mm", inputs)
    board = inputs.lumber("decking_profile")
    gap = _inches("decking_gap_mm", inputs)
    overhang = _inches("decking_overhang_mm", inputs)
    guard = inputs.choice("guard") == "open_sides"
    framing_mat = inputs.material("framing_material")
    beam_mat = inputs.material("beam_material")
    post_mat = inputs.material("post_material")
    deck_mat = inputs.material("decking_material")
    guard_mat = inputs.material("guard_material")

    # Local frame: a along the beams, b along the joists.
    span_a, span_b = (depth, width) if along else (width, depth)

    def world(a0: float, a1: float, b0: float, b1: float) -> Rect:
        return (b0, b1, a0, a1) if along else (a0, a1, b0, b1)

    jt, jd = joist.thickness_in, joist.width_in
    deck_bottom = height - board.thickness_in
    joist_top, joist_bottom = deck_bottom, deck_bottom - jd
    beam_width = plies * beam.thickness_in
    beam_top = joist_top if flush else joist_bottom
    beam_bottom = beam_top - beam.width_in
    if beam_bottom <= 0.0:
        raise _unsupported(
            "The deck is too low for its beam: the beam would reach grade. "
            "Raise the height or use a smaller beam or joist.",
            "height_mm",
        )

    near_band = rims or attached  # the ledger, or a freestanding house-side rim
    b_start = jt if near_band else 0.0
    b_end = span_b - jt if rims else span_b
    lines = [span_b - setback] if attached else [setback, span_b - setback]
    beams = [_Beam(c, c - beam_width / 2, c + beam_width / 2) for c in sorted(lines)]
    for line in beams:
        low, high = (b_start, b_end) if flush else (0.0, span_b)
        if line.lo < low - _EPS or line.hi > high + _EPS:
            where = "between the ledger and the rim" if flush else "under the deck"
            raise _unsupported(
                f"The beam must sit {where}: change the setback.",
                "beam_setback_mm",
            )
    if len(beams) == 2 and beams[0].hi > beams[1].lo + _EPS:
        raise _unsupported(
            "The two beams overlap: the deck is too shallow for its setback.",
            "beam_setback_mm",
        )

    e = _Emitter(inputs, named)

    # Ledger (attached) and rim joists, full length along a.
    if attached:
        yield from e.member(
            "ledger",
            joist,
            framing_mat,
            world(0.0, span_a, 0.0, jt),
            joist_bottom,
            joist_top,
            "house",
        )
    if rims:
        yield from e.member(
            "rim",
            joist,
            framing_mat,
            world(0.0, span_a, span_b - jt, span_b),
            joist_bottom,
            joist_top,
            "outer",
        )
        if not attached:
            yield from e.member(
                "rim",
                joist,
                framing_mat,
                world(0.0, span_a, 0.0, jt),
                joist_bottom,
                joist_top,
                "house",
            )

    # Beam lines by name: the outer one, and a freestanding deck's house one.
    line_names = ["outer"] if attached else ["house", "outer"]

    # Beam plies, full length along a.
    for line, line_name in zip(beams, line_names, strict=True):
        for ply in range(plies):
            b0 = line.lo + ply * beam.thickness_in
            yield from e.member(
                "beam",
                beam,
                beam_mat,
                world(0.0, span_a, b0, b0 + beam.thickness_in),
                beam_bottom,
                beam_top,
                f"{line_name}/ply/{ply}",
            )

    # Joists: whole between the supports, or cut at a flush beam.
    segments: list[tuple[float, float]] = []
    start = b_start
    for line in beams if flush else []:
        segments.append((start, line.lo))
        start = line.hi
    segments.append((start, b_end))
    centres = joist_centres(span_a, spacing, jt)
    names = joist_names(len(centres))
    for a, joist_name in zip(centres, names, strict=True):
        for k, (b0, b1) in enumerate(segments):
            if b1 - b0 > _EPS:
                yield from e.member(
                    "joist",
                    joist,
                    framing_mat,
                    world(a - jt / 2, a + jt / 2, b0, b1),
                    joist_bottom,
                    joist_top,
                    joist_name if len(segments) == 1 else f"{joist_name}/bay/{k}",
                )

    # Mid-span blocking between the near support and the outer beam.
    if blocking:
        near = b_start if attached else beams[0].centre
        mid = (near + beams[-1].centre) / 2
        for (left, right), after in zip(
            itertools.pairwise(centres), names[:-1], strict=True
        ):
            a0, a1 = left + jt / 2, right - jt / 2
            if a1 - a0 > _EPS:
                # Named after the joist it follows from the start.
                yield from e.member(
                    "blocking",
                    joist,
                    framing_mat,
                    world(a0, a1, mid - jt / 2, mid + jt / 2),
                    joist_bottom,
                    joist_top,
                    after,
                )

    # Posts under every beam line, grade to the beam's underside. The post's
    # thickness runs along the beam and its width across it.
    pt, pw = post.thickness_in, post.width_in
    piers: list[tuple[float, float, str]] = []  # world centre, name
    for line, line_name in zip(beams, line_names, strict=True):
        centres_a = equal_centres(span_a, pt, post_spacing)
        for k, a in enumerate(centres_a):
            post_name = f"{line_name}/{_ordinal(k, len(centres_a))}"
            yield from e.member(
                "post",
                post,
                post_mat,
                world(
                    a - pt / 2, a + pt / 2, line.centre - pw / 2, line.centre + pw / 2
                ),
                0.0,
                beam_bottom,
                post_name,
            )
            x, _, y, _ = world(a, a, line.centre, line.centre)
            piers.append((x, y, post_name))

    if footings is not None:
        yield from _piers(e, piers, footings, post)

    # Decking across the joists, from the house side.
    pitch = board.width_in + gap
    for i in range(board_count(span_b, overhang, board.width_in, gap)):
        b0 = pitch * i
        yield from e.member(
            "deck",
            board,
            deck_mat,
            world(-overhang, span_a + overhang, b0, b0 + board.width_in),
            deck_bottom,
            height,
            f"row/{i}",
        )

    if guard:
        yield from _guard(e, width, depth, height, attached, guard_mat, openings)


def _piers(
    e: _Emitter,
    piers: list[tuple[float, float, str]],
    footings: _Footings,
    post: LumberProfile,
) -> Iterator[Member]:
    """A round pier footing under each post, its top at grade (module
    docstring); refused when two would overlap."""
    for (x0, y0, _), (x1, y1, _) in itertools.combinations(piers, 2):
        if math.hypot(x1 - x0, y1 - y0) < footings.diameter - _EPS:
            raise _unsupported(
                f"Footings: two {footings.diameter:g} in piers would overlap "
                "under posts closer than that; narrow the footings or space "
                "the posts further apart.",
                "footing_diameter_mm",
            )
    concrete = FOUNDATION_ITEMS_BY_KEY[footings.concrete]
    pour = ConcretePour(
        item=footings.concrete,
        waste_percent=footings.waste_percent,
        one_delivery=True,
        post_base=_post_base(post) if footings.post_bases else None,
    )
    radius = footings.diameter / 2
    for x, y, name in piers:
        yield from e.body(
            "footing",
            _circle(x, y, radius),
            MemberMetadata(
                profile=concrete.name, material=concrete.material, concrete=pour
            ),
            -footings.depth,
            0.0,
            name,
        )


def stair_openings(inputs: ExpandInputs) -> dict[str, list[tuple[float, float, str]]]:
    """The guard openings of the stairs that pick this deck (1.3.0): each
    ``loft.stair`` among :attr:`ExpandInputs.hosted` opens its edge between
    its outer stringers' faces, its position less and plus half its width
    (the stair's width is across those faces). Read from the stair's inputs,
    never its members, so the deck and its stairs cannot cycle."""
    out: dict[str, list[tuple[float, float, str]]] = {}
    for hosted in inputs.hosted:
        if hosted.plugin_id != STAIR_PLUGIN:
            continue
        stair = hosted.inputs
        edge = stair.choice("edge")
        if edge not in _STAIR_EDGES:
            raise _unsupported(f"{hosted.name}: {edge!r} is not a deck edge", "guard")
        centre = _inches("position_mm", stair)
        half = _inches("width_mm", stair) / 2
        out.setdefault(edge, []).append((centre - half, centre + half, hosted.name))
    for cuts in out.values():
        cuts.sort()
    return out


def _run_centres(
    side: str, length: float, cuts: list[tuple[float, float, str]], post: float
) -> list[list[float]]:
    """Post centres of each run of a side broken at *cuts*, low to high: a
    post at both ends of a run (its faces on the stair's stringer faces or
    the side's ends), equally spaced, no more than 6 ft apart.

    A run from the deck's corner to a stair too short for two posts (under
    2 x 3.5 in, a stair flush with the corner included) is the corner post
    alone: the side's guard ends there, and that post is the opening's post
    on that side. A run between two stairs too short for its two posts is
    refused, naming both."""
    out: list[list[float]] = []
    start, after = 0.0, ""
    for lo, hi, name in [*cuts, (length, length, "")]:
        run = lo - start
        corner = not after or not name  # from a corner of the side
        if run < 2 * post - _EPS:
            if corner and run >= -_EPS:
                out.append([post / 2 if not after else length - post / 2])
                start, after = hi, name
                continue
            where = (
                f"{after} and {name}: only {max(run, 0.0):g} in of the {side} "
                "guard is left between them"
                if after and name
                else f"{name or after} runs past the {side} side's end"
            )
            raise _unsupported(
                f"{where}, and the guard needs a {post:g} in post at each side "
                "of a stair: move the stair, or turn the guard off.",
                "guard",
            )
        first, last = start + post / 2, lo - post / 2
        bays = max(1, math.ceil((last - first) / GUARD_POST_SPACING - _EPS))
        out.append(
            [
                last if n == bays else first + (last - first) * n / bays
                for n in range(bays + 1)
            ]
        )
        start, after = hi, name
    return out


def _guard(
    e: _Emitter,
    width: float,
    depth: float,
    floor: float,
    attached: bool,
    material: MaterialKey | None,
    openings: Openings | None = None,
) -> Iterator[Member]:
    """The guard on the open sides, in world coordinates (module docstring).
    *openings* (1.3.0) breaks a side at each stair: its runs either side are
    laid out as a side is, a post at each end of each run."""
    post_p = lumber_profile("us_4x4")
    rail_p = lumber_profile("us_2x4")
    baluster_p = lumber_profile("us_2x2")
    ps = post_p.width_in
    half = ps / 2
    # Sides as (axis the side runs along, fixed coordinate of its centre line,
    # length): walking left side (house -> out), front, right side (out ->
    # house), and back for a freestanding deck.
    # Sides are named for 1.1.0's member names (a post by the side that
    # placed it and its number along it, a rail or baluster by its bay).
    sides: list[tuple[str, Axis, float, float, bool]] = [
        ("left", "y", half, depth, False),
        ("front", "x", depth - half, width, False),
        ("right", "y", width - half, depth, True),
    ]
    if not attached:
        sides.append(("back", "x", half, width, True))
    posts: list[tuple[float, float, str]] = []
    seen: set[tuple[float, float]] = set()
    # side name, bay name, axis, line, from, to
    bays: list[tuple[str, str, Axis, float, float, float]] = []

    def add_post(x: float, y: float, name: str) -> None:
        # A corner post is shared by two sides: dedupe on the position to
        # 1e-6 mm, never exact float equality (DECK review).
        key = (round(_mm(x), 6), round(_mm(y), 6))
        if key not in seen:
            seen.add(key)
            posts.append((x, y, name))

    for side, axis, line, length, backwards in sides:
        cuts = (openings or {}).get(side, [])
        # A side with no stair is one run named as the side (1.0.0-1.2.0's
        # names); a stair breaks it into runs named in walking order.
        runs: list[tuple[str, list[float]]] = (
            [(side, equal_centres(length, ps, GUARD_POST_SPACING))]
            if not cuts
            else [
                (f"{side}/run/{r}", centres)
                for r, centres in enumerate(
                    _run_centres(side, length, cuts, ps)[:: -1 if backwards else 1]
                )
            ]
        )
        for r, (prefix, along) in enumerate(runs):
            if backwards:
                along = along[::-1]
            for k, s in enumerate(along):
                name = f"{prefix}/{_ordinal(k, len(along))}"
                if cuts and k == 0 and r == 0:
                    name = f"{side}/0"  # the side's corners keep their names
                elif cuts and k == len(along) - 1 and r == len(runs) - 1:
                    name = f"{side}/end"
                add_post(*((s, line) if axis == "x" else (line, s)), name)
            for bay, (s0, s1) in enumerate(itertools.pairwise(along)):
                lo, hi = min(s0, s1), max(s0, s1)
                if cuts and hi - lo - ps <= MIN_RAIL_CLEAR + _EPS:
                    # A gap no wider than the 4 in sphere (IRC R312.1.3) is
                    # closed by its posts alone: no sliver of rail.
                    continue
                bay_name = _ordinal(bay, len(along) - 1)
                bays.append((prefix, bay_name, axis, line, lo + half, hi - half))

    top = floor + GUARD_HEIGHT
    for x, y, name in posts:
        yield from e.member(
            "guard_post",
            post_p,
            material,
            (x - half, x + half, y - half, y + half),
            floor,
            top,
            name,
        )

    rt, rw = rail_p.thickness_in, rail_p.width_in
    bottom_rail = (floor + GUARD_BOTTOM_GAP, floor + GUARD_BOTTOM_GAP + rw)
    top_rail = (top - rw, top)

    def plan(axis: Axis, line: float, s0: float, s1: float, across: float) -> Rect:
        if axis == "x":
            return (s0, s1, line - across / 2, line + across / 2)
        return (line - across / 2, line + across / 2, s0, s1)

    for side, bay, axis, line, s0, s1 in bays:
        for (z0, z1), course in ((bottom_rail, "bottom"), (top_rail, "top")):
            yield from e.member(
                "rail",
                rail_p,
                material,
                plan(axis, line, s0, s1, rt),
                z0,
                z1,
                f"{side}/{bay}/{course}",
            )
    bs = baluster_p.width_in
    for side, bay, axis, line, s0, s1 in bays:
        clear = s1 - s0
        n = baluster_count(clear, bs)
        space = (clear - n * bs) / (n + 1)
        for k in range(n):
            c0 = s0 + space * (k + 1) + bs * k
            yield from e.member(
                "baluster",
                baluster_p,
                material,
                plan(axis, line, c0, c0 + bs, bs),
                bottom_rail[1],
                top_rail[0],
                f"{side}/{bay}/{k}",
            )


#: 1.0.0 numbers every role in emission order. A ledger and the rims are one
#: per edge and boards count from the house, so those keep their member; any
#: other role can pass to another member on a re-layout.
_RENUMBERED = frozenset(
    {
        "level",
        "section",
        "beam",
        "joist",
        "blocking",
        "post",
        "guard_post",
        "rail",
        "baluster",
    }
)

MANIFEST_V1_1 = MANIFEST_V1.model_copy(
    update={
        "version": "1.1.0",
        "description": MANIFEST_V1.description
        + " Each member keeps its name when the deck is resized.",
    }
)

DECK_V1 = Plugin(MANIFEST_V1, expand, renumbered_roles=_RENUMBERED)
#: 1.1.0's equally spaced roles: a post or guard member other than an end
#: one moves along when the deck is resized (its number is a share of the
#: length, not a place), so a write that moves a referenced one is refused.
_SHARED_OUT = frozenset({"post", "guard_post", "rail", "baluster"})

DECK_V1_1 = Plugin(MANIFEST_V1_1, expand_v1_1, renumbered_roles=_SHARED_OUT)

_PIERS = "piers"

# Validated, not a model_copy: the new inputs' supersession is checked.
MANIFEST_V1_2 = PluginManifest.model_validate(
    {
        **dict(MANIFEST_V1),
        "version": "1.2.0",
        "description": "A framed lumber deck on pier footings: ledger, beam, "
        "posts, joists, rim and decking, with a cut list that buys the "
        "footings' concrete and post bases (Medeek Deck, Chief Architect).",
        "inputs": [
            *MANIFEST_V1.inputs,
            _choice(
                "footings",
                "Footings",
                [(_PIERS, "Round pier under each post"), ("none", "None")],
                "A round concrete pier centered under every post, its top at "
                "grade (Chief Architect's deck room).",
            ),
            _length(
                "footing_diameter_mm",
                "Footing diameter",
                16.0,
                8.0,
                48.0,
                "Across each pier.",
                superseded_by="footings",
                superseded_unless=_PIERS,
            ),
            _length(
                "footing_depth_mm",
                "Footing depth",
                12.0,
                6.0,
                120.0,
                "Down from grade; take it below the frost line.",
                superseded_by="footings",
                superseded_unless=_PIERS,
            ),
            ChoiceInput(
                kind="choice",
                name="footing_concrete",
                label="Footing concrete",
                description="80 lb bags of premix (0.60 ft³ each, whole bags "
                "over every pier), or ready-mix by the 1/4 yd³.",
                options=[
                    ChoiceOption(value="bags_80", label="80 lb bags"),
                    ChoiceOption(value="ready_mix", label="Ready-mix"),
                ],
                default="bags_80",
                superseded_by="footings",
                superseded_unless=_PIERS,
            ),
            CountInput(
                kind="count",
                name="footing_waste_percent",
                label="Concrete waste (%)",
                description="Ordered over the piers' net volume, then rounded "
                "up to whole bags or 1/4 yd³.",
                default=DEFAULT_CONCRETE_WASTE_PERCENT,
                minimum=0,
                maximum=MAX_CONCRETE_WASTE_PERCENT,
                superseded_by="footings",
                superseded_unless=_PIERS,
            ),
            ChoiceInput(
                kind="choice",
                name="post_bases",
                label="Post bases",
                description="A galvanized post base on each pier, sized to the "
                "post (ABU66 for a 6x6), listed Each.",
                options=[
                    ChoiceOption(value="yes", label="Yes"),
                    ChoiceOption(value="no", label="No"),
                ],
                default="yes",
                superseded_by="footings",
                superseded_unless=_PIERS,
            ),
        ],
        "members": [
            *MANIFEST_V1.members,
            PluginMemberRole(
                role="footing",
                title="Footing",
                description="A round concrete pier under a post, one body each.",
            ),
        ],
    }
)

#: 1.2.0 shares out the footings as it does their posts.
DECK_V1_2 = Plugin(
    MANIFEST_V1_2, expand_v1_2, renumbered_roles=_SHARED_OUT | {"footing"}
)

MANIFEST_V1_3 = MANIFEST_V1_2.model_copy(
    update={
        "version": "1.3.0",
        "description": MANIFEST_V1_2.description
        + " The guard opens where a stair lands on the deck's edge, with a post "
        "at each side (Chief Architect's deck railing).",
    }
)

#: 1.3.0 reads the stairs that pick it (their inputs, as a wall reads its
#: windows): a stair's opening re-lays the runs of the side it lands on.
DECK_V1_3 = Plugin(
    MANIFEST_V1_3, expand_v1_3, renumbered_roles=_SHARED_OUT | {"footing"}
)
