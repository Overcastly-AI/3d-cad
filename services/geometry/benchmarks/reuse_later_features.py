"""PROTOTYPE: which later features could be carried over after an early edit?

Builds a part before and after an edit, breaks every body into surfaces and edges
with exact bits, and asks for every later feature: did a rule that reads only what
is known BEFORE the feature runs say "reuse", and did the feature really do the same?
Nothing in the service uses this. RESEARCH 15f has the results.

    python services/geometry/benchmarks/reuse_later_features.py sweep 300
    python services/geometry/benchmarks/reuse_later_features.py times
    python services/geometry/benchmarks/reuse_later_features.py jump
    python services/geometry/benchmarks/reuse_later_features.py memory
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false
# pyright: reportPrivateUsage=false

import copy
import ctypes
import gc
import io
import json
import random
import re
import sys
import time
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from typing import Any

from build123d import Face, Solid
from geometry.features import tree as tree_module
from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
from geometry.features.tree import TreeEvaluation
from geometry.kernel import edges as edges_module
from geometry.kernel import faces as faces_module
from geometry.kernel.export import export_step_bytes
from geometry.kernel.fillet_isolation import write_shapes
from geometry.kernel.fork import fork_shapes
from geometry.kernel.healing import body_is_valid
from geometry.kernel.local_boolean import faces_of
from geometry.kernel.properties import measure_shape
from geometry.kernel.stitch import _with_wires
from geometry.kernel.tessellate import tessellate_glb
from geometry.kernel.touched import children_of
from geometry.kernel.types import BodyShape
from loft_wire.features import EvaluateTreeRequest
from OCP.BRep import BRep_Builder, BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepTools import BRepTools
from OCP.Geom2dAdaptor import Geom2dAdaptor_Curve
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import (
    TopoDS,
    TopoDS_Face,
    TopoDS_Shape,
    TopoDS_Shell,
    TopoDS_Solid,
)
from reuse_parts import Tree, gearbox, housing, two_bodies

Point = tuple[float, float, float]
#: Kind, first and last parameter, five points, orientation.
EdgeBits = tuple[int, float, float, tuple[Point, ...], int]
#: Kind, four points, orientation.
SurfaceBits = tuple[int, tuple[Point, ...], int]
#: An edge as it bounds one face, and a face as its wires.
Coedge = tuple[SurfaceBits, EdgeBits]
Wire = tuple[Coedge, ...]
FaceBits = tuple[Wire, ...]
Box = tuple[Point, Point]

BLENDS = frozenset({"fillet", "chamfer"})
#: They copy the tools of the feature before them, and do not say so.
COPIERS = frozenset({"pattern", "mirror"})
MARGIN_MM = 1e-2
READS = "reads what changed"


# --- What a body is, in bits ---------------------------------------------------


def _xyz(point: Any) -> Point:
    return point.X(), point.Y(), point.Z()


def surface_bits(face: TopoDS_Face) -> SurfaceBits:
    surface = BRepAdaptor_Surface(face, False)
    at = ((0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (0.37, 0.61))
    points = tuple(_xyz(surface.Value(u, v)) for u, v in at)
    return int(surface.GetType()), points, int(face.Orientation())


def edge_bits(edge: Any) -> EdgeBits:
    curve = BRepAdaptor_Curve(edge)
    first, last = curve.FirstParameter(), curve.LastParameter()
    points = tuple(
        _xyz(curve.Value(first + (last - first) * share))
        for share in (0.0, 0.23, 0.5, 0.81, 1.0)
    )
    return int(curve.GetType()), first, last, points, int(edge.Orientation())


def face_bits(face: TopoDS_Face) -> FaceBits:
    surface = surface_bits(face)
    return tuple(
        tuple((surface, edge_bits(TopoDS.Edge_s(e))) for e in children_of(wire))
        for wire in children_of(face)
    )


#: How an edge is kept on a face besides its shape: tolerances, and its 2D curve.
Kept = tuple[Any, ...]


def kept_bits(face: TopoDS_Face) -> list[tuple[Coedge, Kept]]:
    surface = surface_bits(face)
    out: list[tuple[Coedge, Kept]] = []
    for wire in children_of(face):
        for shape in children_of(wire):
            edge = TopoDS.Edge_s(shape)
            curve = Geom2dAdaptor_Curve(
                BRep_Tool.CurveOnSurface_s(edge, face, 0.0, 0.0)
            )
            first, last = BRep_Tool.Range_s(edge, face)
            points = [
                curve.Value(first + (last - first) * share)
                for share in (0.0, 0.23, 0.5, 0.81, 1.0)
            ]
            kept = (
                BRep_Tool.Tolerance_s(face),
                BRep_Tool.Tolerance_s(edge),
                *(BRep_Tool.Tolerance_s(TopoDS.Vertex_s(v)) for v in children_of(edge)),
                int(curve.GetType()),
                *(coordinate for p in points for coordinate in (p.X(), p.Y())),
            )
            out.append(((surface, edge_bits(edge)), kept))
    return out


def surface_form(face: TopoDS_Face) -> str:
    """How OCCT keeps *face*'s surface: its own axes, its place and its tolerance."""
    text = io.BytesIO()
    BRepTools.Write_s(_with_wires(face, []), text)
    return re.sub(r"(?<= )-0(?= )", "0", text.getvalue().decode())


