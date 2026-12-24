"""The offset lip on a drafted rim, derived without a kernel.

Reads the edited dimensions from model.json (rim 130 x 80 at z = 35, 1.5
degrees of draft, R6 corners, 2 mm wall, lip offset 1 mm, 1.5 mm tall) and
computes volume, area and centroid from plane geometry alone.

Every wall is a plane leaning by d, so a section at height z is a rectangle
whose sides move in by tan(d) per mm below the rim. A corner round is a
circular cylinder along the leaning corner edge e; a horizontal plane cuts the
same shape from it at every height, moved along e. With p the angle the two
walls enclose and e = (ex, ey, ez) unit, in the plane across e the round
removes R^2 (cot(p/2) - (pi - p)/2), and 1/ez of that in a horizontal section.
Its horizontal section is an ellipse, semi-axes R and R/ez, long axis along
the corner's bisector. The shell's inside is the same solid 2 mm in along each
wall's normal (R4 on the same axes), from z = 2 up.

The lip's outer edge is the rim's outer edge moved 1 mm in: by Steiner's
formula its area is A - P + pi and its length P - 2 pi, P the rim's perimeter
(its ellipse arcs by Simpson's rule: the only quadrature here).
"""

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class Derived:
    volume: float
    surface_area: float
    centroid: tuple[float, float, float]


@dataclass(frozen=True)
class Prism:
    """A drafted, rounded box; ``width`` and ``depth`` at the rim height."""

    width: float
    depth: float
    radius: float
    rim: float
    draft: float

    def _corner(self) -> tuple[float, float]:
        """(angle p between the walls, ez of the corner edge)."""
        t = math.tan(self.draft)
        ez = 1.0 / math.sqrt(1.0 + 2.0 * t * t)
        # Outward normals (cos d, 0, -sin d) and (0, cos d, -sin d).
        return math.pi - math.acos(math.sin(self.draft) ** 2), ez

    def sides(self, z: float) -> tuple[float, float]:
        inset = 2.0 * (self.rim - z) * math.tan(self.draft)
        return self.width - inset, self.depth - inset

    def area(self, z: float) -> float:
        p, ez = self._corner()
        cut = self.radius**2 * (1.0 / math.tan(p / 2.0) - (math.pi - p) / 2.0) / ez
        w, d = self.sides(z)
        return w * d - 4.0 * cut

    def moment(self, z0: float, z1: float) -> tuple[float, float]:
        """Volume and first z-moment between two heights. The section area is
        quadratic in z, so Simpson's rule is exact for both."""
        h, m = z1 - z0, (z0 + z1) / 2.0
        a, b, c = self.area(z0), self.area(m), self.area(z1)
        return h / 6.0 * (a + 4 * b + c), h / 6.0 * (a * z0 + 4 * b * m + c * z1)

    def _trim(self) -> float:
        """How far a round eats into a straight side, along that side.

        The tangent line on a wall lies R cot(p/2) from the corner edge,
        measured in the wall across e; at one height that is 1/sin of the
        angle between e and the level line of the wall."""
        p, ez = self._corner()
        along = math.tan(self.draft) * ez  # e . x, x the wall's level line
        return self.radius / math.tan(p / 2.0) / math.sqrt(1.0 - along * along)

    def walls(self, z0: float, z1: float) -> float:
        """Lateral area between two heights: four trapezia and four rounds."""
        p, ez = self._corner()
        w, d = self.sides((z0 + z1) / 2.0)
        flat = 2.0 * (w + d - 4.0 * self._trim()) / math.cos(self.draft)
        # A cylinder between parallel planes: its arc times its slant length.
        rounds = 4.0 * self.radius * (math.pi - p) / ez
        return (flat + rounds) * (z1 - z0)

    def perimeter(self, z: float) -> float:
        p, ez = self._corner()
        half = (math.pi - p) / 2.0
        n = 2000
        # The arc is centred on the ellipse's long axis.
        speed = [
            self.radius * math.hypot(math.sin(u) / ez, math.cos(u))
            for u in (-half + 2.0 * half * i / n for i in range(n + 1))
        ]
        arc = (
            2.0
            * half
            / n
            / 3.0
            * (speed[0] + speed[-1] + 4 * sum(speed[1:-1:2]) + 2 * sum(speed[2:-1:2]))
        )
        w, d = self.sides(z)
        return 2.0 * (w + d) - 8.0 * self._trim() + 4.0 * arc


def derive(model: dict[str, Any]) -> Derived:
    features: dict[str, Any] = {
        item["id"][-4:]: item["feature"]["params"] for item in model["features"]
    }
    base: list[dict[str, float]] = [
        p for e in features["1001"]["entities"] for p in (e["start"], e["end"])
    ]
    width = max(p["x"] for p in base) - min(p["x"] for p in base)
    depth = max(p["y"] for p in base) - min(p["y"] for p in base)
    rim: float = features["1002"]["distance_mm"]
    draft = math.radians(-features["1008"]["angle_deg"])
    radius: float = features["1003"]["radius_mm"]
    wall: float = features["1004"]["thickness_mm"]
    inset: float = features["1006"]["constraints"][0]["value_mm"]
    lip: float = features["1007"]["distance_mm"]

    outer = Prism(width, depth, radius, rim, draft)
    shrink = 2.0 * wall / math.cos(draft)
    inner = Prism(width - shrink, depth - shrink, radius - wall, rim, draft)

    v_out, m_out = outer.moment(0.0, rim)
    v_in, m_in = inner.moment(wall, rim)
    around = outer.perimeter(rim)
    top = outer.area(rim) - inset * around + math.pi * inset**2
    ring = top - inner.area(rim)
    volume = v_out - v_in + lip * ring
    moment = m_out - m_in + lip * ring * (rim + lip / 2.0)
    area = (
        outer.area(0.0)
        + outer.walls(0.0, rim)
        + (outer.area(rim) - top)  # the ledge left outside the lip
        + lip * (around - 2.0 * math.pi * inset)
        + ring
        + lip * inner.perimeter(rim)
        + inner.walls(wall, rim)
        + inner.area(wall)
    )
    return Derived(volume, area, (0.0, 0.0, moment / volume))


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    print(derive(json.loads((here / "model.json").read_text())))
