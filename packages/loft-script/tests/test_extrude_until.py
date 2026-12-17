"""Extrude extents that end at geometry, from a script (EXTRUDE-EXTENTS).

Through All: a 20 x 20 x 10 block on XY (x, y in 0..20) and an R3 hole at
(10, 10) cut Through All from the block's bottom face: 4000 - 90 pi mm^3,
whatever ``distance_mm`` says.

To Face: a datum through the Y axis at 30 deg from XY. The XY normal +Z turned
right-handed about +Y by 30 deg is (sin 30, 0, cos 30), so the plane is
x sin 30 + z cos 30 = 0, i.e. z = -x tan 30. An R2 circle at (20, 0) on XY
extrudes until that plane, which lies below it, so the extrude runs down. The
end is a plane, so the volume is the disc area times the height at its centre:
4 pi * 20 tan 30 = 80 pi / sqrt(3) mm^3.
"""

from __future__ import annotations

import itertools
import math

import loft
import pytest
from loft.sketch import Sketch
from loft_wire.features import DatumPlaneRef, ExtrudeParamsV1

from .conftest import Stack

_emails = (f"until-{n}@example.com" for n in itertools.count())


def _block(part: loft.Part) -> None:
    sketch = part.sketch(on="XY")
    sketch.rect(20.0, 20.0, at=(0.0, 0.0))
    sketch.solve()
    part.extrude(sketch, 10.0)


def _circle(part: loft.Part, x: float, y: float, r: float) -> Sketch:
    sketch = part.sketch(on="XY")
    sketch.circle((x, y), radius=r)
    sketch.solve()
    return sketch


def test_a_scripted_through_all_cut_ignores_its_distance(stack: Stack) -> None:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="loft-script-pass"
    ) as session:
        part = session.new_part("Through all")
        _block(part)
        hole = part.extrude(
            _circle(part, 10.0, 10.0, 3.0), 1.0, operation="cut", extent="through_all"
        )
        volume = part.mass_properties().volume
    params = hole.feature.params
    assert isinstance(params, ExtrudeParamsV1)
    assert params.extent == "through_all" and params.to_face is None
    assert volume == pytest.approx(4000.0 - 90.0 * math.pi, abs=1e-6)


def test_a_scripted_to_face_ends_on_a_datum(stack: Stack) -> None:
    with loft.register(
        stack.gateway_url, email=next(_emails), password="loft-script-pass"
    ) as session:
        part = session.new_part("To face")
        plane = part.plane_at_angle("Y", 30.0, reference="XY")
        post = part.extrude(
            _circle(part, 20.0, 0.0, 2.0), 1.0, extent="to_face", to_face=plane
        )
        props = part.mass_properties()
    params = post.feature.params
    assert isinstance(params, ExtrudeParamsV1)
    assert params.to_face == plane
    assert props.volume == pytest.approx(80.0 * math.pi / math.sqrt(3.0), abs=1e-6)
    assert props.bounding_box.max.z == pytest.approx(0.0, abs=1e-6)


def test_to_face_takes_an_origin_plane_name(stack: Stack) -> None:
    """``to_face="XY"`` is the origin plane's ref; a post drawn on a sketch
    plane is refused as unreachable (it lies in the plane), at evaluate."""
    with loft.register(
        stack.gateway_url, email=next(_emails), password="loft-script-pass"
    ) as session:
        part = session.new_part("To origin plane")
        post = part.extrude(
            _circle(part, 0.0, 0.0, 2.0), 1.0, extent="to_face", to_face="XY"
        )
        result = part.evaluate().feature(post.id)
    params = post.feature.params
    assert isinstance(params, ExtrudeParamsV1)
    assert params.to_face == DatumPlaneRef(kind="datum_plane", plane="XY")
    assert result is not None and result.error is not None
    assert result.error.code == "extent_face_unreachable"
