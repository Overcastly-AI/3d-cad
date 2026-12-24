"""The live rib preview (RIB-WEB) is the rib Create builds, and refuses alike."""

# pyright: reportPrivateUsage=false

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from geometry.features import evaluate_tree
from geometry.features.tree import reset_rebuild_cache
from geometry.rib_preview import evaluate_rib_preview
from loft_wire.features import EvaluateTreeRequest
from loft_wire.rib_preview import RibPreviewRequest, RibPreviewResult
from test_rib import (
    SLOPE,
    _bracket,
    _web,
    line,
    pb,
)


def _preview(features: list[Any]) -> RibPreviewResult:
    """The preview of the tree's last feature, a rib, on the tree before it."""
    *before, rib = features
    return evaluate_rib_preview(
        RibPreviewRequest.model_validate(
            {"tree": pb.request(before), "params": rib["feature"]["params"]}
        )
    )


def _soup_volume(soup: list[float]) -> float:
    """The volume a closed, outward-facing triangle soup encloses (Gauss)."""
    total = 0.0
    for i in range(0, len(soup), 9):
        ax, ay, az, bx, by, bz, cx, cy, cz = soup[i : i + 9]
        total += ax * (by * cz - bz * cy)
        total += ay * (bz * cx - bx * cz)
        total += az * (bx * cy - by * cx)
    return total / 6


def test_the_preview_is_the_gusset() -> None:
    # A 25 x 25 right triangle, 2 thick.
    preview = _preview(_bracket(SLOPE))
    assert preview.error is None
    assert preview.volume_mm3 == pytest.approx(625.0, abs=1e-9)
    assert _soup_volume(preview.triangles) == pytest.approx(625.0, abs=1e-6)
    assert len(preview.edges) == 9


def test_a_refusal_is_the_features_own() -> None:
    features = _web([line("e1", (200, 200), (220, 200))])
    preview = _preview(features)
    evaluation = evaluate_tree(EvaluateTreeRequest.model_validate(pb.request(features)))
    assert preview.error is not None
    assert preview.error == evaluation.result.features[-1].error
    assert (preview.triangles, preview.edges) == ([], [])


def test_previewing_leaves_the_part_as_it_was() -> None:
    """The preview meshes a copy: the body and its mesh are byte-identical."""
    features = _bracket(SLOPE)
    request = EvaluateTreeRequest.model_validate(pb.request(features[:-1]))
    reset_rebuild_cache()
    before = evaluate_tree(request).glb
    _preview(features)
    assert evaluate_tree(request).glb == before
    reset_rebuild_cache()
    _preview(features)
    assert evaluate_tree(request).glb == before
