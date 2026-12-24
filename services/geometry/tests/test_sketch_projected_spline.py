"""SKETCH-PROJECT-SPLINE: a body edge that is no line and no face-on circle.

The fitted spline (within 1e-7 mm of the exact projected curve, and the same
curve in the kernel as in ``geometry.sketch.fitted_spline``), its offset, its
named ends, and the part it exists for: the lip on a drafted rim. That lip's
golden is ``revise-width-lip-offset-drafted-rim-130x80x35``.
"""
# pyright: reportUnknownMemberType=false

import importlib.util
import itertools
import math
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import Edge, Plane
from geometry.kernel.extrude import build_profile_face, entity_edges
from geometry.kernel.project import ProjectedLine, ProjectedSpline, project_edge
from geometry.sketch import PlanegcsSketchSolver, SketchDefinition
from geometry.sketch.edit import mirror_sketch
from geometry.sketch.fitted_spline import FIT_TOL_MM, FittedSpline, fitted
from geometry.sketch.offset_chain import OffsetFailure, offset_curves
from geometry.sketch.schemas import (
    MirrorAxisPoints,
    Point2D,
    SketchLine,
    SketchSpline,
)

#: The drafted corner: an R6 cylinder leaning 1.5 degrees both ways.
_A, _B = 6.004112805333256, 6.0


def _spline(edge: Edge, ident: str = "s") -> SketchSpline:
    got = project_edge(edge, Plane.XY, "spline")
    assert isinstance(got, ProjectedSpline)
    return SketchSpline(
        id=ident,
        kind="spline",
        points=[Point2D(x=x, y=y) for x, y in got.points],
        tangents=[Point2D(x=x, y=y) for x, y in got.tangents],
    )


def _curve(spline: SketchSpline) -> FittedSpline:
    curve = fitted(spline)
    assert curve is not None
    return curve


def _samples(curve: FittedSpline, per_span: int = 7) -> list[tuple[float, float]]:
    return [
        curve.span(i, k / per_span)[0]
        for i in range(len(curve.points) - 1)
        for k in range(per_span + 1)
    ]


def _off_ellipse(p: tuple[float, float], a: float, b: float) -> float:
    """First-order distance from the ellipse x^2/a^2 + y^2/b^2 = 1."""
    f = (p[0] / a) ** 2 + (p[1] / b) ** 2 - 1.0
    return abs(f) / (2.0 * math.hypot(p[0] / a**2, p[1] / b**2))


def test_an_ellipse_edge_is_held_to_the_stated_tolerance() -> None:
    edge = Edge.make_ellipse(_A, _B, start_angle=-45, end_angle=45)
    spline = _spline(edge)
    worst = max(_off_ellipse(p, _A, _B) for p in _samples(_curve(spline)))
    assert worst <= 1.01 * FIT_TOL_MM
    assert len(spline.points) < 60


def test_a_tilted_circle_projects_to_its_ellipse_whole_or_in_part() -> None:
    tilted = Plane.XY.rotated((40, 0, 0))
    b = 30.0 * math.cos(math.radians(40))
    for span in ((0.0, 100.0), (0.0, 360.0)):
        edge = Edge.make_circle(30, tilted, start_angle=span[0], end_angle=span[1])
        curve = _curve(_spline(edge))
        assert max(_off_ellipse(p, 30, b) for p in _samples(curve)) <= 1e-6


def test_a_closed_projected_curve_bounds_a_profile_and_offsets() -> None:
    tilted = Plane.XY.rotated((40, 0, 0))
    spline = _spline(Edge.make_circle(30, tilted))
    b = 30.0 * math.cos(math.radians(40))
    face = build_profile_face(Plane.XY, [spline])
    assert face.area == pytest.approx(math.pi * 30 * b, abs=1e-4)
    perimeter = _spline_length(spline)
    (grown,) = offset_curves([spline], 2.0, False)
    # Steiner: A + P d + pi d^2.
    assert build_profile_face(Plane.XY, [grown]).area == pytest.approx(
        math.pi * 30 * b + 2 * perimeter + 4 * math.pi, abs=1e-3
    )


def _spline_length(spline: SketchSpline) -> float:
    return sum(
        math.dist(p, q) for p, q in itertools.pairwise(_samples(_curve(spline), 40))
    )


def test_the_kernel_builds_the_curve_the_sketch_means() -> None:
    spline = _spline(Edge.make_spline([(0, 0, 0), (5, 3, 1), (10, 0, 3), (20, 4, 0)]))
    curve = _curve(spline)
    (edge,) = entity_edges(Plane.XY, spline)
    for p in _samples(curve, 3)[::17]:
        assert edge.distance_to((p[0], p[1], 0.0)) <= 1e-9


def test_a_round_seen_edge_on_is_a_line_and_a_folded_one_is_refused() -> None:
    quarter = Edge.make_circle(3.0, Plane.XZ, start_angle=0, end_angle=90)
    got = project_edge(quarter, Plane.XY, "line")
    assert isinstance(got, ProjectedLine)
    assert sorted((got.a, got.b)) == [
        pytest.approx((0, 0), abs=1e-12),
        pytest.approx((3, 0)),
    ]
    whole = Edge.make_circle(3.0, Plane.XZ)
    assert project_edge(whole, Plane.XY, "spline") == "unsupported_curve"
    assert project_edge(whole, Plane.XY, "line") == "unsupported_curve"


