"""The blend preview IS the feature (benchmark 2026-12, top-15 item 2).

``/blend-preview`` builds a draft fillet or chamfer outside the tree so the
dialog can show it shaded. These tests hold it to the feature itself: the same
mesh, byte for byte, as evaluating the tree with that feature appended; the
created faces told apart by corner; the failing edge named; and the body before
it untouched.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false

import json
import math
from pathlib import Path
from typing import Any

import pytest
from geometry import blend_preview, kernel
from geometry.blend_preview import evaluate_blend_preview
from geometry.edge_preview import evaluate_edge_preview
from geometry.features import evaluate_tree
from geometry.kernel.edges import edge_signature_dto
from geometry.mesh_store import fetch_mesh_glb
from geometry.overlay import evaluate_overlay
from loft_wire.edge_preview import (
    BlendPreviewRequest,
    BlendPreviewResult,
    EdgePreviewRequest,
)
from loft_wire.features import EvaluateTreeRequest
from loft_wire.overlay import OverlayRequest

GOLDENS = Path(__file__).resolve().parent.parent / "goldens"
RIBS = "fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5"
CHAIN = "fillet-tangent-chain-one-pick-rounded-box-40x25x10-r5-r1"
SKETCH = "00000000-0000-0000-0000-0000000f3001"
BLOCK = "00000000-0000-0000-0000-0000000f3002"


def _golden(name: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """The golden's tree before its last (fillet) feature, and that feature."""
    model = json.loads((GOLDENS / name / "model.json").read_text())
    return {**model, "features": model["features"][:-1]}, model["features"][-1]


def _preview(
    tree: dict[str, Any], edges: Any, size: float, *, chamfer: bool = False
) -> BlendPreviewResult:
    return evaluate_blend_preview(
        BlendPreviewRequest.model_validate(
            {"tree": tree, "edges": edges, "size_mm": size, "chamfer": chamfer}
        )
    )


def _step_block() -> dict[str, Any]:
    """An L-section block, 40 wide, 20 deep: 30 tall over x 0-20, 10 over the
    rest. Its one CONCAVE edge is the step's root (x 20, z 10)."""
    corners = [(0, 0), (40, 0), (40, 10), (20, 10), (20, 30), (0, 30)]
    n = len(corners)
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % n][0], "y": corners[(i + 1) % n][1]},
        }
        for i in range(n)
    ]
    return {
        "part_id": "00000000-0000-0000-0000-0000000f3000",
        "tree_version": 1,
        "features": [
            {
                "id": SKETCH,
                "feature": {
                    "type": "sketch",
                    "version": 1,
                    "params": {
                        "plane": {"kind": "datum_plane", "plane": "XY"},
                        "entities": lines,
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
                        "distance_mm": 20,
                        "operation": "add",
                    },
                },
            },
        ],
    }


def _picks(tree: dict[str, Any], *midpoints: tuple[float, float, float]) -> Any:
    """A picked selector naming the edges at *midpoints*, in that order."""
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(tree))
    assert evaluation.body is not None
    refs: list[dict[str, Any]] = []
    for want in midpoints:
        [edge] = [
            e
            for e in evaluation.body.edges()
            if (e.position_at(0.5) - want).length < 1e-6
        ]
        refs.append(
            {
                "kind": "subshape",
                "feature_id": BLOCK,
                "subshape_type": "edge",
                "selector": {
                    "selector_version": 1,
                    "signature": edge_signature_dto(edge).model_dump(mode="json"),
                },
            }
        )
    return {"kind": "edges", "refs": refs, "tangent_chain": True}


ROOT, NOSE = (20.0, 10.0, 10.0), (40.0, 10.0, 10.0)


@pytest.mark.parametrize("golden", [RIBS, CHAIN])
def test_the_preview_is_the_mesh_the_feature_builds(golden: str) -> None:
    tree, feature = _golden(golden)
    params = feature["feature"]["params"]
    preview = _preview(tree, params["edges"], params["radius_mm"])
    built = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {**tree, "features": [*tree["features"], feature]}
        )
    ).result
    assert preview.error is None
    assert preview.mesh_glb_id == built.mesh_glb_id
    assert fetch_mesh_glb(preview.mesh_glb_id or "") is not None


