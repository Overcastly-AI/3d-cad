"""A right union the integrity guard refused (WEB-FALSE-GUARD).

The December enclosure: a 120 x 80 x 35 box, its sides drafted 1.5 degrees about
its top, R6 corners, R3 round the bottom, shelled 2 mm open at the top. Shell
leaves the edges of its flat inside floor overlapping by 0.00076 mm at each
corner, inside the vertices' tolerance. The area of a loop that does not close
depends on where it is measured from, and OCCT measures each face from its own
edge, so a web that cut the floor in two "gained" 0.2 mm^3, five times the
guard's slack of 1e-6.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownArgumentType=false, reportUnknownVariableType=false
# pyright: reportPrivateUsage=false, reportAttributeAccessIssue=false

import math
import sys
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from structlog.testing import capture_logs

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build123d import (
    Edge,
    Face,
    GeomType,
    Plane,
    Solid,
    Vector,
    Wire,
    export_step,
    import_step,
)
from geometry.kernel.boolean_guard import (
    BooleanError,
    BooleanIntegrityError,
    guarded_boolean,
)
from geometry.kernel.draft import draft_body
from geometry.kernel.fillet import fillet_body
from geometry.kernel.healing import measured_shape, shape_volume
from geometry.kernel.properties import _boundary_flux, common_volumes
from geometry.kernel.rib import RibSpec, build_rib, join_rib
from geometry.kernel.shell import shell_body
from OCP.gp import gp_Pnt
from test_rib_joints import Point, _check_manifold, _lines


@cache
def _enclosure() -> Solid:
    box = Solid.make_box(120, 80, 35)
    sides = [f for f in box.faces() if abs(f.normal_at().Z) < 0.5]
    body = draft_body(box, sides, Plane((0, 0, 35)), 1.5)
    if body.volume > box.volume:
        body = draft_body(box, sides, Plane((0, 0, 35)), -1.5)
    corners = [e for e in body.edges() if abs(e.tangent_at(0.5).Z) > 0.5]
    body = fillet_body(body, corners, 6.0)
    foot = [e for e in body.edges() if max(v.Z for v in e.vertices()) < 1e-6]
    body = fillet_body(body, foot, 3.0)
    body = shell_body(body, [f for f in body.faces() if f.center().Z > 34.9], 2.0)
    return body.solids()[0]


def _web(draft: float) -> Solid:
    """The report's web: 1.2 thick on XY + 14, from (30, 20) to (30, 50)."""
    spec = RibSpec("normal", 1.2, "symmetric", None, False, draft)
    plane = Plane((0, 0, 14))
    return build_rib(plane, _lines(((30, 20), (30, 50))), spec, _enclosure()).solids[0]


def _shoelace(face: Face, about: Point) -> float:
    """A level face's area as seen from *about*, from points along its edges."""
    middle = face.bounding_box().center()
    total = 0.0
    for edge in face.outer_wire().edges():
        points = [edge.position_at(k / 2_000) for k in range(2_001)]
        x, y = np.array([p.X for p in points]), np.array([p.Y for p in points])
        # The way round the face, whichever way the edge runs.
        turn = (x[0] - middle.X) * (y[-1] - middle.Y)
        turn -= (x[-1] - middle.X) * (y[0] - middle.Y)
        x, y = x - about[0], y - about[1]
        swept = float(np.sum(x[:-1] * y[1:] - x[1:] * y[:-1])) / 2
        total += math.copysign(swept, swept * turn)
    return total


def _floor(body: Any) -> list[Face]:
    return [
        f
        for f in body.faces()
        if f.geom_type == GeomType.PLANE and abs(f.center().Z - 2) < 1e-6
    ]


def test_the_union_is_right_and_the_reading_is_not() -> None:
    """Seen from any ONE point, the two halves of the floor and the web's foot
    are the floor it had. Seen each from its own edge, they are not."""
    web = _web(0.0)
    union = _enclosure().fuse(web).solids()[0]
    before, after = _floor(_enclosure()), _floor(union)
    foot = min(web.faces(), key=lambda f: f.center().Z)
    assert (len(before), len(after)) == (1, 2)
    for about in ((0.0, 0.0), (60.0, 40.0), (30.0, 10.0)):
        pieces = sum(_shoelace(f, about) for f in (*after, foot))
        assert pieces == pytest.approx(_shoelace(before[0], about), abs=1e-5)
    read = sum(f.area for f in after) + foot.area - before[0].area
    assert read == pytest.approx(-0.040, abs=0.002)


