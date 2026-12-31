"""The parts ``edit_bench.py`` times, with an early edit of each: the 200-feature test
tray, the 72-feature gearbox housing of ``docs/design/timeline``, and a motor bracket
of 30 features, an ordinary part."""

import copy
import importlib.util
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

Tree = dict[str, Any]
_BUILDERS = Path(__file__).resolve().parents[1] / "tests" / "_big_part_builders.py"


def _tray() -> Tree:
    spec = importlib.util.spec_from_file_location("_loft_bench_builders", _BUILDERS)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.housing_tree(200)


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


def _triangle(*corners: tuple[float, float]) -> list[Tree]:
    return [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 3][0], "y": corners[(i + 1) % 3][1]},
        }
        for i in range(3)
    ]


def bracket() -> Tree:
    """A base and a wall with a bearing boss, two gussets, slots, a pocket, bolt holes
    and rounded edges."""
    part = _Part()
    part.sketch("Base sketch", _rect(-60, 0, 120, 80))
    part.extrude("Base", "Base sketch", 10)
    part.sketch("Wall sketch", _rect(-60, 0, 120, 12))
    part.extrude("Wall", "Wall sketch", 90)
    part.sketch("Boss sketch", _circles((0, 55, 30)), "XZ")
    part.extrude("Boss", "Boss sketch", 20, "add down")
    part.sketch("Bore sketch", _circles((0, 55, 16)), "XZ")
    part.extrude("Bore", "Bore sketch", 20, "cut down")
    part.sketch("Seat sketch", _circles((0, 55, 22)), "XZ")
    part.extrude("Seat", "Seat sketch", 6, "cut down")
    bolts = [(x, y, 2.1) for x in (-17.7, 17.7) for y in (72.7, 37.3)]
    part.sketch("Bolts sketch", _circles(*bolts), "XZ")
    part.extrude("Bolts", "Bolts sketch", 20, "cut down")
    upright = {"kind": "axis_parallel", "axis": "Z"}
    part.add("Corners", "fillet", edges=upright, radius_mm=5)
    for side, x in (("left", -50), ("right", 42)):
        part.datum(f"Gusset {side} plane", x, "YZ")
        corners = _triangle((12, 10), (60, 10), (12, 70))
        part.sketch(f"Gusset {side} sketch", corners, f"Gusset {side} plane")
        part.extrude(f"Gusset {side}", f"Gusset {side} sketch", 8)
    part.datum("Top", 10)
    part.sketch("Slot sketch", _rect(-30, 40, 12, 24), "Top")
    part.extrude("Slot", "Slot sketch", 10, "cut down")
    part.datum("Middle", 0, "YZ")
    scope = {"kind": "features", "features": [part.ref("Slot")]}
    part.add("Slots", "mirror", plane=part.ref("Middle"), scope=scope)
    part.sketch("Pocket sketch", _rect(-12, 35, 24, 30), "Top")
    part.extrude("Pocket", "Pocket sketch", 4, "cut down")
    part.sketch("Mount sketch", _circles((-52, 68, 3.3)), "Top")
    part.extrude("Mount", "Mount sketch", 10, "cut down")
    across = {"kind": "linear", "direction": {"x": 1.0, "y": 0.0, "z": 0.0}}
    part.add("Mounts", "pattern", pattern={**across, "spacing_mm": 104.0, "count": 2})
    along = {"kind": "axis_parallel", "axis": "Y"}
    part.add("Edge rounds", "fillet", edges=along, radius_mm=0.5)
    return part.tree()


def _hole_smaller(params: Tree) -> None:
    params["diameter_mm"] *= 0.97


def _circle_smaller(params: Tree) -> None:
    params["entities"][0]["radius"] *= 0.98


def parts() -> dict[str, tuple[Tree, Tree]]:
    """Each part by name, as drawn and after its early edit."""
    out: dict[str, tuple[Tree, Tree]] = {}
    edits: list[tuple[str, Tree, int, Callable[[Tree], None]]] = [
        ("tray", _tray(), 8, _hole_smaller),
        ("gearbox", gearbox(), 8, _circle_smaller),
        ("bracket", bracket(), 4, _circle_smaller),
    ]
    for name, tree, index, edit in edits:
        edited = copy.deepcopy(tree)
        edit(edited["features"][index]["feature"]["params"])
        out[name] = (tree, edited)
    return out
