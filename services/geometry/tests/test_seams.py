"""SEAM-EDGES: the line where a closed face meets itself is not an edge.

What is hidden is held to an oracle that shares nothing with
:mod:`geometry.kernel.seams`: it walks every face's own edge list and probes
the solid's surface on both sides of the edge. Every hidden edge must have one
face beside it and no corner; every other edge must have two, or a corner.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportAttributeAccessIssue=false

import math
import random
import sys
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _seam_views import seam_line_faults, views_lose_only_seam_lines
from build123d import (
    Axis,
    CenterArc,
    Circle,
    Compound,
    Edge,
    Face,
    GeomType,
    Plane,
    Polyline,
    Pos,
    Rectangle,
    Rot,
    SlotOverall,
    Solid,
    Spline,
    Vector,
    Vertex,
    chamfer,
    extrude,
    fillet,
    import_step,
    loft,
    make_face,
    offset,
    revolve,
    sweep,
)
from geometry.assembly.evaluate import solve_assembly
from geometry.blend_preview import evaluate_blend_preview
from geometry.drawings.assembly_project import compose_assembly_body
from geometry.drawings.project import (
    ViewDirection,
    ViewProjection,
    ViewProjectionError,
    project_view,
)
from geometry.drawings.seam_lines import measured_by
from geometry.edge_preview import evaluate_edge_preview
from geometry.features import evaluate_tree
from geometry.kernel import seams as seams_module
from geometry.kernel.edge_rules import edge_positions
from geometry.kernel.edges import edge_signature_dto, resolve_edge
from geometry.kernel.export import export_step_bytes
from geometry.kernel.properties import measure_shape
from geometry.kernel.seams import seam_flags, visible_edge_count, with_seams_unlined
from geometry.kernel.types import BodyShape
from geometry.measure import evaluate_measure
from geometry.overlay import evaluate_overlay
from loft_wire.assemblies import EvaluateAssemblyRequest
from loft_wire.drawings import DrawingDimensionInput
from loft_wire.edge_preview import BlendPreviewRequest, EdgePreviewRequest
from loft_wire.features import EvaluateTreeRequest
from loft_wire.measure import MeasureRequest
from loft_wire.overlay import OverlayRequest
from OCP.BRep import BRep_Builder
from OCP.GeomAbs import GeomAbs_C0

VIEWS: tuple[ViewDirection, ...] = ("front", "top", "right", "iso")

# --------------------------------------------------------------------------- #
# The solids                                                                   #
# --------------------------------------------------------------------------- #


def _solid(shape: Any) -> BodyShape:
    solids = shape.solids()
    return solids[0] if len(solids) == 1 else Compound(solids)


def _step(shape: BodyShape, folder: Path) -> BodyShape:
    path = folder / "part.step"
    path.write_bytes(export_step_bytes(shape))
    return _solid(import_step(path))


def _bored_block() -> BodyShape:
    return _solid(
        Solid.make_box(30, 30, 10) - Pos(15, 15, 0) * Solid.make_cylinder(5, 10)
    )


def _half_cylinders() -> BodyShape:
    """A cylinder whose wall really is two faces, as many STEP files have it."""
    halves = [CenterArc((0, 0), 5, start, 180) for start in (0, 180)]
    return Solid.extrude(make_face(halves).face(), Vector(0, 0, 10))


def _teardrop() -> BodyShape:
    """A spline that starts and ends in a corner: one closed wall, creased."""
    outline = Spline((0, 0), (10, 5), (5, 12), (-4, 6), (0, 0))
    return _solid(extrude(make_face(outline), 5))


def _slot() -> BodyShape:
    return _solid(
        Solid.make_box(40, 20, 8) - Pos(20, 10, 0) * extrude(SlotOverall(20, 8), 8)
    )


#: name -> (solid, kernel edges, edges a user sees). Counted by hand.
COUNTED: dict[str, tuple[Callable[[], BodyShape], int, int]] = {
    "box": (lambda: Solid.make_box(1, 2, 3), 12, 12),
    # Two rims and the seam.
    "cylinder": (lambda: Solid.make_cylinder(5, 10), 3, 2),
    # The rim and the seam; the apex is a point, not an edge.
    "cone": (lambda: Solid.make_cone(5, 0, 10), 2, 1),
    "cut-cone": (lambda: Solid.make_cone(5, 2, 10), 3, 2),
    # A meridian; the poles are points.
    "sphere": (lambda: Solid.make_sphere(5), 1, 0),
    # Closed both ways round.
    "torus": (lambda: Solid.make_torus(10, 3), 2, 0),
    # 12 + two rims + the bore's seam.
    "bored-block": (_bored_block, 15, 14),
    # 12 + 2 x (two lines, two arcs) + the slot's four straight wall edges.
    "slot": (_slot, 24, 24),
    # Four half rims and the two lines that split the wall.
    "half-cylinders": (_half_cylinders, 6, 6),
    # Two spline rims and the crease.
    "teardrop": (_teardrop, 3, 3),
}


@pytest.mark.parametrize("name", COUNTED)
def test_the_count_is_what_an_engineer_counts(name: str, tmp_path: Path) -> None:
    make, kernel_edges, visible = COUNTED[name]
    for body in (make(), _step(make(), tmp_path)):
        assert len(body.edges()) == kernel_edges
        assert visible_edge_count(body) == visible
        assert measure_shape(body).topology.edges == visible
        assert seam_flags(body).count(True) == kernel_edges - visible


# --------------------------------------------------------------------------- #
# The random check                                                             #
# --------------------------------------------------------------------------- #


def _random_solid(rng: random.Random) -> BodyShape:
    """One to three primitives joined or cut, then perhaps blended or shelled;
    or a revolve, a sweep, a loft or an extruded closed spline."""

    def u(low: float, high: float) -> float:
        return round(rng.uniform(low, high), 3)

    def primitive() -> Any:
        kind = rng.choice(["box", "cylinder", "cylinder", "cone", "sphere", "torus"])
        made = {
            "box": lambda: Pos(-6, -6, -6) * Solid.make_box(12, u(8, 14), 12),
            "cylinder": lambda: Pos(0, 0, -9) * Solid.make_cylinder(u(2, 6), 18),
            "cone": lambda: Pos(0, 0, -6) * Solid.make_cone(u(5, 8), u(0, 3), 14),
            "sphere": lambda: Solid.make_sphere(u(4, 8)),
            "torus": lambda: Solid.make_torus(u(8, 10), u(1.5, 3)),
        }[kind]()
        tilt = (u(0, 180), u(0, 90), 0) if rng.random() < 0.5 else (0, 0, u(0, 360))
        return Pos(u(-4, 4), u(-4, 4), u(-4, 4)) * Rot(*tilt) * made

    form = rng.choice(["boolean"] * 6 + ["revolve", "sweep", "loft", "spline"])
    if form == "revolve":
        x = u(0, 6)
        profile = make_face(
            Polyline((x, 0), (x + 5, 0), (x + u(1, 5), 6), (x, u(5, 9)), (x, 0))
        )
        shape = revolve(profile.faces(), Axis.Y, rng.choice([360, 360, u(60, 300)]))
    elif form == "sweep":
        path = CenterArc((0, 0), u(12, 20), 0, u(40, 200))
        section = Plane(path @ 0, z_dir=path % 0) * (
            Circle(u(2, 4)) if rng.random() < 0.7 else Rectangle(3, u(3, 6))
        )
        shape = sweep(section, path)
    elif form == "loft":
        top = Circle(u(2, 5)) if rng.random() < 0.5 else Rectangle(4, u(4, 7))
        shape = loft([Circle(u(5, 8)), Plane.XY.offset(u(6, 12)) * top])
    elif form == "spline":
        ring = [(u(6, 10) * math.cos(a), u(6, 10) * math.sin(a)) for a in range(6)]
        smooth = rng.random() < 0.6
        closed = Spline(*ring, periodic=True) if smooth else Spline(*ring, ring[0])
        shape = extrude(make_face(closed), u(4, 9))
    else:
        shape = primitive()
        for _ in range(rng.randint(1, 2)):
            other = primitive()
            shape = shape - other if rng.random() < 0.5 else shape + other
    after = rng.random()
    try:
        if after < 0.35:
            blend = fillet if rng.random() < 0.6 else chamfer
            shape = blend(rng.sample(list(shape.edges()), 1), u(0.2, 0.6))
        elif after < 0.5:
            shape = offset(shape, -0.4, openings=rng.choice(list(shape.faces())))
    except Exception:  # not every random blend or shell fits: keep the plain one
        pass
    return _solid(shape)


def _beside(body: BodyShape, edge: Edge) -> list[Face]:
    """The faces that list *edge*, each once, from the faces' own edge lists."""
    return [
        face
        for face in body.faces()
        if any(edge.wrapped.IsSame(other.wrapped) for other in face.edges())
    ]