def test_a_chamfer_preview_is_the_mesh_the_chamfer_builds() -> None:
    tree = _step_block()
    edges = _picks(tree, ROOT, NOSE)
    preview = _preview(tree, edges, 2.0, chamfer=True)
    chamfer = {
        "id": "00000000-0000-0000-0000-0000000f3003",
        "feature": {
            "type": "chamfer",
            "version": 1,
            "params": {"distance_mm": 2.0, "edges": edges},
        },
    }
    built = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {**tree, "features": [*tree["features"], chamfer]}
        )
    ).result
    assert preview.mesh_glb_id == built.mesh_glb_id


def test_the_rib_roots_come_back_as_eight_concave_faces() -> None:
    tree, feature = _golden(RIBS)
    preview = _preview(tree, feature["feature"]["params"]["edges"], 0.5)
    assert [face.corner for face in preview.faces] == ["concave"] * 8


def test_a_concave_and_a_convex_pick_are_told_apart() -> None:
    tree = _step_block()
    edges = _picks(tree, ROOT, NOSE)
    preview = _preview(tree, edges, 2.0)
    assert sorted(face.corner for face in preview.faces) == ["concave", "convex"]
    # ...and by the edge list, in PICK order whatever order the body has.
    for order in ((ROOT, NOSE), (NOSE, ROOT)):
        rows = evaluate_edge_preview(
            EdgePreviewRequest.model_validate(
                {"tree": tree, "edges": _picks(tree, *order)}
            )
        ).edges
        corners = {row.pick: row.corner for row in rows if row.is_pick}
        want = ["concave" if at == ROOT else "convex" for at in order]
        assert [corners[i] for i in range(2)] == want
        assert [row.length_mm for row in rows] == pytest.approx([20.0, 20.0])


