"""Face names of a sweep, a twisted extrusion and a trimmed extrusion.

A sweep's side face is ``side:<profile entity>:<path entity>``: the profile
curve that drew it and the path curve that carried it, so it follows both
through any edit of either sketch. A side that is ONE face along a path of
several curves (the flat of a bar bent in its own plane) is ``side:<profile
entity>``, so adding, deleting or redrawing a path curve does not lose it. Every
side also answers to its other form, and a face made of several path curves to
each of them. A twist runs one straight line: its sides take every path curve on
it.

The caps are ``start``, on the profile, and ``end``. Which way the path was
drawn does not enter. When the profile stands part-way along the path neither
cap is on it, and "start" would only say which way OCCT walked the path: then
the caps are ``cap:front``, at the end of the path that leaves the profile's plane
on the side its normal points to, and ``cap:back``.
"""

# pyright: reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false

import uuid
from collections.abc import Sequence

from build123d import Edge, Face, Plane, Solid, Vector, Wire
from loft_wire.features import EvaluatedFeatureInput, ExtrudeParamsV1
from loft_wire.sketch import SketchEntity

from geometry.features.naming_hooks import curve_ids, entity_ids, prism_names
from geometry.kernel.extrude_until import UntilSolid
from geometry.kernel.face_lineage import as_first_named, first_id
from geometry.kernel.face_overlap import Region
from geometry.kernel.name_transfer import RawName, names_onto
from geometry.kernel.naming import FaceName, NameHook, OpHistory, face_name
from geometry.kernel.sweep_closed import seat_frame
from geometry.kernel.tolerances import KERNEL_LINEAR_TOL_MM

#: A path that leaves the profile's plane at less than this (the sine) runs in it.
_IN_PLANE = 1e-6


def _at(point: Vector, other: Vector) -> bool:
    return (point - other).length <= KERNEL_LINEAR_TOL_MM


def _distinct(edges: Sequence[Edge]) -> list[Edge]:
    out: list[Edge] = []
    for edge in edges:
        if not any(edge.is_same(seen) for seen in out):
            out.append(edge)
    return out


def _id(edge: Edge, known: Sequence[tuple[Edge, str | None]]) -> str | None:
    return next((eid for other, eid in known if other.is_same(edge)), None)


def sweep_names(
    feature_id: uuid.UUID,
    history: OpHistory,
    solid: Solid,
    face: Face,
    profile: tuple[Plane, Sequence[SketchEntity]],
    path: Wire,
    path_sketch: tuple[Plane, Sequence[SketchEntity]],
) -> NameHook:
    """The names of the faces of *solid*, swept from *face* along *path*."""
    path_plane, path_entities = path_sketch
    curves = [entity for entity in path_entities if not entity.construction]
    place = {entity.id: index for index, entity in enumerate(profile[1])}
    turn = {entity.id: index for index, entity in enumerate(curves)}
    drew = _distinct([edge for edge, _, _ in history.swept])
    sides = list(zip(drew, entity_ids(drew, *profile), strict=True))
    legs = list(path.edges())
    runs = list(zip(legs, curve_ids(legs, path_plane, curves), strict=True))
    every = [eid for _, eid in runs]
    raw: list[RawName] = []
    named: dict[str, list[str]] = {}
    for edge, carrier, made in history.swept:
        drawn = _id(edge, sides)
        for run in every if carrier is None else [_id(carrier, runs)]:
            if drawn is None or run is None:
                raw.append(RawName(made, None))
                continue
            name = face_name(feature_id, f"side:{drawn}:{run}")
            raw.append(RawName(made, name, (place[drawn], turn[run])))
            named.setdefault(drawn, []).append(name)
    labels = _cap_labels(history, face, path, profile[0])
    for cap, label in zip((history.start, history.end), labels, strict=True):
        if cap is not None:
            raw.append(
                RawName(cap, None if label is None else face_name(feature_id, label))
            )
    hook = names_onto(solid, raw)
    for drawn, pieces in named.items():
        hook = _whole_sides(hook, face_name(feature_id, f"side:{drawn}"), set(pieces))
    return hook


