"""Fitted splines: the sketch form of a curve that is no line or arc.

A drafted corner fillet meets a flat rim in an ELLIPSE, a blend in a B-spline,
and the offset of either is neither. Such a curve is held by a
:class:`~loft_wire.sketch.SketchSpline` with ``tangents``: points ON the curve
plus its two end directions (SKETCH-PROJECT-SPLINE). This module fits one and
evaluates it. Pure 2D float math: no kernel types, no solver.

**The curve** a fitted spline stands for is fixed here, and the kernel builds
the same one (:func:`geometry.kernel.extrude.entity_edges`): the C2 cubic
spline through the points, parametrised by chord length, whose end derivatives
are the UNIT end tangents. (A spline without tangents keeps its own, older
definition: OCCT's free-ended interpolant.)

**The tolerance.** :func:`fit_curve` adds points until the spline lies within
:data:`FIT_TOL_MM` of the curve everywhere between them. That is OCCT's own
``Precision::Confusion``: two curves that close are one curve to the kernel, so
a lip drawn on a projected rim meets the rim without a sliver. A curve that has
not got there at :data:`MAX_POINTS` (one with kinks in its curvature) is
accepted within :data:`LOOSE_TOL_MM`, a tenth of the profile wire tolerance,
and refused beyond it. Never an arc that is nearly right.
"""

import itertools
import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from loft_wire.sketch import (
    Point2D,
    SketchConstraint,
    SketchDefinition,
    SketchSpline,
)

#: A fitted spline lies this close to its curve (mm): OCCT's confusion.
FIT_TOL_MM = 1e-7
#: The worst accepted fit at :data:`MAX_POINTS` (mm).
LOOSE_TOL_MM = 1e-5
#: The most fit points a fit uses (the wire allows 500).
MAX_POINTS = 480
#: Where in each span the fit is measured (a cubic's error peaks mid-span).
_CHECK_AT = (0.25, 0.5, 0.75)
#: Below this a direction is no direction.
_TINY = 1e-12

Vec = tuple[float, float]
#: ``t`` in [0, 1] -> (point, derivative with respect to ``t``).
CurveFn = Callable[[float], tuple[Vec, Vec]]


def unit(v: Vec) -> Vec | None:
    length = math.hypot(*v)
    return None if length <= _TINY else (v[0] / length, v[1] / length)


def chord_parameters(points: Sequence[Vec]) -> list[float]:
    """The spline's knots: accumulated chord length from the first point."""
    out = [0.0]
    for p, q in itertools.pairwise(points):
        out.append(out[-1] + math.dist(p, q))
    return out


@dataclass(frozen=True)
class FittedSpline:
    """The curve of a tangent-ended spline: Hermite spans between its knots."""

    points: list[Vec]
    slopes: list[Vec]
    knots: list[float]

    @staticmethod
    def through(points: Sequence[Vec], start: Vec, end: Vec) -> "FittedSpline":
        """The C2 cubic through *points* leaving along *start*, arriving along
        *end* (both made unit). Points must be distinct from the next."""
        first, last = unit(start), unit(end)
        if first is None or last is None:
            raise ValueError("A spline's end tangent has no direction")
        knots = chord_parameters(points)
        steps = [b - a for a, b in itertools.pairwise(knots)]
        if min(steps) <= _TINY:
            raise ValueError("Two consecutive fit points coincide")
        n = len(points)
        # The slopes m solve the C2 conditions, a tridiagonal system.
        upper = [0.0] * n
        rhs: list[Vec] = [first] * n
        for i in range(1, n - 1):
            h0, h1 = steps[i - 1], steps[i]
            pivot = 2.0 * (h0 + h1) - h1 * upper[i - 1]
            upper[i] = h0 / pivot
            d = [
                3.0
                * (
                    h1 * (points[i][k] - points[i - 1][k]) / h0
                    + h0 * (points[i + 1][k] - points[i][k]) / h1
                )
                for k in (0, 1)
            ]
            rhs[i] = (
                (d[0] - h1 * rhs[i - 1][0]) / pivot,
                (d[1] - h1 * rhs[i - 1][1]) / pivot,
            )
        slopes: list[Vec] = [last] * n
        slopes[0] = first
        for i in range(n - 2, 0, -1):
            slopes[i] = (
                rhs[i][0] - upper[i] * slopes[i + 1][0],
                rhs[i][1] - upper[i] * slopes[i + 1][1],
            )
        return FittedSpline(list(points), slopes, knots)

    def span(self, i: int, s: float) -> tuple[Vec, Vec]:
        """Point and derivative (by chord length) at fraction *s* of span *i*."""
        h = self.knots[i + 1] - self.knots[i]
        p, q = self.points[i], self.points[i + 1]
        m, n = self.slopes[i], self.slopes[i + 1]
        r = 1.0 - s
        a, b = r * r * (1.0 + 2.0 * s), s * s * (3.0 - 2.0 * s)
        c, d = h * s * r * r, -h * s * s * r
        da, dc, dd = 6.0 * s * (s - 1.0) / h, r * (1.0 - 3.0 * s), s * (3.0 * s - 2.0)
        return (
            (
                a * p[0] + b * q[0] + c * m[0] + d * n[0],
                a * p[1] + b * q[1] + c * m[1] + d * n[1],
            ),
            (
                da * (p[0] - q[0]) + dc * m[0] + dd * n[0],
                da * (p[1] - q[1]) + dc * m[1] + dd * n[1],
            ),
        )

    def at(self, t: float) -> tuple[Vec, Vec]:
        """:data:`CurveFn` over the whole curve, spans equally weighted."""
        spans = len(self.points) - 1
        i = min(int(t * spans), spans - 1)
        point, slope = self.span(i, t * spans - i)
        k = spans * (self.knots[i + 1] - self.knots[i])
        return point, (slope[0] * k, slope[1] * k)


