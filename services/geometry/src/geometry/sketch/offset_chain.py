"""Associative chain offset (SKETCH-OFFSET-CHAIN): SolidWorks' Offset Entities,
Fusion 360's Offset.

An :class:`~loft_wire.sketch.OffsetConstraint` names an ordered chain of lines,
arcs and circles and one offset curve per chain curve. This module is the one
computation behind the Offset tool's preview, its commit and every solve:

- :func:`chain_from_seed`: the chain a click selects (every curve joined end to
  end to the clicked one, stopping where three or more ends meet).
- :func:`offset_curves`: the offset of an ordered chain, exact and closed form.
- :func:`place_offsets`: every offset constraint of a sketch applied to its
  current geometry, with a status each (a sick one keeps its stored curves).
- :func:`solve_with_offsets`: the solve wrapper. Offset curves are held fixed by
  the solver (like projected ones); they are placed from the chain before the
  solve and again after it, until the chain stops moving.

Joins follow SolidWorks and Fusion 360 (RESEARCH, SKETCH-OFFSET-CHAIN): where
two curves meet tangent their offsets still meet; at a sharp corner both
offsets are extended or trimmed to the point where their supports cross (the
crossing nearest the two loose ends), so a rectangle offsets to a rectangle and
an arc to a concentric arc. A fitted spline (a projected ellipse or B-spline)
offsets to a fitted spline within :data:`~geometry.sketch.fitted_spline.FIT_TOL_MM`
of its true offset; it joins its neighbours only where they are tangent. Pure 2D
float math: no kernel types, no solver.
"""

import itertools
import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from loft_wire.sketch import (
    OffsetConstraint,
    Point2D,
    SketchArc,
    SketchCircle,
    SketchConstraint,
    SketchDefinition,
    SketchEntity,
    SketchLine,
    SketchOffsetReason,
    SketchOffsetStatus,
    SketchSpline,
    SolvedSketch,
)

from geometry.sketch.expression import evaluate_driving_dimensions
from geometry.sketch.fitted_spline import (
    CurveFn,
    FittedSpline,
    fit_curve,
    fitted,
    spline_fields,
    unit,
)
from geometry.sketch.solver import SketchDefinitionError

#: Two curve ends this close are joined (the profile wire tolerance, 1e-4 mm,
#: so a chain is exactly what a profile would stitch).
JOIN_TOL_MM = 1e-4
#: Two offset ends this close already meet: a tangent join, left as computed.
TANGENT_TOL_MM = 1e-7
#: Below this an offset segment or radius has collapsed.
COLLAPSE_TOL_MM = 1e-9
#: An offset curve that moved less than this between passes has settled.
SETTLED_TOL_MM = 1e-9
#: Solve passes before an offset whose chain keeps moving is ``not_converged``.
MAX_PASSES = 4

_P = tuple[float, float]
Curve = SketchLine | SketchArc | SketchCircle | SketchSpline
#: A chain curve with two ends.
_Open = SketchLine | SketchArc | SketchSpline


class OffsetFailure(Exception):
    """An offset cannot be built; ``reason`` is the status reason."""

    def __init__(self, reason: SketchOffsetReason) -> None:
        super().__init__(reason)
        self.reason: SketchOffsetReason = reason


@dataclass(frozen=True)
class _Seg:
    """One chain curve as traversed: ``a`` to ``b``; an arc's ``ccw`` is
    whether the traversal runs counter-clockwise (its stored direction)."""

    curve: Curve
    a: _P
    b: _P
    ccw: bool


def _xy(p: Point2D) -> _P:
    return (p.x, p.y)


def _pt(p: _P) -> Point2D:
    return Point2D(x=p[0], y=p[1])


def _near(p: _P, q: _P, tol: float = JOIN_TOL_MM) -> bool:
    return math.dist(p, q) <= tol


def _ends(curve: Curve) -> tuple[_P, _P] | None:
    if isinstance(curve, SketchCircle):
        return None
    if isinstance(curve, SketchSpline):
        return _xy(curve.points[0]), _xy(curve.points[-1])
    return _xy(curve.start), _xy(curve.end)


def _open_ends(curve: _Open) -> tuple[_P, _P]:
    ends = _ends(curve)
    assert ends is not None
    return ends


# ---------------------------------------------------------------------------
# Chains
# ---------------------------------------------------------------------------