def _whole_sides(
    hook: list[tuple[Face, str | None]], whole: str, pieces: set[str]
) -> list[tuple[Face, str | None]]:
    """*hook* with *whole*, the profile curve's own name, given to its one side
    face: as the name when that face takes in several path curves, else beside
    it. A profile curve with several side faces has no one face to call that."""
    mine = [i for i, (_, name) in enumerate(hook) if _all_names(name) & pieces]
    if len(mine) != 1:
        return hook
    made, name = hook[mine[0]]
    assert name is not None
    several = len(pieces) > 1
    first = whole if several and str(name) in pieces else str(name)
    out = list(hook)
    names = _all_names(name) | {whole}
    regions: dict[str, tuple[Region, ...]] = {}
    if isinstance(name, FaceName):
        regions.update(name.regions)
    if not regions:
        regions[str(name)] = (Region.kept(made.wrapped),)
    # The whole side stands for every part of the face that came of it.
    regions[whole] = tuple(part for n in pieces for part in regions.get(n, ()))
    out[mine[0]] = (made, FaceName(first, names - {first}, regions))
    return out


def _all_names(name: str | None) -> frozenset[str]:
    if name is None:
        return frozenset()
    return frozenset({str(name)}) | getattr(name, "aliases", frozenset[str]())


def _cap_labels(
    history: OpHistory,
    face: Face,
    path: Wire,
    plane: Plane,
) -> tuple[str | None, str | None]:
    """What to call the caps at the path's first and last point."""
    if history.start is None or history.end is None:
        return None, None
    seat = Face(face.outer_wire()).center()
    first, last = (_at(cap.center(), seat) for cap in (history.start, history.end))
    if first != last:
        return ("start", "end") if first else ("end", "start")
    _, travel = seat_frame(path, seat)
    onward = travel.dot(plane.z_dir)
    if abs(onward) <= _IN_PLANE:
        return None, None  # the path runs in the profile's plane there
    return ("cap:back", "cap:front") if onward > 0 else ("cap:front", "cap:back")


def twisted_names(
    feature_id: uuid.UUID,
    history: OpHistory,
    solid: Solid,
    plane: Plane,
    entities: Sequence[SketchEntity],
    *,
    region: bool,
) -> NameHook:
    """A twisted extrusion's names: those of the straight one (``side:<entity>``,
    ``start``, ``end``), so turning the twist on or off keeps every pick."""
    straight = OpHistory(
        generated=[(edge, made) for edge, _, made in history.swept],
        start=history.start,
        end=history.end,
    )
    hook = prism_names(feature_id, straight, plane, entities, region=region)
    return names_onto(solid, _ranked(hook))


def trimmed_names(
    feature_id: uuid.UUID,
    until: UntilSolid,
    plane: Plane,
    entities: Sequence[SketchEntity],
    *,
    region: bool,
) -> NameHook:
    """An extrusion ended on a tilted or curved face: the names of the longer
    prism it was cut from, and the cut itself is its ``end``."""
    hook = prism_names(feature_id, until.history, plane, entities, region=region)
    end = until.history.end
    name = next(
        (name for made, name in hook if end is not None and made.is_same(end)), None
    )
    kept = [(made, name) for made, name in hook if end is None or not made.is_same(end)]
    return names_onto(until.solid, _ranked(kept), rest=name)


def _ranked(hook: NameHook) -> list[RawName]:
    return [RawName(made, name, (rank,)) for rank, (made, name) in enumerate(hook)]


def once_nameless(item: EvaluatedFeatureInput) -> frozenset[str]:
    """What *item*'s faces are named by, if it is a sweep or a twist: they had no names
    at first (:attr:`~geometry.kernel.naming.BodyNames.earlier`). Of the extrudes that
    end on something only a trimmed one had none (:func:`trimmed_once_nameless`)."""
    params = item.feature.params
    if item.feature.type == "sweep" or (
        isinstance(params, ExtrudeParamsV1) and params.is_twisted
    ):
        return _ids(item.id)
    return frozenset()


def trimmed_once_nameless(
    feature_id: uuid.UUID, trimmed: Sequence[NameHook], regions: int
) -> frozenset[str]:
    """:func:`once_nameless` for an extrude of several *regions*, of which *trimmed*
    ended on a tilted or curved face. One that ended square always had its names. So
    with both kinds in one extrude, only the trimmed ones' own names are new."""
    if not trimmed:
        return frozenset()
    if len(trimmed) == regions:
        return _ids(feature_id)
    names = {str(name) for hook in trimmed for _, name in hook if name}
    return frozenset(names | {as_first_named(name) for name in names})


def _ids(feature_id: uuid.UUID) -> frozenset[str]:
    return frozenset({str(feature_id), str(first_id(feature_id))})
