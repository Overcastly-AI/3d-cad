"""APPEARANCE: a part's STEP carries each body's colour.

The colour lands as a surface style on the body's solid, which is how Fusion,
SolidWorks and FreeCAD write and read a body appearance. It is read back here
through OCCT's own XDE reader, so the test asserts what a consumer's CAD sees,
not a substring. A part with no coloured body writes exactly the bytes it did
before, and colouring changes nothing but the styles: the geometry
round-trips unchanged and the bytes are deterministic.
"""

# OCP ships no stubs for the XDE reader this test drives.
# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportMissingTypeStubs=false
# pyright: reportUnknownParameterType=false, reportAttributeAccessIssue=false

import tempfile
from pathlib import Path

from build123d import Compound, Location, Solid
from geometry.kernel.colours import BodyColours
from geometry.kernel.export import export_step_bytes
from geometry.kernel.imports import import_step_solid
from geometry.kernel.types import BodyShape
from OCP.Quantity import Quantity_Color, Quantity_TypeOfColor
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TCollection import TCollection_ExtendedString
from OCP.TDF import TDF_LabelSequence
from OCP.TDocStd import TDocStd_Document
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS
from OCP.XCAFApp import XCAFApp_Application
from OCP.XCAFDoc import XCAFDoc_ColorType, XCAFDoc_DocumentTool


def _two_bodies() -> BodyShape:
    return Compound(
        [Solid.make_box(10, 10, 4), Solid.make_box(5, 5, 5).moved(Location((20, 0, 0)))]
    )


def _colours(*solids: str | None) -> BodyColours:
    return BodyColours(solids=solids, faces=())


def _hex(color: Quantity_Color) -> str:
    red, green, blue = color.Values(Quantity_TypeOfColor.Quantity_TOC_sRGB)
    return "#" + "".join(f"{round(c * 255):02x}" for c in (red, green, blue))


def _solid_colours(step: bytes) -> list[str | None]:
    """Each solid's surface colour, in file order, as a STEP reader sees it."""
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "part.step"
        path.write_bytes(step)
        app = XCAFApp_Application.GetApplication_s()
        doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
        app.InitDocument(doc)
        reader = STEPCAFControl_Reader()
        reader.SetColorMode(True)
        assert reader.ReadFile(str(path)) == 1
        assert reader.Transfer(doc)
    shape_tool = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
    color_tool = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())
    roots = TDF_LabelSequence()
    shape_tool.GetFreeShapes(roots)
    out: list[str | None] = []
    for i in range(1, roots.Length() + 1):
        root = shape_tool.GetShape_s(roots.Value(i))
        explorer = TopExp_Explorer(root, TopAbs_SOLID)
        while explorer.More():
            solid = TopoDS.Solid_s(explorer.Current())
            color = Quantity_Color()
            found = color_tool.GetColor(
                solid, XCAFDoc_ColorType.XCAFDoc_ColorSurf, color
            ) or color_tool.GetColor(solid, XCAFDoc_ColorType.XCAFDoc_ColorGen, color)
            out.append(_hex(color) if found else None)
            explorer.Next()
    return out


def test_each_solid_carries_its_body_colour() -> None:
    step = export_step_bytes(
        _two_bodies(), name="Bracket", colours=_colours("#1f6feb", "#c0392b")
    )
    assert _solid_colours(step) == ["#1f6feb", "#c0392b"]


def test_an_uncoloured_body_stays_uncoloured() -> None:
    step = export_step_bytes(
        _two_bodies(), name="Bracket", colours=_colours(None, "#222222")
    )
    assert _solid_colours(step) == [None, "#222222"]


def test_a_lone_solid_takes_its_colour() -> None:
    box = Solid.make_box(10, 10, 4)
    step = export_step_bytes(box, name="Plate", colours=_colours("#a8aeb6"))
    assert _solid_colours(step) == ["#a8aeb6"]


def test_no_colours_writes_the_bytes_it_always_did() -> None:
    shape = _two_bodies()
    plain = export_step_bytes(shape, name="Bracket")
    assert (
        export_step_bytes(shape, name="Bracket", colours=_colours(None, None)) == plain
    )
    assert export_step_bytes(shape, name="Bracket", colours=None) == plain
    # A list that does not match the solids colours none rather than a wrong one.
    assert (
        export_step_bytes(shape, name="Bracket", colours=_colours("#ffffff")) == plain
    )
    assert _solid_colours(plain) == [None, None]


def test_colours_are_deterministic_and_leave_the_geometry_alone() -> None:
    shape = _two_bodies()
    coloured = export_step_bytes(
        shape, name="Bracket", colours=_colours("#1f6feb", "#c0392b")
    )
    assert coloured == export_step_bytes(
        shape, name="Bracket", colours=_colours("#1f6feb", "#c0392b")
    )
    back = import_step_solid(coloured.decode("utf-8"))
    assert abs(back.volume - shape.volume) < 1e-6
    assert len(back.solids()) == 2