def test_the_patch_where_rounds_meet_is_a_blend_face_too() -> None:
    """All 12 edges of the rounded box's plain sibling: 12 rounds, 8 corners."""
    tree = _step_block()
    square = [(0, 0), (40, 0), (40, 30), (0, 30)]
    tree["features"][0]["feature"]["params"]["entities"] = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": square[i][0], "y": square[i][1]},
            "end": {"x": square[(i + 1) % 4][0], "y": square[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    preview = _preview(tree, {"kind": "all_edges"}, 2.0)
    assert [face.corner for face in preview.faces] == ["convex"] * 20


def test_each_tangent_edge_belongs_to_the_pick_that_reaches_it() -> None:
    tree, feature = _golden(CHAIN)
    for tangent in (False, True):
        edges = {**feature["feature"]["params"]["edges"], "tangent_chain": tangent}
        rows = evaluate_edge_preview(
            EdgePreviewRequest.model_validate({"tree": tree, "edges": edges})
        ).edges
        assert [row.pick for row in rows] == [0] * 8
        assert [row.is_pick for row in rows].count(True) == 1


def test_a_chamfer_too_large_is_said_in_the_engineers_words() -> None:
    tree = _step_block()
    preview = _preview(tree, _picks(tree, NOSE), 12.5, chamfer=True)
    assert preview.size_fit == "too_large"
    assert preview.error == (
        "The 12.5 mm distance may not fit next to a picked edge. "
        "Try a smaller distance or other edges."
    )


def test_a_radius_too_large_names_the_edge_that_fails() -> None:
    """R12 fits the step's root (20 up, 20 out) but not the 10 tall nose."""
    tree = _step_block()
    edges = _picks(tree, ROOT, NOSE)
    preview = _preview(tree, edges, 12.0)
    assert preview.mesh_glb_id is None and preview.faces == []
    assert preview.size_fit == "too_large"
    assert not preview.fail_together
    assert preview.error == (
        "The 12 mm radius may not fit next to a picked edge. "
        "Try a smaller radius or other edges."
    )
    rows = evaluate_edge_preview(
        EdgePreviewRequest.model_validate({"tree": tree, "edges": edges})
    ).edges
    [nose] = [row for row in rows if row.pick == 1]
    assert preview.failed_edges == [nose.index]


@pytest.mark.parametrize("chamfer", [False, True])
def test_a_seam_is_not_blamed_on_the_size(chamfer: bool) -> None:
    """A cylinder's seam is no corner: no size rounds it, so none is promised."""
    tree = _step_block()
    tree["features"][0]["feature"]["params"]["entities"] = [
        {"id": "c", "kind": "circle", "center": {"x": 0, "y": 0}, "radius": 10}
    ]
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(tree))
    assert evaluation.body is not None
    [seam] = [e for e in evaluation.body.edges() if e.geom_type.name == "LINE"]
    at = seam.position_at(0.5)
    preview = _preview(tree, _picks(tree, (at.X, at.Y, at.Z)), 0.01, chamfer=chamfer)
    assert preview.error is not None
    assert preview.size_fit != "too_large"


@pytest.mark.parametrize("chamfer", [False, True])
def test_edges_that_only_fail_together_are_all_named(chamfer: bool) -> None:
    """R6 fits either long edge of the 10 wide nose face, not both."""
    tree = _step_block()
    other = (40.0, 0.0, 10.0)
    edges = _picks(tree, ROOT, NOSE, other)
    for alone in (NOSE, other):
        assert _preview(tree, _picks(tree, alone), 6.0, chamfer=chamfer).error is None
    preview = _preview(tree, edges, 6.0, chamfer=chamfer)
    assert preview.error is not None
    assert preview.fail_together
    rows = evaluate_edge_preview(
        EdgePreviewRequest.model_validate({"tree": tree, "edges": edges})
    ).edges
    assert sorted(preview.failed_edges) == sorted(
        row.index for row in rows if row.pick in (1, 2)
    )


def test_a_diagnosis_out_of_time_claims_only_what_it_saw(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(blend_preview, "DIAGNOSE_SECONDS", -1.0)
    tree = _step_block()
    preview = _preview(tree, _picks(tree, ROOT, NOSE), 12.0)
    assert (preview.size_fit, preview.fail_together) == ("unsure", False)
    assert preview.failed_edges == []


def test_a_selector_that_does_not_resolve_is_an_error_not_a_raise() -> None:
    tree = _step_block()
    edges = _picks(tree, ROOT)
    # The same edge 500 mm away, with no neighbours to re-find it by.
    signature = edges["refs"][0]["selector"]["signature"]
    signature["adjacent_faces"] = None
    for point in ("end_a", "end_b", "midpoint"):
        signature[point]["x"] += 500.0
    preview = _preview(tree, edges, 1.0)
    assert preview.mesh_glb_id is None and preview.error


def test_a_preview_leaves_the_body_before_it_as_it_was() -> None:
    """Previews at several sizes, one failing, then the bare tree again."""
    tree = _step_block()
    request = EvaluateTreeRequest.model_validate(tree)
    before = evaluate_tree(request).result
    edges = _picks(tree, ROOT, NOSE)
    first = _preview(tree, edges, 2.0)
    _preview(tree, edges, 12.0)
    again = _preview(tree, edges, 2.0)
    after = evaluate_tree(request).result
    assert first == again
    assert after.mesh_glb_id == before.mesh_glb_id
    assert after.properties == before.properties


def test_a_second_body_stays_in_the_previewed_part() -> None:
    tree = _step_block()
    pin_sketch = "00000000-0000-0000-0000-0000000f3004"
    tree["features"] += [
        {
            "id": pin_sketch,
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": [
                        {
                            "id": "c",
                            "kind": "circle",
                            "center": {"x": 100, "y": 0},
                            "radius": 5,
                        }
                    ],
                    "constraints": [],
                },
            },
        },
        {
            "id": "00000000-0000-0000-0000-0000000f3005",
            "feature": {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": pin_sketch},
                    "distance_mm": 10,
                    "operation": "add",
                    "merge": False,
                },
            },
        },
    ]
    # The pick is on the block, which is not the active body.
    edges = _picks(tree, NOSE)
    fillet = {
        "id": "00000000-0000-0000-0000-0000000f3006",
        "feature": {
            "type": "fillet",
            "version": 1,
            "params": {"radius_mm": 2.0, "edges": edges},
        },
    }
    preview = _preview(tree, edges, 2.0)
    built = evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {**tree, "features": [*tree["features"], fillet]}
        )
    ).result
    assert preview.mesh_glb_id == built.mesh_glb_id
    [face] = preview.faces
    assert face.corner == "convex"


def _id(n: int) -> str:
    return f"00000000-0000-0000-0000-0000000f4{n:03d}"


