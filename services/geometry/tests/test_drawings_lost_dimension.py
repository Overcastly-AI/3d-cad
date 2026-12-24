"""An export never prints the app's error text, and never drops a dimension unsaid.

DRAW-ERROR-PRINTS. A dimension that cannot be drawn used to stamp its error on the SVG,
PDF and DXF ("REFERENCE LOST - RE-PICK THE EDGE"), so a shop received the app's own
words as drawing content. Leaving it off quietly would be worse (QA-4): a print that has
lost a dimension looks exactly like a complete one. So the export REFUSES, naming what
would be missing, until the caller sets ``allow_incomplete``; then it prints without it
and without a word about it.

Two failure modes are covered, because they reach the paper by different doors:

1. **Unmeasurable**: the reference cannot be re-anchored (a hole that MOVED).
2. **Unplaceable**: the dimension measures fine but its view has nothing to draw it on.

Every gate goes through the SHIPPED ROUTE and asserts on the returned bytes, which is
what a shop actually receives.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from typing import Any

import pytest
from ezdxf.document import Drawing
from fastapi.testclient import TestClient
from geometry.drawings.compose import STANDARD_VIEWS
from geometry.main import app
from loft_wire.drawings import ComposeDrawingRequest

client = TestClient(app)

_COMPOSE_URL = "/api/v1/drawing/compose"

#: The plate the shipped drawing fixtures use: 40 x 25 x 10 with a Ø10 through hole.
_W, _D, _THICK = 40.0, 25.0, 10.0
_HOLE_X, _HOLE_Y, _HOLE_R = 20.0, 12.5, 5.0

_SKETCH_ID = "00000000-0000-0000-0000-0000000000a1"
_EXTRUDE_ID = "00000000-0000-0000-0000-0000000000b1"
_DIM_ID = "00000000-0000-0000-0000-000000000004"


def _rect(width: float, depth: float) -> list[dict[str, Any]]:
    pts = [(0.0, 0.0), (width, 0.0), (width, depth), (0.0, depth)]
    return [
        {
            "id": f"e{i + 1}",
            "kind": "line",
            "construction": False,
            "start": {"x": pts[i][0], "y": pts[i][1]},
            "end": {"x": pts[(i + 1) % 4][0], "y": pts[(i + 1) % 4][1]},
        }
        for i in range(4)
    ]


def _features(hole_x: float) -> list[dict[str, Any]]:
    return [
        {
            "id": _SKETCH_ID,
            "feature": {
                "type": "sketch",
                "version": 1,
                "params": {
                    "plane": {"kind": "datum_plane", "plane": "XY"},
                    "entities": [
                        *_rect(_W, _D),
                        {
                            "id": "h1",
                            "kind": "circle",
                            "construction": False,
                            "center": {"x": hole_x, "y": _HOLE_Y},
                            "radius": _HOLE_R,
                        },
                    ],
                    "constraints": [],
                },
            },
        },
        {
            "id": _EXTRUDE_ID,
            "feature": {
                "type": "extrude",
                "version": 1,
                "params": {
                    "profile": {"kind": "feature", "feature_id": _SKETCH_ID},
                    "distance_mm": _THICK,
                    "operation": "add",
                    "direction": "normal",
                },
            },
        },
    ]


def _rim_signature(hole_x: float) -> dict[str, Any]:
    """The hole's TOP rim circle — the edge a Ø dimension names (seam at +r)."""
    return {
        "subshape_type": "edge",
        "curve": "circle",
        "end_a": {"x": hole_x + _HOLE_R, "y": _HOLE_Y, "z": _THICK},
        "end_b": {"x": hole_x + _HOLE_R, "y": _HOLE_Y, "z": _THICK},
        "midpoint": {"x": hole_x - _HOLE_R, "y": _HOLE_Y, "z": _THICK},
        "length_mm": 2.0 * math.pi * _HOLE_R,
    }


def _request(
    *, hole_x: float, dim_hole_x: float, view: str, fmt: str
) -> ComposeDrawingRequest:
    """A four-view sheet of the plate carrying ONE diameter dimension on *view*,
    authored against a hole at *dim_hole_x* and composed against one at *hole_x*."""
    payload: dict[str, Any] = {
        "part_id": "00000000-0000-0000-0000-000000000001",
        "tree_version": 1,
        "features": _features(hole_x),
        "views": list(STANDARD_VIEWS),
        "scale": {"numerator": 1, "denominator": 1},
        "dimensions": [
            {
                "id": _DIM_ID,
                "view": view,
                "dimension": {
                    "type": "diameter",
                    "edge": _rim_signature(dim_hole_x),
                    "placement": {"offset_mm": 0.0, "text_pos": None},
                },
            }
        ],
        "layout": {
            "size": "A3",
            "orientation": "landscape",
            "projection": "third_angle",
            "title": "Lost dimension",
            "views": [
                {
                    "projection": projection,
                    "position": {"x_mm": 0.0, "y_mm": 0.0},
                    "auto_place": True,
                }
                for projection in STANDARD_VIEWS
            ],
        },
        "format": fmt,
    }
    return ComposeDrawingRequest.model_validate(payload)


