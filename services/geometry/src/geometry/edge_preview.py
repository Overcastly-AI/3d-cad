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

from loft_wire.edge_preview import EdgePreviewRequest, EdgePreviewResult, PreviewEdge
from loft_wire.features import (
    BetweenEdgesSelector,
    FeatureEdgesSelector,
)

from geometry.faults import unexpected_query_failure
from geometry.features import evaluate_tree, tree_no_body_error
from geometry.features.modify import rule_no_edges_warning
from geometry.kernel import (
    NoEdgesSelectedError,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    select_edges,
)
from geometry.kernel.edge_rules import RuleFaceSetUnavailableError, edge_positions
from geometry.kernel.fillet_guard import tangent_chain
from geometry.kernel.overlay import edge_polyline


def evaluate_edge_preview(request: EdgePreviewRequest) -> EdgePreviewResult:
    """The edges ``request.edges`` takes on ``request.tree``'s last-good body.

    A selector that cannot be resolved is a 200 carrying ``error`` (the dialog
    shows it in place); a rule that finds nothing carries the feature's own
    ``rule_no_edges`` warning. A tree with no body is the overlay's 422
    ``tree_overlay_failed``; an unexpected kernel raise a 422
    ``edge_preview_failed``.
    """
    evaluation = evaluate_tree(request.tree)
    body = evaluation.body
    if body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_overlay_failed", action="preview"
        )
    selector = request.edges
    try:
        is_rule = isinstance(selector, FeatureEdgesSelector | BetweenEdgesSelector)
        try:
            chosen = select_edges(
                body,
                selector,
                face_names=evaluation.face_names(),
                owners=evaluation.face_owners() if is_rule else (),
                chamfer=request.chamfer,
            )
        except (
            NoEdgesSelectedError,
            SubshapeUnresolvedError,
            SubshapeAmbiguousError,
            RuleFaceSetUnavailableError,
        ) as exc:
            return EdgePreviewResult(edges=[], error=str(exc))
        if not chosen:
            verb = "bevel" if request.chamfer else "round"
            return EdgePreviewResult(edges=[], warning=rule_no_edges_warning(verb))
        named = sorted(set(edge_positions(body, chosen)))
        chain = tangent_chain(body, chosen, chamfer=request.chamfer)
        chained = sorted(set(edge_positions(body, chain)) - set(named))
        edges = body.edges()
        deflection = request.tree.linear_deflection
        return EdgePreviewResult(
            edges=[
                PreviewEdge(
                    index=i,
                    polyline=edge_polyline(edges[i], deflection),
                    chained=i in chained,
                )
                for i in [*named, *chained]
                if i >= 0
            ]
        )
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="edge_preview_failed", action="edge preview"
        ) from exc