def _turn_deg(face: Face, edge: Edge) -> float:
    """The most *face* turns across *edge*, beyond what its curvature explains:
    normals probed on either side, at a step and at half of it, extrapolated to
    the edge itself."""

    def across(at: float, step: float) -> float:
        point, along = edge @ at, edge % at
        side = along.cross(face.normal_at(point)).normalized()
        near = [
            face.normal_at(
                Vertex(*(point + side * way)).distance_to_with_closest_points(face)[2]
            )
            for way in (step, -step)
        ]
        return near[0].get_angle(near[1])

    return max(
        abs(2 * across(at, 5e-4) - across(at, 1e-3)) for at in (0.17, 0.41, 0.73)
    )


SEEDS = range(80)


@pytest.mark.parametrize("batch", range(8))
def test_only_seams_are_hidden_and_every_seam_is(batch: int, tmp_path: Path) -> None:
    hidden = 0
    for seed in SEEDS[batch::8]:
        body = _random_solid(random.Random(seed))
        if not body.is_valid or body.volume <= 0:
            continue
        for shape in (body, _step(body, tmp_path)):
            flags = seam_flags(shape)
            edges = shape.edges()
            assert len(flags) == len(edges)
            for index, (edge, seam) in enumerate(zip(edges, flags, strict=True)):
                where = f"seed {seed}, edge {index} ({edge.geom_type})"
                faces = _beside(shape, edge)
                if seam:
                    assert len(faces) == 1, f"{where}: a line between two faces"
                    assert _turn_deg(faces[0], edge) < 0.2, f"{where}: a crease"
                elif len(faces) == 1:
                    assert _turn_deg(faces[0], edge) > 0.02, f"{where}: a seam shown"
            hidden += flags.count(True)
            assert measure_shape(shape).topology.edges == flags.count(False)
    assert hidden > 0, "the batch never met a seam: the check checked nothing"