def _box(
    n: int, x0: float, y0: float, x1: float, y1: float, height: float, **extrude: Any
) -> list[dict[str, Any]]:
    """Features *n* and *n + 1*: a rectangle on XY and its extrude."""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    lines = [
        {
            "id": f"l{i}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    plane = {"kind": "datum_plane", "plane": "XY"}
    sketch = {"plane": plane, "entities": lines, "constraints": []}
    params = {
        "profile": {"kind": "feature", "feature_id": _id(n)},
        "distance_mm": height,
        "operation": "add",
        **extrude,
    }
    return [
        {"id": _id(n), "feature": {"type": "sketch", "version": 1, "params": sketch}},
        {
            "id": _id(n + 1),
            "feature": {"type": "extrude", "version": 1, "params": params},
        },
    ]


def _touching_bodies() -> dict[str, Any]:
    """Body A, a 20 mm cube with a pocket through the middle of its x = 20 top
    edge; body B, ACTIVE, a wider block standing against that face. A's 8 mm
    edge at (20, 4, 20) lies along B's 40 mm one, so B matches it too, less
    certainly: the case where "the first body it resolves on" is the wrong one."""
    return {
        "part_id": _id(0),
        "tree_version": 1,
        "features": [
            *_box(1, 0, 0, 20, 20, 20),
            *_box(3, 15, 8, 20, 12, 20, operation="cut"),
            *_box(5, 15, 8, 20, 12, 15),
            *_box(7, 20, -10, 60, 30, 20, merge=False),
        ],
    }


def _overlay_picks(tree: dict[str, Any], *wanted: tuple[Any, float]) -> Any:
    """The picks the viewport makes: the overlay's own edge at each
    (midpoint, length)."""
    overlay = evaluate_overlay(OverlayRequest.model_validate({"tree": tree}))
    refs: list[dict[str, Any]] = []
    for mid, length in wanted:
        [signature] = [
            e.signature
            for e in overlay.edges
            if abs(e.signature.length_mm - length) < 1e-6
            and (e.signature.midpoint.x, e.signature.midpoint.y, e.signature.midpoint.z)
            == pytest.approx(mid, abs=1e-6)
        ]
        refs.append(
            {
                "kind": "subshape",
                "feature_id": tree["features"][-1]["id"],
                "subshape_type": "edge",
                "selector": {
                    "selector_version": 1,
                    "signature": signature.model_dump(mode="json"),
                },
            }
        )
    return {"kind": "edges", "refs": refs}


def _create(tree: dict[str, Any], edges: Any, size: float, *, chamfer: bool) -> Any:
    """The tree with the feature Create would append, evaluated."""
    key = "distance_mm" if chamfer else "radius_mm"
    feature = {
        "id": _id(99),
        "feature": {
            "type": "chamfer" if chamfer else "fillet",
            "version": 1,
            "params": {key: size, "edges": edges},
        },
    }
    return evaluate_tree(
        EvaluateTreeRequest.model_validate(
            {**tree, "features": [*tree["features"], feature]}
        )
    )


@pytest.mark.parametrize("chamfer", [False, True], ids=["fillet", "chamfer"])
def test_the_preview_blends_the_body_create_blends(
    chamfer: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    tree = _touching_bodies()
    edges = _overlay_picks(tree, ((20.0, 4.0, 20.0), 8.0))
    volumes: list[float] = []
    tessellate = kernel.tessellate_glb

    def weigh(shape: Any, *args: Any, **kwargs: Any) -> Any:
        volumes.append(shape.volume)
        return tessellate(shape, *args, **kwargs)

    monkeypatch.setattr(blend_preview, "tessellate_glb", weigh)
    preview = _preview(tree, edges, 2.0, chamfer=chamfer)
    built = _create(tree, edges, 2.0, chamfer=chamfer)
    assert preview.error is None
    # A alone is cut, by the closed form; B keeps its 32 000 mm3.
    corner = 2.0 if chamfer else 4.0 - math.pi
    first, second = (body.volume for body in built.bodies.values())
    assert first == pytest.approx(7900.0 - 8.0 * corner)
    assert second == pytest.approx(32000.0)
    assert volumes == [pytest.approx(first + second)]
    assert preview.mesh_glb_id == built.result.mesh_glb_id


@pytest.mark.parametrize("chamfer", [False, True], ids=["fillet", "chamfer"])
def test_picks_on_two_bodies_are_refused_as_create_refuses_them(chamfer: bool) -> None:
    tree = _touching_bodies()
    edges = _overlay_picks(tree, ((20.0, 4.0, 20.0), 8.0), ((60.0, 10.0, 20.0), 40.0))
    error = _create(tree, edges, 2.0, chamfer=chamfer).result.features[-1].error
    assert error is not None and error.code == "subshapes_on_several_bodies"
    preview = _preview(tree, edges, 2.0, chamfer=chamfer)
    assert preview.mesh_glb_id is None
    assert preview.error == error.message
    listed = evaluate_edge_preview(
        EdgePreviewRequest.model_validate(
            {"tree": tree, "edges": edges, "chamfer": chamfer}
        )
    )
    assert listed.error == error.message