def coedges(faces: Iterable[FaceBits]) -> Counter[Coedge]:
    return Counter(c for face in faces for wire in face for c in wire)


# --- Where a change is ---------------------------------------------------------


def _box(edges: Iterable[Coedge], margin: float = 0.0) -> Box:
    """A box round *edges*: their sampled points, and a share more for what an arc
    does between them."""
    points = [p for _, edge in edges for p in edge[3]]
    low = [min(p[i] for p in points) for i in range(3)]
    high = [max(p[i] for p in points) for i in range(3)]
    more = margin + 0.15 * max(b - a for a, b in zip(low, high, strict=True))
    return (
        (low[0] - more, low[1] - more, low[2] - more),
        (high[0] + more, high[1] + more, high[2] + more),
    )


def _meet(a: Box, b: Box) -> bool:
    return all(a[0][i] <= b[1][i] and b[0][i] <= a[1][i] for i in range(3))


def _pieces(edges: Iterable[Coedge]) -> list[list[Coedge]]:
    """*edges* in groups that hang together by their ends."""
    parent: dict[Point, Point] = {}

    def root(point: Point) -> Point:
        parent.setdefault(point, point)
        while parent[point] != point:
            parent[point] = parent[parent[point]]
            point = parent[point]
        return point

    def end(point: Point) -> Point:
        return round(point[0], 6), round(point[1], 6), round(point[2], 6)

    edges = list(edges)
    for _, edge in edges:
        parent[root(end(edge[3][0]))] = root(end(edge[3][-1]))
    groups: dict[Point, list[Coedge]] = defaultdict(list)
    for surface, edge in edges:
        groups[root(end(edge[3][0]))].append((surface, edge))
    return list(groups.values())


def _outline(face: FaceBits) -> Wire:
    def reach(wire: Wire) -> float:
        low, high = _box(wire)
        return sum((b - a) ** 2 for a, b in zip(low, high, strict=True))

    return max(face, key=reach) if face else ()


def _only(some: Iterable[FaceBits], others: Iterable[FaceBits]) -> list[FaceBits]:
    return list((Counter(some) - Counter(others)).elements())


def changed_places(before: Sequence[FaceBits], after: Sequence[FaceBits]) -> list[Box]:
    """Where two bodies differ. A face that moved or has another outline counts over
    its whole area; of one that did not, only the holes that did."""
    gone = {_outline(face): face for face in _only(before, after)}
    came = {_outline(face): face for face in _only(after, before)}
    places: list[Box] = []
    for outline in {**gone, **came}:
        if outline in gone and outline in came:
            a, b = coedges([gone[outline]]), coedges([came[outline]])
            both = ((a - b) + (b - a)).elements()
            places += [_box(piece) for piece in _pieces(both)]
        else:
            face = gone.get(outline) or came[outline]
            places.append(_box(c for wire in face for c in wire))
    return places


# --- One build, watched ----------------------------------------------------------


@dataclass
class Answer:
    """What one pick was resolved to."""

    kind: str
    target: Any
    tier: str
    bits: tuple[Any, ...]
    #: The record of the one face or edge found, for :func:`still_found`.
    record: Any = None


@dataclass
class Step:
    kind: str
    faces: list[FaceBits]
    names: list[str | None]
    #: Of every face new or changed since the step before.
    kept: Counter[tuple[Coedge, Kept]]
    #: Of every surface of the body.
    forms: dict[SurfaceBits, set[str]]
    #: Every body's box: a drill's length is the body's diagonal, for one.
    sizes: tuple[Any, ...]
    answers: list[Answer]
    report: dict[str, Any]
    changed_a_body: bool
    active: Any
    cpu: float
    #: :func:`still_found` of the answers of the build before, and its time.
    picks_hold: bool | None = None
    picks_cpu: float = 0.0
    #: The bytes of every face, for :func:`memory`.
    live: list[TopoDS_Face] = field(default_factory=list[TopoDS_Face])


@dataclass
class Build:
    steps: list[Step]
    evaluation: TreeEvaluation


def _answer_bits(tier: str, records: Sequence[Any], kind: str) -> tuple[Any, ...]:
    if kind == "edge":
        return tuple(edge_bits(r.edge.wrapped)[:4] for r in records)
    # An exact match places a sketch or a datum by the face's own middle.
    return tuple(
        (
            surface_bits(r.face.wrapped),
            _outline(face_bits(r.face.wrapped)),
            r.signature.centroid.model_dump_json() if tier == "exact" else None,
        )
        for r in records
    )


