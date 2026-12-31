"""Holes in trays and partial-width flanges reach the flat blank, on the right hand.

Two faults, one gate. A tray with a corner relief, and a bracket with a partial-width
flange, had no flat pattern at all once they had a hole. And their blanks were drawn
from BELOW while the bend table called the bends "up", so a shop that folded the
blank as labeled made the mirror image of the part. The pan's four flanges have four
different heights, so a mirrored blank cannot pass here by symmetry.

Every position is derived by hand from the drawing of the part, as seen from above
(the side the flanges rise toward): X runs right and Y runs up. A point on a flange
``h`` above its bend's tangent line lies ``BA + h`` outside the base's edge.
"""

import json
import math
from pathlib import Path
from typing import Any

import pytest
from build123d import CenterOf, GeomType, Vector
from geometry.features.evaluate import TreeEvaluation, evaluate_tree
from geometry.kernel.properties import measure_shape
from geometry.sheet_metal import FlatPattern, unfold_sheet_metal
from loft_wire.features import EvaluateTreeRequest

_GOLDENS = Path(__file__).resolve().parent.parent / "goldens-sheet-metal"
_PAN = "holed-pan-relieved-unfold"

Hole = tuple[tuple[int, int, int], tuple[float, float, float], float]
#: (blank x, blank y, radius)
Spot = tuple[float, float, float]


def _load(name: str) -> tuple[dict[str, Any], dict[str, Any]]:
    folder = _GOLDENS / name
    return (
        json.loads((folder / "model.json").read_text("utf-8")),
        json.loads((folder / "expected.json").read_text("utf-8")),
    )


def _evaluate(model: dict[str, Any]) -> TreeEvaluation:
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(model))
    assert [f.error for f in evaluation.result.features if f.status != "ok"] == []
    return evaluation


def _unfold(evaluation: TreeEvaluation) -> FlatPattern:
    assert evaluation.body is not None and evaluation.sheet_metal_defaults is not None
    return unfold_sheet_metal(
        evaluation.unfold_body or evaluation.body,
        evaluation.bend_provenance,
        evaluation.sheet_metal_defaults.thickness_mm,
        evaluation.sheet_metal_defaults.k_factor,
        reliefs=evaluation.corner_reliefs or None,
        live_body=evaluation.body,
    )


def _drill(model: dict[str, Any], holes: list[Hole]) -> dict[str, Any]:
    """*model* with a Through All hole at each point, on the face that holds it."""
    for index, (normal, point, diameter) in enumerate(holes):
        body = _evaluate(model).body
        assert body is not None
        n, p = Vector(*normal), Vector(*point)
        faces = [
            f
            for f in body.faces()
            if f.geom_type == GeomType.PLANE
            and f.normal_at(f.center(CenterOf.MASS)).dot(n) > 0.999
            and abs((p - f.center(CenterOf.MASS)).dot(n)) < 1e-6
        ]
        assert len(faces) == 1
        c = faces[0].center(CenterOf.MASS)
        signature = {
            "subshape_type": "face",
            "surface": "plane",
            "normal": dict(zip("xyz", normal, strict=True)),
            "centroid": {"x": c.X, "y": c.Y, "z": c.Z},
            "area_mm2": float(faces[0].area),
        }
        params = {
            "face": {
                "kind": "subshape",
                "feature_id": model["features"][-1]["id"],
                "subshape_type": "face",
                "selector": {"selector_version": 1, "signature": signature},
            },
            "position": dict(zip("xyz", point, strict=True)),
            "diameter_mm": diameter,
            "depth": {"kind": "through_all"},
        }
        model["features"].append(
            {
                "id": f"5e500000-0000-0000-0000-0000000003{index:02x}",
                "feature": {"type": "hole", "version": 1, "params": params},
            }
        )
    return model


def _assert_circles(pattern: FlatPattern, want: list[Spot], tolerance: float) -> None:
    got = sorted((c.cx, c.cy, c.r) for c in pattern.cutouts)
    assert [c.kind for c in pattern.cutouts] == ["circle"] * len(want)
    for a, b in zip(sorted(want), got, strict=True):
        assert b == pytest.approx(a, abs=tolerance)


def test_holed_relieved_pan_matches_the_hand_derivation() -> None:
    """The golden: nine developed holes, the envelope, the area, the volume."""
    model, expected = _load(_PAN)
    tol = expected["tolerance"]
    evaluation = _evaluate(model)
    pattern = _unfold(evaluation)

    ba = math.pi / 2 * (3 + 0.44 * 2)
    x0, y0 = 15 + ba, 10 + ba  # the base's corner, past the -X and -Y flanges
    right, back = x0 + 40 + ba, y0 + 30 + ba  # tangent lines of the +X and +Y flanges
    want: list[Spot] = [
        (x0 + 8, y0 + 6, 2),
        (x0 + 33, y0 + 21, 1.5),
        # Ø4 at y=8, z=15 and at y=22, z=14, each through both side flanges.
        (right + 10, y0 + 8, 2),
        (15 - 10, y0 + 8, 2),
        (right + 9, y0 + 22, 2),
        (15 - 9, y0 + 22, 2),
        # Ø4 at x=9, z=20: above the 10 mm front flange, so in the back one only.
        (x0 + 9, back + 15, 2),
        # Ø3 at x=30, z=11 through front and back.
        (x0 + 30, 10 - 6, 1.5),
        (x0 + 30, back + 6, 1.5),
    ]
    _assert_circles(pattern, want, tol)
    assert [list(w) for w in sorted(want)] == [
        pytest.approx(row, abs=tol) for row in expected["holes_mm"]
    ]
    assert {b.direction for b in pattern.bends} == {"up"}
    assert pattern.flat_length_mm == pytest.approx(expected["flat_length_mm"], abs=tol)
    assert pattern.bend_width_mm == pytest.approx(expected["bend_width_mm"], abs=tol)
    assert pattern.flat_area_mm2 == pytest.approx(expected["flat_area_mm2"], abs=tol)
    assert pattern.content_hash() == expected["content_hash"]
    assert evaluation.body is not None
    assert measure_shape(evaluation.body).volume == pytest.approx(
        expected["volume_mm3"], abs=expected["volume_tolerance"]
    )


def test_holes_in_a_tray_without_reliefs() -> None:
    model, _ = _load("pan-four-flange-perp-unfold")
    ba = math.pi / 2 * (3 + 0.44 * 2)
    x0, y0 = 15 + ba, 10 + ba
    holes: list[Hole] = [((0, 0, 1), (8, 6, 2), 4.0), ((0, 1, 0), (9, 35, 20), 4.0)]
    pattern = _unfold(_evaluate(_drill(model, holes)))
    want: list[Spot] = [(x0 + 8, y0 + 6, 2), (x0 + 9, y0 + 30 + ba + 15, 2)]
    _assert_circles(pattern, want, 1e-9)


def test_holes_beside_and_in_a_partial_width_flange() -> None:
    """Base 100 x 100 x 1.5, one flange 50 high on the left half of the front edge."""
    model, _ = _load("partial-flange-founder-unfold")
    ba = math.pi / 2 * (2 + 0.44 * 1.5)
    holes: list[Hole] = [((0, 0, 1), (20, 30, 1.5), 5), ((0, -1, 0), (12, -3.5, 20), 4)]
    pattern = _unfold(_evaluate(_drill(model, holes)))
    want: list[Spot] = [(20, 50 + ba + 30, 2.5), (12, 50 - (20 - 3.5), 2)]
    _assert_circles(pattern, want, 1e-9)
