"""The Offset tool's preview and commit (SKETCH-OFFSET-CHAIN).

One click names a curve; this returns the offset of the chain joined to it
and the :class:`~loft_wire.sketch.OffsetConstraint` that keeps the copies on
it. The copies are placed by :func:`geometry.sketch.offset_chain.offset_curves`,
the function every later solve places them with, so what the preview shows is
what the rebuild keeps.
"""

from loft_wire.sketch import (
    OffsetConstraint,
    SketchEntity,
    SketchPoint,
)
from loft_wire.sketch_offset_mirror import (
    SketchChainOffsetRequest,
    SketchChainOffsetResult,
)

from geometry.sketch.edit import SketchEditError
from geometry.sketch.offset_chain import (
    OffsetFailure,
    chain_from_seed,
    offset_curves,
)

#: What each failure says to the user, by status reason.
_FAILURE_TEXT = {
    "collapsed": "That distance collapses part of the chain. Try a smaller "
    "distance or the other side.",
    "no_corner": "Two neighbouring offsets never meet at that distance. Try a "
    "smaller distance or the other side. A projected curve must run smoothly "
    "into its neighbours.",
    "not_a_chain": "Those curves are not joined end to end.",
    "unsupported": "Only lines, arcs, circles and projected curves can be "
    "offset, not a drawn spline.",
    "not_converged": (
        "The offset could not be worked out at that distance. Try a smaller distance."
    ),
}


def _fresh(base: str, used: set[str]) -> str:
    """Lowest ``f"{base}.{n}"`` (n >= 2) not taken: the single offset's rule."""
    n = 2
    while f"{base}.{n}" in used:
        n += 1
    return f"{base}.{n}"


def chain_offset_sketch(request: SketchChainOffsetRequest) -> SketchChainOffsetResult:
    """The new offset curves of the chain at ``request.seed`` and their
    constraint. Raises :class:`SketchEditError` (a 422) when ``seed`` is not
    in the sketch or the offset cannot be built."""
    by_id = {e.id: e for e in request.entities}
    if request.seed not in by_id:
        raise SketchEditError(
            "The picked curve is no longer in the sketch. Pick it again.",
            code="sketch_target_not_found",
        )
    try:
        source = chain_from_seed(request.entities, request.seed, chain=request.chain)
        curves = [
            c for c in (by_id[eid] for eid in source) if not isinstance(c, SketchPoint)
        ]
        placed = offset_curves(curves, request.distance_mm, request.flip)
    except OffsetFailure as failure:
        code = (
            "sketch_unsupported_entity"
            if failure.reason == "unsupported"
            else "sketch_degenerate_result"
        )
        raise SketchEditError(_FAILURE_TEXT[failure.reason], code=code) from failure
    used = set(by_id)
    entities: list[SketchEntity] = []
    for curve in placed:
        ident = _fresh(curve.id, used)
        used.add(ident)
        # A copy follows its chain, not the body: never projected itself.
        entities.append(curve.model_copy(update={"id": ident, "projection": None}))
    constraint = OffsetConstraint(
        kind="offset",
        source=source,
        entities=[e.id for e in entities],
        value_mm=request.distance_mm,
        flip=request.flip,
    )
    return SketchChainOffsetResult(entities=entities, constraint=constraint)
