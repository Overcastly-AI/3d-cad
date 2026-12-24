"""The colours an exported file carries (APPEARANCE, APPEARANCE-PER-FACE).

STEP, 3MF and GLB carry colours; STL has no place for them. Each writer here
adds colour to a file :mod:`geometry.kernel.export` already builds, and none of
them runs for an uncoloured part, whose bytes stay what they always were. A
colour never moves a vertex: the B-rep and the triangles are the same with and
without it.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportPrivateUsage=false
# pyright: reportUnknownParameterType=false

import copy
import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, cast

import numpy as np
from build123d import Compound, Mesher, Solid
from build123d.geometry import TOLERANCE as _MESH_TOLERANCE
from lib3mf import Lib3MF
from OCP.BRep import BRep_Tool
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from OCP.Quantity import Quantity_Color, Quantity_TypeOfColor
from OCP.TDF import TDF_Label
from OCP.TDocStd import TDocStd_Document
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.XCAFDoc import (
    XCAFDoc_ColorTool,
    XCAFDoc_ColorType,
    XCAFDoc_DocumentTool,
    XCAFDoc_ShapeTool,
)

from geometry.kernel.provenance import explore_faces
from geometry.kernel.tessellate import (
    FACE_TRIANGLES_KEY,
    _add_view,
    _build_glb,
    _read_accessor,
    _split_glb,
)
from geometry.kernel.types import BodyShape

_SURFACE = XCAFDoc_ColorType.XCAFDoc_ColorSurf

#: The colour of an uncoloured face in a file that must state one: 3MF gives a
#: partly coloured object one colour per triangle, with no way to say "none".
UNCOLOURED = "#b8bcc2"


@dataclass(frozen=True)
class BodyColours:
    """``#rrggbb`` or ``None`` per solid (``solids()`` order), and per face
    (``faces()`` order) where the face has a colour of its own."""

    solids: tuple[str | None, ...]
    faces: tuple[str | None, ...]

    def matches(self, shape: BodyShape) -> bool:
        """Whether these are *shape*'s colours by count. A list that does not
        match colours nothing, never a wrong face."""
        return len(self.solids) == len(shape.solids()) and len(self.faces) in (
            0,
            len(explore_faces(shape)),
        )

    def shown(self, shape: BodyShape) -> list[str | None]:
        """Per face, the colour it is seen in: its own, else its solid's."""
        faces = explore_faces(shape)
        own = list(self.faces) or [None] * len(faces)
        solids = shape.solids()
        if len(solids) == 1:
            return [color or self.solids[0] for color in own]
        of_solid: dict[int, list[tuple[TopoDS_Shape, str | None]]] = {}
        for solid, color in zip(solids, self.solids, strict=True):
            for face in explore_faces(solid):
                of_solid.setdefault(hash(face), []).append((face, color))
        return [
            color
            or next(
                (c for f, c in of_solid.get(hash(face), ()) if face.IsSame(f)), None
            )
            for face, color in zip(faces, own, strict=True)
        ]


def step_colour(color: str) -> Quantity_Color:
    """``#rrggbb`` (sRGB) as an OCCT colour. OCCT holds colours LINEAR and
    the STEP writer writes them back as the sRGB values the file convention
    expects, so the sRGB constructor is the one that round-trips the hex."""
    red, green, blue = _channels(color)
    return Quantity_Color(red, green, blue, Quantity_TypeOfColor.Quantity_TOC_sRGB)


