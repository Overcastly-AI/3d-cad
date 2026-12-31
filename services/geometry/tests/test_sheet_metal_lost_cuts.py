"""A blank never leaves out a cut without saying so.

A cut made after the last fold that opens the outline (a slot in a rim, a corner cut
off) or crosses a bend line is not a closed loop in one flat face, so the layouts do
not see it. The blank came out whole and a shop would have cut the wrong part. The
fold-back volume catches every such case. Measured on all sheet-metal goldens, an
honest blank accounts for its part to 2e-15 relative; the bound is 1e-8.
"""

from pathlib import Path
from typing import Any

import pytest
from build123d import Box, Pos
from build123d.topology import Shape
from geometry.features.evaluate import evaluate_tree
from geometry.sheet_metal import FlatPattern, UnfoldCutoutError, unfold_sheet_metal
from loft_wire.features import EvaluateTreeRequest

_GOLDENS = Path(__file__).resolve().parent.parent / "goldens-sheet-metal"
#: Base 50 x 20 x 2 on XY, a flange up at x = 50..55, tangent line z = 5, rim z = 35.
_L = "l-bracket-edge-flange"
_PAN = "pan-four-flange-perp-unfold"
_PARTIAL = "partial-flange-founder-unfold"


def _unfold(
    golden: str, cut: Shape[Any] | None = None, add: Shape[Any] | None = None
) -> FlatPattern:
    model = (_GOLDENS / golden / "model.json").read_text("utf-8")
    e = evaluate_tree(EvaluateTreeRequest.model_validate_json(model))
    assert e.body is not None and e.sheet_metal_defaults is not None
    live = e.body
    if cut is not None:
        live = (live - cut).solids()[0]
    if add is not None:
        live = (live + add).solids()[0]
    return unfold_sheet_metal(
        e.unfold_body or e.body,
        e.bend_provenance,
        e.sheet_metal_defaults.thickness_mm,
        e.sheet_metal_defaults.k_factor,
        reliefs=e.corner_reliefs or None,
        live_body=live,
    )


@pytest.mark.parametrize(
    ("golden", "cut"),
    [
        pytest.param(_L, Pos(55, 10, 8) * Box(8, 6, 8), id="window-across-the-bend"),
        pytest.param(_L, Pos(55, 10, 35) * Box(8, 6, 10), id="slot-in-the-rim"),
        pytest.param(_L, Pos(55, 0, 35) * Box(8, 10, 10), id="flange-corner"),
        pytest.param(_L, Pos(0, 10, 0) * Box(10, 6, 10), id="slot-in-the-base-edge"),
        pytest.param(_L, Pos(0, 0, 0) * Box(10, 10, 10), id="base-corner"),
        pytest.param(_L, Pos(0, 0, 0) * Box(1, 1, 10), id="tiny-base-corner"),
        pytest.param(_PAN, Pos(20, 35, 30) * Box(8, 8, 10), id="slot-in-a-tray-rim"),
        pytest.param(_PARTIAL, Pos(100, 100, 0) * Box(20, 20, 10), id="partial-base"),
    ],
)
def test_a_cut_the_blank_cannot_show_is_refused(golden: str, cut: Shape[Any]) -> None:
    with pytest.raises(UnfoldCutoutError, match="cannot be laid flat yet"):
        _unfold(golden, cut)


def test_a_lost_slot_is_not_hidden_by_a_hole_the_blank_does_show() -> None:
    """The developed hole's area is reconciled; that must not absorb the slot."""
    cut = Pos(20, 10, 0) * Box(4, 4, 10) + Pos(55, 10, 35) * Box(8, 6, 10)
    with pytest.raises(UnfoldCutoutError, match="cannot be laid flat yet"):
        _unfold(_L, cut)


def test_material_added_to_the_sheet_is_refused() -> None:
    with pytest.raises(UnfoldCutoutError, match="more material"):
        _unfold(_L, add=Pos(-2, 10, 1) * Box(4, 20, 2))


def test_a_window_inside_one_face_still_develops() -> None:
    pattern = _unfold(_L, Pos(55, 10, 20) * Box(8, 6, 8))
    assert len(pattern.cutouts) == 4
    assert pattern.flat_area_mm2 == pytest.approx(
        _unfold(_L).flat_area_mm2 - 48, abs=1e-9
    )