def _artifact(request: ComposeDrawingRequest) -> bytes:
    """The composed artifact BYTES from the shipped route (never a model)."""
    response = client.post(_COMPOSE_URL, json=request.model_dump(mode="json"))
    assert response.status_code == 200, response.text
    return response.content


def _refused_then_printed(request: ComposeDrawingRequest, expected: str) -> bytes:
    """The default export is refused naming *expected*; the bytes when told to go on."""
    refused = client.post(_COMPOSE_URL, json=request.model_dump(mode="json"))
    assert refused.status_code == 422, refused.text
    error = refused.json()["error"]
    assert error["code"] == "drawing_incomplete"
    assert error["message"].startswith("1 dimension on this sheet cannot be drawn")
    (gap,) = error["details"]["left_off"]
    assert (gap["kind"], gap["dimension_id"]) == ("dimension", _DIM_ID)
    assert gap["message"] == expected
    return _artifact(request.model_copy(update={"allow_incomplete": True}))


#: The app's own words about a dimension it cannot draw. None may ever print.
_APP_WORDS = ("REFERENCE LOST", "CANNOT BE", "RE-PICK", " DIM:")


def _dxf_text_set(read_dxf: Callable[[bytes], Drawing], payload: bytes) -> set[str]:
    """Every TEXT string in the DXF, read back through the conftest `read_dxf`
    fixture — which derives the encoding from the file's own `$DWGCODEPAGE` instead
    of assuming UTF-8 (AUDIT-PRODUCT F-3)."""
    doc = read_dxf(payload)
    return {e.dxf.text for e in doc.modelspace() if e.dxftype() == "TEXT"}


def _assert_no_app_words(
    payload: bytes, fmt: str, read_dxf: Callable[[bytes], Drawing]
) -> None:
    if fmt == "dxf":
        texts = _dxf_text_set(read_dxf, payload)
        assert "!" not in texts
        assert not [t for t in texts for words in _APP_WORDS if words in t]
    else:
        assert not [w for w in _APP_WORDS if w.encode() in payload]
    assert b"drawing-dimension-error" not in payload


# --- 1. an unmeasurable reference ------------------------------------------------
@pytest.mark.parametrize("fmt", ["svg", "pdf", "dxf"])
def test_a_lost_reference_is_refused_and_its_error_never_prints(
    fmt: str, read_dxf: Callable[[bytes], Drawing]
) -> None:
    """The hole MOVED (x 20 to 30), so its diameter cannot be re-anchored: an honest
    refusal, because retargeting onto a different hole would print a wrong number."""
    payload = _refused_then_printed(
        _request(hole_x=30.0, dim_hole_x=20.0, view="top", fmt=fmt),
        "DIAMETER DIM: REFERENCE LOST - RE-PICK THE EDGE",
    )
    _assert_no_app_words(payload, fmt, read_dxf)


def test_a_resolvable_reference_prints_its_value_and_no_caption() -> None:
    """The control: with the hole where the dimension says it is, the SAME request
    stamps Ø10.000 and no failure words — so the gate above measures the failure
    path, not an always-on caption."""
    payload = _artifact(_request(hole_x=20.0, dim_hole_x=20.0, view="top", fmt="svg"))
    assert b"10.000" in payload
    assert b"REFERENCE LOST" not in payload
    assert b"CANNOT BE PLACED" not in payload


# --- 2. an unplaceable (but perfectly measurable) dimension ----------------------
@pytest.mark.parametrize("fmt", ["svg", "pdf", "dxf"])
def test_a_dimension_with_nothing_to_draw_on_is_refused_too(
    fmt: str, read_dxf: Callable[[bytes], Drawing]
) -> None:
    """A diameter on the FRONT view measures fine off the 3-D bore, but that view draws
    the rim edge-on: there is no circle to span."""
    payload = _refused_then_printed(
        _request(hole_x=20.0, dim_hole_x=20.0, view="front", fmt=fmt),
        "DIAMETER DIM: CANNOT BE PLACED IN THIS VIEW - RE-PICK IT",
    )
    _assert_no_app_words(payload, fmt, read_dxf)


def test_every_authored_dimension_lands_on_the_composed_sheet() -> None:
    """The structural invariant behind both gates, asserted on the sheet MODEL the
    same route serializes: the number of placed dimensions equals the number
    authored, whether they measured, failed or could not be placed. A composer that
    can drop one can lose a dimension silently again."""
    for view in ("top", "front", "right", "iso"):
        for hole_x in (20.0, 30.0):
            request = _request(
                hole_x=hole_x, dim_hole_x=20.0, view=view, fmt="svg"
            ).model_dump(mode="json")
            response = client.post("/api/v1/drawing/compose/sheet", json=request)
            assert response.status_code == 200, response.text
            placed = [
                dimension
                for composed_view in response.json()["views"]
                for dimension in composed_view["dimensions"]
            ]
            assert len(placed) == 1, (
                f"{view} view, hole at x={hole_x}: expected the one authored "
                f"dimension on the sheet, got {len(placed)}"
            )
