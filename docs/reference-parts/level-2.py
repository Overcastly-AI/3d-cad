"""Level 2 of the ladder: independent references for parts 2a and 2b.

Builds the pillow block and the sheet-metal tray of ``bench-3.md`` with plain
build123d, never through Loft, and prints each volume and size before and after
its named edit. It imports build123d, which only a QA probe may do::

    uv run python docs/reference-parts/level-2.py
    uv run python docs/reference-parts/level-2.py --step tray.step --part tray --edited
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false

import argparse
from collections.abc import Callable
from typing import Any

from build123d import (
    Align,
    Axis,
    Box,
    Circle,
    Cylinder,
    GeomType,
    Plane,
    Pos,
    Rectangle,
    Rot,
    SlotOverall,
    chamfer,
    extrude,
    fillet,
    import_step,
)

VOLUME_REL_TOL = 1e-4
UP = (Align.CENTER, Align.CENTER, Align.MIN)


def pillow_block(height: float) -> Any:
    """Bore axis along Y at *height* above the base bottom."""
    foot: Any = Pos(0, 7.5) * Rectangle(120, 15)
    tower: Any = Pos(0, height / 2) * Rectangle(60, height)
    profile: Any = foot + tower + Pos(0, height) * Circle(30)
    body: Any = extrude(Plane.XZ * profile, 20, both=True)
    body -= Pos(0, 0, height) * Rot(90, 0, 0) * Cylinder(17.5, 100)
    for x in (-47.5, 47.5):
        body -= Pos(x, 0, 0) * extrude(SlotOverall(23, 13), 100, both=True)
    body -= Pos(0, 0, height) * Cylinder(2.5, 100, align=UP)
    along = body.edges().filter_by(Axis.Y)
    roots = [
        e
        for e in along
        if abs(abs(e.center().X) - 30) < 1e-6 and abs(e.center().Z - 15) < 1e-6
    ]
    body = fillet(roots, 5)
    corners = [
        e for e in body.edges().filter_by(Axis.Z) if abs(abs(e.center().X) - 60) < 1e-6
    ]
    body = fillet(corners, 2)
    rims = [
        e
        for e in body.edges().filter_by(GeomType.CIRCLE)
        if abs(e.radius - 17.5) < 1e-6
    ]
    assert (len(roots), len(corners), len(rims)) == (2, 4, 2)
    return chamfer(rims, 1)


def tray(height: float) -> Any:
    """200 x 120 outside; flanges *height* outside; 1.5 mm corner reliefs.

    The cutout is centered on the flat of the front flange, Z 3 to *height*.
    """

    def flange(width: float) -> Any:
        bend: Any = Cylinder(3, width - 3) - Cylinder(1.5, width - 3)
        bend = (Rot(0, 90, 0) * bend) & (Pos(0, -5, -5) * Box(500, 10, 10))
        wall = Pos(0, -2.25, 1.5) * Box(width, 1.5, height - 4.5, align=UP)
        root = Pos(0, -2.25, 0) * Box(width - 3, 1.5, 1.5, align=UP)
        return Pos(0, 0, 3) * (bend + wall + root)

    body: Any = Box(194, 114, 1.5, align=UP)
    for x in (-97, 97):
        for y in (-57, 57):
            body -= Pos(x, y, 0) * Box(3, 3, 9)
    for width, out, turn in (
        (194, 57, 0),
        (114, 97, 90),
        (194, 57, 180),
        (114, 97, 270),
    ):
        body += Rot(0, 0, turn) * Pos(0, -out, 0) * flange(width)
    for x in (-85, 85):
        for y in (-45, 45):
            body -= Pos(x, y, 0) * Cylinder(2.1, 9)
    return body - Pos(0, -58.5, (height + 3) / 2) * Box(40, 3, 20)


PARTS: dict[str, tuple[Callable[[float], Any], float, float]] = {
    "pillow-block": (pillow_block, 40, 50),
    "tray": (tray, 25, 30),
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
                print(f"{name:12} {value:5g}  {body.volume:12.4f} mm3  {size}")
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