def _curve(entity: SketchEntity | None) -> Curve:
    if isinstance(entity, SketchSpline) and entity.tangents is not None:
        return entity
    if not isinstance(entity, SketchLine | SketchArc | SketchCircle):
        raise OffsetFailure("unsupported")
    return entity


def _orient(curves: Sequence[Curve]) -> tuple[list[_Seg], bool]:
    """The chain traversed in order, and whether it is closed."""
    if len(curves) == 1:
        only = curves[0]
        if isinstance(only, SketchCircle):
            return [], True
        a, b = _ends(only) or ((0.0, 0.0), (0.0, 0.0))
        # A closed spline (a tilted hole's ellipse) is a loop by itself.
        loop = isinstance(only, SketchSpline) and _near(a, b)
        return [_Seg(only, a, b, True)], loop
    segs: list[_Seg] = []
    first = _ends(curves[0])
    second = _ends(curves[1])
    if first is None or second is None:
        raise OffsetFailure("not_a_chain")
    start, end = first
    forward = any(_near(end, q) for q in second)
    if not forward and not any(_near(start, q) for q in second):
        raise OffsetFailure("not_a_chain")
    at = end if forward else start
    segs.append(_Seg(curves[0], start if forward else end, at, forward))
    for curve in curves[1:]:
        ends = _ends(curve)
        if ends is None:
            raise OffsetFailure("not_a_chain")
        s, e = ends
        if _near(s, at):
            segs.append(_Seg(curve, s, e, True))
            at = e
        elif _near(e, at):
            segs.append(_Seg(curve, e, s, False))
            at = s
        else:
            raise OffsetFailure("not_a_chain")
    return segs, _near(at, segs[0].a)


def _sweep(arc: SketchArc) -> float:
    """The arc's counter-clockwise sweep from start to end, in (0, 2pi]."""
    a0 = math.atan2(arc.start.y - arc.center.y, arc.start.x - arc.center.x)
    a1 = math.atan2(arc.end.y - arc.center.y, arc.end.x - arc.center.x)
    sweep = (a1 - a0) % math.tau
    return sweep if sweep > 0.0 else math.tau


def _signed_area(segs: Sequence[_Seg]) -> float:
    """Shoelace over the chords plus each arc's circular segment."""
    area = 0.0
    for seg in segs:
        area += 0.5 * (seg.a[0] * seg.b[1] - seg.b[0] * seg.a[1])
        if isinstance(seg.curve, SketchArc):
            r = math.dist(_xy(seg.curve.start), _xy(seg.curve.center))
            phi = _sweep(seg.curve) * (1.0 if seg.ccw else -1.0)
            area += 0.5 * r * r * (phi - math.sin(phi))
        elif isinstance(seg.curve, SketchSpline):
            # The polygon of its fit points, dense enough to give the sign.
            pts = [_xy(p) for p in seg.curve.points]
            pts = pts if seg.ccw else pts[::-1]
            area += 0.5 * sum(
                p[0] * q[1] - q[0] * p[1] for p, q in itertools.pairwise([*pts, pts[0]])
            )
    return area


def chain_from_seed(
    entities: Sequence[SketchEntity], seed: str, *, chain: bool = True
) -> list[str]:
    """The chain a click on *seed* selects, in chain order, *seed* first when
    the chain is closed and traversed in *seed*'s own direction.

    Curves of *seed*'s construction flag only; a junction where three or more
    ends meet stops the chain (SolidWorks' "Select chain" stops at a branch).
    """
    by_id = {e.id: e for e in entities}
    root = _curve(by_id.get(seed))
    if not chain or isinstance(root, SketchCircle):
        return [seed]
    pool = [
        e
        for e in entities
        if isinstance(e, _Open)
        and e.construction == root.construction
        and not (isinstance(e, SketchSpline) and e.tangents is None)
    ]

    def touching(p: _P) -> list[tuple[str, bool]]:
        """(curve id, touches at its start) for every curve end at *p*."""
        out: list[tuple[str, bool]] = []
        for e in pool:
            s, t = _open_ends(e)
            if _near(s, p):
                out.append((e.id, True))
            if _near(t, p):
                out.append((e.id, False))
        return out

    def walk(at: _P) -> tuple[list[str], bool]:
        """The curves joined on from *at*, and whether they lead back to
        *seed* (a closed chain)."""
        run: list[str] = []
        came = seed
        while True:
            ends = [(i, s) for i, s in touching(at) if i != came]
            if len(ends) != 1 or len(touching(at)) != 2:
                return run, False
            nid, at_start = ends[0]
            if nid == seed:
                return run, True
            if nid in run:
                return run, False
            run.append(nid)
            nxt = by_id[nid]
            assert isinstance(nxt, _Open)
            at = _open_ends(nxt)[1 if at_start else 0]
            came = nid

    assert isinstance(root, _Open)
    start, end = _open_ends(root)
    if _near(start, end):  # closed on itself
        return [seed]
    ahead, closed = walk(end)
    if closed:
        return [seed, *ahead]
    behind, _ = walk(start)
    return [*reversed(behind), seed, *ahead]


