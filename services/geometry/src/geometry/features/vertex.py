"""A picked model vertex: one end of a picked edge, found again on a rebuild.

Shared by a 3D sketch's attached points and a hole drilled up to a vertex.
"""

import uuid

from build123d import Vector
from loft_wire.features import FeatureError
from loft_wire.sketch_3d import Sketch3DVertexSnap

from geometry.features.state import EvaluationState
from geometry.kernel.edges import resolve_edge_durable
from geometry.kernel.faces import SubshapeAmbiguousError, SubshapeUnresolvedError


def resolve_vertex(
    vertex: Sketch3DVertexSnap,
    state: EvaluationState,
    body_id: uuid.UUID,
    *,
    lost: str,
) -> Vector | FeatureError:
    """Where *vertex* is today on body *body_id*. *lost* opens the message when its
    edge cannot be found (``subshape_unresolved`` / ``subshape_ambiguous``)."""
    signature = vertex.edge.selector.signature
    try:
        resolved = resolve_edge_durable(
            state.bodies[body_id],
            signature,
            tally=state.subshape_tally,
            face_names=state.body_face_names(body_id),
        )
    except (SubshapeUnresolvedError, SubshapeAmbiguousError) as exc:
        code = (
            "subshape_ambiguous"
            if isinstance(exc, SubshapeAmbiguousError)
            else "subshape_unresolved"
        )
        return FeatureError(
            code=code,
            message=f"{lost} {exc}",
            upstream_feature_id=vertex.edge.feature_id,
        )
    # The end AS PICKED: whichever end of the edge today is nearer the
    # signature's end_a is ``a`` (the pipe's sense rule), the other is ``b``.
    a = Vector(signature.end_a.x, signature.end_a.y, signature.end_a.z)
    ends = [resolved.edge.position_at(0), resolved.edge.position_at(1)]
    if (ends[1] - a).length < (ends[0] - a).length:
        ends.reverse()
    return ends[0] if vertex.end == "a" else ends[1]
