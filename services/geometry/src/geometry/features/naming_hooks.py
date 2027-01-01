"""The naming hooks of the ops that CREATE or MODIFY faces (DESIGN-INTENT-REFS).

Each turns a kernel op's OCCT history (:class:`~geometry.kernel.naming.OpHistory`)
into the ``(face, name)`` pairs the body funnels in :mod:`geometry.features.state`
hand to :func:`~geometry.kernel.naming.carry_names`. Step 1 covers extrude,
draft, fillet and chamfer, later steps the rest (a hole by role,
:func:`hole_names`); an op without a hook names the faces it creates
``None`` and the faces it keeps carry their names regardless.
"""

import math
import uuid
from collections.abc import Sequence
from dataclasses import replace

from build123d import Edge, Face, Plane
from loft_wire.sketch import SketchEntity

from geometry.features.state import EvaluationState, RecordedToolGroup
from geometry.kernel.extrude import entity_edges
from geometry.kernel.naming import (
    NameHook,
    OpHistory,
    carried,
    copied_names,
    edge_names,
    face_name,
    then_of,
    with_then,
)
from geometry.kernel.profile_edges import profile_entities
from geometry.kernel.source_names import ShapeNames, generated_names, modified_names
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM
from geometry.kernel.types import BodyShape

_Point = tuple[float, float, float]


def _points(edge: Edge) -> tuple[_Point, _Point, _Point, float]:
    """``(end a, end b, midpoint, length)`` with the ends in canonical order, so
    an edge the wire builder reversed compares equal to the entity's own."""
    a, b, mid = (tuple(edge @ t) for t in (0.0, 1.0, 0.5))
    lo, hi = sorted((a, b))
    return lo, hi, mid, float(edge.length)  # pyright: ignore[reportReturnType]


def _same_edge(
    a: tuple[_Point, _Point, _Point, float], b: tuple[_Point, _Point, _Point, float]
) -> bool:
    return (
        all(
            math.dist(p, q) <= KERNEL_LINEAR_TOL_MM
            for p, q in zip(a[:3], b[:3], strict=True)
        )
        and abs(a[3] - b[3]) <= KERNEL_LINEAR_TOL_MM
    )


def entity_ids(
    profile_edges: Sequence[Edge], plane: Plane, entities: Sequence[SketchEntity]
) -> list[str | None]:
    """The sketch entity id each profile edge was built from, or ``None``.

    Matched by geometry against :func:`~geometry.kernel.extrude.entity_edges`
    (the one construction the profile itself used), and only when EXACTLY ONE
    entity matches: two collinear lines merged by the wire builder, or two
    entities drawn on top of each other, leave the edge unnamed.
    """
    return curve_ids(profile_edges, plane, profile_entities(entities))


def curve_ids(
    edges: Sequence[Edge], plane: Plane, curves: Sequence[SketchEntity]
) -> list[str | None]:
    """:func:`entity_ids` among exactly *curves*: a sweep's path is an open
    chain, which the profile's own filter would take apart."""
    candidates: list[tuple[str, tuple[_Point, _Point, _Point, float]]] = []
    for entity in curves:
        candidates.extend((entity.id, _points(e)) for e in entity_edges(plane, entity))
    out: list[str | None] = []
    for edge in edges:
        mine = _points(edge)
        ids = {eid for eid, theirs in candidates if _same_edge(mine, theirs)}
        out.append(next(iter(ids)) if len(ids) == 1 else None)
    return out


def prism_names(
    feature_id: uuid.UUID,
    history: OpHistory,
    plane: Plane,
    entities: Sequence[SketchEntity],
    *,
    region: bool,
) -> NameHook:
    """Names for an extrude's prism: each side face from the sketch entity that
    swept it (``side:<entity id>``), and its caps (``start`` / ``end``).

    *region* marks one of several disjoint regions of a cut: its caps are keyed
    by the smallest entity id on its boundary (``start:<id>``), which survives
    any edit that keeps the entities, where a region INDEX would silently
    re-point when a region is added or the sort order changes. A region with an
    edge no entity claims gets unnamed caps.
    """
    sources = [
        source for source, _face in history.generated if isinstance(source, Edge)
    ]
    if len(sources) != len(history.generated):
        return []
    ids = entity_ids(sources, plane, entities)
    hook: list[tuple[Face, str | None]] = [
        (face, None if eid is None else face_name(feature_id, f"side:{eid}"))
        for (_source, face), eid in zip(history.generated, ids, strict=True)
    ]
    return [*hook, *_cap_names(feature_id, history, ids, region=region)]