# ---------------------------------------------------------------------------
# Offsetting
# ---------------------------------------------------------------------------


@dataclass
class _Off:
    """One offset curve while its ends are joined: a line's support is the
    point ``a`` and direction ``b - a``; an arc's is its centre and radius. A
    spline's offset is fitted whole (``fit``) and is never extended."""

    seg: _Seg
    a: _P
    b: _P
    center: _P | None = None
    radius: float = 0.0
    fit: tuple[list[_P], tuple[_P, _P]] | None = None


def _left(p: _P, q: _P) -> _P:
    dx, dy = q[0] - p[0], q[1] - p[1]
    length = math.hypot(dx, dy)
    if length <= COLLAPSE_TOL_MM:
        raise OffsetFailure("collapsed")
    return (-dy / length, dx / length)


def _spline_offset(curve: FittedSpline, s: float) -> CurveFn:
    """The true offset of *curve*, *s* to the left of its own direction.

    Its derivative is the curve's, scaled by ``1 - s * curvature``: where that
    reaches zero the offset turns back on itself (:func:`_offset_spline`
    refuses it), so the DIRECTION is the curve's own wherever it is used."""

    def at(t: float) -> tuple[_P, _P]:
        p, d = curve.at(t)
        n = unit(d)
        if n is None:
            raise OffsetFailure("unsupported")
        return (p[0] - s * n[1], p[1] + s * n[0]), d

    return at


def _offset_spline(seg: _Seg, s: float) -> _Off:
    assert isinstance(seg.curve, SketchSpline)
    curve = fitted(seg.curve)
    assert curve is not None  # _curve refused a spline without tangents
    if not seg.ccw:  # traversed end to start: its left is the curve's right
        s = -s
    offset = _spline_offset(curve, s)
    spans = 4 * (len(curve.points) - 1)
    samples = [offset(i / spans) for i in range(spans + 1)]
    for (p, d), (q, e) in itertools.pairwise(samples):
        run = (q[0] - p[0], q[1] - p[1])
        if run[0] * (d[0] + e[0]) + run[1] * (d[1] + e[1]) <= 0.0:
            raise OffsetFailure("collapsed")  # tighter than its own curvature
    fit = fit_curve(offset)
    if fit is None:
        raise OffsetFailure("collapsed")
    a, b = fit[0][0], fit[0][-1]
    return _Off(seg, a, b, fit=fit) if seg.ccw else _Off(seg, b, a, fit=fit)


def _offset_seg(seg: _Seg, s: float) -> _Off:
    """*seg* displaced by *s* along its traversal's left normal."""
    if isinstance(seg.curve, SketchSpline):
        return _offset_spline(seg, s)
    if isinstance(seg.curve, SketchLine):
        n = _left(seg.a, seg.b)
        return _Off(
            seg,
            (seg.a[0] + s * n[0], seg.a[1] + s * n[1]),
            (seg.b[0] + s * n[0], seg.b[1] + s * n[1]),
        )
    assert isinstance(seg.curve, SketchArc)
    c = _xy(seg.curve.center)
    r = math.dist(_xy(seg.curve.start), c)
    # Counter-clockwise, the left normal points at the centre.
    new_r = r - s if seg.ccw else r + s
    if new_r <= COLLAPSE_TOL_MM or r <= COLLAPSE_TOL_MM:
        raise OffsetFailure("collapsed")
    k = new_r / r

    def scale(p: _P) -> _P:
        return (c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k)

    return _Off(seg, scale(seg.a), scale(seg.b), c, new_r)