class _Watch:
    """Hooks into the resolvers: every pick and what it was resolved to."""

    def __init__(self) -> None:
        self.answers: list[Answer] = []
        self._undo: list[tuple[Any, str, Any]] = []

    def __enter__(self) -> "_Watch":
        planar, tiered = (
            faces_module._match_planar_faces,
            faces_module.match_face_records_tiered,
        )
        edges, selected = edges_module._match_edge_records, edges_module.select_edges

        def note(kind: str, target: Any, found: Any) -> Any:
            records, tier = found
            one = records[0] if len(records) == 1 else None
            bits = _answer_bits(tier, records, kind)
            self.answers.append(Answer(kind, target, tier, bits, one))
            return found

        def on_planar(body: Any, names: Any, target: Any) -> Any:
            return note("face", target, planar(body, names, target))

        def on_tiered(records: Any, target: Any) -> Any:
            return note("face", target, tiered(records, target))

        def on_edges(body: Any, records: Any, target: Any, names: Any = None) -> Any:
            return note("edge", target, edges(body, records, target, names))

        def on_selected(body: Any, selector: Any, *more: Any, **named: Any) -> Any:
            found = selected(body, selector, *more, **named)
            if selector.kind != "edges":
                bits = tuple(edge_bits(e.wrapped)[:4] for e in found)
                self.answers.append(Answer("rule", selector, "rule", bits))
            return found

        self._swap(planar, on_planar)
        self._swap(tiered, on_tiered)
        self._swap(edges, on_edges)
        self._swap(selected, on_selected)
        return self

    def _swap(self, old: Any, new: Any) -> None:
        for module in list(sys.modules.values()):
            if getattr(module, "__name__", "").startswith("geometry"):
                for name, value in list(vars(module).items()):
                    if value is old:
                        self._undo.append((module, name, old))
                        setattr(module, name, new)

    def __exit__(self, *_: object) -> None:
        for module, name, old in self._undo:
            setattr(module, name, old)


def _request(tree: Tree) -> EvaluateTreeRequest:
    return EvaluateTreeRequest.model_validate(tree)


def _size(body: BodyShape) -> tuple[float, ...]:
    box = body.bounding_box()
    return (*box.min, *box.max)


def _forms(faces: Sequence[TopoDS_Face]) -> dict[SurfaceBits, set[str]]:
    forms: dict[SurfaceBits, set[str]] = defaultdict(set)
    for face in faces:
        forms[surface_bits(face)].add(surface_form(face))
    return forms


def watched(tree: Tree, before: Build | None = None, *, keep: bool = False) -> Build:
    """*tree* built from nothing. With *before*, the build of the tree before the
    edit, each step also asks :func:`still_found` first."""
    steps: dict[Any, Step] = {}
    order = [item["id"] for item in tree["features"]]
    dispatch = tree_module._dispatch_one

    def one(item: Any, state: Any, results: Any, suppressed: Any) -> bool:
        held, picks_cpu = None, 0.0
        at = order.index(str(item.id))
        if before is not None and at:
            last = steps.get(order[at - 1])
            held, picks_cpu = still_found(
                before.steps[at].answers,
                before.steps[at - 1].faces,
                [] if last is None else last.faces,
                state,
            )
        bodies = {key: id(body) for key, body in state.bodies.items()}
        watch.answers = []
        start = time.process_time()
        clean = dispatch(item, state, results, suppressed)
        cpu = time.process_time() - start
        live = [f for b in state.bodies.values() for f in faces_of(b.wrapped)]
        bits = [face_bits(f) for f in live]
        seen = set(steps[order[at - 1]].faces) if at and order[at - 1] in steps else ()
        steps[str(item.id)] = Step(
            kind=item.feature.type,
            faces=bits,
            names=[n for key in state.bodies for n in state.body_face_names(key)],
            kept=Counter(
                k
                for b, f in zip(bits, live, strict=True)
                if b not in seen
                for k in kept_bits(f)
            ),
            forms=_forms(live),
            sizes=tuple(_size(b) for b in state.bodies.values()),
            answers=watch.answers,
            report=results[-1].model_dump(mode="json"),
            changed_a_body={k: id(b) for k, b in state.bodies.items()} != bodies,
            active=state.active_body_id,
            cpu=cpu,
            picks_hold=held,
            picks_cpu=picks_cpu,
            live=live if keep else [],
        )
        return clean

    reset_rebuild_cache()
    tree_module._dispatch_one = one
    try:
        with _Watch() as watch:
            evaluation = evaluate_tree(_request(tree))
    finally:
        tree_module._dispatch_one = dispatch
    return Build([steps[i] for i in order], evaluation)


# --- The rule --------------------------------------------------------------------


