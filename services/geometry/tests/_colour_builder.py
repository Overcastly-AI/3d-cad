"""A machined block for the colour tests: a rectangle extruded, then edits
appended to it. Every id is fixed, so names can be spelled out."""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportUnknownParameterType=false, reportAttributeAccessIssue=false

import tempfile
import uuid
from pathlib import Path
from typing import Any

from geometry.features import TreeEvaluation, evaluate_tree
from loft_wire.features import EvaluateTreeRequest
from OCP.Quantity import Quantity_Color, Quantity_TypeOfColor
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TCollection import TCollection_ExtendedString
from OCP.TDF import TDF_Label, TDF_LabelSequence
from OCP.TDocStd import TDocStd_Document
from OCP.TopAbs import TopAbs_FACE, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.XCAFApp import XCAFApp_Application
from OCP.XCAFDoc import XCAFDoc_ColorType, XCAFDoc_DocumentTool

PART_ID = str(uuid.UUID(int=0xFACE))


def fid(n: int) -> str:
    return str(uuid.UUID(int=n))


def rect(n: int, x0: float, y0: float, x1: float, y1: float) -> dict[str, Any]:
    """Sketch feature *n*: a rectangle on the XY plane; its lines are
    ``e1`` (front), ``e2`` (right), ``e3`` (back) and ``e4`` (left)."""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    entities = [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "start": {"x": corners[i][0], "y": corners[i][1]},
            "end": {"x": corners[(i + 1) % 4][0], "y": corners[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]
    return {
        "id": fid(n),
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "plane": {"kind": "datum_plane", "plane": "XY"},
                "entities": entities,
                "constraints": [],
            },
        },
    }


def extrude(
    n: int, sketch: int, distance: float, operation: str = "add", **more: Any
) -> dict[str, Any]:
    return {
        "id": fid(n),
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": fid(sketch)},
                "distance_mm": distance,
                "operation": operation,
                "direction": "normal",
                **more,
            },
        },
    }


def block(width: float = 40.0, height: float = 10.0) -> list[dict[str, Any]]:
    """A ``width`` x 30 x ``height`` block: features 1 (sketch) and 2."""
    return [rect(1, 0, 0, width, 30), extrude(2, 1, height)]


def slot(n: int, x0: float, x1: float) -> list[dict[str, Any]]:
    """A slot 5 deep across the block's bottom, from *x0* to *x1*."""
    return [rect(n, x0, -5, x1, 35), extrude(n + 1, n, 5, "cut")]


def pocket(n: int, x0: float, y0: float, x1: float, y1: float) -> list[dict[str, Any]]:
    """A rectangular hole all the way through."""
    return [rect(n, x0, y0, x1, y1), extrude(n + 1, n, 50, "cut")]


def tree(features: list[dict[str, Any]], version: int = 1) -> dict[str, Any]:
    return {"part_id": PART_ID, "tree_version": version, "features": features}


def evaluate(features: list[dict[str, Any]], version: int = 1) -> TreeEvaluation:
    made = evaluate_tree(EvaluateTreeRequest.model_validate(tree(features, version)))
    assert made.body is not None, made.result
    assert all(f.status == "ok" for f in made.result.features), made.result.features
    return made


# --- reading a STEP file's colours back -------------------------------------------


def hex_of(color: Quantity_Color) -> str:
    red, green, blue = color.Values(Quantity_TypeOfColor.Quantity_TOC_sRGB)
    return "#" + "".join(f"{round(c * 255):02x}" for c in (red, green, blue))


Point = tuple[float, float, float]


def step_colours(step: bytes) -> tuple[list[str | None], dict[Point, str | None]]:
    """What another CAD program sees in *step*, through OCCT's own XDE reader:
    each solid's colour in file order, and each face's (its own, else its
    solid's) by the face's centre in the file's own space."""
    from build123d import Face
    from OCP.TopoDS import TopoDS

    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "part.step"
        path.write_bytes(step)
        doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
        XCAFApp_Application.GetApplication_s().InitDocument(doc)
        reader = STEPCAFControl_Reader()
        reader.SetColorMode(True)
        assert reader.ReadFile(str(path)) == 1
        assert reader.Transfer(doc)
    shape_tool = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    color_tool = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())

    def colour(shape: Any) -> str | None:
        found = Quantity_Color()
        for kind in (
            XCAFDoc_ColorType.XCAFDoc_ColorSurf,
            XCAFDoc_ColorType.XCAFDoc_ColorGen,
        ):
            if color_tool.GetColor(shape, kind, found):
                return hex_of(found)
        return None

    solids: list[str | None] = []
    faces: dict[Point, str | None] = {}

    def walk(label: TDF_Label, inherited: str | None, location: Any) -> None:
        """Down the product tree as a viewer goes: a component refers to a
        product and places it; a colour on either is inherited."""
        product = TDF_Label()
        target = label
        if shape_tool.GetReferredShape_s(label, product):
            location = location.Multiplied(shape_tool.GetLocation_s(label))
            target = product
        parts = TDF_LabelSequence()
        shape_tool.GetComponents_s(target, parts)
        shape = shape_tool.GetShape_s(target)
        if parts.Length():
            for i in range(1, parts.Length() + 1):
                walk(parts.Value(i), inherited, location)
            return
        whole = colour(shape) or inherited
        each_solid = TopExp_Explorer(shape, TopAbs_SOLID)
        while each_solid.More():
            solid = each_solid.Current()
            of_solid = colour(solid) or whole
            solids.append(of_solid)
            each_face = TopExp_Explorer(solid, TopAbs_FACE)
            while each_face.More():
                face = each_face.Current()
                placed = Face(TopoDS.Face_s(face.Moved(location)))
                centre = placed.center()
                key = (round(centre.X, 3), round(centre.Y, 3), round(centre.Z, 3))
                faces[key] = colour(face) or of_solid
                each_face.Next()
            each_solid.Next()

    roots = TDF_LabelSequence()
    shape_tool.GetFreeShapes(roots)
    from OCP.TopLoc import TopLoc_Location

    for i in range(1, roots.Length() + 1):
        walk(roots.Value(i), None, TopLoc_Location())
    return solids, faces
