"""Zero is written without a sign, in the mesh and in STEP.

OCCT keeps ``-0.`` and ``0.`` apart, and which of the two a coordinate holds says
how it was computed, not where it is: a fillet rewrites ``-0.`` as ``0.`` on faces
it does not touch (RESEARCH §15f). So two builds of one body could differ in bytes
where no number differs. Both writers therefore write ``0``. No other value is
touched, and the body itself is not either.

STEP is changed in the writer's own entities, not in its text, because OCCT wraps
the lines of a long statement by their length: taking the sign out afterwards
would leave the line breaks where the sign had put them.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import math
import re

import numpy as np
from OCP.StepData import StepData_StepModel
from OCP.StepGeom import (
    StepGeom_BSplineCurveWithKnots,
    StepGeom_BSplineCurveWithKnotsAndRationalBSplineCurve,
    StepGeom_BSplineSurfaceWithKnots,
    StepGeom_BSplineSurfaceWithKnotsAndRationalBSplineSurface,
    StepGeom_CartesianPoint,
    StepGeom_Direction,
)
from OCP.TColStd import TColStd_HArray1OfReal

_CURVES_WITH_KNOTS = (
    StepGeom_BSplineCurveWithKnots,
    StepGeom_BSplineCurveWithKnotsAndRationalBSplineCurve,
)
_SURFACES_WITH_KNOTS = (
    StepGeom_BSplineSurfaceWithKnots,
    StepGeom_BSplineSurfaceWithKnotsAndRationalBSplineSurface,
)

#: An accessor's bounds in the glTF JSON, and a negative zero among them.
_BOUNDS_RE = re.compile(rb'"(?:min|max)":\[[^\]]*\]')
_NEGATIVE_ZERO_RE = re.compile(rb"(?<=[\[,])-(?=0(?:\.0*)?[,\]])")


def unsign_zeros(values: np.ndarray) -> None:
    """Turn every ``-0.0`` of the float array *values* into ``0.0``, in place."""
    values += 0.0  # IEEE 754: -0.0 + 0.0 is 0.0, and x + 0.0 is x


def unsign_json_bounds(json_chunk: bytes) -> bytes:
    """*json_chunk* with no ``-0`` in an accessor's ``min`` or ``max``. The sign
    becomes a space, so the chunk keeps its length."""
    return _BOUNDS_RE.sub(
        lambda bounds: _NEGATIVE_ZERO_RE.sub(b" ", bounds.group()), json_chunk
    )


def unsign_step_model(model: StepData_StepModel) -> None:
    """Turn every ``-0.`` in *model*'s points, directions and knots into ``0.``."""
    for index in range(1, model.NbEntities() + 1):
        entity = model.Value(index)
        if isinstance(entity, StepGeom_CartesianPoint):
            # By value: ``Coordinates()`` is a copy, and raises for a 2D point.
            numbers = [
                entity.CoordinatesValue(place)
                for place in range(1, entity.NbCoordinates() + 1)
            ]
            if not any(map(_is_negative_zero, numbers)):
                continue
            numbers = [number + 0.0 for number in numbers]
            if len(numbers) == 3:
                entity.Init3D(entity.Name(), *numbers)
            elif len(numbers) == 2:
                entity.Init2D(entity.Name(), *numbers)
        elif isinstance(entity, StepGeom_Direction):
            _unsign_array(entity.DirectionRatios())
        elif isinstance(entity, _CURVES_WITH_KNOTS):
            _unsign_array(entity.Knots())
        elif isinstance(entity, _SURFACES_WITH_KNOTS):
            _unsign_array(entity.UKnots())
            _unsign_array(entity.VKnots())


def _unsign_array(numbers: TColStd_HArray1OfReal) -> None:
    for place in range(numbers.Lower(), numbers.Upper() + 1):
        if _is_negative_zero(numbers.Value(place)):
            numbers.SetValue(place, 0.0)


def _is_negative_zero(value: float) -> bool:
    return value == 0.0 and math.copysign(1.0, value) < 0.0
