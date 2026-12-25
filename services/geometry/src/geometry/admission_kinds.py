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

The sketch jobs are the ``quick`` ones: an engineer is drawing and waits for the
answer to go on, and it costs milliseconds.
"""

from collections.abc import Mapping, Sequence
from typing import Final, cast

from py_kit.admission import JobKind
from py_kit.metrics import tree_size_label

_PREFIX: Final = "/api/v1/"

#: Features that build no body: a part of only these is a sketch solve.
_BODILESS: Final = frozenset({"sketch", "sketch_3d", "datum"})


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


def _builds_no_body(item: object) -> bool:
    if not isinstance(item, Mapping):
        return False
    feature = cast("Mapping[str, object]", item).get("feature")
    if not isinstance(feature, Mapping):
        return False
    kind = cast("Mapping[str, object]", feature).get("type")
    return isinstance(kind, str) and kind in _BODILESS


def job_kind(path: str, body: object) -> JobKind:
    """The kind of a request to *path* with JSON *body*, which is not validated
    yet: anything unexpected in it just leaves the kind at the route."""
    route = path.removeprefix(_PREFIX)
    if route.startswith("sketch/"):
        return JobKind(route, quick=True)
    features = _features(body)
    if features is None:
        return JobKind(route)
    if route == "evaluate" and all(_builds_no_body(item) for item in features):
        return JobKind("evaluate:sketches", quick=True)
    return JobKind(f"{route}:{tree_size_label(len(features))}")