def test_a_spline_entity_follows_an_edge_that_became_an_arc() -> None:
    arc = Edge.make_circle(6.0, start_angle=0, end_angle=90)
    curve = _curve(_spline(arc))
    assert max(_off_ellipse(p, 6, 6) for p in _samples(curve)) <= 1.01 * FIT_TOL_MM


def test_the_direction_does_not_depend_on_the_edge() -> None:
    edge = Edge.make_ellipse(9.0, 6.0, start_angle=10, end_angle=80)
    ahead, back = _spline(edge), _spline(edge.reversed())
    assert ahead == back


# --- offsets ---------------------------------------------------------------


@pytest.mark.parametrize("flip", [False, True])
def test_an_offset_lies_at_its_distance_from_the_curve(flip: bool) -> None:
    spline = _spline(Edge.make_ellipse(9.0, 6.0, start_angle=10, end_angle=80))
    (copy,) = offset_curves([spline], 1.5, flip)
    assert isinstance(copy, SketchSpline)
    (source_edge,) = entity_edges(Plane.XY, spline)
    for p in _samples(_curve(copy), 3)[5:-5]:
        assert source_edge.distance_to((p[0], p[1], 0.0)) == pytest.approx(
            1.5, abs=2 * FIT_TOL_MM
        )


def test_an_offset_past_the_tightest_curvature_is_refused() -> None:
    spline = _spline(Edge.make_ellipse(9.0, 6.0, start_angle=-60, end_angle=60))
    # The tightest radius is b^2 / a = 4 mm, at the end of the long axis.
    offset_curves([spline], 3.9, False)
    with pytest.raises(OffsetFailure, match="collapsed"):
        offset_curves([spline], 4.1, False)


def test_a_corner_that_is_not_smooth_is_refused_not_guessed() -> None:
    spline = _spline(Edge.make_ellipse(9.0, 6.0, start_angle=0, end_angle=90))
    line = SketchLine(
        id="l", kind="line", start=Point2D(x=20, y=0), end=Point2D(x=9, y=0)
    )
    with pytest.raises(OffsetFailure, match="no_corner"):
        offset_curves([line, spline], 1.0, False)


# --- in a sketch -------------------------------------------------------------


def test_a_constraint_on_an_end_follows_a_change_of_point_count() -> None:
    solver = PlanegcsSketchSolver()
    line = {
        "id": "l",
        "kind": "line",
        "start": {"x": 1.0, "y": 9.0},
        "end": {"x": 12.0, "y": 9.0},
    }
    for radius in (6.0, 60.0):
        spline = _spline(Edge.make_circle(radius, start_angle=0, end_angle=90))
        solved = solver.solve(
            SketchDefinition.model_validate(
                {
                    "entities": [spline.model_dump(mode="json"), line],
                    "constraints": [
                        {
                            "kind": "coincident",
                            "a": {"entity": "l", "point": "start"},
                            "b": {"entity": "s", "point": "end"},
                        },
                        {"kind": "fixed", "point": {"entity": "s", "point": "end"}},
                    ],
                }
            )
        )
        assert solved.status in ("converged", "underconstrained")
        moved = solved.entities[1]
        assert isinstance(moved, SketchLine)
        assert (moved.start.x, moved.start.y) == pytest.approx((0, radius), abs=1e-9)
        kept = solved.entities[0]
        assert isinstance(kept, SketchSpline) and kept.tangents == spline.tangents


def test_a_mirrored_fitted_spline_is_the_mirrored_curve() -> None:
    spline = _spline(Edge.make_ellipse(9.0, 6.0, start_angle=10, end_angle=80))
    axis = MirrorAxisPoints(kind="points", a=Point2D(x=20, y=0), b=Point2D(x=20, y=1))
    (copy,) = mirror_sketch([spline], ["s"], axis)
    assert isinstance(copy, SketchSpline)
    want = [(40 - x, y) for x, y in _samples(_curve(spline))]
    for p, q in zip(_samples(_curve(copy)), want, strict=True):
        assert p == pytest.approx(q, abs=1e-12)


# --- the part ------------------------------------------------------------------


def _load_builder() -> ModuleType:
    path = Path(__file__).resolve().parent / "_drafted_lip_builder.py"
    spec = importlib.util.spec_from_file_location("_drafted_lip_builder", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_drafted_rim_lip_follows_an_edit_from_120_to_130() -> None:
    """All 16 rim edges project, the offset closes one loop inside the rim, and
    after ONLY the width is retyped both are where a fresh sketch would be."""
    builder = _load_builder()
    lip: Any = builder.lip
    authored = builder.authored_tree(120.0)
    revised = lip.evaluate(lip.revised(authored, 130.0))
    fresh = lip.evaluate(builder.authored_tree(130.0))
    assert {r.status for r in revised.result.features} == {"ok"}
    data = revised.result.features[6].data
    assert [p.state for p in data.projections] == ["ok"] * 16
    assert [o.state for o in data.offsets] == ["ok"]
    assert data.dof == 0
    kinds = [e.kind for e in data.entities if e.projection]
    assert (kinds.count("line"), kinds.count("spline")) == (8, 8)
    for name in ("volume", "surface_area"):
        assert getattr(revised.result.properties, name) == pytest.approx(
            getattr(fresh.result.properties, name), abs=1e-6
        )