@pytest.mark.parametrize("draft", [0.0, 2.0])
def test_a_web_in_the_moulded_enclosure(draft: float, tmp_path: Path) -> None:
    body, web = _enclosure(), _web(draft)
    joined = join_rib(body, [web], shape_volume(body)).shape
    _check_manifold(joined)
    common = common_volumes((joined, body, web))
    assert common is not None
    assert common[0] - common[1] == pytest.approx(web.volume, abs=1e-6)
    # By hand, but for the ends: from wall to wall at the web's middle height
    # and 12 down, 76 long less what the walls lean in.
    lean = math.tan(math.radians(1.5))
    top, low = 1.2, 1.2 + 24 * math.tan(math.radians(draft))
    length = 80 - 4 / math.cos(math.radians(1.5)) - 2 * lean * (35 - 8)
    assert web.volume == pytest.approx(12 * (top + low) / 2 * length, rel=2e-3)
    # The reader closes the floor's loops its own way, web or no web, which moves
    # both volumes by the same 0.197; the web between them comes back whole.
    again: list[Solid] = []
    for name, shape in (("joined", joined), ("body", body)):
        export_step(shape, tmp_path / f"{name}.step")
        again += import_step(tmp_path / f"{name}.step").solids()
    assert len(again) == 2 and all(solid.is_valid for solid in again)
    read = common_volumes(again)
    assert read is not None
    assert read[0] - read[1] == pytest.approx(web.volume, abs=1e-3)


@pytest.mark.parametrize("extra", [0.05, 0.2, 5.0])
def test_a_wrong_union_of_the_same_bodies_is_still_refused(extra: float) -> None:
    """Metal nobody asked for, down to a quarter of the error that was forgiven:
    the slack is what it was."""
    body, web = _enclosure(), _web(0.0)
    size = extra ** (1 / 3)
    lump = Solid.make_box(size, size, size, Plane((60, 40, 2)))
    wrong = body.fuse(web).fuse(lump).solids()[0]

    def attempt(fuzzy: float | None) -> Any:
        if fuzzy is not None:
            raise BooleanError("no repair")
        return measured_shape(wrong)

    with (
        capture_logs() as logs,
        pytest.raises(BooleanIntegrityError, match="came out wrong"),
    ):
        guarded_boolean(
            attempt, "union", (body, web), shape_volume(body), shape_volume(web)
        )
    # The reason is for the log; the message is for the user.
    (refused,) = [entry for entry in logs if entry["event"] == "boolean_refused"]
    assert "exceeds the sum" in refused["violation"]


# --- the reading itself -----------------------------------------------------


def _flux(solid: Solid) -> float:
    """The volume with every face taken round its boundary, from a point well
    off the solid's middle."""
    return sum(_boundary_flux(f, gp_Pnt(3, -2, 1)) for f in solid.faces())


def test_a_flat_face_with_a_spline_edge() -> None:
    """The cap of a slab, 3 above the point it is measured from: 3 / 3 times the
    shoelace area under the curve (its straight edge runs through the origin)."""
    curve = Edge.make_spline(
        [Vector(*p) for p in ((0, 0), (7, 9), (18, 4), (31, 12), (40, 0))]
    )
    cap = Face(Wire([curve, Edge.make_line((40, 0), (0, 0))]))
    slab = Solid.extrude(cap, Vector(0, 0, 5))
    top = max(slab.faces(), key=lambda f: f.center().Z)
    points = [curve.position_at(k / 20_000) for k in range(20_001)]
    x, y = np.array([p.X for p in points]), np.array([p.Y for p in points])
    area = abs(float(np.sum(x[:-1] * y[1:] - x[1:] * y[:-1]))) / 2
    assert _boundary_flux(top, gp_Pnt(0, 0, 2)) == pytest.approx(area, rel=1e-7)


def test_round_faces_cut_by_each_other() -> None:
    """A rod of radius 10 with a radius 6 hole across it. The hole takes the
    integral over its disc of the rod's chord there, 2 sqrt(100 - x^2)."""
    rod = Solid.make_cylinder(10, 60, Plane((0, 0, -30)))
    drill = Solid.make_cylinder(6, 40, Plane((0, -20, 0), z_dir=(0, 1, 0)))
    part = (rod - drill).solids()[0]
    nodes, weights = np.polynomial.legendre.leggauss(60)
    angle = (nodes + 1) * math.pi / 2
    x = 6 * np.cos(angle)
    strip = 2 * np.sqrt(36 - x**2) * 2 * np.sqrt(100 - x**2) * 6 * np.sin(angle)
    hole = float(np.sum(weights * strip)) * math.pi / 2
    assert _flux(part) == pytest.approx(6000 * math.pi - hole, rel=1e-7)


@pytest.mark.parametrize(
    ("solid", "volume"),
    [
        (Solid.make_cone(8, 3, 12), math.pi * 12 * (64 + 24 + 9) / 3),
        (Solid.make_sphere(4), 256 * math.pi / 3),
        (Solid.make_torus(9, 2), 2 * math.pi**2 * 9 * 4),
    ],
    ids=["cone", "sphere", "torus"],
)
def test_round_solids(solid: Solid, volume: float) -> None:
    assert _flux(solid) == pytest.approx(volume, rel=1e-10)


def test_bodies_whose_faces_close_need_no_other_reading() -> None:
    box = Solid.make_box(20, 20, 20)
    ball = Solid.make_sphere(4, Plane((10, 10, 20)))
    assert common_volumes((box.fuse(ball).solids()[0], box, ball)) is None
