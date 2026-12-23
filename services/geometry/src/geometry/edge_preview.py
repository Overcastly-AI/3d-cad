"""Stateless edge-selection preview: which edges a fillet/chamfer selector takes.

Recomputes the tree (:func:`geometry.features.evaluate_tree`, the same dispatch
as ``/evaluate`` and ``/overlay``) and resolves the selector on its last-good
body with the SAME :func:`geometry.kernel.select_edges` the fillet and chamfer
evaluators call, with the same per-face feature attribution and face names. So
the edges the dialog lights are the edges the feature takes; the tangent
continuations the blend adds are read from the same OCCT contours the blend
uses (:func:`geometry.kernel.fillet_guard.tangent_chain`). See
:mod:`loft_wire.edge_preview` for the contract.
"""
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false

from build123d import Edge
from loft_wire.edge_preview import (
    BlendCorner,
    EdgePreviewRequest,
    EdgePreviewResult,
    PreviewEdge,
)
from loft_wire.features import (
    BetweenEdgesSelector,
    EdgeSelector,
    FeatureEdgesSelector,
    PickedEdgesSelector,
)

from geometry.faults import unexpected_query_failure
from geometry.features import evaluate_tree, tree_no_body_error
from geometry.features.modify import rule_no_edges_warning
from geometry.features.tree import TreeEvaluation
from geometry.kernel import (
    NoEdgesSelectedError,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    select_edges,
)
from geometry.kernel.edge_rules import (
    EdgeCorner,
    RuleFaceSetUnavailableError,
    classify_edges,
    edge_positions,
)
from geometry.kernel.edges import picked_edges_by_ref
from geometry.kernel.fillet_guard import tangent_contours
from geometry.kernel.overlay import edge_polyline
from geometry.kernel.types import BodyShape

#: What :func:`select_on_target` raises when a selector cannot be resolved: the
#: messages the feature's own error would carry.
SELECTION_ERRORS = (
    NoEdgesSelectedError,
    SubshapeUnresolvedError,
    SubshapeAmbiguousError,
    RuleFaceSetUnavailableError,
)

_WIRE_CORNER: dict[EdgeCorner, BlendCorner] = {
    "concave": "concave",
    "convex": "convex",
    "mixed": "mixed",
    "smooth": "other",
    "none": "other",
}


def edge_corners(body: BodyShape) -> list[BlendCorner]:
    """The corner each edge of *body* makes, in ``body.edges()`` order."""
    return [_WIRE_CORNER[record.corner] for record in classify_edges(body)]


def evaluate_edge_preview(request: EdgePreviewRequest) -> EdgePreviewResult:
    """The edges ``request.edges`` takes on ``request.tree``'s last-good body.

    A selector that cannot be resolved is a 200 carrying ``error`` (the dialog
    shows it in place); a rule that finds nothing carries the feature's own
    ``rule_no_edges`` warning. A tree with no body is the overlay's 422
    ``tree_overlay_failed``; an unexpected kernel raise a 422
    ``edge_preview_failed``.
    """
    evaluation = evaluate_tree(request.tree)
    if evaluation.body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_overlay_failed", action="preview"
        )
    selector = request.edges
    try:
        try:
            body, chosen = select_on_target(evaluation, selector, request.chamfer)
        except SELECTION_ERRORS as exc:
            return EdgePreviewResult(edges=[], error=str(exc))
        if not chosen:
            verb = "bevel" if request.chamfer else "round"
            return EdgePreviewResult(edges=[], warning=rule_no_edges_warning(verb))
        named = sorted(set(edge_positions(body, chosen)))
        contours = [
            edge_positions(body, contour)
            for contour in tangent_contours(body, chosen, chamfer=request.chamfer)
        ]
        chained = sorted({i for contour in contours for i in contour} - set(named))
        picks = _pick_of(evaluation, body, selector)
        owner = dict(picks)
        for contour in contours:
            opener = picks.get(contour[0])
            if opener is not None:
                for index in contour:
                    owner.setdefault(index, opener)
        edges = body.edges()
        corners = edge_corners(body)
        deflection = request.tree.linear_deflection
        return EdgePreviewResult(
            edges=[
                PreviewEdge(
                    index=i,
                    polyline=edge_polyline(edges[i], deflection),
                    chained=i in chained,
                    corner=corners[i],
                    length_mm=edges[i].length,
                    pick=owner.get(i),
                    is_pick=i in picks,
                )
                for i in [*named, *chained]
                if i >= 0
            ]
        )
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="edge_preview_failed", action="edge preview"
        ) from exc


def _pick_of(
    evaluation: TreeEvaluation, body: BodyShape, selector: EdgeSelector
) -> dict[int, int]:
    """For a PICKED selector: each picked edge's ``body.edges()`` position to
    the position of its ref (the first, when two refs name one edge)."""
    if not isinstance(selector, PickedEdgesSelector):
        return {}
    picks: dict[int, int] = {}
    by_ref = picked_edges_by_ref(body, selector, face_names=evaluation.face_names(body))
    for ref, matches in enumerate(by_ref):
        for index, _ in matches:
            picks.setdefault(index, ref)
    return picks


def select_on_target(
    evaluation: TreeEvaluation, selector: EdgeSelector, chamfer: bool
) -> tuple[BodyShape, list[Edge]]:
    """The body the feature would modify, and the edges *selector* takes on it.

    As the build does (``geometry.features.modify._edges_target``): a rule or
    predicate acts on the ACTIVE body of a multi-body part, and picked edges on
    the body that owns them, which here is the first body (active first, then
    tree order) on which every pick resolves. A single-body part has one
    candidate. Raises the last candidate's resolution error when none takes.
    """
    bodies = evaluation.bodies
    whole = evaluation.body
    assert whole is not None, "callers gate on a body"
    active = evaluation.active_body_id
    if len(bodies) <= 1 or active is None or active not in bodies:
        candidates = [whole]
    elif isinstance(selector, PickedEdgesSelector):
        candidates = [bodies[active], *(b for k, b in bodies.items() if k != active)]
    else:
        candidates = [bodies[active]]
    is_rule = isinstance(selector, FeatureEdgesSelector | BetweenEdgesSelector)
    for position, body in enumerate(candidates):
        try:
            chosen = select_edges(
                body,
                selector,
                face_names=evaluation.face_names(body),
                owners=evaluation.face_owners(body) if is_rule else (),
                chamfer=chamfer,
            )
        except (SubshapeUnresolvedError, SubshapeAmbiguousError):
            if position == len(candidates) - 1:
                raise
            continue
        return body, chosen
    raise AssertionError("unreachable: the last candidate returns or raises")