def _crossings(u: _Off, v: _Off) -> list[_P]:
    """Where the supports of *u* and *v* cross (an infinite line, a circle)."""
    if u.center is None and v.center is None:
        d1 = (u.b[0] - u.a[0], u.b[1] - u.a[1])
        d2 = (v.b[0] - v.a[0], v.b[1] - v.a[1])
        den = d1[0] * d2[1] - d1[1] * d2[0]
        if abs(den) <= 1e-15 * math.hypot(*d1) * math.hypot(*d2):
            return []
        t = ((v.a[0] - u.a[0]) * d2[1] - (v.a[1] - u.a[1]) * d2[0]) / den
        return [(u.a[0] + t * d1[0], u.a[1] + t * d1[1])]
    if u.center is not None and v.center is not None:
        return _circle_circle(u.center, u.radius, v.center, v.radius)
    line, circle = (u, v) if u.center is None else (v, u)
    assert circle.center is not None
    return _line_circle(line.a, line.b, circle.center, circle.radius)


def _line_circle(p: _P, q: _P, c: _P, r: float) -> list[_P]:
    dx, dy = q[0] - p[0], q[1] - p[1]
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length
    # Foot of the perpendicular from the centre, then +- along the line.
    t = (c[0] - p[0]) * ux + (c[1] - p[1]) * uy
    fx, fy = p[0] + t * ux, p[1] + t * uy
    h2 = r * r - ((fx - c[0]) ** 2 + (fy - c[1]) ** 2)
    if h2 < 0.0:
        return []
    h = math.sqrt(h2)
    return [(fx - h * ux, fy - h * uy), (fx + h * ux, fy + h * uy)]


def _circle_circle(c1: _P, r1: float, c2: _P, r2: float) -> list[_P]:
    d = math.dist(c1, c2)
    if d <= COLLAPSE_TOL_MM or d > r1 + r2 or d < abs(r1 - r2):
        return []
    a = (r1 * r1 - r2 * r2 + d * d) / (2.0 * d)
    h = math.sqrt(max(r1 * r1 - a * a, 0.0))
    ex, ey = (c2[0] - c1[0]) / d, (c2[1] - c1[1]) / d
    mx, my = c1[0] + a * ex, c1[1] + a * ey
    return [(mx - h * ey, my + h * ex), (mx + h * ey, my - h * ex)]


def _join(u: _Off, v: _Off) -> None:
    """Meet *u*'s end and *v*'s start: unchanged when tangent, else at the
    crossing of their supports nearest the two loose ends."""
    if _near(u.b, v.a, TANGENT_TOL_MM):
        return
    if u.fit is not None or v.fit is not None:
        # A spline is not extended or trimmed. Tangent to the kernel's own
        # accuracy its neighbour takes its end; a real corner is refused.
        if not _near(u.b, v.a):
            raise OffsetFailure("no_corner")
        if u.fit is None:
            u.b = v.a
        elif v.fit is None:
            v.a = u.b
        return
    loose = ((u.b[0] + v.a[0]) / 2.0, (u.b[1] + v.a[1]) / 2.0)
    candidates = _crossings(u, v)
    if not candidates:
        raise OffsetFailure("no_corner")
    best = min(candidates, key=lambda p: (math.dist(p, loose), p))
    u.b = best
    v.a = best


def _check(off: _Off) -> None:
    """Refuse an offset curve that collapsed or turned inside out."""
    seg = off.seg
    if off.fit is not None:
        return  # _offset_spline checked it
    if off.center is None:
        old = (seg.b[0] - seg.a[0], seg.b[1] - seg.a[1])
        new = (off.b[0] - off.a[0], off.b[1] - off.a[1])
        if (
            math.hypot(*new) <= COLLAPSE_TOL_MM
            or old[0] * new[0] + old[1] * new[1] <= 0
        ):
            raise OffsetFailure("collapsed")
        return
    assert isinstance(seg.curve, SketchArc)
    if _near(off.a, off.b, COLLAPSE_TOL_MM):
        raise OffsetFailure("collapsed")
    old = _sweep(seg.curve)
    new = _sweep(_arc_of(off, seg.curve))
    if abs(new - old) > math.pi:
        raise OffsetFailure("collapsed")


def _arc_of(off: _Off, source: SketchArc) -> SketchArc:
    assert off.center is not None
    start, end = (off.a, off.b) if off.seg.ccw else (off.b, off.a)
    return source.model_copy(
        update={"center": _pt(off.center), "start": _pt(start), "end": _pt(end)}
    )


