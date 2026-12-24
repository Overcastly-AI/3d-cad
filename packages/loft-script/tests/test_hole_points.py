"""A script that edits a Hole keeps its points' ids, against a real stack.

A drawing's dimension follows a hole by its point's id, so a script that reads a hole,
changes its list and writes it back must leave each point the one it was.
"""

from __future__ import annotations

import itertools

import loft
import pytest
from loft_wire.features import HoleFeature
from loft_wire.hole_params import HolePoint

from .conftest import Stack

_emails = (f"hole-{n}@example.com" for n in itertools.count())


def _hole(face_of: str, *xs: float) -> HoleFeature:
    at = [{"x": x, "y": 12.5, "z": 10.0} for x in xs]
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": 40.0, "y": 12.5, "z": 10.0},
        "area_mm2": 2000.0,
    }
    face = {
        "kind": "subshape",
        "feature_id": face_of,
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }
    params = {
        "face": face,
        "position": at[0],
        "extra_positions": at[1:],
        "diameter_mm": 6.0,
        "depth": {"kind": "through_all"},
    }
    return HoleFeature.model_validate({"type": "hole", "version": 1, "params": params})


def test_a_scripted_edit_keeps_each_points_id(stack: Stack) -> None:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="loft-script-pass"
    ) as session:
        part = session.new_part("Plate")
        sketch = part.sketch(on="XY")
        sketch.rect(80.0, 25.0)
        sketch.solve()
        plate = part.extrude(sketch, 10.0)
        made = part.create_feature("Hole1", _hole(str(plate.id), 20, 40, 60)).feature
        found = part.feature(made.id).feature
        assert isinstance(found, HoleFeature)
        first, second, third = found.params.positions()
        assert [p.id for p in (first, second, third)] == ["p0", "p1", "p2"]

        # The second removed, the third moved into its place, a new one after it.
        moved = third.model_copy(update={"x": 40.0})
        points = [moved, HolePoint(x=70.0, y=12.5, z=10.0)]
        params = found.params.model_copy(
            update={"position": first, "extra_positions": points}
        )
        part.update_feature(
            made.id, feature=found.model_copy(update={"params": params})
        )
        again = part.feature(made.id).feature
        assert isinstance(again, HoleFeature)
        kept = [(p.x, p.id) for p in again.params.positions()]
        assert kept[:2] == [(20.0, "p0"), (40.0, "p2")]
        assert kept[2][0] == 70.0
        assert kept[2][1] not in {None, "p0", "p1", "p2"}
        assert part.mass_properties().volume == pytest.approx(
            80 * 25 * 10 - 3 * 3.141592653589793 * 9 * 10, rel=1e-9
        )