# --------------------------------------------------------------------------- #
# Drawings                                                                     #
# --------------------------------------------------------------------------- #


def _lines(view: ViewProjection) -> set[tuple[object, ...]]:
    return {edge.sort_key() for edge in view.edges}


def _forget_smoothness(body: BodyShape) -> None:
    """Record every seam of *body* as a corner, as the bends of a welded tube
    frame come out of the kernel: exact HLR then draws it."""
    builder = BRep_Builder()
    for edge, face in seams_module._seams(body.wrapped):  # pyright: ignore[reportPrivateUsage]
        builder.Continuity(edge, face, face, GeomAbs_C0)


@pytest.mark.parametrize("turn", [0, 30, 90, 200])
def test_no_view_draws_a_line_down_a_seam(turn: float) -> None:
    """The view of a cylinder whose seam is recorded as a corner is the view of
    the plain one: its outline whole (also where the seam IS the outline, at 0,
    90 and in no other view), and nothing down the middle."""
    plain = _solid(Rot(0, 0, turn) * Solid.make_cylinder(5, 10))
    marked = _solid(Rot(0, 0, turn) * Solid.make_cylinder(5, 10))
    _forget_smoothness(marked)
    drawn = 0
    for view in VIEWS:
        assert _lines(project_view(marked, view)) == _lines(project_view(plain, view))
        drawn += len(
            _lines(project_view(marked, view, keep_seam=lambda _: True))
            - _lines(project_view(plain, view))
        )
    assert drawn > 0, "nothing was at stake"
    # Asked again, it still says corner: a view never writes on the body.
    assert with_seams_unlined(marked) is not marked.wrapped


def test_a_view_loses_only_seam_lines() -> None:
    """Random solids with every seam recorded as a corner: against the view
    that draws them, the new one adds nothing and drops nothing but lines that
    lie on a seam (every golden: ``test_goldens_{a,b}.py``)."""
    lost = 0
    for seed in range(24):
        body = _random_solid(random.Random(1000 + seed))
        if not body.is_valid or not any(seam_flags(body)):
            continue
        _forget_smoothness(body)
        try:
            count, faults = views_lose_only_seam_lines(body)
        except ViewProjectionError:  # a random body exact HLR cannot draw at all
            continue
        assert faults == [], seed
        lost += count
    assert lost > 5


def test_the_trace_catches_a_lost_edge_and_a_lost_outline() -> None:
    """A bored block's front view, a real edge and then the bore's hidden
    outline rubbed out: the check the goldens run must object to each."""
    body = _bored_block()
    before = project_view(body, "front")
    assert seam_line_faults(body, before, before) == []
    for line in before.edges:
        after = replace(before, edges=tuple(e for e in before.edges if e is not line))
        assert seam_line_faults(body, before, after), line


