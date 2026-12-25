"""Colours in the files that carry them (APPEARANCE-PER-FACE).

STEP is read back with OCCT's own colour reader, 3MF with lib3mf, GLB from its
JSON: what another program sees, not what the writer meant. Every format also
proves that a colour changes no geometry and that a part without one exports
the bytes it always did.
"""

import importlib.util
import io
import json
import struct
import uuid
import zipfile
from collections import Counter
from pathlib import Path
from types import ModuleType
from typing import Any
from xml.etree import ElementTree

import pytest
from build123d import Vector
from fastapi.testclient import TestClient
from geometry.appearance import resolve_appearances
from geometry.assembly.export import export_assembly
from geometry.kernel.colours import UNCOLOURED
from geometry.kernel.imports import import_step_solid
from geometry.main import app
from loft_wire.appearance_resolve import ResolveAppearancesRequest
from loft_wire.assemblies import ExportAssemblyRequest
from loft_wire.incomplete import INCOMPLETE_HEADER

client = TestClient(app)
_BUILDER = Path(__file__).resolve().parent / "_colour_builder.py"


def _load_builder() -> ModuleType:
    spec = importlib.util.spec_from_file_location("_colour_builder", _BUILDER)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = _load_builder()
PLATE = (
    Path(__file__).resolve().parent.parent
    / "goldens/failed-boss-slot-builds-rounds-wait-80x60x10/model.json"
)
RED, BLUE, GREEN = "#c0392b", "#1f6feb", "#2e8b57"
IDENTITY = {"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0}


def _face(name: str, color: str) -> dict[str, str]:
    """A face a body's own base feature made."""
    face = {"base_feature_id": name.split(":")[0], "topo_name": name}
    return {**face, "finish": "custom", "color": color}


def _body(n: int, color: str) -> dict[str, str]:
    return {"base_feature_id": B.fid(n), "finish": "plastic", "color": color}


def _export(features: list[dict[str, Any]], fmt: str, **colours: Any) -> bytes:
    got = client.post(
        "/api/v1/export/tree",
        json={**B.tree(features), "format": fmt, "name": "Housing", **colours},
    )
    assert got.status_code == 200, got.text
    return got.content


#: The block's top red on a blue body; its left side green.
FACES = {
    "appearances": [_body(2, BLUE)],
    "face_appearances": [
        _face(f"{B.fid(2)}:end", RED),
        _face(f"{B.fid(2)}:side:e4", GREEN),
    ],
}


def _two_bodies() -> list[dict[str, Any]]:
    return [
        *B.block(),
        B.rect(10, 60, 0, 80, 30),
        B.extrude(11, 10, 10.0, merge=False),
    ]


# --- STEP -------------------------------------------------------------------------


def test_step_carries_each_faces_colour_over_its_bodys() -> None:
    step = _export(B.block(), "step", **FACES)
    solids, faces = B.step_colours(step)
    assert solids == [BLUE]
    assert faces[(20.0, 15.0, 10.0)] == RED
    assert faces[(0.0, 15.0, 5.0)] == GREEN
    assert Counter(faces.values()) == {BLUE: 4, RED: 1, GREEN: 1}


def test_step_carries_a_face_colour_on_an_uncoloured_body() -> None:
    step = _export(B.block(), "step", face_appearances=FACES["face_appearances"][:1])
    solids, faces = B.step_colours(step)
    assert solids == [None]
    assert {c: v for c, v in faces.items() if v} == {(20.0, 15.0, 10.0): RED}


def test_step_keeps_two_bodies_faces_apart() -> None:
    step = _export(
        _two_bodies(),
        "step",
        appearances=[_body(11, GREEN)],
        face_appearances=[
            _face(f"{B.fid(2)}:end", RED),
            _face(f"{B.fid(11)}:end", BLUE),
        ],
    )
    solids, faces = B.step_colours(step)
    assert solids == [None, GREEN]
    assert faces[(20.0, 15.0, 10.0)] == RED
    assert faces[(70.0, 15.0, 10.0)] == BLUE
    assert Counter(faces.values()) == {None: 5, GREEN: 5, RED: 1, BLUE: 1}


@pytest.mark.parametrize("fmt", ["step", "3mf", "glb", "stl"])
def test_a_colour_is_deterministic_and_none_changes_nothing(fmt: str) -> None:
    plain = _export(B.block(), fmt)
    coloured = _export(B.block(), fmt, **FACES)
    assert coloured == _export(B.block(), fmt, **FACES)
    assert (coloured == plain) == (fmt == "stl")
    # An entry whose face is gone colours nothing, and neither do empty lists.
    gone = [_face(f"{B.fid(99)}:end", RED)]
    assert _export(B.block(), fmt, face_appearances=gone) == plain
    assert _export(B.block(), fmt, appearances=[], face_appearances=[]) == plain


@pytest.mark.parametrize("fmt", ["step", "3mf", "glb", "stl"])
def test_turning_the_grain_changes_no_export(fmt: str) -> None:
    turned = {**_body(2, BLUE), "turned": True, "material_look": True}
    assert _export(B.block(), fmt, appearances=[turned]) == _export(B.block(), fmt)


def test_a_coloured_step_holds_the_same_solid() -> None:
    plain = import_step_solid(_export(B.block(), "step").decode())
    back = import_step_solid(_export(B.block(), "step", **FACES).decode())
    assert back.volume == pytest.approx(plain.volume, abs=1e-9)
    assert back.area == pytest.approx(plain.area, abs=1e-9)
    assert len(back.faces()) == len(plain.faces()) == 6


# --- 3MF --------------------------------------------------------------------------

_NS = {"m": "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"}


def _three_mf(data: bytes) -> list[list[tuple[str | None, set[float]]]]:
    """Per object, per triangle: its colour, and the heights of its corners."""
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        root = ElementTree.fromstring(package.read("3D/3dmodel.model"))
    groups = {
        group.get("id"): [
            base.get("displaycolor", "").lower()[:7]
            for base in group.findall("m:base", _NS)
        ]
        for group in root.iter(f"{{{_NS['m']}}}basematerials")
    }
    out: list[list[tuple[str | None, set[float]]]] = []
    for item in root.iter(f"{{{_NS['m']}}}object"):
        points = [float(v.get("z", "")) for v in item.iter(f"{{{_NS['m']}}}vertex")]
        rows: list[tuple[str | None, set[float]]] = []
        for tri in item.iter(f"{{{_NS['m']}}}triangle"):
            pid = tri.get("pid") or item.get("pid")
            index = tri.get("p1") or item.get("pindex")
            color = None if pid is None or index is None else groups[pid][int(index)]
            rows.append(
                (color, {points[int(tri.get(k, ""))] for k in ("v1", "v2", "v3")})
            )
        out.append(rows)
    return out


def test_3mf_colours_each_triangle_by_its_face() -> None:
    [rows] = _three_mf(_export(B.block(), "3mf", **FACES))
    assert {color for color, z in rows if z == {10.0}} == {RED}
    assert {color for color, z in rows if z == {0.0}} == {BLUE}
    assert Counter(color for color, _z in rows) == {BLUE: 8, RED: 2, GREEN: 2}
    # Uncoloured faces beside coloured ones take the neutral grey.
    [rows] = _three_mf(
        _export(B.block(), "3mf", face_appearances=FACES["face_appearances"][:1])
    )
    assert Counter(color for color, _z in rows) == {UNCOLOURED: 10, RED: 2}


def test_3mf_gives_a_whole_body_one_colour() -> None:
    first, second = _three_mf(
        _export(_two_bodies(), "3mf", appearances=[_body(2, BLUE)])
    )
    assert {color for color, _z in first} == {BLUE}
    assert {color for color, _z in second} == {None}


# --- GLB --------------------------------------------------------------------------


def _glb(data: bytes) -> tuple[dict[str, Any], Counter[str | None]]:
    """The document, and the triangles drawn in each material's name."""
    length = struct.unpack_from("<I", data, 12)[0]
    document = json.loads(data[20 : 20 + length])
    drawn: Counter[str | None] = Counter()
    for mesh in document["meshes"]:
        for primitive in mesh["primitives"]:
            material = primitive.get("material")
            name = None if material is None else document["materials"][material]["name"]
            drawn[name if str(name).startswith("#") else None] += (
                document["accessors"][primitive["indices"]]["count"] // 3
            )
    return document, drawn


def test_glb_draws_each_face_in_its_material() -> None:
    document, drawn = _glb(_export(B.block(), "glb", **FACES))
    assert drawn == {BLUE: 8, RED: 2, GREEN: 2}
    red = next(m for m in document["materials"] if m["name"] == RED)
    # glTF states a colour in linear light: 0xC0 of 255 is 0.527.
    factor = red["pbrMetallicRoughness"]["baseColorFactor"]
    assert factor[0] == pytest.approx(0.527, abs=1e-3)
    _document, partly = _glb(
        _export(_two_bodies(), "glb", appearances=[_body(11, GREEN)])
    )
    assert partly == {None: 12, GREEN: 12}


# --- assemblies -------------------------------------------------------------------


def _uid(n: int) -> str:
    return str(uuid.UUID(int=0xA000 + n))


def _instance(n: int, key: str, x: float, **what: Any) -> dict[str, Any]:
    return {
        "instance_id": _uid(n),
        "part_key": key,
        "name": f"{key.split('@')[0]} <{n}>",
        "grounded": True,
        "placement": {
            "position": {"x": x, "y": 0.0, "z": 0.0},
            "rotation": IDENTITY,
        },
        **what,
    }


def _assembly(fmt: str, **more: Any) -> ExportAssemblyRequest:
    """Two housings, a two-body part, and a sub-assembly holding a housing."""
    housing = B.block()
    return ExportAssemblyRequest.model_validate(
        {
            "assembly_id": _uid(0),
            "version": 1,
            "format": fmt,
            "name": "Gearbox",
            "instances": [
                _instance(1, "Housing@tip", 0.0, features=housing),
                _instance(2, "Housing@tip", 200.0, features=housing),
                _instance(3, "Pair@tip", 400.0, features=_two_bodies()),
                _instance(
                    4,
                    "Sub@tip",
                    600.0,
                    features=[],
                    sub_assembly={
                        "assembly_id": _uid(5),
                        "version": 1,
                        "instances": [
                            _instance(6, "Housing@tip", 50.0, features=housing)
                        ],
                        "mates": [],
                    },
                ),
            ],
            "mates": [],
            **more,
        }
    )


PARTS = [
    {"part_key": "Housing@tip", **FACES},
    {
        "part_key": "Pair@tip",
        "appearances": [_body(2, RED), _body(11, GREEN)],
        "face_appearances": [_face(f"{B.fid(11)}:end", BLUE)],
    },
]


def test_assembly_step_carries_every_parts_colours_at_every_depth() -> None:
    step = export_assembly(_assembly("step", part_appearances=PARTS))
    solids, faces = B.step_colours(step)
    assert Counter(solids) == {BLUE: 3, RED: 1, GREEN: 1}
    for x in (0.0, 200.0, 650.0):
        assert faces[(x + 20.0, 15.0, 10.0)] == RED
        assert faces[(x, 15.0, 5.0)] == GREEN
        assert faces[(x + 20.0, 15.0, 0.0)] == BLUE
    assert faces[(470.0, 15.0, 10.0)] == BLUE
    assert faces[(470.0, 15.0, 0.0)] == GREEN
    assert faces[(420.0, 15.0, 10.0)] == RED
    assert None not in faces.values()
    # One product per part, however often it is used, coloured or not.
    plain = export_assembly(_assembly("step"))
    for token in (b"MANIFOLD_SOLID_BREP(", b"NEXT_ASSEMBLY_USAGE_OCCURRENCE("):
        assert step.count(token) == plain.count(token)


@pytest.mark.parametrize("fmt", ["step", "3mf", "glb", "stl"])
def test_assembly_colours_are_deterministic_and_optional(fmt: str) -> None:
    plain = export_assembly(_assembly(fmt))
    coloured = export_assembly(_assembly(fmt, part_appearances=PARTS))
    assert coloured == export_assembly(_assembly(fmt, part_appearances=PARTS))
    assert (coloured == plain) == (fmt == "stl")
    unused = [{"part_key": "Other@tip", "appearances": [_body(2, RED)]}]
    assert export_assembly(_assembly(fmt, part_appearances=unused)) == plain


def test_assembly_meshes_carry_the_colours() -> None:
    _document, drawn = _glb(export_assembly(_assembly("glb", part_appearances=PARTS)))
    # Three housings (8 blue, 2 red, 2 green) and the pair (12 red; 10 green, 2 blue).
    assert drawn == {BLUE: 26, RED: 18, GREEN: 16}
    objects = _three_mf(export_assembly(_assembly("3mf", part_appearances=PARTS)))
    assert Counter(c for rows in objects for c, _z in rows) == drawn


def test_two_bodies_that_share_a_shape_keep_their_own_colours() -> None:
    """Placements of one solid are one solid to the STEP writer unless told
    apart; coloured differently they must not take each other's colour."""
    from build123d import Compound, Location, Solid
    from geometry.kernel.colours import BodyColours, separable
    from geometry.kernel.export import (
        AssemblyComponent,
        export_step_assembly_bytes,
        export_step_bytes,
    )

    box = Solid.make_box(10, 10, 10)
    pair = Compound([box, box.moved(Location(Vector(30, 0, 0)))])
    colours = BodyColours(solids=(RED, BLUE), faces=())
    solids, _faces = B.step_colours(export_step_bytes(pair, colours=colours))
    assert solids == [RED, BLUE]
    part = AssemblyComponent(
        name="Pair",
        body=separable(pair, colours),
        translation=(0.0, 0.0, 0.0),
        quaternion=(0.0, 0.0, 0.0, 1.0),
        colours=colours,
    )
    solids, _faces = B.step_colours(export_step_assembly_bytes("Two", [part]))
    assert solids == [RED, BLUE]


_ROOT = "MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION"


@pytest.mark.parametrize(
    "name",
    [
        f"#1 = {_ROOT}('',(#2),#3);",
        f"a\n#1 = {_ROOT}('',(#2),#3);\n",
        "ENDSEC;",
        "#7 = STYLED_ITEM('color',(#8),#9); ENDSEC;",
    ],
)
def test_a_name_that_spells_step_never_breaks_an_export(name: str) -> None:
    from build123d import Solid
    from geometry.kernel.colours import BodyColours
    from geometry.kernel.export import (
        AssemblyComponent,
        export_step_assembly_bytes,
        export_step_bytes,
    )

    box = Solid.make_box(10, 10, 10)
    colours = BodyColours(solids=(RED,), faces=())
    for given in (None, colours):
        part = AssemblyComponent(
            body=box,
            name=name,
            translation=(0.0, 0.0, 0.0),
            quaternion=(0.0, 0.0, 0.0, 1.0),
            colours=given,
        )
        for step in (
            export_step_bytes(box, name=name, colours=given),
            export_step_assembly_bytes(name, [part]),
        ):
            solids, _faces = B.step_colours(step)
            assert solids == [None if given is None else RED]


def test_an_uncoloured_file_is_not_read_for_colours(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from build123d import Solid
    from geometry.kernel import export

    def never(_data: bytes) -> bytes:
        raise AssertionError("an uncoloured export was searched for colours")

    monkeypatch.setattr(export, "canonical_styles", never)
    assert export.export_step_bytes(Solid.make_box(1, 1, 1), name="Plate")


def test_an_incomplete_file_keeps_its_colours_beside_the_marker() -> None:
    """One face red on a green body, in the part's file and in an assembly's."""
    tree = json.loads(PLATE.read_text(encoding="utf-8"))
    everything = {"tree": tree, "with_faces": True}
    asked = ResolveAppearancesRequest.model_validate(everything)
    face = (resolve_appearances(asked).faces or [])[0]
    assert face is not None
    look = {"finish": "custom", "color": "#c0392b"}
    body = {"base_feature_id": str(face.base_feature_id), "finish": "custom"}
    colours = {
        "appearances": [{**body, "color": "#2e8b57"}],
        "face_appearances": [{**face.model_dump(mode="json"), **look}],
    }
    part = {**tree, "format": "step", "name": "Bracket", **colours}
    mount = {
        "assembly_id": _uid(0),
        "version": 1,
        "instances": [_instance(1, "Bracket@tip", 0.0, features=tree["features"])],
        "mates": [],
        "format": "step",
        "name": "Mount",
        "part_appearances": [{"part_key": "Bracket@tip", **colours}],
    }
    for path, request in (("/export/tree", part), ("/assembly/export", mount)):
        answer = client.post(f"/api/v1{path}", json=request)
        assert answer.status_code == 200, answer.text
        assert INCOMPLETE_HEADER in answer.headers
        solids, faces = B.step_colours(answer.content)
        assert solids == ["#2e8b57"]
        found = list(faces.values())
        assert found.count("#c0392b") == 1
        assert set(found) == {"#c0392b", "#2e8b57"}
