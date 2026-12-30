"""Level 1 of the ladder: independent references for four of the five parts.

Builds the bracket, enclosure, hub and duct of ``bench-3.md`` with plain
build123d, never through Loft, and prints each volume and size before and after
its named edit. The gear has its own script, ``helical-gear.py``.

Compare a STEP file exported from Loft with its reference::

    uv run python docs/reference-parts/level-1.py
    uv run python docs/reference-parts/level-1.py --step hub.step --part hub --edited

The comparison exits 1 when the volume is more than 1e-4 relative away. Like
the other scripts here it imports build123d, which only a QA probe may do.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import argparse
import math
from collections.abc import Callable

from build123d import (
    Axis,
    Box,
    Circle,
    Cylinder,
    Face,
    GeomType,
    Plane,
    Polyline,
    Pos,
    Rectangle,
    Rot,
    Shape,
    fillet,
    import_step,
    loft,
    make_face,
    revolve,
)

VOLUME_REL_TOL = 1e-4


def bracket(plate: float) -> Shape:
    """100 x 60 plate, four 9 mm holes, a 30 x 15 boss with a 14 mm bore."""
    body = Pos(50, 30, plate / 2) * Box(100, 60, plate)
    body = fillet(body.edges().filter_by(Axis.Z), 5)
    body += Pos(50, 30, plate + 7.5) * Cylinder(15, 15)
    for x in (10, 90):
        for y in (10, 50):
            body -= Pos(x, y, 0) * Cylinder(4.5, 200)
    root = [
        edge
        for edge in body.edges().filter_by(GeomType.CIRCLE)
        if abs(edge.radius - 15) < 1e-6 and abs(edge.center().Z - plate) < 1e-6
    ]
    return fillet(root, 2) - Pos(50, 30, 0) * Cylinder(7, 200)


def enclosure(length: float) -> Shape:
    """A block drafted 2 degrees from its base, shelled 2 mm, open at the top."""
    slope, cosine = math.tan(math.radians(2)), math.cos(math.radians(2))

    def frustum(half_x: float, half_y: float, low: float, high: float) -> Shape:
        return loft(
            [
                Pos(0, 0, z)
                * Rectangle(2 * (half_x - z * slope), 2 * (half_y - z * slope))
                for z in (low, high)
            ],
            ruled=True,
        )

    wall = 2 / cosine
    body = frustum(length / 2, 30, 0, 30) - frustum(length / 2 - wall, 30 - wall, 2, 30)
    rim_x, rim_y = length / 2 - 30 * slope, 30 - 30 * slope
    rim = [
        edge
        for edge in body.edges()
        if abs(edge.center().Z - 30) < 1e-6
        and (
            abs(abs(edge.center().X) - rim_x) < 1e-6
            or abs(abs(edge.center().Y) - rim_y) < 1e-6
        )
    ]
    assert len(rim) == 4
    return fillet(rim, 1)


def hub(rim: float) -> Shape:
    """A revolved half profile, six 18 mm holes at radius 35, R2 on the rims."""
    points = [(10, 0), (20, 0), (20, 15), (50, 15), (50, 5), (rim, 5), (rim, 35)]
    points += [(50, 35), (50, 25), (20, 25), (20, 40), (10, 40)]
    section: Face = Plane.XZ * make_face(Polyline(*points, close=True))
    body = revolve(section, Axis.Z)
    for step in range(6):
        body -= Rot(0, 0, 60 * step) * Pos(35, 0, 20) * Cylinder(9, 60)
    rims = [
        edge
        for edge in body.edges().filter_by(GeomType.CIRCLE)
        if abs(edge.radius - rim) < 1e-6
    ]
    assert len(rims) == 2
    return fillet(rims, 2)


def duct(diameter: float) -> Shape:
    """Round to 60 mm square over 80 mm, 2 mm wall, a flange on each end."""
    bore = diameter / 2 - 2
    outer = loft([Circle(diameter / 2), Pos(0, 0, 80) * Rectangle(60, 60)])
    inner = loft([Circle(bore), Pos(0, 0, 80) * Rectangle(56, 56)])
    bottom = Pos(0, 0, -3) * (Cylinder(50, 6) - Cylinder(bore, 6))
    top = Pos(0, 0, 83) * (Box(100, 100, 6) - Box(56, 56, 6))
    return bottom + (outer - inner) + top


PARTS: dict[str, tuple[Callable[[float], Shape], float, float]] = {
    "bracket": (bracket, 8, 10),
    "enclosure": (enclosure, 100, 120),
    "hub": (hub, 60, 65),
    "duct": (duct, 60, 64),
}


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--step", help="a STEP file exported from Loft")
    parser.add_argument("--part", choices=sorted(PARTS))
    parser.add_argument("--edited", action="store_true", help="after the named edit")
    args = parser.parse_args()
    if args.step is None:
        for name, (build, before, after) in PARTS.items():
            for value in (before, after):
                body = build(value)
                size = [round(x, 3) for x in body.bounding_box().size]
                print(f"{name:10} {value:5g}  {body.volume:12.4f} mm3  {size}")
        return 0
    if args.part is None:
        parser.error("--step needs --part")
    build, before, after = PARTS[args.part]
    expected = build(after if args.edited else before).volume
    found = import_step(args.step)
    relative = abs(found.volume - expected) / expected
    print(f"{args.part}: STEP {found.volume:.4f}, reference {expected:.4f}")
    print(f"relative {relative:.1e}, solids {len(found.solids())}")
    return 0 if relative <= VOLUME_REL_TOL and len(found.solids()) == 1 else 1


if __name__ == "__main__":
    raise SystemExit(main())