def test_an_assembly_view_loses_only_seam_lines() -> None:
    folder = Path(__file__).resolve().parent.parent / "goldens-assembly"
    for path in sorted(folder.glob("*/model.json")):
        request = EvaluateAssemblyRequest.model_validate_json(path.read_text())
        body = compose_assembly_body(solve_assembly(request).placed)
        assert body is not None
        assert views_lose_only_seam_lines(body)[1] == [], path.parent.name


def test_a_saved_dimension_keeps_the_seam_line_it_stands_on() -> None:
    """The R40 along the top of a tube's bend could be dimensioned while the
    view drew it. A sheet that does so keeps the line; no other sheet has it."""
    path = CenterArc((0, 0), 40, 0, 90)
    body = _solid(
        sweep(Plane(path @ 0, z_dir=path % 0, x_dir=(0, 0, 1)) * Circle(5), path)
    )
    _forget_smoothness(body)
    [seam] = [e for e, s in zip(body.edges(), seam_flags(body), strict=True) if s]
    signature = edge_signature_dto(seam)
    assert (seam.radius, signature.midpoint.z) == (pytest.approx(40), pytest.approx(5))

    def arcs(on: dict[str, Any]) -> list[Any]:
        dimension = DrawingDimensionInput.model_validate(
            {"view": "top", "dimension": {"type": "radius", "edge": on}}
        )
        view = project_view(body, "top", keep_seam=measured_by([dimension]))
        return [e for e in view.edges if e.radius == pytest.approx(40)]

    [kept] = arcs(signature.model_dump())
    assert kept.dimensionable and kept.source_edge == signature
    rim = next(e for e, s in zip(body.edges(), seam_flags(body), strict=True) if not s)
    assert arcs(edge_signature_dto(rim).model_dump()) == []
    # The tube's radius edited 7 -> 5: the arc on top moved down, along its axis.
    points = {
        name: point.model_copy(update={"z": point.z + 2})
        for name in ("end_a", "end_b", "midpoint")
        for point in (getattr(signature, name),)
    }
    assert len(arcs(signature.model_copy(update=points).model_dump())) == 1


# --------------------------------------------------------------------------- #
# A part: what is offered, and what a saved feature still does                 #
# --------------------------------------------------------------------------- #

SKETCH = "00000000-0000-0000-0000-0000005ea001"
BLOCK = "00000000-0000-0000-0000-0000005ea002"
BLEND = "00000000-0000-0000-0000-0000005ea003"


def _part(*, plate: bool = True) -> dict[str, Any]:
    """A 40 x 30 x 10 plate with two bores, or (plate off) one plain cylinder."""
    corners = [(0, 0), (40, 0), (40, 30), (0, 30)]
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    rounds = [
        {"id": f"c{x}", "kind": "circle", "center": {"x": x, "y": 15}, "radius": 4}
        for x in ((10, 30) if plate else (10,))
    ]
    return {
        "part_id": "00000000-0000-0000-0000-0000005ea000",
        "tree_version": 1,
        "features": [
            {
                "id": SKETCH,
                "feature": {
                    "type": "sketch",
                    "version": 1,
                    "params": {
                        "plane": {"kind": "datum_plane", "plane": "XY"},
                        "entities": [*(lines if plate else []), *rounds],
                        "constraints": [],
                    },
                },
            },
            {
                "id": BLOCK,
                "feature": {
                    "type": "extrude",
                    "version": 1,
                    "params": {
                        "profile": {"kind": "feature", "feature_id": SKETCH},
                        "distance_mm": 10,
                        "operation": "add",
                    },
                },
            },
        ],
    }


ALONG_Z = {"kind": "axis_parallel", "axis": "Z"}


def _blended(tree: dict[str, Any], edges: Any, kind: str = "fillet") -> Any:
    size = "radius_mm" if kind == "fillet" else "distance_mm"
    feature = {"type": kind, "version": 1, "params": {"edges": edges, size: 2}}
    return evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {**tree, "features": [*tree["features"], {"id": BLEND, "feature": feature}]}
        )
    )


def _body(tree: dict[str, Any]) -> BodyShape:
    body = evaluate_tree(EvaluateTreeRequest.model_validate(tree)).body
    assert body is not None
    return body


def _pick(body: BodyShape, indices: list[int]) -> dict[str, Any]:
    edges = body.edges()
    return {
        "kind": "edges",
        "refs": [
            {
                "kind": "subshape",
                "feature_id": BLOCK,
                "subshape_type": "edge",
                "selector": {
                    "selector_version": 1,
                    "signature": edge_signature_dto(edges[i]).model_dump(mode="json"),
                },
            }
            for i in indices
        ],
    }