def still_found(
    answers: Sequence[Answer],
    before: Sequence[FaceBits],
    now: Sequence[FaceBits],
    state: Any,
) -> tuple[bool | None, float]:
    """Whether the picks that gave *answers* on the body *before* give them again
    now, asking only the faces that changed: ``None`` when that cannot say.

    What a tier lets through is decided face by face, so a face that is still there
    was let through, or not, as before. Only a changed one can take the pick, tie
    with what it found, or be what it found.
    """
    if not answers:
        return True, 0.0
    fresh = Counter(now) - Counter(before)
    faces: list[tuple[TopoDS_Face, str | None]] = []
    for key, body in state.bodies.items():
        names = state.body_face_names(key)
        for face, name in zip(faces_of(body.wrapped), names, strict=True):
            if fresh and face_bits(face) in fresh:
                faces.append((face, name))
    old_edges = {e[:4] for f in before for w in f for _, e in w}
    here = set(now)
    edges_here = {e[:4] for f in now for w in f for _, e in w}
    start = time.process_time()
    signed: list[Any] = []
    for face, name in faces:
        wrapped = Face(face)
        signature = faces_module.planar_face_signature(wrapped)
        if signature is not None:
            signed.append((wrapped, signature, name))
    verdict: bool | None = True
    for answer in answers:
        if answer.record is None or answer.kind == "rule":
            verdict = None
            break
        same = (
            _face_still_found(answer, signed, here)
            if answer.kind == "face"
            else _edge_still_found(answer, faces, old_edges, edges_here)
        )
        if same is not True:
            verdict = same
            break
    return verdict, time.process_time() - start


def _face_still_found(
    answer: Answer, signed: Sequence[Any], here: set[FaceBits]
) -> bool | None:
    found = answer.record
    cores: list[Any] = [
        (i, face, signature, name) for i, (face, signature, name) in enumerate(signed)
    ]
    if face_bits(found.face.wrapped) in here:
        signature = faces_module.planar_face_signature(found.face)
        cores.append((len(cores), found.face, signature, found.name))
    few = _Few(cores)
    records, tier = few.match(answer.target)
    return tier == answer.tier and _answer_bits(tier, records, "face") == answer.bits


class _Few(faces_module.PlanarCandidates):
    """The resolver's own matching, over a few faces."""

    def __init__(self, cores: list[Any]) -> None:
        self._cores = cores
        self._built = {}
        self._signatures = [
            faces_module._signature_dto(normal, centroid, area, None)
            for _, _, (normal, centroid, area), _ in cores
        ]
        self._names = [core[3] for core in cores]
        self._last = None


def _edge_still_found(
    answer: Answer,
    faces: Sequence[tuple[TopoDS_Face, str | None]],
    old: set[Any],
    here: set[Any],
) -> bool | None:
    if answer.bits[0] not in here:
        return False
    if answer.target.topo_name is not None and answer.tier != "exact":
        return None  # a name is read from the whole body
    records = [answer.record]
    seen: set[Any] = set()
    for face, _ in faces:
        for edge in Face(face).edges():
            bits = edge_bits(edge.wrapped)[:4]
            if bits in seen or bits in old:
                continue
            seen.add(bits)
            signature = edges_module.edge_signature_dto(edge)
            records.append(edges_module.EdgeRecord(len(records), signature, edge))
    target = answer.target
    strict = [
        r for r in records if edges_module.edge_signatures_match(r.signature, target)
    ]
    if answer.tier == "exact":
        return strict == [answer.record]
    if answer.tier != "durable" or strict:
        return None
    if not edges_module.durable_edge_match(answer.record.signature, target):
        return None  # found through its faces
    durable = [
        r for r in records if edges_module.durable_edge_match(r.signature, target)
    ]
    return durable == [answer.record]


def _reads(value: Any, places: dict[str, int]) -> Iterator[int]:
    """The features *value* names. Not those of a pick: a pick is resolved."""
    if isinstance(value, dict):
        if value.get("kind") != "subshape":
            for inner in value.values():
                yield from _reads(inner, places)
    elif isinstance(value, list):
        for inner in value:
            yield from _reads(inner, places)
    elif isinstance(value, str) and value in places:
        yield places[value]


@dataclass
class Verdict:
    at: int
    kind: str
    reuse: bool
    #: Surfaces, edges and (for a feature with no body) the report have the same bits.
    same: bool
    #: Of a feature that is the same: what else is.
    stored: bool = True
    names: bool = True
    report: bool = True
    why: str = ""


def judge(tree: Tree, before: Build, after: Build, edited: int) -> list[Verdict]:
    features = tree["features"]
    places = {item["id"]: i for i, item in enumerate(features)}
    moved = {edited}
    verdicts: list[Verdict] = []
    failing = False
    for at in range(edited, len(features)):
        a, b = before.steps[at], after.steps[at]
        a0, b0 = before.steps[at - 1], after.steps[at - 1]
        if at > edited:
            verdicts.append(_judge(at, a, b, a0, b0, features, places, moved, failing))
            # A sketch on a plane that moved reports the same: its plane is not said.
            if not verdicts[-1].same or verdicts[-1].why == READS:
                moved.add(at)
        failing = failing or a.report["status"] != b.report["status"]
    return verdicts


