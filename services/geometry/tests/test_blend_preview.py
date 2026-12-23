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
from pathlib import Path
from typing import Any

import pytest
from geometry.blend_preview import evaluate_blend_preview
from geometry.edge_preview import evaluate_edge_preview
from geometry.features import evaluate_tree
from geometry.kernel.edges import edge_signature_dto
from geometry.mesh_store import fetch_mesh_glb
from loft_wire.edge_preview import (
    BlendPreviewRequest,
    BlendPreviewResult,
    EdgePreviewRequest,
)
from loft_wire.features import EvaluateTreeRequest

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


def test_a_radius_too_large_names_the_edge_that_fails() -> None:
    """R12 fits the step's root (20 up, 20 out) but not the 10 tall nose."""
    tree = _step_block()
    edges = _picks(tree, ROOT, NOSE)
    preview = _preview(tree, edges, 12.0)
    assert preview.mesh_glb_id is None and preview.faces == []
    assert preview.error is not None and "Fillet failed" in preview.error
    rows = evaluate_edge_preview(
        EdgePreviewRequest.model_validate({"tree": tree, "edges": edges})
    ).edges
    [nose] = [row for row in rows if row.pick == 1]
    assert preview.failed_edges == [nose.index]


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
