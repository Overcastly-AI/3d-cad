"""PROTOTYPE: later features really carried over after an early edit (RESEARCH 15f).

:mod:`reuse_later_features` only asked whether a feature could be reused. This one
does it: hooked into the dispatch loop, it keeps what every feature did to its body,
and puts that on the body of the next build when the rule allows. Nothing in the
service uses it; :mod:`reuse_chains` compares what it builds with a cold build.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false
# pyright: reportPrivateUsage=false, reportUnknownLambdaType=false
# pyright: reportIncompatibleVariableOverride=false

import dataclasses
import sys
import time
import uuid
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from typing import Any, cast

from build123d import Face, Solid
from geometry.features import tree as tree_module
from geometry.features.failures import (
    blocked_by,
    body_is_incomplete,
    suppressed_anchor,
    suppressed_reference,
)
from geometry.features.pattern_mirror import _mirror_cut_tools, _pattern_cut_tools
from geometry.features.state import EvaluationState, RecordedFeatureTools
from geometry.features.tree import TreeEvaluation, evaluate_tree, snapshot_shape
from geometry.kernel import edges as edges_module
from geometry.kernel import faces as faces_module
from geometry.kernel import naming
from geometry.kernel import stitch as stitch_module
from geometry.kernel.local_boolean import faces_of, single_shell
from geometry.kernel.naming import BodyNames
from geometry.kernel.properties import is_offset
from geometry.kernel.stitch import (
    StitchedSolid,
    _Since,
    _with_wires,
    stitch_enabled,
)
from geometry.kernel.touched import children_of
from loft_wire.features import EvaluateTreeRequest
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from OCP.TopoDS import (
    TopoDS,
    TopoDS_Compound,
    TopoDS_Face,
    TopoDS_Shape,
    TopoDS_Shell,
    TopoDS_Solid,
)
from reuse_later_features import (
    BLENDS,
    COPIERS,
    MARGIN_MM,
    Box,
    Coedge,
    SurfaceBits,
    _box,
    _Few,
    _hand_over,
    _pieces,
    _reads,
    edge_bits,
    surface_bits,
    surface_form,
)

REUSABLE = frozenset({"extrude", "hole", "revolve", "pattern", "mirror", "fillet"})
#: Kinds that make no body and whose whole result is in :func:`_said`.
PLACES = frozenset({"sketch", "datum"})


# --- Faces as numbers ------------------------------------------------------------


@dataclass
class WireInfo:
    coedges: tuple[Coedge, ...]
    #: Every edge without its direction, as a number.
    edges: tuple[int, ...]
    box: Box
    reach: float


@dataclass
class FaceInfo:
    surface: SurfaceBits
    wires: tuple[int, ...]
    outline: int
    size: tuple[float, ...]


class Bits:
    """Every wire and face ever seen, by its exact bits: the same number, the same
    bits. And the live faces they were last read from."""

    def __init__(self) -> None:
        self._wire_ids: dict[tuple[Coedge, ...], int] = {}
        self._edge_ids: dict[Any, int] = {}
        self._face_ids: dict[tuple[SurfaceBits, tuple[int, ...]], int] = {}
        self.wires: list[WireInfo] = []
        self.faces: list[FaceInfo] = []
        self._live_faces: dict[int, list[tuple[TopoDS_Face, int]]] = {}
        self._live_wires: dict[int, list[tuple[TopoDS_Shape, SurfaceBits, int]]] = {}

    def edge_id(self, edge: Any) -> int:
        return self._edge_ids.setdefault(edge_bits(edge)[:4], len(self._edge_ids))

    def wire(self, wire: TopoDS_Shape, surface: SurfaceBits) -> int:
        bucket = self._live_wires.setdefault(hash(wire), [])
        for seen, on, number in bucket:
            if on == surface and seen.IsEqual(wire):
                return number
        coedges = tuple(
            (surface, edge_bits(TopoDS.Edge_s(e))) for e in children_of(wire)
        )
        number = self._wire_ids.setdefault(coedges, len(self.wires))
        if number == len(self.wires):
            low, high = box = _box(coedges)
            self.wires.append(
                WireInfo(
                    coedges,
                    tuple(
                        self._edge_ids.setdefault(e[:4], len(self._edge_ids))
                        for _, e in coedges
                    ),
                    box,
                    sum((b - a) ** 2 for a, b in zip(low, high, strict=True)),
                )
            )
        bucket.append((wire, surface, number))
        return number

    def face(self, face: TopoDS_Face) -> int:
        bucket = self._live_faces.setdefault(hash(face), [])
        for seen, number in bucket:
            if seen.IsEqual(face):
                return number
        surface = surface_bits(face)
        wires = tuple(self.wire(w, surface) for w in children_of(face))
        number = self._face_ids.setdefault((surface, wires), len(self.faces))
        if number == len(self.faces):
            box = Bnd_Box()
            BRepBndLib.AddOptimal_s(face, box)
            outline = max(wires, key=lambda w: self.wires[w].reach)
            self.faces.append(FaceInfo(surface, wires, outline, box.Get()))
        bucket.append((face, number))
        return number

    def forget_live(self) -> None:
        self._live_faces.clear()
        self._live_wires.clear()

    def copied(self, face: TopoDS_Face, number: int) -> None:
        """*face* is a copy of the one that has *number*."""
        self._live_faces.setdefault(hash(face), []).append((face, number))
        info = self.faces[number]
        if len(info.wires) > 3:
            for wire, wire_number in zip(children_of(face), info.wires, strict=True):
                bucket = self._live_wires.setdefault(hash(wire), [])
                bucket.append((wire, info.surface, wire_number))


@dataclass
class View:
    """One body, face by face."""

    body: Any
    faces: list[TopoDS_Face]
    ids: tuple[int, ...]
    size: tuple[float, ...]


# --- What a feature did ----------------------------------------------------------


@dataclass
class Host:
    """A face the feature gave other holes. Its outline tells which it is."""

    outline: int
    form: str
    gone: tuple[int, ...]
    #: The wires it has after: at which place it had it before, or -1 - which new.
    wires: tuple[int, ...]
    #: Its last wires are the new ones, and the others stay in order.
    plain: bool
    new: tuple[int, ...]
    #: The new wires on a face of their own, in :attr:`Delta.shapes`.
    donor: int
    before: Any
    after: Any
    copies: Any


@dataclass
class Delta:
    body_id: uuid.UUID
    #: One compound: the new faces, a donor for each host, the tools.
    shapes: TopoDS_Compound
    gone: tuple[int, ...]
    hosts: list[Host]
    new: tuple[int, ...]
    #: Each face after: at which place it was before, or -1 - which new one.
    order: tuple[int, ...]
    plain: bool
    zones: list[Box]
    stitched: bool
    gained: float
    #: The entries the faces it removes or takes along had.
    gone_names: list[Any]
    names: list[Any]
    copies: list[Any] | None
    #: Whether the body had copies' names before it.
    had_copies: bool
    #: The entries of the copies' names of the faces that stay, by face number.
    kept_copies: dict[int, Any]
    cut_names: Any
    cut_tools: int | None
    cut_body: Any
    groups: RecordedFeatureTools | None
    stitched_flag: bool
    active: Any
    #: Of the body before it: see :func:`_tidy`.
    tidy: tuple[bool, bool]
    #: The feature after it took the short way, so the body it left was tidy. That is
    #: a matter of faces that touch: it left them so on any other tidy body too.
    left_tidy: bool = False


@dataclass
class Pick:
    kind: str
    target: Any
    tier: str
    #: The one face or edge found, as bits, or ``None`` when there was not one.
    found: Any
    record: Any
    face: int | None = None
    signature: Any = None


@dataclass
class Record:
    """One feature of one build."""

    feature_id: str
    kind: str
    params: str
    status: str
    result: Any
    #: What it left for the features that name it. The same object: the same thing.
    output: Any
    before: dict[uuid.UUID, tuple[int, ...]] = field(
        default_factory=dict[uuid.UUID, tuple[int, ...]]
    )
    #: The names of the same faces, of the features that pick something.
    names: dict[uuid.UUID, tuple[Any, ...]] = field(
        default_factory=dict[uuid.UUID, tuple[Any, ...]]
    )
    sizes: tuple[Any, ...] = ()
    context: tuple[Any, ...] = ()
    last_cut: Any = None
    last_body: Any = None
    picks: list[Pick] = field(default_factory=list[Pick])
    outcomes: Any = None
    delta: Delta | None = None
    #: The tolerances of the wires near it, before it.
    loose: dict[int, tuple[float, ...]] = field(
        default_factory=dict[int, tuple[float, ...]]
    )
    why: str = ""


def _meet(a: Box, b: Box) -> bool:
    (ax, ay, az), (ax1, ay1, az1) = a
    (bx, by, bz), (bx1, by1, bz1) = b
    return (
        ax <= bx1 and bx <= ax1 and ay <= by1 and by <= ay1 and az <= bz1 and bz <= az1
    )


def _compound(shapes: Iterable[TopoDS_Shape]) -> TopoDS_Compound:
    builder, compound = BRep_Builder(), TopoDS_Compound()
    builder.MakeCompound(compound)
    for shape in shapes:
        builder.Add(compound, shape)
    return compound


def _copy(compound: TopoDS_Compound) -> TopoDS_Compound:
    made = BRepBuilderAPI_Copy(compound, True, False).Shape()
    return TopoDS.Compound_s(made)


def _edges_of(wire: TopoDS_Shape) -> list[int]:
    return [
        hash(edge)
        for edge in children_of(wire)
        if not BRep_Tool.Degenerated_s(TopoDS.Edge_s(edge))
    ]


#: How many faces that stay may be taken along with a feature.
_MOST_TAKEN = 40


def _taken_along(
    faces: Sequence[TopoDS_Face], changed: set[int], fresh: set[int], outer: list[int]
) -> tuple[set[int], set[int]]:
    """What a feature changed, with all that shares an edge with it: then every edge
    of these is used by these alone, and nothing round them changes with them.

    *changed* are the places of the new faces, *fresh* the hashes of new wires, and
    *outer* the place of every face's outline among its wires. Gives the same two,
    with the faces and wires that stay but have to be taken along.
    """
    wires = [children_of(face) for face in faces]
    alone: Counter[int] = Counter()
    for i, some in enumerate(wires):
        for wire in some:
            if i in changed or hash(wire) in fresh:
                alone.update(_edges_of(wire))
    if all(count == 2 for count in alone.values()):
        return changed, fresh
    uses: dict[int, list[tuple[int, int, int]]] = {}
    for i, some in enumerate(wires):
        for j, wire in enumerate(some):
            for edge in _edges_of(wire):
                uses.setdefault(edge, []).append((i, j, hash(wire)))
    start = len(changed)
    todo = [
        (i, wire)
        for i, some in enumerate(wires)
        for wire in some
        if i in changed or hash(wire) in fresh
    ]
    while todo:
        _, wire = todo.pop()
        for edge in _edges_of(wire):
            if len(uses[edge]) != 2:
                raise _Complex("an edge without two sides")
            for i, j, at in uses[edge]:
                if i in changed or at in fresh:
                    continue
                if j == outer[i]:
                    if len(changed) - start >= _MOST_TAKEN or len(wires[i]) > 8:
                        raise _Complex("its edges bound too many faces that stay")
                    changed.add(i)
                    todo += [(i, w) for w in wires[i]]
                else:
                    fresh.add(at)
                    todo.append((i, wires[i][j]))
    return changed, fresh


def _tolerances(wire: TopoDS_Shape) -> tuple[float, ...]:
    """Of its edges and their ends. A boolean raises those near its tool, in the very
    body it is given, whether it changes the face or not."""
    tolerance = BRep_Tool.Tolerance_s
    out: list[float] = []
    for edge in children_of(wire):
        out.append(tolerance(TopoDS.Edge_s(edge)))
        out += [tolerance(TopoDS.Vertex_s(v)) for v in children_of(edge)]
    return tuple(out)


class _Complex(Exception):
    """What this feature did cannot be put on another body by whole wires."""


def _entry_of(names: BodyNames | None, face: TopoDS_Face) -> Any:
    entry = None if names is None else names._lookup(face)
    if entry is None:
        raise _Complex("a face without an entry")
    return entry


def _same_entry(a: Any, b: Any) -> bool:
    return (a.name, a.base, a.aliases, a.past, a.key) == (
        b.name,
        b.base,
        b.aliases,
        b.past,
        b.key,
    )


def _placed(entry: Any, face: TopoDS_Face) -> Any:
    geom = None if entry.key is not None else naming._geom_of(face)
    return replace(entry, face=face, geom=geom)


def _tidy(body: Any, sound: Callable[[TopoDS_Face], bool]) -> tuple[bool, bool]:
    """What :mod:`~geometry.kernel.stitch` asks of a whole body before it takes the
    short way, whose result has its faces and wires in another order than the long
    way's: whether it is one shell with nothing to merge, and whether it is slow to
    measure. (A body with a hollow inside has two shells, and is never tidy.)"""
    if isinstance(body, StitchedSolid):
        return True, False
    if single_shell(body.wrapped) is None:
        return False, False
    flat = (f for f in faces_of(body.wrapped) if stitch_module._plane(f) is not None)
    return (
        all(map(sound, flat)) and stitch_module._merged(body.wrapped),
        any(map(is_offset, body.faces())),
    )


#: What a feature may change in the state, all of it put back by :meth:`Carrier._put`
#: or read by nobody after it. A feature that changed anything else is not carried.
_KNOWN = frozenset(
    {
        "active_body_id", "bodies", "body_volumes", "bounds_memo", "cut_bodies_met",
        "feature_tools", "feature_warning", "last_cut_body_id",
        "last_cut_feature_id", "last_cut_names", "last_cut_tools", "missed_cut",
        "prev_body_feature_id", "provenance", "ref_outcomes",
        "scoped_feature_types", "seated_face", "stitched", "subshape_tally",
        "topo_names",
    }
)  # fmt: skip


def _held_by(state: EvaluationState) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for one in dataclasses.fields(state):
        if one.name not in _KNOWN:
            value = getattr(state, one.name)
            out[one.name] = (
                {k: id(v) for k, v in value.items()}
                if isinstance(value, dict)
                else value
            )
    return out


def _held_at(names: BodyNames, lined: bool, at: int, face: TopoDS_Face) -> Any:
    """:meth:`BodyNames._as_held`, looked for first where it should be."""
    held = names._entries[at] if lined else None
    if held is None or not face.IsEqual(held.face):
        return names._as_held(face, hash(face))
    return held if held.name is not None or held.base is None else None


class _LateNames(BodyNames):
    """Names whose look-up tables are made when something first asks for them. The
    next carried feature reads the entries alone, which are in the faces' order."""

    __slots__ = ("_made",)

    def __init__(
        self, entries: Iterable[Any], copies: BodyNames | None, noted: str | None
    ) -> None:
        self.copies = copies
        self._noted = noted
        self._entries = tuple(entries)
        self._made: BodyNames | None = None

    def _tables(self) -> BodyNames:
        if self._made is None:
            self._made = BodyNames(self._entries)
        return self._made

    @property
    def _by_hash(self) -> Any:
        return self._tables()._by_hash

    @property
    def _by_key(self) -> Any:
        return self._tables()._by_key

    @property
    def _by_geom(self) -> Any:
        return self._tables()._by_geom


