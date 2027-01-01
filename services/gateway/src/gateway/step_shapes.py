"""``GET /api/v1/parts/{id}/features/{feature_id}/shape``: the part before one step
of the timeline, and what the step added and cut (:mod:`loft_wire.step_shapes`).

Documents answers first, for the caller, so a part that is not theirs is the uniform
404 and geometry never hears of it. Geometry then answers from its cache, or once
nobody models. The call is given up as soon as the browser leaves, which is how a
pointer that moves on cancels it. Its rate limit is its own: running along a long
strip must not spend what rebuilds are allowed.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, status
from loft_wire.step_shapes import (
    STEP_SHAPE_SOLIDS_DESCRIPTION,
    StepShape,
    StepShapeRequest,
)

from gateway.affinity import forward_geometry
from gateway.auth import CurrentUser
from gateway.droppable import unless_gone
from gateway.parts import forward_documents
from gateway.ratelimit import rate_limited
from gateway.upstream import raise_upstream_error

router = APIRouter(prefix="/api/v1/parts", tags=["features"])

#: Requests per rate-limit window: two passes over a 300-step strip.
STEP_SHAPE_RATE_LIMIT_REQUESTS = 600

STEP_SHAPE_RATE_LIMIT = rate_limited("step_shape", limit=STEP_SHAPE_RATE_LIMIT_REQUESTS)


@router.get(
    "/{part_id}/features/{feature_id}/shape", dependencies=[STEP_SHAPE_RATE_LIMIT]
)
async def step_shape(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    user: CurrentUser,
    http_request: Request,
    solids: Annotated[bool, Query(description=STEP_SHAPE_SOLIDS_DESCRIPTION)] = False,
) -> StepShape:
    """The shape before one step of the caller's part, and what the step changed.

    A read: the rollback bar, the part and its undo history stay as they are, and a
    step past the bar is answered too. Answers 503 with ``Retry-After`` when the
    worker had no idle moment, which says nothing about the part.
    """

    async def ask() -> StepShape:
        upstream = await forward_documents(
            http_request,
            user,
            "GET",
            f"/api/v1/parts/{part_id}/features/{feature_id}/shape-request",
        )
        if upstream.status_code != status.HTTP_200_OK:
            raise_upstream_error(upstream, service="Documents")
        request = StepShapeRequest.model_validate_json(upstream.content)
        made = await forward_geometry(
            http_request,
            str(user.id),
            "POST",
            "/api/v1/step-shape",
            service="Geometry",
            json_content=request.model_copy(
                update={"solids": solids}
            ).model_dump_json(),
        )
        if made.status_code != status.HTTP_200_OK:
            raise_upstream_error(made, service="Geometry")
        return StepShape.model_validate_json(made.content)

    return await unless_gone(http_request, ask)