def _channels(color: str) -> tuple[float, float, float]:
    value = color.lstrip("#")
    red, green, blue = (int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return red, green, blue


# --- STEP -----------------------------------------------------------------------


def colour_part_label(
    doc: TDocStd_Document,
    shape_tool: XCAFDoc_ShapeTool,
    label: TDF_Label,
    shape: BodyShape,
    colours: BodyColours,
) -> None:
    """Colour *shape*, a part held whole by *label*: each solid's colour as a
    surface style on the solid, each face's own on the face, which overrides it.
    Fusion 360, SolidWorks and FreeCAD read both. A lone solid IS the shape, so
    its colour goes on the shape's own label."""
    if not colours.matches(shape):
        return
    color_tool: XCAFDoc_ColorTool = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    solids = shape.solids()
    for solid, color in zip(solids, colours.solids, strict=True):
        if color is None:
            continue
        at = label
        if len(solids) > 1:
            at = shape_tool.AddSubShape(label, solid.wrapped)
        if not at.IsNull():
            color_tool.SetColor(at, step_colour(color), _SURFACE)
    _colour_faces(color_tool, shape_tool, label, shape, colours.faces)


def _colour_faces(
    color_tool: XCAFDoc_ColorTool,
    shape_tool: XCAFDoc_ShapeTool,
    label: TDF_Label,
    shape: BodyShape,
    colors: Sequence[str | None],
) -> None:
    if not any(colors):
        return
    for face, color in zip(explore_faces(shape), colors, strict=True):
        if color is None:
            continue
        sub = shape_tool.AddSubShape(label, face)
        if not sub.IsNull():
            color_tool.SetColor(sub, step_colour(color), _SURFACE)


def colour_product(
    doc: TDocStd_Document,
    shape_tool: XCAFDoc_ShapeTool,
    product: TDF_Label,
    shape: BodyShape,
    colours: BodyColours,
) -> None:
    """:func:`colour_part_label` for a part's shared PRODUCT in an assembly, so
    every occurrence of the part takes its colours from one place. There OCCT
    holds each solid of a multi-body part on a label of its own."""
    if not colours.matches(shape):
        return
    solids = shape.solids()
    if len(solids) == 1:
        colour_part_label(doc, shape_tool, product, shape, colours)
        return
    color_tool: XCAFDoc_ColorTool = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    own = iter(colours.faces)
    for solid, color in zip(solids, colours.solids, strict=True):
        count = len(explore_faces(solid))
        faces = [next(own) for _ in range(count)] if colours.faces else []
        # The solid's label holds it where it was made, not where it sits.
        home = Solid(TopoDS.Solid_s(solid.wrapped.Located(TopLoc_Location())))
        label = TDF_Label()
        if not shape_tool.FindShape(home.wrapped, label) or label.IsNull():
            continue
        if color is not None:
            color_tool.SetColor(label, step_colour(color), _SURFACE)
        _colour_faces(color_tool, shape_tool, label, home, faces)


#: One statement of the file's colour section. It holds no text of ours, so no
#: quoted string can hide a semicolon.
_STYLE_RE = re.compile(rb"#(\d+) = ([A-Z_]+)\(([^;]*)\);\r?\n")
_STYLE_ROOT = b"MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION"
_STYLE_START = re.compile(rb"#\d+ = " + _STYLE_ROOT + rb"\(")
_REF_RE = re.compile(rb"#(\d+)")


def canonical_styles(data: bytes) -> bytes:
    """*data* with its colours written in an order the request fixes.

    OCCT writes the colours last, one block per product, and walks the products
    by the addresses of their labels, so one assembly exported twice could list
    them in another order (RESEARCH §9). Here the blocks go in the order of the
    products, each block's items in the order of what they colour, and the
    numbers follow. *data* must be of a coloured part: a file without colours is
    never read (its writer does not call this).

    The section is found by reading it whole, from its first statement to the end
    of the data, because a product's name may spell any of this. Data in which no
    such section is found is returned as it is: an export never fails over it.
    """
    end = data.rfind(b"ENDSEC;")
    for first in _STYLE_START.finditer(data, 0, max(end, 0)):
        held = _statements(data, first.start(), end)
        if held is not None:
            return data[: first.start()] + _in_order(held) + data[end:]
    return data


def _statements(
    data: bytes, start: int, end: int
) -> dict[int, tuple[bytes, bytes]] | None:
    """The statements from *start* to *end*, by number, or ``None`` when that is
    not statements only."""
    held: dict[int, tuple[bytes, bytes]] = {}
    at = start
    while at < end:
        found = _STYLE_RE.match(data, at, end)
        if found is None:
            return None
        body = re.sub(rb"\s*\r?\n\s*", b"", found.group(3))
        held[int(found.group(1))] = (found.group(2), body)
        at = found.end()
    return held


def _in_order(held: dict[int, tuple[bytes, bytes]]) -> bytes:
    """The colour section *held*, written again in its fixed order."""

    def refs(body: bytes) -> list[int]:
        return [int(ref) for ref in _REF_RE.findall(body)]

    def coloured(item: int) -> tuple[bool, list[int]]:
        kind, body = held[item]
        # A solid's colour before the faces' that override it, then by target.
        return kind != b"STYLED_ITEM", [ref for ref in refs(body) if ref not in held]

    roots: list[tuple[list[int], list[int], int]] = []
    for number, (kind, body) in held.items():
        if kind == _STYLE_ROOT:
            inside = [ref for ref in refs(body) if ref in held]
            context = [ref for ref in refs(body) if ref not in held]
            roots.append((context, sorted(inside, key=coloured), number))
    order: dict[int, int] = {}

    def visit(number: int) -> None:
        order[number] = min(held) + len(order)
        for ref in refs(held[number][1]):
            if ref in held and ref not in order:
                visit(ref)

    for context, inside, number in sorted(roots):
        listed = b",".join(b"#%d" % item for item in inside)
        held[number] = (_STYLE_ROOT, b"'',(%s),#%d" % (listed, context[0]))
        visit(number)
    if len(order) != len(held):
        raise RuntimeError("STEP export wrote a colour nothing uses")

    def renumbered(body: bytes) -> bytes:
        return _REF_RE.sub(
            lambda m: b"#%d" % order.get(int(m.group(1)), int(m.group(1))), body
        )

    lines = [
        b"#%d = %s(%s);\n"
        % (order[number], held[number][0], renumbered(held[number][1]))
        for number in order
    ]
    return b"".join(lines)


def separable(shape: BodyShape, colours: BodyColours) -> BodyShape:
    """*shape*, or a copy whose solids share no geometry when they do.

    Two bodies that are placements of one solid (a pattern of a body) are one
    solid to a STEP writer, with room for one set of colours."""
    solids = shape.solids()
    if len(solids) < 2 or not colours.matches(shape):
        return shape
    bare = [solid.wrapped.Located(TopLoc_Location()) for solid in solids]
    if len({hash(solid) for solid in bare}) == len(bare):
        return shape
    return Compound(
        [
            Solid(TopoDS.Solid_s(BRepBuilderAPI_Copy(s.wrapped, True, False).Shape()))
            for s in solids
        ]
    )


# --- 3MF ------------------------------------------------------------------------


def _display(color: str) -> Lib3MF.Color:
    made = Lib3MF.Color()
    red, green, blue = (round(c * 255) for c in _channels(color))
    made.Red, made.Green, made.Blue, made.Alpha = red, green, blue, 255
    return made


def colour_3mf(
    mesher: Mesher,
    first: int,
    shape: BodyShape,
    colours: BodyColours,
    linear_deflection: float,
    angular_deflection: float,
) -> None:
    """Colour the mesh objects *mesher* gained from *shape* since index *first*,
    as 3MF core base materials: one for an object in one colour, else one per
    triangle."""
    solids = shape.solids()
    meshes = mesher.meshes[first:]
    if len(meshes) != len(solids) or not colours.matches(shape):
        return
    shown = iter(colours.shown(shape))
    for solid, mesh in zip(solids, meshes, strict=True):
        faces = [next(shown) for _ in explore_faces(solid)]
        used = sorted({color for color in faces if color is not None})
        if not used:
            continue
        group = cast(Any, mesher.model).AddBaseMaterialGroup()
        slot: dict[str | None, int] = {
            color: group.AddMaterial(color, _display(color)) for color in used
        }
        if None in faces:
            slot[None] = group.AddMaterial("Default", _display(UNCOLOURED))
        group_id = group.GetResourceID()
        if len(slot) == 1:
            mesh.SetObjectLevelProperty(group_id, slot[used[0]])
            continue
        owners = _triangle_faces(solid, linear_deflection, angular_deflection)
        if len(owners) != mesh.GetTriangleCount():
            continue
        mesh.SetObjectLevelProperty(group_id, slot[faces[0]])
        properties: list[Lib3MF.TriangleProperties] = []
        for face in owners:
            entry = Lib3MF.TriangleProperties()
            entry.ResourceID = group_id
            for corner in range(3):
                entry.PropertyIDs[corner] = slot[faces[face]]
            properties.append(entry)
        mesh.SetAllTriangleProperties(properties)


def _triangle_faces(
    solid: Solid, linear_deflection: float, angular_deflection: float
) -> list[int]:
    """The face each triangle of *solid*'s 3MF mesh lies on, in the mesh's order:
    build123d's own meshing (deterministic) run again, face by face, dropping
    the same collapsed triangles."""
    meshed: Solid = copy.deepcopy(solid)
    points, triangles = Mesher._mesh_shape(
        meshed, linear_deflection, angular_deflection
    )
    owners: list[int] = []
    for index, face in enumerate(meshed.faces()):
        mesh = BRep_Tool.Triangulation_s(face.wrapped, TopLoc_Location())
        owners.extend([index] * mesh.NbTriangles())
    digits = -round(math.log10(_MESH_TOLERANCE))
    keys = [tuple(round(c, digits) for c in point) for point in points]
    return [
        owner
        for owner, corners in zip(owners, triangles, strict=True)
        if len({keys[corner] for corner in corners}) == 3
    ]


# --- GLB ------------------------------------------------------------------------


def colour_glb(glb: bytes, colors: Sequence[str | None]) -> bytes:
    """*glb* with each face drawn in its colour: one material per colour, and
    each primitive split where the colour changes. The vertices are untouched.

    *colors* is per face, in ``faces()`` order, which is the order the triangles
    are written in. A payload whose faces do not add up to it is returned as it
    was, uncoloured."""
    document, blob = _split_glb(glb)
    meshes: list[dict[str, Any]] = document.get("meshes", [])
    accessors: list[dict[str, Any]] = document["accessors"]
    tables: list[list[int]] = []
    for mesh in meshes:
        for primitive in mesh["primitives"]:
            table = primitive.get("extras", {}).get(FACE_TRIANGLES_KEY)
            if table is None:
                table = [int(accessors[int(primitive["indices"])]["count"]) // 3]
            tables.append([int(count) for count in table])
    if sum(len(table) for table in tables) != len(colors) or not any(colors):
        return glb

    materials: list[dict[str, Any]] = document.setdefault("materials", [])
    slot: dict[str, int] = {}
    for color in sorted({color for color in colors if color is not None}):
        slot[color] = len(materials)
        materials.append(_glb_material(color))
    out_blob = bytearray(blob)
    views: list[dict[str, Any]] = document["bufferViews"]
    remaining = iter(tables)
    face = 0
    for mesh in meshes:
        split: list[dict[str, Any]] = []
        for primitive in mesh["primitives"]:
            table = next(remaining)
            own = colors[face : face + len(table)]
            face += len(table)
            if not any(own):
                split.append(primitive)
                continue
            source = accessors[int(primitive["indices"])]
            indices = _read_accessor(document, blob, int(primitive["indices"]))
            starts = np.concatenate(([0], np.cumsum(table))) * 3
            flat = indices.reshape(-1)
            for color in sorted(set(own), key=lambda c: (c is not None, c or "")):
                picked = [
                    flat[starts[i] : starts[i + 1]]
                    for i, c in enumerate(own)
                    if c == color
                ]
                run = np.concatenate(picked)
                view = _add_view(
                    out_blob, views, run.tobytes(), stride=None, target=34963
                )
                accessors.append(
                    {
                        "bufferView": view,
                        "byteOffset": 0,
                        "componentType": source["componentType"],
                        "count": int(run.size),
                        "type": "SCALAR",
                    }
                )
                part = {k: v for k, v in primitive.items() if k != "extras"}
                part["indices"] = len(accessors) - 1
                if color is not None:
                    part["material"] = slot[color]
                split.append(part)
        mesh["primitives"] = split
    document["buffers"] = [{"byteLength": len(out_blob)}]
    return _build_glb(document, bytes(out_blob))


def _glb_material(color: str) -> dict[str, Any]:
    # glTF states colour factors in linear light.
    linear = [
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        for c in _channels(color)
    ]
    return {
        "name": color,
        "pbrMetallicRoughness": {
            "baseColorFactor": [*(round(c, 6) for c in linear), 1.0],
            "metallicFactor": 0.0,
            "roughnessFactor": 0.6,
        },
    }
