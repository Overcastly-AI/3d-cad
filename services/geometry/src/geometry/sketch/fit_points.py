"""Which spline fit points a sketch's constraints address.

Moved out of :mod:`geometry.sketch.planegcs_solver` unchanged (FILE-SIZE-
RATCHET, SKETCH-OFFSET-CHAIN): only the fit points some constraint names enter
the solver, so an unconstrained spline stays fixed geometry.
"""

from typing import assert_never

from loft_wire.sketch import spline_fit_index

from geometry.sketch.schemas import (
    AngleConstraint,
    CoincidentConstraint,
    CollinearConstraint,
    ConcentricConstraint,
    DiameterConstraint,
    DistanceConstraint,
    EntityPointRef,
    EqualConstraint,
    FixedConstraint,
    HorizontalConstraint,
    MidpointConstraint,
    OffsetConstraint,
    ParallelConstraint,
    PerpendicularConstraint,
    PointDistanceConstraint,
    PointLineDistanceConstraint,
    RadiusConstraint,
    SketchConstraint,
    SymmetricConstraint,
    SymmetricLinesConstraint,
    TangentConstraint,
    VerticalConstraint,
)


def constraint_point_refs(constraint: SketchConstraint) -> tuple[EntityPointRef, ...]:
    """The ``EntityPointRef``s a constraint carries (empty for entity-only ones).

    Only these three constraint kinds address individual points; the rest relate
    whole entities by id. Used to discover which spline fit points a sketch
    actually constrains (so only *those* enter the solver — an unconstrained
    fit point contributes no DOF, matching the pre-v1.1 pass-through).

    The entity-only kinds are enumerated EXPLICITLY (not a ``case _`` wildcard)
    with an ``assert_never`` tail: if a future constraint kind grows an
    ``EntityPointRef``, pyright fails here until it is classified, rather than a
    wildcard silently dropping its point refs (whose fit points would then never
    register and the valid constraint would surface a misleading error).
    """
    match constraint:
        case CoincidentConstraint(b_sharp=str()):
            return (constraint.a,)
        case CoincidentConstraint() | SymmetricConstraint():
            return (constraint.a, constraint.b)
        case FixedConstraint() | MidpointConstraint() | PointLineDistanceConstraint():
            return (constraint.point,)
        case PointDistanceConstraint():
            return (constraint.a, constraint.b)
        case (
            HorizontalConstraint()
            | VerticalConstraint()
            | DistanceConstraint()
            | RadiusConstraint()
            | DiameterConstraint()
            | AngleConstraint()
            | ParallelConstraint()
            | PerpendicularConstraint()
            | TangentConstraint()
            | EqualConstraint()
            | ConcentricConstraint()
            | CollinearConstraint()
            | SymmetricLinesConstraint()
            | OffsetConstraint()
        ):
            return ()
        case _:
            assert_never(constraint)


def referenced_fit_points(constraints: list[SketchConstraint]) -> set[tuple[str, str]]:
    """``(entity_id, "fitN")`` pairs some constraint references, in the sketch.

    A fit reference to a NON-spline entity (or an out-of-range index) is still
    collected here; it simply never matches a registered spline fit point and so
    surfaces later as a clean malformed-reference error at constraint time.
    """
    referenced: set[tuple[str, str]] = set()
    for constraint in constraints:
        for ref in constraint_point_refs(constraint):
            if spline_fit_index(ref.point) is not None:
                referenced.add((ref.entity, ref.point))
    return referenced