class Carrier:
    """One worker's memory of its builds, and the hooks that use it."""

    def __init__(self) -> None:
        self.bits = Bits()
        self.by_key: dict[str, Record] = {}
        self.last: list[Record] = []
        self.counts: Counter[str] = Counter()
        self.enabled = True
        self._views: dict[uuid.UUID, View] = {}
        self._sound: dict[int, bool] = {}
        self._tidied: tuple[Any, tuple[bool, bool]] = (None, (False, False))
        self._now: list[Record] = []
        self._keys: Sequence[str] = ()
        self._picks: list[Pick] = []
        #: The box of every solid the feature being built adds or takes away.
        self._tools: list[Box] = []
        #: The tolerances of every wire near it, before it.
        self._loose: dict[int, tuple[float, ...]] = {}
        self._before: dict[uuid.UUID, View] = {}
        #: What each body carried before that feature, which may check it.
        self._since: dict[uuid.UUID, Any] = {}
        self._places: tuple[Any, list[Box]] = ((), [])
        self._undo: list[tuple[Any, str, Any]] = []
        self._features: Sequence[Any] = ()
        self.spent: defaultdict[str, float] = defaultdict(float)

    def build(self, request: EvaluateTreeRequest) -> TreeEvaluation:
        self.bits.forget_live()
        self._views, self._now = {}, []
        self._hook()
        try:
            made = evaluate_tree(request)
        finally:
            self._unhook()
        self._catch_up(made.result.features)
        self.last = self._now
        return made

    # - Hooks -

    def _swap(self, old: Any, new: Any) -> None:
        for module in list(sys.modules.values()):
            if getattr(module, "__name__", "").startswith("geometry"):
                for name, value in list(vars(module).items()):
                    if value is old:
                        self._undo.append((module, name, old))
                        setattr(module, name, new)

    def _unhook(self) -> None:
        for module, name, old in reversed(self._undo):
            setattr(module, name, old)
        self._undo.clear()

    def _hook(self) -> None:
        prefix, one = tree_module._dispatch_prefix, tree_module._dispatch_one
        climb = tree_module._climb_rung

        def on_prefix(features: Any, *args: Any, **named: Any) -> Any:
            self._keys, self._features = named["ladder"].keys, features
            self._now = []
            return prefix(features, *args, **named)

        def on_climb(position: int, state: Any, *more: Any) -> Any:
            made = climb(position, state, *more)
            self._after_copy(state)
            return made

        def on_one(item: Any, state: Any, results: Any, suppressed: Any) -> bool:
            return self._one(one, item, state, results, suppressed)

        self._swap(prefix, on_prefix)
        self._swap(climb, on_climb)
        self._swap(one, on_one)
        planar = faces_module._match_planar_faces
        tiered = faces_module.match_face_records_tiered
        edges, selected = edges_module._match_edge_records, edges_module.select_edges

        def note(kind: str, target: Any, answer: Any) -> Any:
            records, tier = answer
            record = records[0] if len(records) == 1 else None
            self._picks.append(self._pick(kind, target, tier, record))
            return answer

        def on_selected(body: Any, selector: Any, *more: Any, **named: Any) -> Any:
            if selector.kind != "edges":
                self._picks.append(Pick("rule", selector, "rule", None, None))
            return selected(body, selector, *more, **named)

        stitch, cuts = stitch_module.stitch, stitch_module.stitch_cuts

        def on_stitch(body: Any, tool: Any, *more: Any, **named: Any) -> Any:
            self._met(tool)
            return stitch(body, tool, *more, **named)

        def on_cuts(body: Any, tools: Any, *more: Any, **named: Any) -> Any:
            for tool in tools:
                self._met(tool)
            return cuts(body, tools, *more, **named)

        self._swap(stitch, on_stitch)
        self._swap(cuts, on_cuts)
        self._swap(planar, lambda b, n, t: note("face", t, planar(b, n, t)))
        self._swap(tiered, lambda r, t: note("face", t, tiered(r, t)))
        self._swap(edges, lambda b, r, t, n=None: note("edge", t, edges(b, r, t, n)))
        self._swap(selected, on_selected)

    def _pick(self, kind: str, target: Any, tier: str, record: Any) -> Pick:
        if record is None:
            return Pick(kind, target, tier, None, None)
        if kind == "edge":
            found = self.bits.edge_id(record.edge.wrapped)
            return Pick(kind, target, tier, found, record)
        number = self.bits.face(record.face.wrapped)
        return Pick(
            kind,
            target,
            tier,
            self._as_found(tier, record),
            record,
            number,
            faces_module.planar_face_signature(record.face),
        )

    def _as_found(self, tier: str, record: Any) -> Any:
        info = self.bits.faces[self.bits.face(record.face.wrapped)]
        # An exact match places a sketch by the face's own middle.
        middle = record.signature.centroid.model_dump_json()
        return info.surface, info.outline, middle if tier == "exact" else None

    def _met(self, tool: Any) -> None:
        reach = Bnd_Box()
        BRepBndLib.Add_s(tool.wrapped, reach)
        reach.Enlarge(MARGIN_MM)
        x, y, z, x1, y1, z1 = reach.Get()
        box = ((x, y, z), (x1, y1, z1))
        if box not in self._tools:
            self._tools.append(box)
            for wire, held in self._near_tolerances(self._before, [box]).items():
                self._loose.setdefault(wire, held)

    def _near_tolerances(
        self, views: dict[uuid.UUID, View], zones: Sequence[Box] | None
    ) -> dict[int, tuple[float, ...]]:
        """The tolerances of the wires that *zones* meet (``None``: of all)."""
        infos, wires = self.bits.faces, self.bits.wires
        out: dict[int, tuple[float, ...]] = {}
        for view in views.values():
            for face, number in zip(view.faces, view.ids, strict=True):
                info = infos[number]
                here = zones
                if zones is not None:
                    box = cast(Box, (info.size[:3], info.size[3:]))
                    here = [zone for zone in zones if _meet(box, zone)]
                    if not here:
                        continue
                parts: list[TopoDS_Shape] | None = None
                for at, wire in enumerate(info.wires):
                    if here is None or any(_meet(wires[wire].box, z) for z in here):
                        parts = parts or children_of(face)
                        out[wire] = _tolerances(parts[at])
        return out

    # - The bodies, face by face -

    def _view(self, state: EvaluationState) -> dict[uuid.UUID, View]:
        views: dict[uuid.UUID, View] = {}
        for key, body in state.bodies.items():
            held = self._views.get(key)
            if held is None or held.body is not body:
                faces = faces_of(body.wrapped)
                held = self._seen(body, faces, tuple(self.bits.face(f) for f in faces))
            views[key] = held
        self._views = views
        return views

    def _seen(self, body: Any, faces: list[TopoDS_Face], ids: tuple[int, ...]) -> View:
        sizes = [self.bits.faces[i].size for i in ids]
        sides = list(zip(*sizes, strict=True))
        size = (*map(min, sides[:3]), *map(max, sides[3:]))
        return View(body, faces, ids, size)

    def _after_copy(self, state: EvaluationState) -> None:
        old, self._views = self._views, {}
        self.bits.forget_live()
        for key, body in state.bodies.items():
            faces = faces_of(body.wrapped)
            if key not in old or len(old[key].faces) != len(faces):
                continue
            for face, number in zip(faces, old[key].ids, strict=True):
                self.bits.copied(face, number)
            self._views[key] = View(body, faces, old[key].ids, old[key].size)
            if self._tidied[0] is old[key].body:
                self._tidied = (body, self._tidied[1])

    # - One feature -

    def _catch_up(self, results: Sequence[Any]) -> None:
        """Records of the features this pass did not dispatch, from their keys."""
        del self._now[len(results) :]
        while len(self._now) < len(results):
            at = len(self._now)
            held = self.by_key.get(self._keys[at + 1]) if self._keys else None
            result = results[at]
            if held is None or held.status != result.status:
                params = self._features[at].feature.model_dump_json()
                held = Record(
                    str(result.feature_id),
                    self._features[at].feature.type,
                    params,
                    result.status,
                    result,
                    object(),
                )
            self._now.append(held)

    def _one(
        self, dispatch: Any, item: Any, state: Any, results: Any, suppressed: Any
    ) -> bool:
        clock = time.process_time
        start = clock()
        self._catch_up(results)
        at = len(results)
        views = self._view(state)
        params = item.feature.model_dump_json()
        now = Record(
            str(item.id),
            item.feature.type,
            params,
            "",
            None,
            object(),
            {key: view.ids for key, view in views.items()},
            {
                key: tuple(entry.name for entry in names._entries)
                for key, names in state.topo_names.items()
            },
            tuple(view.size for view in views.values()),
            (
                state.picks_are_evidence,
                body_is_incomplete(state),
                state.intact is None,
                state.active_body_id,
                tuple(state.bodies),
                stitch_enabled(),
            ),
            state.last_cut_feature_id,
            state.prev_body_feature_id,
        )
        kind = item.feature.type
        if self.enabled and kind in REUSABLE:
            why = self._try(item, state, suppressed, now, at)
            self.spent["asked and put"] += clock() - start
            if not why:
                results.append(now.result)
                self._keep(at, now)
                self.counts["reused"] += 1
                self.counts[f"reused {kind}"] += 1
                return True
            now.why = why
            self.counts[f"built: {why}"] += 1
        else:
            self.spent["looked"] += clock() - start
        self._picks, self._tools = [], []
        bodies = dict(state.bodies)
        names = dict(state.topo_names)
        others = _held_by(state)
        self._since = {k: getattr(b, "since", None) for k, b in bodies.items()}
        self._before, self._loose = views, {}
        if self.enabled and kind in BLENDS & REUSABLE:
            self._loose = self._near_tolerances(views, None)
        self.spent["noted"] += clock() - start
        start = clock()
        clean = dispatch(item, state, results, suppressed)
        self.spent["built"] += clock() - start
        start = clock()
        now.result = results[-1]
        now.status = now.result.status
        now.picks = self._picks
        now.outcomes = state.ref_outcomes.get(item.id)
        if now.status == "ok" and clean:
            changed = [k for k, b in state.bodies.items() if b is not bodies.get(k)]
            if changed and kind in REUSABLE:
                try:
                    if _held_by(state) != others:
                        raise _Complex("it changed more than a body")
                    now.delta = self._capture(item, state, views, names, changed)
                    now.output, now.loose = now.delta, self._loose
                    self._note_tidy(at, now.delta)
                except _Complex as exc:
                    self.counts[f"cannot be carried: {kind}, {exc}"] += 1
            elif not changed and kind in PLACES:
                now.output = self._said(item, state, now, at)
        self._keep(at, now)
        self.spent["noted"] += clock() - start
        return clean

    def _keep(self, at: int, now: Record) -> None:
        self._now.append(now)
        self.by_key[self._keys[at + 1]] = now

    def _moved(self, at: int) -> set[str]:
        before = {r.feature_id: r for r in self.last}
        return {
            r.feature_id
            for r in self._now[:at]
            if r.feature_id not in before
            or (
                r is not before[r.feature_id]
                and r.output != before[r.feature_id].output
            )
        }

    def _said(self, item: Any, state: Any, now: Record, at: int) -> Any:
        """All a sketch or a datum leaves: what it reports, and its plane."""
        places = {r.feature_id: i for i, r in enumerate(self._now[:at])}
        named = item.feature.model_dump(mode="json")["params"]
        reads = [self._now[i] for i in set(_reads(named, places))]
        if any(
            isinstance(r.output, object) and type(r.output) is object for r in reads
        ):
            return object()
        plane = state.sketch_planes.get(item.id) or state.datum_planes.get(item.id)
        if plane is None:
            return object()
        spot = [tuple(v) for v in (plane.origin, plane.x_dir, plane.z_dir)]
        return (now.params, now.result.model_dump_json(), repr(spot))

    # - The rule -

    def _try(self, item: Any, state: Any, suppressed: Any, now: Record, at: int) -> str:
        """Put on the body what the feature did in a build before. Returns why not."""
        if item.feature.suppressed or item.input_error is not None:
            return "suppressed or without input"
        if (
            suppressed_reference(item.feature, suppressed) is not None
            or blocked_by(item.feature, state) is not None
            or suppressed_anchor(item.feature, suppressed) is not None
        ):
            return "waits, or picked after a suppressed feature"
        own = self.by_key.get(self._keys[at + 1])
        if own is not None and own.delta is not None:
            old, same_part = own, True
        else:
            found = [r for r in self.last if r.feature_id == now.feature_id]
            if not found:
                return "new"
            old, same_part = found[0], False
        why = self._differs(item, state, now, old, at, same_part)
        if why:
            return why
        assert old.delta is not None
        now.picks, now.outcomes, now.result = old.picks, old.outcomes, old.result
        now.status, now.output, now.delta = old.status, old.output, old.delta
        try:
            return self._put(item, state, old.delta, old)
        except _Complex as exc:
            return str(exc)

    def _differs(
        self, item: Any, state: Any, now: Record, old: Record, at: int, same_part: bool
    ) -> str:
        if old.params != now.params:
            return "edited"
        if old.status != "ok" or old.delta is None:
            return "nothing to carry"
        if old.context != now.context:
            return "another body is active, or a feature failed"
        if not same_part:
            place = next(i for i, r in enumerate(self.last) if r is old)
            was = {r.feature_id: r.status for r in self.last[:place]}
            has = {r.feature_id: r.status for r in self._now[:at]}
            if any(
                was.get(k, "ok") != "ok" or has.get(k, "ok") != "ok"
                for k in {k for k, _ in was.items() ^ has.items()}
            ):
                return "an earlier feature failed or came back"
            moved = self._moved(at)
            if set(
                _reads(
                    item.feature.model_dump(mode="json")["params"],
                    {k: i for i, k in enumerate(has)},
                )
            ) & {i for i, k in enumerate(has) if k in moved}:
                return "reads what changed"
            if item.feature.type in COPIERS and (
                (now.last_cut, now.last_body) != (old.last_cut, old.last_body)
                or {str(now.last_cut), str(now.last_body)} & moved
            ):
                return "copies what changed"
            if (
                item.feature.type in COPIERS
                and now.before != old.before
                and self._copies_the_body(item, state)
            ):
                return "copies the whole body"
        if now.sizes != old.sizes:
            return "a body has another size"
        pick = self._picks_hold(state, now, old)
        if pick is not True:
            return (
                "a pick finds something else" if pick is False else "unsure of a pick"
            )
        places = self._changed(old, now)
        if any(_meet(p, z) for p in places for z in old.delta.zones):
            return "near what changed"
        if now.before == old.before:
            now.loose = old.loose
            return ""
        now.loose = self._near_tolerances(self._views, old.delta.zones)
        if any(old.loose.get(wire, held) != held for wire, held in now.loose.items()):
            return "what is near it has other tolerances"
        return ""

    def _copies_the_body(self, item: Any, state: Any) -> bool:
        """A repeat of everything so far, not of what one feature did."""
        scope = item.feature.params.scope
        if scope is not None and scope.kind == "features":
            return False
        ask = (
            _pattern_cut_tools if item.feature.type == "pattern" else _mirror_cut_tools
        )
        return ask(state) is None

    def _changed(self, old: Record, now: Record) -> list[Box]:
        key = (tuple(old.before.values()), tuple(now.before.values()))
        if key != self._places[0]:
            was = Counter(i for ids in key[0] for i in ids)
            has = Counter(i for ids in key[1] for i in ids)
            infos, wires = self.bits.faces, self.bits.wires
            gone = {infos[i].outline: infos[i] for i in was - has}
            came = {infos[i].outline: infos[i] for i in has - was}
            places: list[Box] = []
            for outline in {**gone, **came}:
                if outline in gone and outline in came:
                    a, b = Counter(gone[outline].wires), Counter(came[outline].wires)
                    places += [wires[w].box for w in (a - b) + (b - a)]
                    if a == b:  # the same wires in another order: nothing moved
                        continue
                else:
                    face = gone.get(outline) or came[outline]
                    places.append(_box(c for w in face.wires for c in wires[w].coedges))
            self._places = (key, places)
        return self._places[1]

    def _picks_hold(self, state: Any, now: Record, old: Record) -> bool | None:
        if now.before == old.before or not (old.picks or old.outcomes):
            return True
        # The evidence of a pick is of the active body alone: what was not found
        # there may be now, and no pick above says so.
        if any(o.outcome in ("unresolved", "ambiguous") for o in old.outcomes or ()):
            return None
        called = self._called(old)
        if any(called.get(i, name) != name for i, name in self._called(now).items()):
            return None
        was = Counter(i for ids in old.before.values() for i in ids)
        has = Counter(i for ids in now.before.values() for i in ids)
        fresh = has - was
        faces: list[tuple[TopoDS_Face, str | None]] = []
        for key, view in self._views.items():
            names = state.topo_names.get(key)
            lined = names is not None and len(names._entries) == len(view.faces)
            for i, (face, number) in enumerate(zip(view.faces, view.ids, strict=True)):
                if number in fresh:
                    entry = names and (
                        _held_at(names, lined, i, face) or names._lookup(face)
                    )
                    faces.append((face, None if entry is None else naming._held(entry)))
        for pick in old.picks:
            if pick.found is None:
                return None
            if pick.kind == "face":
                held: bool | None = self._face_holds(pick, faces, has)
            else:
                held = self._edge_holds(pick, faces, was, has)
            if held is not True:
                return held
        return True

    def _called(self, record: Record) -> dict[int, Any]:
        """Every face's name; of a body whose names do not line up, a new object."""
        return {
            number: name
            for key, ids in record.before.items()
            for number, name in zip(
                ids,
                record.names[key]
                if len(record.names.get(key, ())) == len(ids)
                else [object()] * len(ids),
                strict=True,
            )
        }

    def _face_holds(self, pick: Pick, faces: Sequence[Any], has: Counter[int]) -> bool:
        cores: list[Any] = []
        for face, name in faces:
            wrapped = Face(face)
            signature = faces_module.planar_face_signature(wrapped)
            if signature is not None:
                cores.append((len(cores), wrapped, signature, name))
        if pick.face in has:
            record = pick.record
            cores.append((len(cores), record.face, pick.signature, record.name))
        records, tier = _Few(cores).match(pick.target)
        return (
            tier == pick.tier
            and len(records) == 1
            and self._as_found(tier, records[0]) == pick.found
        )

    def _edges_in(self, faces: Iterable[int]) -> set[int]:
        infos, wires = self.bits.faces, self.bits.wires
        return {e for f in faces for w in infos[f].wires for e in wires[w].edges}

    def _edge_holds(
        self, pick: Pick, faces: Sequence[Any], was: Counter[int], has: Counter[int]
    ) -> bool | None:
        if pick.found not in self._edges_in(has):
            return False
        target = pick.target
        if target.topo_name is not None and pick.tier != "exact":
            return None  # a name is read from the whole body
        records, seen = [pick.record], self._edges_in(was)
        for face, _ in faces:
            for edge in Face(face).edges():
                number = self.bits.edge_id(edge.wrapped)
                if number not in seen:
                    seen.add(number)
                    signature = edges_module.edge_signature_dto(edge)
                    records.append(
                        edges_module.EdgeRecord(len(records), signature, edge)
                    )
        strict = [
            r
            for r in records
            if edges_module.edge_signatures_match(r.signature, target)
        ]
        if pick.tier == "exact":
            return strict == [pick.record]
        if (
            pick.tier != "durable"
            or strict
            or not edges_module.durable_edge_match(pick.record.signature, target)
        ):
            return None
        durable = [
            r for r in records if edges_module.durable_edge_match(r.signature, target)
        ]
        return durable == [pick.record]

    # - Taking what a feature did -

    def _capture(
        self,
        item: Any,
        state: EvaluationState,
        views: dict[uuid.UUID, View],
        names_before: dict[uuid.UUID, BodyNames],
        changed: list[uuid.UUID],
    ) -> Delta:
        if (
            len(changed) != 1
            or changed[0] not in views
            or len(state.bodies) != len(views)
        ):
            raise _Complex("not one body changed")
        (body_id,) = changed
        body = state.bodies[body_id]
        if not isinstance(body, Solid):
            raise _Complex("a body in pieces")
        if single_shell(body.wrapped) is None:
            raise _Complex("a body with a hollow inside")
        before = views[body_id]
        after = self._view(state)[body_id]
        infos = self.bits.faces
        left = Counter(before.ids) & Counter(after.ids)
        if any(count > 1 for count in Counter(after.ids).values()):
            raise _Complex("two faces with the same bits")
        at_before = {number: i for i, number in enumerate(before.ids)}
        outlines = {
            infos[n].outline: i for i, n in enumerate(before.ids) if n not in left
        }
        names, old_names = state.topo_names[body_id], names_before.get(body_id)
        copies = names.copies
        lined = (
            old_names is not None
            and len(names._entries) == len(after.faces)
            and len(old_names._entries) == len(before.faces)
        )
        place_of: list[int | None] = []
        fresh: set[int] = set()
        changed_faces: set[int] = set()
        for i, (face, number) in enumerate(zip(after.faces, after.ids, strict=True)):
            if number in left:
                place = at_before[number]
                self._stays(
                    face,
                    before.faces[place],
                    names._entries[i] if lined else _entry_of(names, face),
                    old_names._entries[place]
                    if lined and old_names is not None
                    else _entry_of(old_names, before.faces[place]),
                )
            else:
                place = outlines.get(infos[number].outline)
                if place is None:
                    changed_faces.add(i)
                else:
                    was = infos[before.ids[place]].wires
                    fresh |= {
                        hash(w)
                        for w, n in zip(
                            children_of(face), infos[number].wires, strict=True
                        )
                        if n not in was
                    }
            place_of.append(place)
        outer = [infos[n].wires.index(infos[n].outline) for n in after.ids]
        changed_faces, fresh = _taken_along(after.faces, changed_faces, fresh, outer)
        order: list[int] = []
        new_faces: list[TopoDS_Face] = []
        new_ids: list[int] = []
        donors: list[TopoDS_Face] = []
        hosts: list[Host] = []
        host_places: list[int] = []
        for i, (face, number) in enumerate(zip(after.faces, after.ids, strict=True)):
            place = place_of[i]
            if place is None or i in changed_faces:
                order.append(-1 - len(new_faces))
                new_faces.append(face)
                new_ids.append(number)
                continue
            order.append(place)
            parts = children_of(face)
            if number in left and not any(hash(w) in fresh for w in parts):
                continue
            host_places.append(place)
            host = before.faces[place]
            was = infos[before.ids[place]].wires
            form = surface_form(host)
            if form != surface_form(face):
                raise _Complex("the surface is kept another way after it")
            brought: list[TopoDS_Shape] = []
            wires: list[int] = []
            brought_ids: list[int] = []
            stay: list[int] = []
            for wire, wire_id in zip(parts, infos[number].wires, strict=True):
                if hash(wire) in fresh:
                    wires.append(-1 - len(brought))
                    brought.append(wire)
                    brought_ids.append(wire_id)
                else:
                    wires.append(was.index(wire_id))
                    stay.append(wire_id)
            donors.append(_with_wires(face, brought))
            kept = [w for w in wires if w >= 0]
            hosts.append(
                Host(
                    infos[number].outline,
                    form,
                    tuple(w for w in was if w not in stay),
                    tuple(wires),
                    wires == [*kept, *(-1 - i for i in range(len(brought)))]
                    and kept == sorted(kept),
                    tuple(brought_ids),
                    len(donors) - 1,
                    _entry_of(old_names, host),
                    _entry_of(names, face),
                    None if copies is None else _entry_of(copies, face),
                )
            )
        stays = {o for o in order if o >= 0}
        gone_at = [i for i in range(len(before.ids)) if i not in stays]
        gone = [before.ids[i] for i in gone_at]
        lost = [w for n in gone for w in infos[n].wires]
        lost += [w for host in hosts for w in host.gone]
        made = [w for n in new_ids for w in infos[n].wires]
        made += [w for host in hosts for w in host.new]
        lost_bits = Counter(c for w in lost for c in self.bits.wires[w].coedges)
        made_bits = Counter(c for w in made for c in self.bits.wires[w].coedges)
        # What was only taken along is on both sides.
        touched = [*(lost_bits - made_bits), *(made_bits - lost_bits)]
        zones = (
            [_box([c], MARGIN_MM) for c in touched]
            if item.feature.type in BLENDS
            else [_box(piece, MARGIN_MM) for piece in _pieces(touched)]
        )
        if item.feature.type not in BLENDS:
            # Which way a boolean goes depends on every face near its tool, whether
            # the tool changes that face or not.
            if not self._tools:
                raise _Complex("its tools were not seen")
            zones += self._tools
        loose = self._near_tolerances(self._view(state), zones)
        if any(self._loose.get(wire, held) != held for wire, held in loose.items()):
            raise _Complex("a face that stays has other tolerances after it")
        tools: list[Any] = []
        cut_tools = None
        if state.last_cut_feature_id == item.id and state.last_cut_tools is not None:
            cut_tools = len(state.last_cut_tools)
            tools += [t.wrapped for t in state.last_cut_tools]
        groups = state.feature_tools.get(item.id)
        if groups is not None:
            tools += [t.wrapped for g in groups.groups for t in g.tools]
            groups = RecordedFeatureTools(
                groups.body_id, [replace(g, tools=list(g.tools)) for g in groups.groups]
            )
        stay_order = [o for o in order if o >= 0]
        stitched = isinstance(body, StitchedSolid)
        gained = 0.0
        if stitched:
            if body.since is None:
                raise _Complex("its volume was checked before it could be read")
            since = self._since[body_id]
            if since is None and body.since.body is not before.body:
                raise _Complex("its volume is carried from another body")
            gained = body.since.gained - (0.0 if since is None else since.gained)
        return Delta(
            body_id,
            _copy(_compound([*new_faces, *donors, *tools])),
            tuple(gone),
            hosts,
            tuple(new_ids),
            tuple(order),
            order == [*stay_order, *(-1 - i for i in range(len(new_faces)))]
            and stay_order == sorted(stay_order),
            zones,
            stitched,
            gained,
            [_entry_of(old_names, before.faces[i]) for i in gone_at],
            [_entry_of(names, f) for f in new_faces],
            None if copies is None else [_entry_of(copies, f) for f in new_faces],
            old_names is not None and old_names.copies is not None,
            {}
            if copies is None
            or (old_names is not None and old_names.copies is not None)
            else {
                n: _entry_of(copies, f)
                for f, n in zip(after.faces, after.ids, strict=True)
            },
            state.last_cut_names if cut_tools is not None else None,
            cut_tools,
            state.last_cut_body_id,
            groups,
            state.stitched,
            state.active_body_id,
            (True, False) if stitched else self._is_tidy(before.body),
        )

    def _stays(
        self,
        face: TopoDS_Face,
        was: TopoDS_Face,
        entry: Any,
        old_entry: Any,
    ) -> None:
        """A face with the same bits: it must be kept, and be called, the same."""
        if not face.IsSame(was) and surface_form(face) != surface_form(was):
            raise _Complex("a face that stays is kept another way after it")
        if entry is not old_entry and not _same_entry(entry, old_entry):
            raise _Complex("a face that stays has another name after it")

    def _note_tidy(self, at: int, delta: Delta) -> None:
        """*delta* took the short way: what the body feature before it left was tidy."""
        if delta.stitched:
            for record in reversed(self._now[:at]):
                if record.delta is not None and record.delta.body_id == delta.body_id:
                    record.delta.left_tidy = True
                    return
                if record.status == "ok" and record.kind not in PLACES:
                    return

    def _is_tidy(self, body: Any) -> tuple[bool, bool]:
        if self._tidied[0] is not body:
            self._tidied = (body, _tidy(body, self._is_sound))
        return self._tidied[1]

    def _is_sound(self, face: TopoDS_Face) -> bool:
        number = self.bits.face(face)
        if number not in self._sound:
            self._sound[number] = stitch_module._wires_are_sound(face)
        return self._sound[number]

    # - Putting it on another body -

    def _put(self, item: Any, state: Any, delta: Delta, old: Record) -> str:
        body_id = delta.body_id
        view = self._views[body_id]
        tidy = self._is_tidy(view.body)
        if not tidy[0] or tidy != delta.tidy:
            return "the body is not as tidy as it was"
        infos = self.bits.faces
        names: BodyNames = state.topo_names[body_id]
        tidy_before = tidy
        lined = len(names._entries) == len(view.faces) and (
            names.copies is None or len(names.copies._entries) == len(view.faces)
        )
        now_ids, was_ids = view.ids, old.before[body_id]
        if (names.copies is not None) != delta.had_copies:
            return "a repeated cut is before it, or no longer is"
        if len(set(now_ids)) != len(now_ids):
            return "two faces with the same bits"
        # The same faces at the same places, and the changed ones of the same kind.
        was_set, now_set = set(was_ids), set(now_ids)
        aligned = len(now_ids) == len(was_ids) and all(
            a == b
            or (
                a not in was_set
                and b not in now_set
                and infos[a].surface[0] == infos[b].surface[0]
            )
            for a, b in zip(now_ids, was_ids, strict=True)
        )
        if not delta.plain and not aligned:
            return "the faces are in another order"
        outlines: dict[int, int] = {}
        for i, number in enumerate(now_ids):
            outline = infos[number].outline
            outlines[outline] = -1 if outline in outlines else i
        gone = {now_ids.index(n) for n in delta.gone if n in now_ids}
        if len(gone) != len(delta.gone):
            return "a face it removes is not there"
        for number, entry in zip(delta.gone, delta.gone_names, strict=True):
            i = now_ids.index(number)
            face = view.faces[i]
            held = _held_at(names, lined, i, face) or _entry_of(names, face)
            if not _same_entry(held, entry):
                return "a face it removes has another name"
        shapes = children_of(_copy(delta.shapes))
        new = [TopoDS.Face_s(s) for s in shapes[: len(delta.new)]]
        rest = shapes[len(delta.new) :]
        donors = [TopoDS.Face_s(s) for s in rest[: len(delta.hosts)]]
        tools = rest[len(delta.hosts) :]
        changed: dict[int, tuple[TopoDS_Face, Host]] = {}
        expected: dict[int, tuple[int, ...]] = {}
        for host in delta.hosts:
            place = outlines.get(host.outline, -1)
            if place < 0:
                return "a face it opens is not there, or not alone"
            face = view.faces[place]
            has = infos[now_ids[place]].wires
            if surface_form(face) != host.form:
                return "on a surface kept another way"
            if any(w not in has for w in host.gone):
                return "a hole it closes is not there"
            entry = _held_at(names, lined, place, face) or _entry_of(names, face)
            if not _same_entry(entry, host.before):
                return "a face it opens has another name"
            wires = children_of(face)
            donor = donors[host.donor]
            fresh = children_of(donor)
            for wire in fresh:
                _hand_over(wire, donor, face)
            if host.plain:
                order = [i for i, w in enumerate(has) if w not in host.gone]
                order += [-1 - i for i in range(len(fresh))]
            else:
                was = infos[
                    next(n for n in was_ids if infos[n].outline == host.outline)
                ].wires
                if len(was) != len(has):
                    return "the holes are in another order"
                order = list(host.wires)
            changed[place] = (
                _with_wires(
                    face, [wires[i] if i >= 0 else fresh[-1 - i] for i in order]
                ),
                host,
            )
            expected[place] = tuple(
                has[i] if i >= 0 else host.new[-1 - i] for i in order
            )
        order = (
            [i for i in range(len(now_ids)) if i not in gone]
            + [-1 - i for i in range(len(new))]
            if delta.plain
            else list(delta.order)
        )
        builder, shell, solid = BRep_Builder(), TopoDS_Shell(), TopoDS_Solid()
        builder.MakeShell(shell)
        entries: list[Any] = []
        described: list[Any] = []
        ids: list[int] = []
        faces: list[TopoDS_Face] = []
        for i in order:
            if i < 0:
                face, number = new[-1 - i], delta.new[-1 - i]
                entries.append(_placed(delta.names[-1 - i], face))
                if delta.copies is not None:
                    described.append(_placed(delta.copies[-1 - i], face))
            elif i in changed:
                face, host = changed[i]
                number = self.bits.face(face)
                if infos[number].wires != expected[i]:
                    return "a face came out differently"
                entries.append(_placed(host.after, face))
                if delta.copies is not None:
                    described.append(_placed(host.copies, face))
            else:
                face, number = view.faces[i], now_ids[i]
                held = _held_at(names, lined, i, face)
                if held is None:
                    entry = _entry_of(names, face)
                    name, base, aliases = naming._settle([entry])
                    held = replace(entry, name=name, base=base, aliases=aliases)
                entries.append(held)
                if delta.copies is not None:
                    known = names.copies and _held_at(names.copies, lined, i, face)
                    if known is None:
                        known = delta.kept_copies.get(number)
                        known = (
                            naming._entry(face, None)
                            if known is None
                            else _placed(known, face)
                        )
                    described.append(known)
            faces.append(face)
            ids.append(number)
            builder.Add(shell, face)
        for face, number in zip(new, delta.new, strict=True):
            if self.bits.face(face) != number:
                return "a new face came out differently"
        shell.Closed(True)
        builder.MakeSolid(solid)
        builder.Add(solid, shell)
        self._install(item, state, delta, solid, tools)
        made = _LateNames(entries, None, names._noted or str(body_id))
        if delta.copies is not None:
            made.copies = _LateNames(described, None, None)
        state.topo_names[body_id] = made
        state.provenance.record(item.id, snapshot_shape(state.bodies))
        if delta.left_tidy and tidy_before == (True, False):
            self._tidied = (state.bodies[body_id], (True, False))
        state.active_body_id = delta.active
        state.prev_body_feature_id = item.id
        if item.id in state.tool_scope_ids:
            state.scoped_feature_types[item.id] = item.feature.type
        if old.outcomes is not None:
            state.ref_outcomes[item.id] = old.outcomes
        self._views = {
            **self._views,
            body_id: self._seen(state.bodies[body_id], faces, tuple(ids)),
        }
        return ""

    def _install(
        self,
        item: Any,
        state: Any,
        delta: Delta,
        shape: TopoDS_Solid,
        tools: list[TopoDS_Shape],
    ) -> None:
        body_id = delta.body_id
        before = state.bodies[body_id]
        if delta.stitched:
            made = StitchedSolid(shape)
            since = before.since if isinstance(before, StitchedSolid) else None
            if since is None:
                since = _Since(before, state.body_volume(body_id), 0.0)
            made.since = _Since(since.body, since.volume, since.gained + delta.gained)
            volume = made.since.volume + made.since.gained
        else:
            made, volume = Solid(shape), None
        state._leave_short_path(body_id, made)
        state.bodies[body_id] = made
        state._note_volume(body_id, volume)
        solids = [Solid(TopoDS.Solid_s(t)) for t in tools]
        if delta.cut_tools is not None:
            state.last_cut_tools = solids[: delta.cut_tools]
            state.last_cut_names = delta.cut_names
            state.last_cut_feature_id = item.id
            state.last_cut_body_id = delta.cut_body
        if delta.groups is not None:
            rest = iter(solids[delta.cut_tools or 0 :])
            state.feature_tools[item.id] = RecordedFeatureTools(
                delta.groups.body_id,
                [
                    replace(g, tools=cast(Any, [next(rest) for _ in g.tools]))
                    for g in delta.groups.groups
                ],
            )