def _judge(
    at: int,
    a: Step,
    b: Step,
    a0: Step,
    b0: Step,
    features: Sequence[Any],
    places: dict[str, int],
    moved: set[int],
    failing: bool,
) -> Verdict:
    why = ""
    if failing:
        why = "an earlier feature failed or came back"
    elif set(_reads(features[at]["feature"]["params"], places)) & moved:
        why = READS
    elif a.kind in COPIERS and at - 1 in moved:
        why = "copies what changed"
    elif a0.active != b0.active:
        why = "another body is active"
    elif a0.sizes != b0.sizes and (a.changed_a_body or b.changed_a_body):
        why = "a body has another size"
    elif b.picks_hold is False:
        why = "a pick finds something else"
    elif b.picks_hold is None and _resolved(a) != _resolved(b):
        why = "a pick finds something else (asked in full)"
    gone, came = coedges(a0.faces), coedges(a.faces)
    gone, came = gone - came, came - gone
    gone_b, came_b = coedges(b0.faces), coedges(b.faces)
    gone_b, came_b = gone_b - came_b, came_b - gone_b
    touched = [*gone, *came]
    if touched and not why:
        zones = (
            [_box([c], MARGIN_MM) for c in touched]
            if a.kind in BLENDS
            else [_box(piece, MARGIN_MM) for piece in _pieces(touched)]
        )
        places_changed = changed_places(a0.faces, b0.faces)
        if any(_meet(p, z) for p in places_changed for z in zones):
            why = "near what changed"
        hosts = {c[0] for c in touched if c[0] in a0.forms}
        if any(a0.forms[h] != b0.forms.get(h) for h in hosts):
            why = why or "on a surface kept another way"
    same_report = a.report == b.report
    if not a.changed_a_body and not b.changed_a_body:
        return Verdict(at, a.kind, not why, same_report, why=why)
    same = gone == gone_b and came == came_b
    new_a, new_b = _only(a.faces, a0.faces), _only(b.faces, b0.faces)
    whole = [f for f in new_a if f in new_b]
    return Verdict(
        at,
        a.kind,
        not why,
        same,
        stored=_brought(a, came) == _brought(b, came_b),
        names=all(_name(a, f) == _name(b, f) for f in whole),
        report=same_report,
        why=why,
    )


def _brought(step: Step, came: Counter[Coedge]) -> Counter[tuple[Coedge, Kept]]:
    return Counter({k: n for k, n in step.kept.items() if k[0] in came})


def _resolved(step: Step) -> list[Any]:
    """Each answer once: after a failure the evidence pass no longer asks first."""
    return list(dict.fromkeys((x.kind, x.tier, x.bits) for x in step.answers))


def _name(step: Step, face: FaceBits) -> str | None:
    return step.names[step.faces.index(face)]


# --- Edits -----------------------------------------------------------------------

_SIZES = (
    "diameter_mm",
    "depth_mm",
    "distance_mm",
    "radius_mm",
    "thickness_mm",
    "offset_mm",
    "spacing_mm",
)