def offset_curves(curves: Sequence[Curve], distance: float, flip: bool) -> list[Curve]:
    """The offset of the ordered chain *curves*, one curve per chain curve and
    of its kind, carrying each SOURCE's id and fields (the caller re-ids).

    Raises :class:`OffsetFailure` when the chain is not joined, a curve
    collapses, or two neighbouring offsets never meet.
    """
    if not math.isfinite(distance) or distance <= 0.0:
        raise OffsetFailure("collapsed")
    if any(isinstance(c, SketchCircle) for c in curves) and len(curves) > 1:
        raise OffsetFailure("not_a_chain")
    segs, closed = _orient(curves)
    if not segs:  # a lone circle: outward grows it
        circle = curves[0]
        assert isinstance(circle, SketchCircle)
        radius = circle.radius - distance if flip else circle.radius + distance
        if radius <= COLLAPSE_TOL_MM:
            raise OffsetFailure("collapsed")
        return [circle.model_copy(update={"radius": radius})]
    # Open: the left of the chain. Closed: outward, the right of a
    # counter-clockwise loop.
    ccw_loop = closed and _signed_area(segs) > 0.0
    s = -distance if ccw_loop != flip else distance
    offs = [_offset_seg(seg, s) for seg in segs]
    for u, v in itertools.pairwise(offs):
        _join(u, v)
    if closed and len(offs) > 1:
        _join(offs[-1], offs[0])
    out: list[Curve] = []
    for off in offs:
        _check(off)
        source = off.seg.curve
        if isinstance(source, SketchLine):
            start, end = (off.a, off.b) if off.seg.ccw else (off.b, off.a)
            out.append(source.model_copy(update={"start": _pt(start), "end": _pt(end)}))
        elif off.fit is not None:
            out.append(source.model_copy(update=spline_fields(*off.fit)))
        else:
            assert isinstance(source, SketchArc)
            out.append(_arc_of(off, source))
    return out


def measure_offset(
    constraint: OffsetConstraint, entities_by_id: dict[str, SketchEntity]
) -> float:
    """The distance the first offset curve actually sits from its source: a
    line's perpendicular gap, a round's radius difference."""
    source = entities_by_id.get(constraint.source[0])
    copy = entities_by_id.get(constraint.entities[0])
    if isinstance(source, SketchLine) and isinstance(copy, SketchLine):
        p, q = _xy(source.start), _xy(source.end)
        n = _left(p, q)
        return abs((copy.start.x - p[0]) * n[0] + (copy.start.y - p[1]) * n[1])
    if isinstance(source, SketchSpline) and isinstance(copy, SketchSpline):
        return math.dist(_xy(source.points[0]), _xy(copy.points[0]))
    radii = [_radius(e) for e in (source, copy)]
    if radii[0] is None or radii[1] is None:
        raise SketchDefinitionError(
            "An offset curve is no longer the same kind as the curve it follows. "
            "Delete the offset and add it again."
        )
    return abs(radii[1] - radii[0])


def _radius(entity: SketchEntity | None) -> float | None:
    if isinstance(entity, SketchCircle):
        return entity.radius
    if isinstance(entity, SketchArc):
        return math.dist(_xy(entity.start), _xy(entity.center))
    return None


# ---------------------------------------------------------------------------
# Applying offsets to a sketch, and the solve wrapper
# ---------------------------------------------------------------------------


def offset_entity_ids(constraints: Sequence[SketchConstraint]) -> frozenset[str]:
    """Every offset curve of the sketch: held fixed by the solver."""
    return frozenset(
        eid
        for c in constraints
        if isinstance(c, OffsetConstraint)
        for eid in c.entities
    )


def _offset_one(
    constraint: OffsetConstraint, by_id: dict[str, SketchEntity], distance: float
) -> list[SketchEntity]:
    for eid in (*constraint.source, *constraint.entities):
        if eid not in by_id:
            raise SketchDefinitionError(
                "An offset names a curve that is no longer "
                "in the sketch. Delete the offset and add "
                "it again."
            )
    curves = [_curve(by_id[eid]) for eid in constraint.source]
    targets = [by_id[eid] for eid in constraint.entities]
    for source, target in zip(curves, targets, strict=True):
        if target.kind != source.kind or target.projection is not None:
            raise OffsetFailure("unsupported")
    placed = offset_curves(curves, distance, constraint.flip)
    return [
        target.model_copy(update=_geometry(curve))
        for target, curve in zip(targets, placed, strict=True)
    ]


