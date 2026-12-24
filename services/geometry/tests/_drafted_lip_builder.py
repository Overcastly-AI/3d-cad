"""The lip on a DRAFTED rim (SKETCH-PROJECT-SPLINE), built as the product
builds it: ``_lip_builder``'s box with 1.5 degrees of draft before the corner
rounds, so each rim corner is the ellipse a tilted R6 cylinder leaves in the
rim plane, not an arc.

A 120 x 80 rim at z = 35 narrowing to the floor, R6 corner rounds, a 2 mm
shell open at the top, the 16 rim edges projected (8 lines, 8 fitted splines),
the outer 8 as construction with an associative offset 1 mm in, and that loop
around the inner rim extruded 1.5 mm.

    uv run python services/geometry/tests/_drafted_lip_builder.py > model.json
"""

import importlib.util
import json
import sys
import uuid
from pathlib import Path
from types import ModuleType
from typing import Any

from geometry.sketch.offset_edit import chain_offset_sketch
from loft_wire.sketch_offset_mirror import SketchChainOffsetRequest


def _load(name: str) -> ModuleType:
    """A sibling builder by path: the suite runs ``--import-mode=importlib``."""
    path = Path(__file__).resolve().parent / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


lip = _load("_lip_builder")

DRAFT_ID = uuid.UUID("00000000-0000-0000-0000-0000000f1008")
DRAFT_DEG = 1.5
CORNER_R = 6.0


def _planar_sides(features: list[dict[str, Any]]) -> list[Any]:
    return [
        face.signature
        for face in lip._overlay(features).faces
        if face.signature is not None and abs(face.signature.normal.z) < 1e-9
    ]


def draft(features: list[dict[str, Any]]) -> dict[str, Any]:
    """The four sides leaning out 1.5 degrees, held at the rim (z = 35)."""
    sides = _planar_sides(features)
    assert len(sides) == 4
    refs = [lip._subshape(lip.EXTRUDE_ID, "face", s) for s in sides]
    return {
        "id": str(DRAFT_ID),
        "feature": {
            "type": "draft",
            "version": 1,
            "params": {
                "faces": {"kind": "faces", "refs": refs},
                "angle_deg": -DRAFT_DEG,
                "neutral_plane": {
                    "kind": "datum",
                    "base": "XY",
                    "offset_mm": lip.HEIGHT,
                    "flip": False,
                },
            },
        },
    }


def fillet(features: list[dict[str, Any]]) -> dict[str, Any]:
    """R6 on the four leaning corner edges."""
    corners = [
        edge.signature
        for edge in lip._overlay(features).edges
        if abs(abs(edge.signature.end_a.z - edge.signature.end_b.z) - lip.HEIGHT) < 1e-9
    ]
    assert len(corners) == 4
    refs = [lip._subshape(DRAFT_ID, "edge", s) for s in corners]
    return {
        "id": str(lip.FILLET_ID),
        "feature": {
            "type": "fillet",
            "version": 1,
            "params": {
                "edges": {"kind": "edges", "refs": refs},
                "radius_mm": CORNER_R,
            },
        },
    }


def rim_entities(features: list[dict[str, Any]]) -> list[Any]:
    """The 16 rim edges as the web first draws them: a line by its ends, a
    corner as a spline through the overlay's polyline."""
    _, rim = lip.datum(features)

    def local(p: Any) -> tuple[float, float]:
        return (p.x - rim.centroid.x, p.y - rim.centroid.y)

    out: list[Any] = []
    for edge in lip._overlay(features).edges:
        sig = edge.signature
        if min(sig.end_a.z, sig.end_b.z) < lip.HEIGHT - 1e-9:
            continue
        name = f"p{len(out)}"
        link = {"edge": lip._subshape(lip.SHELL_ID, "edge", sig)}
        if sig.curve == "line":
            line = lip._line(name, local(sig.end_a), local(sig.end_b))
            out.append({**line, "projection": link})
            continue
        points = [local(p) for p in edge.polyline]
        (ax, ay), (bx, by), (cx, cy) = points[0], points[len(points) // 2], points[-1]
        if (bx - ax) * (cy - by) - (by - ay) * (cx - bx) < 0:
            points.reverse()
        ends = ((points[0], points[1]), (points[-2], points[-1]))
        out.append(
            {
                "id": name,
                "kind": "spline",
                "points": [lip._p(*p) for p in points],
                "tangents": [lip._p(q[0] - p[0], q[1] - p[1]) for p, q in ends],
                "projection": link,
            }
        )
    assert len(out) == 16
    return out


def body_tree(width_mm: float) -> list[dict[str, Any]]:
    """The drafted, rounded, shelled box and the datum on its rim."""
    tree = [lip.sketch(width_mm), lip.extrude(lip.EXTRUDE_ID, lip.SKETCH_ID, 35.0)]
    tree.append(draft(tree))
    tree.append(fillet(tree))
    tree.append(lip.shell(tree))
    tree.append(lip.datum(tree)[0])
    return tree


def _outer(entity: dict[str, Any], width_mm: float) -> bool:
    points = entity.get("points") or [entity["start"], entity["end"]]
    return any(
        abs(abs(p["x"]) - width_mm / 2) < 1e-3 or abs(abs(p["y"]) - 40) < 1e-3
        for p in points
    )


def authored_tree(width_mm: float) -> list[dict[str, Any]]:
    tree = body_tree(width_mm)
    # The first solve replaces the first draw with the projected curves; the
    # Offset tool then works on those.
    drawn = lip.evaluate([*tree, lip._rim_sketch(rim_entities(tree), [])])
    entities = [
        e.model_dump(mode="json") for e in drawn.result.features[-1].data.entities
    ]
    for entity in entities:
        entity["construction"] = _outer(entity, width_mm)
    seed = next(e["id"] for e in entities if e["construction"])
    copies = chain_offset_sketch(
        SketchChainOffsetRequest.model_validate(
            {
                "entities": entities,
                "seed": seed,
                "distance_mm": lip.INSET,
                "flip": True,
            }
        )
    )
    entities += [
        {**e.model_dump(mode="json"), "construction": False} for e in copies.entities
    ]
    tree.append(lip._rim_sketch(entities, [copies.constraint.model_dump(mode="json")]))
    tree.append(lip.extrude(lip.LIP_ID, lip.RIM_SKETCH_ID, lip.OFFSET_LIP_H))
    return tree


def golden_model() -> dict[str, Any]:
    """Authored at 120, then ONLY the base width retyped to 130."""
    tree = authored_tree(lip.AUTHORED_W)
    return lip._request(lip.revised(tree, lip.REVISED_W), 2)


if __name__ == "__main__":
    json.dump(golden_model(), sys.stdout, indent=2)
    sys.stdout.write("\n")
