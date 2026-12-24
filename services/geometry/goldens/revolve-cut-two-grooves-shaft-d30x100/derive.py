"""Closed form for the two-groove shaft: no kernel, no solver.

Every region is an axis-parallel rectangle in the sketch, revolved about X. A
rectangle spanning x in [a, b] and radius [r0, r1] sweeps pi (r1^2 - r0^2)
(b - a), with its centroid at (a + b) / 2. The grooves are drawn past the
shaft's surface, so each removes only up to the shaft's radius.
"""

import math
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Derived:
    volume: float
    area: float
    centroid: tuple[float, float, float]


Box = tuple[float, float, float, float]


def _boxes(feature: dict[str, Any]) -> list[Box]:
    """Each closed loop of four sides as ``(x0, x1, r0, r1)``, in drawn order."""
    lines = feature["feature"]["params"]["entities"]
    boxes: list[Box] = []
    for i in range(0, len(lines), 4):
        ends = [line[end] for line in lines[i : i + 4] for end in ("start", "end")]
        xs, rs = [p["x"] for p in ends], [p["y"] for p in ends]
        boxes.append((min(xs), max(xs), min(rs), max(rs)))
    return boxes


def derive(model: dict[str, Any]) -> Derived:
    ((x0, x1, _, radius),) = _boxes(model["features"][0])
    volume = math.pi * radius**2 * (x1 - x0)
    moment = volume * (x0 + x1) / 2
    # The whole shaft's skin; each groove trades its strip for a floor and walls.
    area = 2 * math.pi * radius * (x1 - x0) + 2 * math.pi * radius**2
    for a, b, floor, _ in _boxes(model["features"][2]):
        ring = math.pi * (radius**2 - floor**2)
        volume -= ring * (b - a)
        moment -= ring * (b - a) * (a + b) / 2
        area += 2 * ring - 2 * math.pi * (radius - floor) * (b - a)
    return Derived(volume, area, (moment / volume, 0.0, 0.0))