def _cap_names(
    feature_id: uuid.UUID,
    history: OpHistory,
    ids: Sequence[str | None],
    *,
    region: bool,
) -> NameHook:
    """``start`` / ``end``, keyed by the region's smallest entity id when the
    profile has several (:func:`prism_names` says why)."""
    suffix: str | None = ""
    if region:
        named = [eid for eid in ids if eid is not None]
        suffix = None if len(named) != len(ids) or not named else f":{min(named)}"
    return [
        (cap, None if suffix is None else face_name(feature_id, label + suffix))
        for cap, label in ((history.start, "start"), (history.end, "end"))
        if cap is not None
    ]


def region_rank(
    face: Face, plane: Plane, entities: Sequence[SketchEntity]
) -> tuple[int, str | None]:
    """Where one profile region sits in its sketch, for the body it makes
    (MULTI-PROFILE-EXTRUDE): ``(index, key)``.

    *index* is the smallest sketch-entity index on the region's OUTER boundary
    (entity-list order, :func:`profile_entities`), so the region drawn first
    ranks first; *key* is the smallest entity id there (the cap names' rule,
    :func:`prism_names`). Both ignore the region's holes, so adding a hole
    changes no body's identity, and both survive a dimension edit, where an
    area or position order would silently re-point a body when a region
    grows past another. A boundary edge no entity claims leaves *key*
    ``None`` and *index* past the end.
    """
    order = {
        entity.id: index for index, entity in enumerate(profile_entities(entities))
    }
    ids = entity_ids(face.outer_wire().edges(), plane, entities)
    named = [eid for eid in ids if eid is not None]
    if not named or len(named) != len(ids):
        return (len(order), None)
    return (min(order[eid] for eid in named), min(named))


def swept_names(
    feature_id: uuid.UUID,
    history: OpHistory,
    plane: Plane,
    entities: Sequence[SketchEntity],
    *,
    spans: int = 1,
    region: bool = False,
) -> NameHook:
    """Names for a loft's or a revolve's faces: each side face from the sketch
    entity of its profile edge (``side:<entity id>``), and the caps
    (``start`` / ``end``).

    *spans* is the number of side faces each profile edge generates (a ruled
    loft through N sections has N - 1 per edge, in span order); with more than
    one, each side is ``side:<entity id>:<span>``. An edge that generated any
    other number of faces names none of them, and an edge no entity claims (see
    :func:`entity_ids`) leaves its faces unnamed, exactly as for an extrude.
    For a loft, *plane* and *entities* are the FIRST profile section's.
    *region* marks one of several regions of a revolve, whose caps are keyed as
    an extrude's are (:func:`prism_names`).
    """
    edges: list[Edge] = []
    produced: dict[int, list[Face]] = {}
    for source, face in history.generated:
        if not isinstance(source, Edge):
            return []
        same = (i for i, e in enumerate(edges) if e.is_same(source))  # pyright: ignore[reportUnknownMemberType]
        slot = next(same, None)
        if slot is None:
            slot = len(edges)
            edges.append(source)
        produced.setdefault(slot, []).append(face)
    ids = entity_ids(edges, plane, entities)
    hook: list[tuple[Face, str | None]] = []
    for slot, eid in enumerate(ids):
        faces = produced[slot]
        for span, face in enumerate(faces):
            label = f"side:{eid}" if spans == 1 else f"side:{eid}:{span}"
            named = eid is not None and len(faces) == spans
            hook.append((face, face_name(feature_id, label) if named else None))
    return [*hook, *_cap_names(feature_id, history, ids, region=region)]


def labelled_names(feature_id: uuid.UUID, history: OpHistory) -> NameHook:
    """Names for the faces an op labelled by their role in its own construction
    (a sheet-metal fold: ``<feature id>:<role>``, :attr:`OpHistory.labelled`)."""
    return [
        (face, None if role is None else face_name(feature_id, role))
        for role, face in history.labelled
    ]


def hole_names(
    feature_id: uuid.UUID, history: OpHistory, instance: int = 0
) -> NameHook:
    """Names for the faces a Hole cut, by their role in the hole
    (:func:`~geometry.kernel.hole.label_hole_tool`):
    ``hole:<instance>:<role>``, e.g. ``hole:0:wall``, ``hole:0:cbore_floor``.

    A role is a function of the hole's TYPE, never of its size, so a resize
    keeps every name and the rim edge (the wall against the placement face,
    whose name the hole leaves alone) keeps its pair. *instance* is the
    hole's placement point in its point order (``position`` is ``0``,
    then ``extra_positions`` in order)."""
    return [
        (
            face,
            None if role is None else face_name(feature_id, f"hole:{instance}:{role}"),
        )
        for role, face in history.labelled
    ]


def edge_sources(
    body: BodyShape, face_names: Sequence[str | None], edges: Sequence[Edge]
) -> ShapeNames:
    """The *edges* an op is about to consume, with their names. Taken BEFORE
    the op runs: an OCCT op may rewrite a shared subshape of its input in place."""
    # What the op makes is named after these: by the names the faces carry.
    held = [None if name is None else carried(name) for name in face_names]
    names = edge_names(body, held, edges)
    earlier = [then_of(name) for name in face_names]
    if earlier != list(face_names):
        was = [None if name is None else carried(name) for name in earlier]
        pairs = zip(names, edge_names(body, was, edges), strict=True)
        names = [with_then(name, then) for name, then in pairs]
    return ShapeNames(edges, names)


