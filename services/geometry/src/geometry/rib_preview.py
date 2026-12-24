"""Stateless rib preview: the material a Rib or Web would add (RIB-WEB).

Recomputes the tree and builds the rib with :func:`geometry.features.rib.grow_rib`,
the road the feature takes, so what the dialog draws is what Create builds and a
refusal reads the same in both. See :mod:`loft_wire.rib_preview`.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from build123d import Solid
from loft_wire.features import FeatureError
from loft_wire.rib_preview import RibPreviewRequest, RibPreviewResult
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy

from geometry.faults import unexpected_query_failure
from geometry.features import evaluate_tree, tree_no_body_error
from geometry.features.rib import grow_rib
from geometry.kernel.healing import shape_volume
from geometry.kernel.overlay import edge_polyline
from geometry.kernel.seams import seam_map
from geometry.kernel.tessellate import ANGULAR_DEFLECTION


def evaluate_rib_preview(request: RibPreviewRequest) -> RibPreviewResult:
    """The rib ``request.params`` adds to ``request.tree``'s last-good body.

    A refusal is a 200 carrying the feature's typed ``error``. A tree with no
    body is the overlay's 422 ``tree_overlay_failed``; an unexpected kernel
    raise a 422 ``rib_preview_failed``.
    """
    # The evaluation is held until the end: it owns every shape used below.
    evaluation = evaluate_tree(request.tree)
    if evaluation.body is None:
        raise tree_no_body_error(
            evaluation.result, code="tree_overlay_failed", action="preview"
        )
    active = evaluation.active_body_id
    body = evaluation.bodies.get(active) if active is not None else None
    sketch = request.params.profile.feature_id
    plane = evaluation.sketch_planes.get(sketch)
    solved = evaluation.solved_sketches.get(sketch)
    if plane is None or solved is None:
        return _refused(
            FeatureError(
                code="reference_unresolved",
                message="The rib's sketch is missing or did not solve.",
                upstream_feature_id=sketch,
            )
        )
    try:
        grown = grow_rib(
            plane,
            solved.entities,
            request.params,
            body,
            lambda: 0.0 if body is None else shape_volume(body),
        )
        if isinstance(grown, FeatureError):
            return _refused(grown)
        tool, _ = grown
        return _drawn(tool.solids, request.tree.linear_deflection)
    except Exception as exc:
        raise unexpected_query_failure(
            exc, code="rib_preview_failed", action="rib preview"
        ) from exc


def _refused(error: FeatureError) -> RibPreviewResult:
    return RibPreviewResult(triangles=[], edges=[], volume_mm3=0.0, error=error)


def _drawn(solids: list[Solid], deflection: float) -> RibPreviewResult:
    result = RibPreviewResult(triangles=[], edges=[], volume_mm3=0.0)
    for solid in solids:
        # A copy: the trimmed rib shares faces with the body it was cut by, and
        # meshing those would leave triangles on a body the rebuild cache keeps.
        own = Solid(BRepBuilderAPI_Copy(solid.wrapped, True, False).Shape())
        points, triangles = own.tessellate(deflection, ANGULAR_DEFLECTION)
        for triangle in triangles:
            for corner in triangle:
                result.triangles.extend(tuple(points[corner]))
        seams = seam_map(own)
        result.edges.extend(
            edge_polyline(edge, deflection)
            for edge in own.edges()
            if not seams.Contains(edge.wrapped)
        )
        result.volume_mm3 += shape_volume(own)
    return result
