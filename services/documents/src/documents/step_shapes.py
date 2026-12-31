"""``GET /parts/{id}/features/{feature_id}/shape-request``: what geometry needs to
show the shape before one step (:mod:`loft_wire.step_shapes`). A read.

The tree is the one the open part is evaluated with, so geometry finds what it has
cached for it. A step past the rollback bar is not in that tree: it gets the whole
one, and the stored bar stays where it is.
"""

# Underscore names are private to the documents package, not to one module.
# pyright: reportPrivateUsage=false

import uuid

from fastapi import APIRouter
from loft_wire.features import EvaluateTreeRequest
from loft_wire.step_shapes import StepShapeRequest
from py_kit.db import SessionDep
from py_kit.errors import NotFoundError

from documents.expansion import off_loop
from documents.feature_expressions import evaluation_features
from documents.features import _bar_index, _get_feature, _ordered_features
from documents.parts import Principal, get_owned_part

router = APIRouter(prefix="/api/v1/parts", tags=["features"])


@router.get("/{part_id}/features/{feature_id}/shape-request")
async def get_step_shape_request(
    part_id: uuid.UUID, feature_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> StepShapeRequest:
    """The tree and where in it the step is (404 for unknown/foreign ids)."""
    part = await get_owned_part(session, owner_id, part_id)
    step = await _get_feature(session, part, feature_id)
    rows = await _ordered_features(session, part.id)
    bar = _bar_index(part, rows)
    if bar is not None and step.order_index <= bar:
        rows = [row for row in rows if row.order_index <= bar]
    # The rows were read after the step: it may have been deleted in between.
    at = next((i for i, row in enumerate(rows) if row.id == step.id), None)
    if at is None:
        raise NotFoundError("Feature not found.", code="feature_not_found")
    starts: dict[uuid.UUID, int] = {}
    features = await off_loop(evaluation_features, part, rows, None, starts)
    # A custom feature is its members, so it ends where the next row begins.
    following = rows[at + 1 : at + 2]
    return StepShapeRequest(
        tree=EvaluateTreeRequest(
            part_id=part.id, tree_version=part.tree_version, features=features
        ),
        start=starts[step.id],
        end=starts[following[0].id] if following else len(features),
    )