def face_sources(body: BodyShape, face_names: Sequence[str | None]) -> ShapeNames:
    """*body*'s faces with their names (taken before the op)."""
    return ShapeNames(body.faces(), face_names)


def edge_blend_names(
    feature_id: uuid.UUID, kind: str, history: OpHistory, sources: ShapeNames
) -> NameHook:
    """Names for the faces a fillet or chamfer GENERATED from named edges:
    ``<kind>:<edge name>``, unnamed when the edge has no name."""
    return generated_names(feature_id, kind, history, sources)


def offset_names(
    feature_id: uuid.UUID, history: OpHistory, sources: ShapeNames
) -> NameHook:
    """Names for a shell's inner walls: ``offset:<the offset face's name>``,
    unnamed when that face has none (or when several faces offset to one)."""
    return generated_names(feature_id, "offset", history, sources)


def tilted_face_names(history: OpHistory, sources: ShapeNames) -> NameHook:
    """Names for the faces a draft MODIFIED: each keeps its own name."""
    return modified_names(history, sources)


def placed_names(
    feature_id: uuid.UUID,
    group: RecordedToolGroup,
    placed: Sequence[BodyShape],
    labels: Sequence[str],
) -> list[NameHook]:
    """Names for a ``features``-scope pattern's placed tool copies, one hook per
    copy: ``<label>:<source face name>``, the label naming the instance (``i3``
    on a row, ``i2j1`` on a grid — :func:`~geometry.kernel.pattern.instance_label`).

    *placed* is placement-outer, source-inner (the order
    :meth:`~geometry.kernel.pattern.Placement.apply` returns), so copy *i* is
    instance ``labels[i // len(tools)]`` of tool ``i % len(tools)``.
    """
    tools = group.tools
    if not tools:
        return [[] for _ in placed]
    return [
        copied_names(
            feature_id,
            labels[index // len(tools)],
            tools[index % len(tools)],
            group.names_of(index % len(tools)),
            copy,
        )
        for index, copy in enumerate(placed)
    ]


def described_copies(
    feature_id: uuid.UUID,
    group: RecordedToolGroup,
    placed: Sequence[BodyShape],
    labels: Sequence[str],
) -> list[NameHook]:
    """:func:`placed_names` for a *group* whose tools are only described."""
    if not group.described:
        return []
    known = replace(group, names=group.described)
    return placed_names(feature_id, known, placed, labels)


def body_copy_names(
    feature_id: uuid.UUID,
    labels: Sequence[str],
    state: EvaluationState,
    active: BodyShape,
    copies: Sequence[BodyShape],
) -> NameHook:
    """Names for whole-body copies (a ``body``-scope pattern's instances, a
    ``body``-scope mirror's image): ``<label>:<the active body's face name>``.
    Nothing when the copies and *labels* do not pair up."""
    if len(labels) != len(copies):
        return []
    names = state.face_names()
    return _whole_copies(feature_id, labels, active, names, copies)


def _whole_copies(
    feature_id: uuid.UUID,
    labels: Sequence[str],
    active: BodyShape,
    names: Sequence[str | None],
    copies: Sequence[BodyShape],
) -> list[tuple[Face, str | None]]:
    out: list[tuple[Face, str | None]] = []
    for label, copy in zip(labels, copies, strict=False):
        out.extend(copied_names(feature_id, label, active, names, copy))
    return out


def body_scope_descriptions(
    feature_id: uuid.UUID,
    labels: Sequence[str],
    state: EvaluationState,
    active: BodyShape,
    copies: Sequence[BodyShape],
    placed_tools: Sequence[BodyShape] = (),
) -> NameHook:
    """What the faces a ``body``-scope mirror or pattern made are copies of, for
    :attr:`~geometry.kernel.naming.BodyNames.copies`: of the last cut's tools
    when it cut *placed_tools*, else of the active body's faces."""
    out = _whole_copies(
        feature_id, labels, active, body_descriptions(state, active), copies
    )
    if placed_tools and state.last_cut_tools:
        cut = RecordedToolGroup(
            "cut", list(state.last_cut_tools), list(state.last_cut_names)
        )
        for hook in placed_names(feature_id, cut, placed_tools, labels):
            out.extend(hook)
    return out


def body_descriptions(state: EvaluationState, active: BodyShape) -> list[str | None]:
    """The active body's face names, a copy's description where it has none."""
    body_id = state.active_body_id
    names = None if body_id is None else state.topo_names.get(body_id)
    if names is None:
        return [None] * len(active.faces())
    return [names.described_name_of(face) for face in active.faces()]