def _distance_to(curve: CurveFn, at: Vec, t: float) -> float:
    """How far *at* lies from *curve* near parameter *t*: one Newton step to
    its foot, then the offset across the curve there."""
    c, d = curve(t)
    speed2 = d[0] * d[0] + d[1] * d[1]
    if speed2 <= _TINY:
        return math.inf
    step = ((at[0] - c[0]) * d[0] + (at[1] - c[1]) * d[1]) / speed2
    c, d = curve(min(1.0, max(0.0, t + step)))
    across = d[0] * (at[1] - c[1]) - d[1] * (at[0] - c[0])
    return abs(across) / max(math.hypot(*d), _TINY)


def fit_curve(curve: CurveFn) -> tuple[list[Vec], tuple[Vec, Vec]] | None:
    """Fit points and unit end tangents of a spline within tolerance of
    *curve*, or ``None`` when none is (a kink, a vanishing end direction).

    The point count grows, by what a cubic's fourth-order error asks for,
    until the fit is within :data:`FIT_TOL_MM`; a pure function of the curve,
    so a rebuild that leaves the curve alone leaves the points alone.
    """
    start, end = unit(curve(0.0)[1]), unit(curve(1.0)[1])
    if start is None or end is None:
        return None
    count = 9
    while True:
        points = [curve(i / (count - 1))[0] for i in range(count)]
        try:
            spline = FittedSpline.through(points, start, end)
        except ValueError:
            return None
        worst = max(
            _distance_to(curve, spline.span(i, s)[0], (i + s) / (count - 1))
            for i in range(count - 1)
            for s in _CHECK_AT
        )
        if worst <= FIT_TOL_MM or (count == MAX_POINTS and worst <= LOOSE_TOL_MM):
            return points, (start, end)
        if count == MAX_POINTS:
            return None
        grow = min(max(1.05 * (worst / FIT_TOL_MM) ** 0.25, 1.1), 4.0)
        count = min(MAX_POINTS, math.ceil(count * grow))


def fitted(entity: SketchSpline) -> FittedSpline | None:
    """The curve of a spline that carries tangents; ``None`` for one without
    (its curve is OCCT's free-ended interpolant, not this module's)."""
    if entity.tangents is None:
        return None
    start, end = entity.tangents
    return FittedSpline.through(
        [(p.x, p.y) for p in entity.points], (start.x, start.y), (end.x, end.y)
    )


def spline_fields(
    points: Sequence[Vec], tangents: tuple[Vec, Vec]
) -> dict[str, object]:
    """``model_copy`` update for a fitted spline's geometry."""
    return {
        "points": [Point2D(x=x, y=y) for x, y in points],
        "tangents": [Point2D(x=x, y=y) for x, y in tangents],
    }


def with_fit_names(sketch: SketchDefinition) -> SketchDefinition:
    """*sketch* with every constraint on a fitted spline's ``start`` / ``end``
    naming that fit point (``fit0``, ``fitN``) instead.

    Only a spline with ``tangents`` has those names; a drawn one is addressed by
    ``fitN`` alone, as the wire says. A fitted one gains and loses points as its
    edge changes, so a constraint names its ends and only the solve, here, says
    which points they are. The same object when no constraint does.
    """
    last = {
        e.id: len(e.points) - 1
        for e in sketch.entities
        if isinstance(e, SketchSpline) and e.tangents is not None
    }
    if not last:
        return sketch

    def renamed(constraint: SketchConstraint) -> SketchConstraint:
        update: dict[str, object] = {}
        for field in ("a", "b", "point"):
            ref = getattr(constraint, field, None)
            index = last.get(getattr(ref, "entity", ""))
            if index is None or ref is None or ref.point not in ("start", "end"):
                continue
            name = "fit0" if ref.point == "start" else f"fit{index}"
            update[field] = ref.model_copy(update={"point": name})
        return constraint.model_copy(update=update) if update else constraint

    constraints = [renamed(c) for c in sketch.constraints]
    if all(a is b for a, b in zip(constraints, sketch.constraints, strict=True)):
        return sketch
    return sketch.model_copy(update={"constraints": constraints})
