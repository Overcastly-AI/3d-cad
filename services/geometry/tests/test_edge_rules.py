"""Rule edge sets for fillet and chamfer (benchmark 2026-12 top-15 item 6).

The enclosure golden ``fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5`` is
the fixture: a shelled box, four ribs (one extrude), four bosses (another) and
ONE rule fillet "ribs x floor, concave". These tests vary that tree and hold
every answer to a closed form, so a rule that takes one edge too many or too
few changes a number.

Volumes, with r the size, A = (1 - pi/4) r^2 the fillet spandrel and r^2 / 2
the chamfer triangle (both per mm of a 90 deg concave edge 76 mm long):

* shell 45072, each rib 1.2 * 76 * 12 = 1094.4, bosses 1519 pi;
* the 8 roots add 608 A (fillet) or 608 r^2 / 2 (chamfer).
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false

import copy
import json
import math
from pathlib import Path
from typing import Any

import pytest
from build123d import Axis, Box, Compound, Cylinder, GeomType, Pos, Solid
from geometry.edge_preview import evaluate_edge_preview
from geometry.features import evaluate_tree
from geometry.kernel.edge_rules import classify_edges, rule_edges
from geometry.kernel.edges import edge_signature_dto, select_edges
from loft_wire.edge_preview import EdgePreviewRequest, EdgePreviewResult
from loft_wire.features import (
    BetweenEdgesSelector,
    EvaluateTreeRequest,
    FeatureEdgesSelector,
    FilletParamsV1,
    PickedEdgesSelector,
)

GOLDEN = (
    Path(__file__).resolve().parent.parent
    / "goldens"
    / "fillet-rule-ribs-x-floor-enclosure-120x80x35-r0.5"
    / "model.json"
)
RIBS = "00000000-0000-0000-0000-0000000f1006"
SHELL = "00000000-0000-0000-0000-0000000f1003"
BOSSES = "00000000-0000-0000-0000-0000000f1008"
SHELLED, RIB, BOSS_TOTAL = 45072.0, 1.2 * 76 * 12, 1519 * math.pi
#: Volume of the tree before its rule feature (no roots rounded).
BARE = SHELLED + 4 * RIB + BOSS_TOTAL


def _model() -> dict[str, Any]:
    return json.loads(GOLDEN.read_text())


def _rule(model: dict[str, Any]) -> dict[str, Any]:
    return model["features"][-1]["feature"]


def _evaluate(model: dict[str, Any]):
    return evaluate_tree(EvaluateTreeRequest.model_validate(model))


def _ok(model: dict[str, Any]) -> float:
    """The evaluated volume, after asserting every feature is ok."""
    evaluation = _evaluate(model)
    statuses = [(str(f.feature_id), f.status) for f in evaluation.result.features]
    assert all(status == "ok" for _, status in statuses), statuses
    assert evaluation.body is not None
    return evaluation.body.volume


def _feature(feature_id: str) -> dict[str, str]:
    return {"kind": "feature", "feature_id": feature_id}


def _rule_edge_count(selector: dict[str, Any]) -> int:
    """How many edges *selector* takes on the tree before the rule feature."""
    model = _model()
    model["features"] = model["features"][:-1]
    evaluation = _evaluate(model)
    assert evaluation.body is not None
    params = FilletParamsV1.model_validate({"radius_mm": 1.0, "edges": selector})
    assert isinstance(params.edges, FeatureEdgesSelector | BetweenEdgesSelector)
    return len(
        rule_edges(
            evaluation.body,
            params.edges,
            evaluation.face_owners(),
            face_names=evaluation.face_names(),
        )
    )


def test_the_golden_rule_takes_exactly_the_eight_rib_roots() -> None:
    assert _rule_edge_count(_rule(_model())["params"]["edges"]) == 8
    area = (1 - math.pi / 4) * 0.25
    assert _ok(_model()) == pytest.approx(BARE + 608 * area, abs=1e-9)


def test_a_fifth_rib_re_resolves_the_same_stored_rule() -> None:
    """The rule is stored, not its edges: a rib added upstream gets its roots."""
    model = _model()
    sketch = next(f for f in model["features"] if f["id"].endswith("1005"))
    x0, x1 = 59.4, 60.6
    corners = [(x0, 1.0), (x1, 1.0), (x1, 79.0), (x0, 79.0)]
    sketch["feature"]["params"]["entities"] += [
        {
            "id": f"r4_{i}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    area = (1 - math.pi / 4) * 0.25
    assert _ok(model) == pytest.approx(
        SHELLED + 5 * RIB + BOSS_TOTAL + 760 * area, abs=1e-9
    )


def test_a_rule_that_finds_nothing_warns_and_leaves_the_body() -> None:
    """Ribs never touch the bosses: ok, unchanged, and a warning says so."""
    model = _model()
    _rule(model)["params"]["edges"] = {
        "kind": "between",
        "a": {"features": [_feature(RIBS)]},
        "b": {"features": [_feature(BOSSES)]},
    }
    evaluation = _evaluate(model)
    last = evaluation.result.features[-1]
    assert last.status == "ok"
    assert last.warning is not None and last.warning.code == "rule_no_edges"
    assert "no edge to round" in last.warning.message
    assert evaluation.body is not None
    assert evaluation.body.volume == pytest.approx(BARE, abs=1e-9)
    # The warning rides the wire; an ok feature with nothing to say omits it.
    assert "warning" in last.model_dump(mode="json")
    first = evaluation.result.features[0].model_dump(mode="json")
    assert "warning" not in first


@pytest.mark.parametrize(
    ("convexity", "count"),
    [
        # Roots 8, rib side x wall 16, rib top x wall 8.
        ("concave", 32),
        # The rib tops' long edges.
        ("convex", 8),
        ("all", 40),
    ],
)
def test_all_edges_of_a_feature_by_convexity(convexity: str, count: int) -> None:
    selector = {
        "kind": "feature_edges",
        "source": {"features": [_feature(RIBS)]},
        "convexity": convexity,
    }
    assert _rule_edge_count(selector) == count


def test_a_feature_side_is_every_face_of_it_a_face_side_one_plane() -> None:
    """Ribs x Shell takes every concave rib edge on the shell (32); ribs x the
    picked floor only the roots (8). The face side is what the benchmark
    needed: the floor and the walls are one feature."""
    rule = _rule(_model())["params"]["edges"]
    by_feature = {**rule, "b": {"features": [_feature(SHELL)]}}
    assert _rule_edge_count(by_feature) == 32
    assert _rule_edge_count(rule) == 8


def test_a_picked_floor_piece_stands_for_the_whole_floor() -> None:
    """The stored floor face is the leftmost of five pieces; the rule still
    takes the roots on every piece. A face that no longer resolves falls back
    to its stored plane, and a plane nothing lies on takes nothing."""
    rule = _rule(_model())["params"]["edges"]
    assert _rule_edge_count(rule) == 8
    gone = copy.deepcopy(rule)
    signature = gone["b"]["faces"][0]["selector"]["signature"]
    signature.pop("topo_name", None)
    for key in ("centroid", "outer_centroid"):
        signature[key] = {"x": 500.0, "y": 500.0, "z": 9.0}
    signature["area_mm2"] = signature["outer_area_mm2"] = 1.0
    signature["outer_perimeter_mm"] = 4.0
    assert _rule_edge_count(gone) == 0
    # The same unresolvable face, back on the floor's plane: the plane decides.
    for key in ("centroid", "outer_centroid"):
        signature[key]["z"] = 2.0
    assert _rule_edge_count(gone) == 8


def test_a_rule_chamfer_bevels_the_same_roots() -> None:
    model = _model()
    rule = _rule(model)
    rule["type"] = "chamfer"
    radius = rule["params"].pop("radius_mm")
    rule["params"]["distance_mm"] = radius
    assert _ok(model) == pytest.approx(BARE + 608 * 0.125, abs=1e-9)


def test_classify_edges_reads_occt_corners() -> None:
    """A boss on a block: its foot is concave, its top and the block's edges
    convex, the seam none."""
    body = Box(20, 20, 10) + Pos(0, 0, 5) * Cylinder(3, 6)
    assert isinstance(body, Compound | Solid)
    corners = {
        (record.edge.geom_type, round(record.edge.center().Z, 6)): record.corner
        for record in classify_edges(body)
        if record.edge.geom_type == GeomType.CIRCLE
    }
    assert corners[(GeomType.CIRCLE, 5.0)] == "concave"
    assert corners[(GeomType.CIRCLE, 8.0)] == "convex"
    assert {r.corner for r in classify_edges(body) if r.faces is None} == {"none"}


def test_tangent_chain_on_a_pick_takes_the_whole_rim() -> None:
    """One line of a rounded box's top rim: alone without the flag, the
    8-edge rim with it (OCCT's own contour, picks first)."""
    box = Box(40, 25, 10)
    rounded = box.fillet(5, box.edges().filter_by(Axis.Z))
    top = rounded.faces().sort_by(Axis.Z)[-1]
    line = next(e for e in top.edges() if e.geom_type == GeomType.LINE)

    ref = {
        "kind": "subshape",
        "feature_id": "00000000-0000-0000-0000-000000000001",
        "subshape_type": "edge",
        "selector": {
            "selector_version": 1,
            "signature": edge_signature_dto(line).model_dump(mode="json"),
        },
    }
    alone = PickedEdgesSelector.model_validate({"kind": "edges", "refs": [ref]})
    chained = PickedEdgesSelector.model_validate(
        {"kind": "edges", "refs": [ref], "tangent_chain": True}
    )
    assert len(select_edges(rounded, alone)) == 1
    chain = select_edges(rounded, chained)
    assert len(chain) == 8
    assert chain[0].wrapped.IsSame(line.wrapped)


def _preview(selector: dict[str, Any], *, chamfer: bool = False) -> EdgePreviewResult:
    model = _model()
    model["features"] = model["features"][:-1]
    return evaluate_edge_preview(
        EdgePreviewRequest.model_validate(
            {"tree": model, "edges": selector, "chamfer": chamfer}
        )
    )


def test_the_preview_shows_the_edges_the_feature_takes() -> None:
    """The dialog's preview resolves the rule exactly as the feature does:
    the 8 roots, none chained (a straight root has no tangent neighbour),
    each drawable."""
    preview = _preview(_rule(_model())["params"]["edges"])
    assert preview.error is None and preview.warning is None
    assert len(preview.edges) == 8
    assert not any(edge.chained for edge in preview.edges)
    for edge in preview.edges:
        assert len(edge.polyline) == 2
        assert {round(p.z, 9) for p in edge.polyline} == {2.0}


def test_the_preview_warns_as_the_feature_does() -> None:
    preview = _preview(
        {
            "kind": "between",
            "a": {"features": [_feature(RIBS)]},
            "b": {"features": [_feature(BOSSES)]},
        },
        chamfer=True,
    )
    assert preview.edges == []
    assert preview.warning is not None
    assert "no edge to bevel" in preview.warning.message


def test_the_preview_marks_edges_the_blend_adds_along_a_tangent_chain() -> None:
    """Note 11 of the benchmark: one picked rim edge rounds the whole tangent
    loop. The preview names the pick and marks the other 7 as chained, with
    the tangent-chain flag off; on, all 8 are the selection."""
    model = json.loads(
        (
            GOLDEN.parent.parent
            / "fillet-tangent-chain-one-pick-rounded-box-40x25x10-r5-r1"
            / "model.json"
        ).read_text()
    )
    pick = model["features"][-1]["feature"]["params"]["edges"]
    assert pick["kind"] == "edges" and len(pick["refs"]) == 1
    model["features"] = model["features"][:-1]

    def preview(selector: dict[str, Any]) -> EdgePreviewResult:
        return evaluate_edge_preview(
            EdgePreviewRequest.model_validate({"tree": model, "edges": selector})
        )

    off = preview(pick)
    assert [edge.chained for edge in off.edges] == [False] + [True] * 7
    on = preview({**pick, "tangent_chain": True})
    assert [edge.chained for edge in on.edges] == [False] * 8
    assert {e.index for e in on.edges} == {e.index for e in off.edges}


# --- Multi-body: the preview resolves on the body the feature modifies --------

MB_PLATE_SKETCH = "00000000-0000-0000-0000-0000000f2001"
MB_PLATE = "00000000-0000-0000-0000-0000000f2002"
MB_PIN_SKETCH = "00000000-0000-0000-0000-0000000f2003"
MB_PIN = "00000000-0000-0000-0000-0000000f2004"
MB_FILLET = "00000000-0000-0000-0000-0000000f2005"


def _mb_sketch(id_: str, entities: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": id_,
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "plane": {"kind": "datum_plane", "plane": "XY"},
                "entities": entities,
                "constraints": [],
            },
        },
    }