def _geometry(curve: Curve) -> dict[str, object]:
    if isinstance(curve, SketchLine):
        return {"start": curve.start, "end": curve.end}
    if isinstance(curve, SketchCircle):
        return {"center": curve.center, "radius": curve.radius}
    if isinstance(curve, SketchSpline):
        return {"points": curve.points, "tangents": curve.tangents}
    return {"center": curve.center, "start": curve.start, "end": curve.end}


def place_offsets(
    entities: Sequence[SketchEntity],
    constraints: Sequence[SketchConstraint],
    values: dict[int, float],
) -> tuple[list[SketchEntity], list[SketchOffsetStatus]]:
    """*entities* with every offset constraint's curves placed from its chain,
    in constraint order (an offset of an offset sees its source placed), and
    one status per offset constraint. A sick offset keeps its stored curves.
    """
    by_id = {e.id: e for e in entities}
    statuses: list[SketchOffsetStatus] = []
    for index, constraint in enumerate(constraints):
        if not isinstance(constraint, OffsetConstraint):
            continue
        distance = values.get(index, constraint.value_mm)
        try:
            placed = _offset_one(constraint, by_id, distance)
        except OffsetFailure as failure:
            statuses.append(
                SketchOffsetStatus(
                    constraint_index=index, state="sick", reason=failure.reason
                )
            )
            continue
        for entity in placed:
            by_id[entity.id] = entity
        statuses.append(SketchOffsetStatus(constraint_index=index, state="ok"))
    return [by_id[e.id] for e in entities], statuses


def _numbers(entity: SketchEntity) -> list[float]:
    if isinstance(entity, SketchSpline):
        return [v for p in (*entity.points, *(entity.tangents or ())) for v in _xy(p)]
    if not isinstance(entity, SketchLine | SketchArc | SketchCircle):
        return []
    out: list[float] = []
    for value in _geometry(entity).values():
        out.extend(_xy(value) if isinstance(value, Point2D) else (float(value),))  # type: ignore[arg-type]
    return out


def _moved(before: Sequence[SketchEntity], after: Sequence[SketchEntity]) -> bool:
    """Did any curve move by more than :data:`SETTLED_TOL_MM`?"""
    for a, b in zip(before, after, strict=True):
        if a is b:
            continue
        old, new = _numbers(a), _numbers(b)
        if len(old) != len(new):  # a spline refitted with more or fewer points
            return True
        if any(abs(u - v) > SETTLED_TOL_MM for u, v in zip(old, new, strict=True)):
            return True
    return False


def solve_with_offsets(
    sketch: SketchDefinition, solve_once: Callable[[SketchDefinition], SolvedSketch]
) -> SolvedSketch:
    """Solve *sketch*, keeping every offset on its chain.

    A sketch without offsets is solved exactly as before (one call, the same
    input object). Otherwise the offsets are placed from the stored chain,
    the sketch is solved with them fixed, and they are placed again from the
    solved chain; while that moves them, the sketch is solved again from the
    solved coordinates (at most :data:`MAX_PASSES` solves; past that every
    offset still ok is ``not_converged``). A chain made only of fixed curves
    (projected ones) settles in one solve.
    """
    if not any(isinstance(c, OffsetConstraint) for c in sketch.constraints):
        return solve_once(sketch)
    values = evaluate_driving_dimensions(sketch.constraints)
    entities, statuses = place_offsets(sketch.entities, sketch.constraints, values)
    solved: SolvedSketch | None = None
    for _ in range(MAX_PASSES):
        solved = solve_once(sketch.model_copy(update={"entities": entities}))
        if solved.status in ("conflicting", "diverged"):
            return solved.model_copy(update={"offsets": statuses})
        placed, statuses = place_offsets(solved.entities, sketch.constraints, values)
        if not _moved(solved.entities, placed):
            return solved.model_copy(update={"offsets": statuses})
        entities = placed
    assert solved is not None
    stuck = [
        status
        if status.state == "sick"
        else status.model_copy(update={"state": "sick", "reason": "not_converged"})
        for status in statuses
    ]
    return solved.model_copy(update={"offsets": stuck})
