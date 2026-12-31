"""The parts :mod:`reuse_later_features` edits: the 72-feature gearbox housing of
``docs/design/timeline``, a small two-body part, and the big tray of the tests."""

import importlib.util
import uuid
from pathlib import Path
from typing import Any

Tree = dict[str, Any]
_TESTS = Path(__file__).resolve().parents[1] / "tests"


def housing(features: int) -> Tree:
    """``tests/_big_part_builders.py``'s tray."""
    path = _TESTS / "_big_part_builders.py"
    spec = importlib.util.spec_from_file_location("_big_part_builders", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.housing_tree(features)


def _rect(x: float, y: float, w: float, h: float) -> list[Tree]:
    corners = [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    return [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]


def _circles(*circles: tuple[float, float, float]) -> list[Tree]:
    return [
        {"id": f"c{i}", "kind": "circle", "center": {"x": x, "y": y}, "radius": r}
        for i, (x, y, r) in enumerate(circles)
    ]


class _Part:
    def __init__(self) -> None:
        self.features: list[Tree] = []
        self.ids: dict[str, str] = {}

    def add(self, name: str, kind: str, /, **params: Any) -> str:
        made = str(uuid.uuid5(uuid.NAMESPACE_OID, name))
        self.ids[name] = made
        self.features.append(
            {"id": made, "feature": {"type": kind, "version": 1, "params": params}}
        )
        return made

    def ref(self, name: str) -> Tree:
        return {"kind": "feature", "feature_id": self.ids[name]}

    def sketch(self, name: str, entities: list[Tree], plane: str = "XY") -> None:
        on = (
            {"kind": "datum_plane", "plane": plane}
            if plane in ("XY", "XZ", "YZ")
            else self.ref(plane)
        )
        self.add(name, "sketch", plane=on, entities=entities, constraints=[])

    def extrude(
        self, name: str, sketch: str, depth: float, how: str = "add", **more: Any
    ) -> None:
        """*how* is ``add``, ``cut``, or either of them with ``down``."""
        operation, _, down = how.partition(" ")
        self.add(
            name,
            "extrude",
            profile=self.ref(sketch),
            distance_mm=depth,
            operation=operation,
            direction="reverse" if down else "normal",
            **more,
        )

    def datum(self, name: str, offset: float, base: str = "XY") -> None:
        self.add(name, "datum", kind="offset", base=base, offset_mm=offset)

    def tree(self) -> Tree:
        return {
            "part_id": str(uuid.UUID(int=77)),
            "tree_version": 1,
            "features": self.features,
            "linear_deflection": 0.1,
        }


def gearbox() -> Tree:
    part = _Part()
    part.sketch("Flange sketch", _rect(0, 0, 240, 150))
    part.extrude("Flange", "Flange sketch", 12)
    part.sketch("Housing sketch", _rect(20, 15, 200, 120))
    part.extrude("Housing", "Housing sketch", 80)
    corners = {"kind": "axis_parallel", "axis": "Z"}
    part.add("Casting rounds", "fillet", edges=corners, radius_mm=8)
    part.datum("Top", 80)
    part.sketch("Cavity sketch", _rect(30, 25, 180, 100), "Top")
    part.extrude("Cavity", "Cavity sketch", 70, "cut down")
    bearings = [("Input", 58, 20, 12), ("Idler", 113, 24, 14), ("Output", 175, 28, 19)]
    part.sketch("Bosses sketch", _circles(*((x, 75, r + 2) for _, x, r, _ in bearings)))
    part.extrude("Bearing bosses", "Bosses sketch", 22)
    part.extrude("Outer bosses", "Bosses sketch", 6, "add down")
    part.datum("Seat", 22)
    for name, x, seat, bore in bearings:
        part.sketch(f"{name} seat sketch", _circles((x, 75, seat - 3)), "Seat")
        part.extrude(f"{name} seat", f"{name} seat sketch", 12, "cut down")
        part.sketch(f"{name} bore sketch", _circles((x, 75, bore - 4)), "Seat")
        part.extrude(f"{name} bore", f"{name} bore sketch", 30, "cut down")
    bolts = [(50, 20), (120, 20), (190, 20), (50, 130), (120, 130), (190, 130)]
    bolts += [(25, 75), (215, 75)]
    part.sketch("Bolt sketch", _circles(*((x, y, 2.1) for x, y in bolts)), "Top")
    part.extrude("Cover bolt holes", "Bolt sketch", 16, "cut down")
    part.sketch("Dowel sketch", _circles((80, 20, 2), (160, 130, 2)), "Top")
    part.extrude("Dowel holes", "Dowel sketch", 10, "cut down")
    for name, x, y, bolt_x, bolt_y in (
        ("front left", -20, 0, -8, 16),
        ("front right", 220, 0, 248, 16),
        ("rear left", -20, 118, -8, 134),
        ("rear right", 220, 118, 248, 134),
    ):
        part.sketch(f"Foot {name} sketch", _rect(x, y, 40, 32))
        part.extrude(f"Foot {name}", f"Foot {name} sketch", 18)
        part.sketch(f"Foot bolt {name} sketch", _circles((bolt_x, bolt_y, 5.5)))
        part.extrude(f"Foot bolt {name}", f"Foot bolt {name} sketch", 18, "cut")
    for x, y in ((45, 3), (115, 3), (185, 3), (45, 133), (185, 133)):
        part.sketch(f"Rib {x} {y} sketch", _rect(x, y, 8, 14))
        part.extrude(f"Rib {x} {y}", f"Rib {x} {y} sketch", 60)
    part.datum("Drain boss plane", 150, "XZ")
    # An open profile: the extrude of it fails, as it does in the picture.
    part.sketch("Breather sketch", _rect(140, 122, 16, 12)[:3], "Top")
    part.extrude("Breather boss", "Breather sketch", 12)
    along = {"kind": "axis_parallel", "axis": "X"}
    part.add("Outer edge rounds", "fillet", edges=along, radius_mm=1)
    part.sketch("Window sketch", _rect(128, 34, 50, 12), "XZ")
    part.extrude("Level window", "Window sketch", 28, "cut down")
    part.sketch("Drain sketch", _circles((200, 75, 9)), "Seat")
    part.extrude("Oil drain hole", "Drain sketch", 30, "cut down")
    part.sketch("Port sketch", _circles((75, 48, 6)), "XZ")
    part.extrude("Sensor port", "Port sketch", 28, "cut down")
    part.sketch("Screw sketch", _circles((63, 48, 1.6), (87, 48, 1.6)), "XZ")
    part.extrude("Sensor screws", "Screw sketch", 28, "cut down")
    for side, x in (("left", 12), ("right", 228)):
        part.sketch(f"Lifting {side} sketch", _circles((x, 75, 4)))
        part.extrude(f"Lifting hole {side}", f"Lifting {side} sketch", 12, "cut")
    part.sketch("Label sketch", _rect(60, 1, 40, 6))
    part.extrude("Label pocket", "Label sketch", 12, "cut")
    return part.tree()


def _face(part: _Part, owner: str, x: float, y: float, z: float, area: float) -> Tree:
    signature = {
        "subshape_type": "face",
        "surface": "plane",
        "normal": {"x": 0.0, "y": 0.0, "z": 1.0},
        "centroid": {"x": x, "y": y, "z": z},
        "area_mm2": area,
    }
    return {
        "kind": "subshape",
        "feature_id": part.ids[owner],
        "subshape_type": "face",
        "selector": {"selector_version": 1, "signature": signature},
    }


def _upright(part: _Part, owner: str, x: float, y: float, z0: float, z1: float) -> Tree:
    signature = {
        "subshape_type": "edge",
        "curve": "line",
        "end_a": {"x": x, "y": y, "z": z0},
        "end_b": {"x": x, "y": y, "z": z1},
        "midpoint": {"x": x, "y": y, "z": (z0 + z1) / 2},
        "length_mm": z1 - z0,
    }
    ref = {
        "kind": "subshape",
        "feature_id": part.ids[owner],
        "subshape_type": "edge",
        "selector": {"selector_version": 1, "signature": signature},
    }
    return {"kind": "edges", "refs": [ref]}


def two_bodies() -> Tree:
    """Two plates, 120 x 80 x 12 and 80 x 80 x 15, 20 apart: each with pockets, holes
    and fillets, a pattern, a mirror, and rounds that run past earlier cuts."""
    part = _Part()
    part.sketch("A sketch", _rect(-60, -40, 120, 80))
    part.extrude("A", "A sketch", 12)
    part.datum("Top", 12)

    def hole(name: str, owner: str, x: float, y: float, size: float) -> None:
        middle, area, top = (0, 9600, 12) if owner == "A" else (120, 6400, 15)
        part.add(
            name,
            "hole",
            face=_face(part, owner, middle, 0, top, area),
            position={"x": x, "y": y, "z": top},
            diameter_mm=size,
            depth={"kind": "through_all"},
        )

    part.sketch("Slot sketch", _rect(-50, -30, 8, 12), "Top")
    part.extrude("Slot", "Slot sketch", 4, "cut down")
    across = {"kind": "linear", "direction": {"x": 1.0, "y": 0.0, "z": 0.0}}
    part.add("Slots", "pattern", pattern={**across, "spacing_mm": 15.0, "count": 4})
    hole("A hole 1", "A", -40, 10, 6)
    hole("A hole 2", "A", -20, 10, 5)
    part.datum("Middle", 0, "YZ")
    part.sketch("Pocket sketch", _rect(20, 20, 14, 10), "Top")
    part.extrude("Pocket", "Pocket sketch", 5, "cut down")
    scope = {"kind": "features", "features": [part.ref("Pocket")]}
    part.add("Mirrored", "mirror", plane=part.ref("Middle"), scope=scope)
    corner = _upright(part, "Pocket", 20, 20, 7, 12)
    part.add("Pocket corner", "fillet", edges=corner, radius_mm=2)
    part.sketch("B sketch", _rect(80, -40, 80, 80))
    part.extrude("B", "B sketch", 15, merge=False)
    part.datum("B top", 15)
    part.sketch("B pocket sketch", _rect(95, -20, 20, 16), "B top")
    part.extrude("B pocket", "B pocket sketch", 6, "cut down")
    corner = _upright(part, "B pocket", 95, -20, 9, 15)
    part.add("B pocket corner", "fillet", edges=corner, radius_mm=3)
    hole("B hole 1", "B", 135, 15, 8)
    part.sketch("B side slot sketch", _rect(150, -5, 20, 10), "B top")
    part.extrude("B side slot", "B side slot sketch", 5, "cut down")
    corner = _upright(part, "B", 160, 40, 0, 15)
    part.add("B corner", "fillet", edges=corner, radius_mm=6)
    hole("B hole 2", "B", 145, -28, 5)
    along = {"kind": "axis_parallel", "axis": "Y"}
    part.add("B rounds", "fillet", edges=along, radius_mm=0.8)
    hole("A hole 3", "A", 45, -10, 7)
    hole("A hole 4", "A", 50, 5, 4)
    hole("B hole 3", "B", 105, 25, 6)
    return part.tree()


def half() -> Tree:
    """Half a bracket mirrored WHOLE (no cut before the mirror, so it copies the body
    and not one feature's tool), a whole-body pattern, and holes, bosses, turned
    seats and pockets after them."""
    part = _Part()
    part.sketch("Base sketch", _rect(0, -40, 60, 80))
    part.extrude("Base", "Base sketch", 12)
    part.datum("Top", 12)
    for i, (x, y, r) in enumerate(((15, -25, 6), (30, 20, 8), (48, -10, 5))):
        part.sketch(f"Boss {i} sketch", _circles((x, y, r)), "Top")
        part.extrude(f"Boss {i}", f"Boss {i} sketch", 10 + 2 * i)
    part.datum("Middle", 0, "YZ")
    part.add("Whole", "mirror", plane=part.ref("Middle"))
    across = {"kind": "linear", "direction": {"x": 0.0, "y": 1.0, "z": 0.0}}
    part.add("Twice", "pattern", pattern={**across, "spacing_mm": 80.0, "count": 2})
    for i, (x, y) in enumerate(((-40, 0), (10, 5), (40, 50), (-20, 95), (5, 70))):
        part.sketch(f"Pocket {i} sketch", _rect(x, y, 9, 7), "Top")
        part.extrude(f"Pocket {i}", f"Pocket {i} sketch", 3 + i, "cut down")
    across = {**across, "spacing_mm": 12.0, "count": 2}
    part.add("Pockets", "pattern", pattern=across)
    for i, (x, y, r) in enumerate(((-50, 40, 2.5), (52, 90, 2.5), (0, 40, 3))):
        part.sketch(f"Hole {i} sketch", _circles((x, y, r)), "Top")
        part.extrude(f"Hole {i}", f"Hole {i} sketch", 12, "cut down")
    part.sketch("Late boss sketch", _circles((-52, 105, 4)), "Top")
    part.extrude("Late boss", "Late boss sketch", 5)
    part.sketch("Late hole sketch", _circles((-52, 105, 1.5)), "Top")
    part.extrude("Late hole", "Late hole sketch", 12, "cut down")
    return part.tree()