def random_edit(tree: Tree, rng: random.Random) -> tuple[Tree, int, str]:
    """One size, one circle, one hole's place or a whole sketch's place, in the
    first two thirds of the part."""
    while True:
        at = rng.randrange(1, len(tree["features"]) * 2 // 3)
        edited = copy.deepcopy(tree)
        params = edited["features"][at]["feature"]["params"]
        inner = params.get("pattern", params)
        sizes = [k for k in _SIZES if isinstance(inner.get(k), int | float)]
        if isinstance(params.get("position"), dict) and rng.random() < 0.5:
            step = rng.choice((-3.0, -0.5, 0.5, 3.0))
            params["position"][rng.choice("xy")] += step
            return edited, at, f"moved {step}"
        if sizes:
            key, factor = (
                rng.choice(sizes),
                rng.choice((0.5, 0.9, 0.98, 1.02, 1.1, 1.7)),
            )
            inner[key] = round(inner[key] * factor, 4)
            return edited, at, f"{key} x {factor}"
        entities = params.get("entities")
        if not entities:
            continue
        one = rng.choice(entities)
        if "radius" in one and rng.random() < 0.6:
            factor = rng.choice((0.6, 0.95, 1.05, 1.5))
            one["radius"] = round(one["radius"] * factor, 4)
            return edited, at, f"radius x {factor}"
        step = rng.choice((-3.0, -0.5, 0.5, 3.0))
        for entity in entities:
            for end in ("start", "end", "center"):
                if end in entity:
                    entity[end]["x"] += step
        return edited, at, f"sketch moved {step}"


def sweep(edits: int, seed: int) -> int:
    """*edits* random edits over three parts; the number of wrong "reuse"."""
    rng = random.Random(seed)
    parts = {"gearbox": gearbox(), "two bodies": two_bodies(), "tray": housing(60)}
    built = {name: watched(tree) for name, tree in parts.items()}
    total: dict[str, Counter[str]] = {name: Counter() for name in parts}
    wrong = 0
    for number in range(edits):
        name = list(parts)[number % len(parts)]
        tree = parts[name]
        edited, at, what = random_edit(tree, rng)
        after = watched(edited, built[name])
        count = total[name]
        count["edits"] += 1
        for v in judge(tree, built[name], after, at):
            count[
                f"{'reuse' if v.reuse else 'build'}, {'same' if v.same else 'not'}"
            ] += 1
            if v.same and not v.reuse:
                count[f"could have been reused, but {v.why}"] += 1
            step = after.steps[v.at]
            if step.answers:
                count[f"picks asked of the changed faces: {step.picks_hold}"] += 1
                full = _resolved(built[name].steps[v.at]) == _resolved(step)
                if step.picks_hold is not None and step.picks_hold != full:
                    count[f"picks: few said {step.picks_hold}, all said {full}"] += 1
                    if step.picks_hold:
                        print("PICK WRONG", name, at, what, v.at, v.kind, flush=True)
            if v.reuse and not (v.same and v.stored and v.names and v.report):
                bad = [
                    k
                    for k in ("same", "stored", "names", "report")
                    if not getattr(v, k)
                ]
                count["reuse, but not the same " + "/".join(bad)] += 1
                wrong += 1
                print("WRONG", name, at, what, v, _difference(built[name], after, v.at))
                if not v.stored:
                    _show_stored(built[name].steps[v.at], after.steps[v.at])
            elif v.same and not v.report:
                count["built, same bits, another report"] += 1
                more = _difference(built[name], after, v.at)
                print("report", name, at, what, v, more)
        if number % 30 == 29:
            print(f"  {number + 1} edits, {wrong} wrong", flush=True)
    for name, count in total.items():
        print(name)
        for key, value in sorted(count.items()):
            print(f"  {value:6d} {key}")
    return wrong


def _show_stored(before: Step, after: Step) -> None:
    only = list((before.kept - after.kept).items())
    others = {k[0]: k[1] for k in after.kept - before.kept}
    for (coedge, kept), _ in only:
        if coedge in others:
            pairs = zip(kept, others[coedge], strict=False)
            print("   ", coedge[1][0], [p for p in pairs if p[0] != p[1]][:4])


def _difference(before: Build, after: Build, at: int) -> str:
    a, b = before.steps[at].report, after.steps[at].report
    return json.dumps({k: (a[k], b[k]) for k in a if a[k] != b[k]})[:600]


# --- Times -----------------------------------------------------------------------


def _scaled(tree: Tree, at: int, key: str, factor: float) -> Tree:
    edited = copy.deepcopy(tree)
    params = edited["features"][at]["feature"]["params"]
    params[key] = round(params[key] * factor, 4)
    return edited


def _median(values: Sequence[float]) -> float:
    return sorted(values)[len(values) // 2]


def times() -> None:
    """CPU seconds of an early edit, and the part of it that could be reused."""
    tray, box = housing(200), gearbox()
    boss = copy.deepcopy(box)
    boss["features"][8]["feature"]["params"]["entities"][0]["radius"] *= 0.98
    for name, tree, edited, at in (
        ("tray, hole 3% smaller", tray, _scaled(tray, 8, "diameter_mm", 0.97), 8),
        ("gearbox, first boss smaller", box, boss, 8),
        ("gearbox, cavity shallower", box, _scaled(box, 7, "distance_mm", 0.97), 7),
    ):
        before = watched(tree)
        after = watched(edited, before)
        verdicts = judge(tree, before, after, at)
        wrong = [v for v in verdicts if v.reuse and not v.same]
        reused = {v.at for v in verdicts if v.reuse}
        picks = sum(after.steps[v.at].picks_cpu for v in verdicts)
        asked = [s for s in after.steps[at + 1 :] if s.answers]
        rows: list[tuple[float, float, float]] = []
        for _ in range(3):
            rows.append(_timed(tree, edited, reused))
        whole, saved, rungs = (_median([r[i] for r in rows]) for i in range(3))
        bodies = [v for v in verdicts if after.steps[v.at].changed_a_body]
        print(
            f"{name}: {sum(v.reuse for v in bodies)} of {len(bodies)} bodies reused, "
            f"{len(wrong)} wrong; edit {whole:.2f} s, reusable {saved:.2f}, checkpoint "
            f"copies {rungs:.2f}; asking {len(asked)} features' picks of the changed "
            f"faces {picks:.3f} s, {sum(s.picks_hold is None for s in asked)} unsure",
            flush=True,
        )


def _timed(tree: Tree, edited: Tree, reused: set[int]) -> tuple[float, float, float]:
    order = {item["id"]: i for i, item in enumerate(tree["features"])}
    spent = {"reused": 0.0, "rungs": 0.0}
    dispatch, climb = tree_module._dispatch_one, tree_module._climb_rung

    def one(item: Any, *rest: Any) -> bool:
        start = time.process_time()
        clean = dispatch(item, *rest)
        if order[str(item.id)] in reused:
            spent["reused"] += time.process_time() - start
        return clean

    def rung(*args: Any) -> Any:
        start = time.process_time()
        made = climb(*args)
        spent["rungs"] += time.process_time() - start
        return made

    reset_rebuild_cache()
    evaluate_tree(_request(tree))
    request = _request(edited)
    tree_module._dispatch_one, tree_module._climb_rung = one, rung
    start = time.process_time()
    try:
        evaluate_tree(request)
    finally:
        tree_module._dispatch_one, tree_module._climb_rung = dispatch, climb
    return time.process_time() - start, spent["reused"], spent["rungs"]


# --- The jump ---------------------------------------------------------------------


def jump(
    base: BodyShape, small: BodyShape, old: set[Coedge], new: set[Coedge]
) -> Solid:
    """The finished body *base* with the wall made of *old* replaced by that of
    *new* in *small*, the edited part built only as far as the edit."""
    faces, donors = faces_of(base.wrapped), faces_of(small.wrapped)
    was, has = [face_bits(f) for f in faces], [face_bits(f) for f in donors]

    def wall(bits: list[FaceBits], edges: set[Coedge]) -> int:
        (only,) = (
            i
            for i, f in enumerate(bits)
            if all(c in edges for w in f for c in w) and f[0][0][0][0] != 0
        )
        return only

    old_wall, new_wall = wall(was, old), wall(has, new)
    made = list(faces)
    made[old_wall] = donors[new_wall]
    for i, face in enumerate(was):
        holes = [j for j, wire in enumerate(face) if wire[0] in old]
        if i == old_wall or not holes:
            continue
        surface = face[0][0][0]
        (donor, wire_at), *_ = (
            (d, j)
            for d, f in enumerate(has)
            for j, wire in enumerate(f)
            if d != new_wall and wire[0][0] == surface and wire[0] in new
        )
        wires = children_of(faces[i])
        wires[holes[0]] = children_of(donors[donor])[wire_at]
        _hand_over(wires[holes[0]], donors[donor], faces[i])
        made[i] = _with_wires(faces[i], wires)
    return _solid(made)


def _hand_over(wire: TopoDS_Shape, donor: TopoDS_Face, host: TopoDS_Face) -> None:
    """Give *wire*'s edges on *host* the 2D curves they have on *donor*, the same
    plane as another object. Without them OCCT projects the edges again, and the
    last digit of a radius changes."""
    builder, place = BRep_Builder(), TopLoc_Location()
    surface = BRep_Tool.Surface_s(host, place)
    for shape in children_of(wire):
        edge = TopoDS.Edge_s(shape)
        curve = BRep_Tool.CurveOnSurface_s(edge, donor, 0.0, 0.0)
        builder.UpdateEdge(edge, curve, surface, place, BRep_Tool.Tolerance_s(edge))


def _solid(faces: Sequence[TopoDS_Face]) -> Solid:
    builder, shell, solid = BRep_Builder(), TopoDS_Shell(), TopoDS_Solid()
    builder.MakeShell(shell)
    for face in faces:
        builder.Add(shell, face)
    shell.Closed(True)
    builder.MakeSolid(solid)
    builder.Add(solid, shell)
    return Solid(solid)


def _as_published(body: Any) -> Any:
    """What the last ladder rung does to a body: two copies."""
    return fork_shapes([fork_shapes([body]).shapes[0]]).shapes[0]


def _unsigned(step: bytes) -> bytes:
    """*step* with ``-0.`` written ``0.``: some operations, a fillet among them,
    rewrite one as the other in faces they do not touch."""
    return re.sub(rb"(?<=[(,])-0\.(?=[,)])", b"0.", step)


def jumped() -> None:
    """The jump on the tray's first hole, against the same part built cold."""
    tree = housing(200)
    edited = _scaled(tree, 8, "diameter_mm", 0.97)

    def body(features: Tree, count: int = 200) -> tuple[TreeEvaluation, set[Coedge]]:
        reset_rebuild_cache()
        made = evaluate_tree(
            _request({**features, "features": features["features"][:count]})
        )
        assert made.body is not None
        return made, set(coedges(face_bits(f) for f in faces_of(made.body.wrapped)))

    base, _ = body(tree)
    cold, _ = body(edited)
    small, with_new = body(edited, 9)
    _, with_old = body(tree, 9)
    _, without = body(tree, 8)
    clock: Callable[[], float] = time.process_time
    start = clock()
    assert base.body is not None and small.body is not None and cold.body is not None
    made = jump(base.body, small.body, with_old - without, with_new - without)
    swapped = clock()
    valid, measured = body_is_valid(made), measure_shape(made)
    checked = clock()
    ours, theirs = _as_published(made), _as_published(cold.body)
    glb, _ = tessellate_glb(_as_published(made), tree["linear_deflection"])
    done = clock()
    print(
        f"jump: swap {swapped - start:.2f} s, check, measure {checked - swapped:.2f}, "
        f"copy and mesh {done - checked:.2f}; valid {valid}"
    )
    mine = [face_bits(f) for f in faces_of(ours.wrapped)]
    cold_bits = [face_bits(f) for f in faces_of(theirs.wrapped)]
    stored = [
        write_shapes([a]) == write_shapes([b])
        for a, b in zip(faces_of(ours.wrapped), faces_of(theirs.wrapped), strict=True)
    ]
    ours_step, cold_step = export_step_bytes(ours), export_step_bytes(theirs)
    print(
        f"  as the cold body: surfaces and edges {mine == cold_bits}, measured "
        f"{measured == cold.result.properties}, faces stored alike "
        f"{sum(stored)} of {len(stored)}, whole body stored alike "
        f"{write_shapes([ours.wrapped]) == write_shapes([theirs.wrapped])}, STEP "
        f"{ours_step == cold_step}, but for the sign of zero "
        f"{_unsigned(ours_step) == _unsigned(cold_step)}, published mesh "
        f"{glb == cold.glb}"
    )


# --- Memory -----------------------------------------------------------------------


class _Heap(ctypes.Structure):
    """glibc's ``mallinfo2``."""

    _fields_ = [
        (name, ctypes.c_size_t)
        for name in (
            *("arena", "ordblks", "smblks", "hblks", "hblkhd"),
            *("usmblks", "fsmblks", "uordblks", "fordblks", "keepcost"),
        )
    ]


def _in_use() -> int:
    gc.collect()
    ask = ctypes.CDLL(None).mallinfo2
    ask.restype = _Heap
    heap = ask()
    return heap.uordblks + heap.hblkhd


def memory() -> None:
    """The heap that keeping every feature's new and changed faces takes, beyond what
    the finished part takes, and what the part's own checkpoints take."""
    for name, tree in (("tray", housing(200)), ("gearbox", gearbox())):
        for whole in (True, False):
            faces, kept, cached = _keeping(tree, whole=whole)
            print(
                f"{name}, {'whole faces' if whole else 'only their new wires'}: "
                f"{faces} faces, {kept / 1e6:.1f} MB; the cached build itself "
                f"{cached / 1e6:.1f} MB",
                flush=True,
            )


def _keeping(tree: Tree, *, whole: bool) -> tuple[int, int, int]:
    held: list[TopoDS_Face] = []
    last: set[FaceBits] = set()
    dispatch = tree_module._dispatch_one

    def one(item: Any, state: Any, *rest: Any) -> bool:
        clean = dispatch(item, state, *rest)
        live = [f for b in state.bodies.values() for f in faces_of(b.wrapped)]
        bits = [face_bits(f) for f in live]
        fresh = [f for f, b in zip(live, bits, strict=True) if b not in last]
        held.extend(fresh if whole else [_changed_only(f, last) for f in fresh])
        last.clear()
        last.update(bits)
        return clean

    reset_rebuild_cache()
    tree_module._dispatch_one = one
    try:
        evaluation = evaluate_tree(_request(tree))
    finally:
        tree_module._dispatch_one = dispatch
    last.clear()
    with_cache = _in_use()
    reset_rebuild_cache()
    del evaluation
    kept, faces = _in_use(), len(held)
    held.clear()
    return faces, kept - _in_use(), with_cache - kept


def _changed_only(face: TopoDS_Face, before: set[FaceBits]) -> TopoDS_Face:
    """*face* without the wires a face of the body before had on the same surface."""
    surface = surface_bits(face)
    known = {wire for f in before if f and f[0][0][0] == surface for wire in f}
    bits = face_bits(face)
    wires = [w for w, b in zip(children_of(face), bits, strict=True) if b not in known]
    copied = fork_shapes([Face(_with_wires(face, wires))]).shapes[0]
    return TopoDS.Face_s(copied.wrapped)


def main() -> int:
    task = sys.argv[1] if len(sys.argv) > 1 else "sweep"
    if task == "times":
        times()
    elif task == "jump":
        jumped()
    elif task == "memory":
        memory()
    else:
        edits = int(sys.argv[2]) if len(sys.argv) > 2 else 300
        seed = int(sys.argv[3]) if len(sys.argv) > 3 else 20261231
        return 1 if sweep(edits, seed) else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
