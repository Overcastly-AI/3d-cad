"""What sort of job each gated geometry route is (ADMISSION-ONE-AVERAGE).

The gate predicts a wait from what each KIND of job costs
(:mod:`py_kit.admission`), so a kind must hold jobs of a similar cost. Measured
through these routes on 2026-12-25, on a loaded 4-core machine, first call then
repeat:

=====================  ==========  ===========  ============  ===========
route                  2 features  50 features  100 features  760 features
=====================  ==========  ===========  ============  ===========
``/evaluate``, cold    0.05 s      1.6 s        4.5 s         30 s
``/evaluate``, cached  0.005 s     0.03 s       0.06 s        0.5 s
``/overlay``           0.04 s      0.4 s        0.8 s         9.7 s
``/drawing/evaluate``  0.05 s      0.9 s        1.2 s         -
``/measure``           0.006 s     0.05 s       0.12 s        0.7 s
=====================  ==========  ===========  ============  ===========

A sketch check takes 2 ms and evaluating a part that is only sketches 2-5 ms (0.2 s
the first time). So the route alone does not say what a job costs: the size of
the part matters as much. A kind is the route plus, for a route that takes a
part, its size band. A part with no body to build is a kind of its own.

Small sketch jobs are the ``quick`` ones: an engineer is drawing and waits for the
answer to go on, and it costs milliseconds. Not every sketch is small: each one
costs about 10 ms and a constrained 150-line one 0.1-0.2 s, so a part of 100 of
those takes 21 s. Past :data:`QUICK_SKETCHES` or :data:`QUICK_SKETCH_ITEMS` a
sketch job is a kind of its own, by size, and waits its turn like a rebuild. One
sketch sent on its own has a higher limit, :data:`QUICK_ONE_SKETCH_ITEMS`.
"""

from collections.abc import Mapping, Sequence
from typing import Final, cast

from py_kit.admission import JobKind
from py_kit.metrics import tree_size_label

_PREFIX: Final = "/api/v1/"

#: Features that build no body: a part of only these is a sketch solve.
_BODILESS: Final = frozenset({"sketch", "sketch_3d", "datum"})


#: The most sketches (and datums) of a part whose solve is still quick, and the
#: most entities and constraints in all of them. The largest such part measured
#: 0.1-0.2 s, well under :data:`py_kit.admission.QUICK_MAX_S`.
QUICK_SKETCHES: Final = 10
QUICK_SKETCH_ITEMS: Final = 400

#: The same for one sketch sent on its own (``/sketch/...``), which is solved once
#: and builds no profile: 0.15-0.3 s from 130 constrained lines to 300 (1,200
#: items), up to 0.7 s at 500.
QUICK_ONE_SKETCH_ITEMS: Final = 1200


def _features(body: object) -> Sequence[object] | None:
    """The feature list of the part in *body* (its own, or its ``tree``'s)."""
    if not isinstance(body, Mapping):
        return None
    fields = cast("Mapping[str, object]", body)
    tree = fields.get("tree")
    if isinstance(tree, Mapping):
        fields = cast("Mapping[str, object]", tree)
    features = fields.get("features")
    return cast("list[object]", features) if isinstance(features, list) else None


def _items(sketch: object) -> int:
    """How many entities, constraints and the like *sketch* lists."""
    if not isinstance(sketch, Mapping):
        return 0
    fields = cast("Mapping[str, object]", sketch).values()
    return sum(len(cast("list[object]", v)) for v in fields if isinstance(v, list))


def _sketch_items(item: object) -> int | None:
    """:func:`_items` of a feature that builds no body, None for any other."""
    if not isinstance(item, Mapping):
        return None
    feature = cast("Mapping[str, object]", item).get("feature")
    if not isinstance(feature, Mapping):
        return None
    fields = cast("Mapping[str, object]", feature)
    kind = fields.get("type")
    if not isinstance(kind, str) or kind not in _BODILESS:
        return None
    return _items(fields.get("params"))


def _sketch_job(name: str, items: int, *, quick: bool) -> JobKind:
    if quick:
        return JobKind(f"{name}:small", quick=True)
    return JobKind(f"{name}:{tree_size_label(items)}")


def job_kind(path: str, body: object) -> JobKind:
    """The kind of a request to *path* with JSON *body*, which is not validated
    yet: anything unexpected in it just leaves the kind at the route."""
    route = path.removeprefix(_PREFIX)
    if route.startswith("sketch/"):
        items = _items(body)
        return _sketch_job(route, items, quick=items <= QUICK_ONE_SKETCH_ITEMS)
    features = _features(body)
    if features is None:
        return JobKind(route)
    if route == "evaluate":
        counts = [_sketch_items(item) for item in features]
        sketches = [count for count in counts if count is not None]
        if len(sketches) == len(counts):
            items = sum(sketches)
            quick = len(sketches) <= QUICK_SKETCHES and items <= QUICK_SKETCH_ITEMS
            return _sketch_job("evaluate:sketches", items, quick=quick)
    return JobKind(f"{route}:{tree_size_label(len(features))}")