def _mb_extrude(id_: str, profile: str, merge: bool) -> dict[str, Any]:
    return {
        "id": id_,
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": profile},
                "distance_mm": 10,
                "operation": "add",
                "merge": merge,
            },
        },
    }


def _two_bodies() -> dict[str, Any]:
    """A 60 x 40 x 10 plate (12 edges) and, as a NEW BODY beside it, a
    radius-5 pin at x = 200 (3 edges): the pin is the active body."""
    corners = [(0, 0), (60, 0), (60, 40), (0, 40)]
    rect = [
        {
            "id": f"p{i}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    pin = [{"id": "c", "kind": "circle", "center": {"x": 200, "y": 0}, "radius": 5}]
    return {
        "part_id": "00000000-0000-0000-0000-0000000f2000",
        "tree_version": 1,
        "features": [
            _mb_sketch(MB_PLATE_SKETCH, rect),
            _mb_extrude(MB_PLATE, MB_PLATE_SKETCH, merge=True),
            _mb_sketch(MB_PIN_SKETCH, pin),
            _mb_extrude(MB_PIN, MB_PIN_SKETCH, merge=False),
        ],
    }


def _mb_preview(model: dict[str, Any], selector: dict[str, Any]) -> EdgePreviewResult:
    return evaluate_edge_preview(
        EdgePreviewRequest.model_validate({"tree": model, "edges": selector})
    )


def test_a_multi_body_preview_counts_the_active_body_as_the_build_does() -> None:
    model = _two_bodies()
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(model))
    assert len(evaluation.bodies) == 2
    assert evaluation.active_body_id is not None
    active = evaluation.bodies[evaluation.active_body_id]
    assert len(active.edges()) == 3  # the pin (two rims, one seam), not the plate
    # A predicate takes the ACTIVE body's edges, never the plate's 12.
    assert len(_mb_preview(model, {"kind": "all_edges"}).edges) == 2
    # A rule naming the plate finds nothing on the active pin: the preview
    # warns exactly as the built feature does.
    rule = {"kind": "feature_edges", "source": {"features": [_feature(MB_PLATE)]}}
    preview = _mb_preview(model, rule)
    assert preview.edges == [] and preview.warning is not None
    built = copy.deepcopy(model)
    built["features"].append(
        {
            "id": MB_FILLET,
            "feature": {
                "type": "fillet",
                "version": 1,
                "params": {"radius_mm": 0.5, "edges": rule},
            },
        }
    )
    result = evaluate_tree(EvaluateTreeRequest.model_validate(built)).result
    fillet = result.features[-1]
    assert fillet.status == "ok" and fillet.warning is not None
    assert fillet.warning.code == preview.warning.code


def test_a_multi_body_preview_resolves_a_pick_on_the_body_that_owns_it() -> None:
    model = _two_bodies()
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(model))
    plate = next(
        body
        for body_id, body in evaluation.bodies.items()
        if body_id != evaluation.active_body_id
    )
    edge = max(plate.edges(), key=lambda e: e.center().X + e.center().Y)
    ref = {
        "kind": "subshape",
        "feature_id": MB_PLATE,
        "subshape_type": "edge",
        "selector": {
            "selector_version": 1,
            "signature": edge_signature_dto(edge).model_dump(mode="json"),
        },
    }
    preview = _mb_preview(model, {"kind": "edges", "refs": [ref]})
    assert preview.error is None
    assert len(preview.edges) == 1
    [drawn] = preview.edges
    assert all(p.x <= 60 + 1e-6 for p in drawn.polyline)  # on the plate