def _preview(tree: dict[str, Any], edges: Any) -> Any:
    return evaluate_edge_preview(
        EdgePreviewRequest.model_validate({"tree": tree, "edges": edges})
    )


def test_the_overlay_marks_seams_and_keeps_every_index() -> None:
    tree = _part()
    body = _body(tree)
    overlay = evaluate_overlay(OverlayRequest.model_validate({"tree": tree}))
    assert [edge.seam for edge in overlay.edges] == seam_flags(body)
    assert sum(edge.seam for edge in overlay.edges) == 2
    for index, (drawn, edge) in enumerate(
        zip(overlay.edges, body.edges(), strict=True)
    ):
        # The index still measures this edge, and its signature still finds it,
        # a seam's too: a saved feature may name one.
        assert edge_positions(body, [resolve_edge(body, drawn.signature)]) == [index]
        middle = edge_signature_dto(edge).midpoint.model_dump()
        measured = evaluate_measure(
            MeasureRequest.model_validate(
                {
                    "tree": tree,
                    "a": {"kind": "edge", "index": index},
                    "b": {"kind": "point", "position": middle},
                }
            )
        )
        assert measured.distance == pytest.approx(0, abs=1e-9)


def test_parallel_to_z_offers_the_corners_only() -> None:
    """The benchmark's bracket: "parallel to Z" said 10 edges where it had 4."""
    tree = _part()
    rows = _preview(tree, ALONG_Z).edges
    assert len(rows) == 4
    assert all(row.corner == "convex" for row in rows)
    # 12 plate edges and two rims a bore.
    assert len(_preview(tree, {"kind": "all_edges"}).edges) == 16


@pytest.mark.parametrize("kind", ["fillet", "chamfer"])
def test_a_saved_rule_that_took_a_seam_builds_the_same(kind: str) -> None:
    tree = _part()
    corners = [row.index for row in _preview(tree, ALONG_Z).edges]
    seams = [i for i, seam in enumerate(seam_flags(_body(tree))) if seam]
    by_rule = _blended(tree, ALONG_Z, kind)
    picked = _blended(tree, _pick(_body(tree), corners), kind)
    with_seam = _blended(tree, _pick(_body(tree), sorted([*corners, *seams])), kind)
    assert {r.status for r in by_rule.result.features} == {"ok"}
    assert by_rule.glb is not None
    assert by_rule.glb == picked.glb == with_seam.glb


def test_a_picked_seam_keeps_its_row() -> None:
    """A feature saved with a seam picked still lists it, so it can be removed."""
    tree = _part()
    [seam, *_] = [i for i, flag in enumerate(seam_flags(_body(tree))) if flag]
    corner = _preview(tree, ALONG_Z).edges[0].index
    rows = _preview(tree, _pick(_body(tree), [corner, seam])).edges
    assert {row.index: row.pick for row in rows} == {corner: 0, seam: 1}


@pytest.mark.parametrize("kind", ["fillet", "chamfer"])
def test_a_rule_that_finds_only_seams_says_there_is_no_edge(kind: str) -> None:
    """It always failed; it no longer blames a radius for it."""
    tree = _part(plate=False)
    body = _body(tree)
    evaluation = _blended(tree, ALONG_Z, kind)
    error = evaluation.result.features[-1].error
    assert error is not None and error.code == f"no_{kind}_edges"
    assert "matches no edge" in error.message
    assert _preview(tree, ALONG_Z).error == error.message
    # The body stays the one before it, and a PICKED seam fails as it did.
    assert evaluation.body is not None and evaluation.body.volume == body.volume
    [seam] = [i for i, e in enumerate(body.edges()) if e.geom_type == GeomType.LINE]
    picked = _blended(tree, _pick(body, [seam]), kind)
    assert picked.result.features[-1].error.code == f"{kind}_failed"


def test_a_seam_is_never_named_as_the_edge_that_fails() -> None:
    """R40 fits none of the corners; the bores' seams are not listed with them."""
    tree = _part()
    failed = evaluate_blend_preview(
        BlendPreviewRequest.model_validate(
            {"tree": tree, "edges": ALONG_Z, "size_mm": 40}
        )
    )
    assert failed.error is not None
    flags = seam_flags(_body(tree))
    assert failed.failed_edges and not any(flags[i] for i in failed.failed_edges)
