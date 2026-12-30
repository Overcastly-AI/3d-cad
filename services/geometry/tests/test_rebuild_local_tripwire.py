"""Tripwires for PERF-REBUILD-LOCAL (docs/RESEARCH.md §15b).

Two costs grew with the whole part and are now local, and each has a gate
that fails if it goes back:

* a cut, add or hole on a big part runs no whole-body boolean: on the
  benchmark tray every whole-body boolean left is a pattern's or a mirror's
  one-shot, and the General Fuse of a local one sees a handful of faces,
  however many the part has. Counted, never timed, so a loaded runner cannot
  make it flaky;
* a whole-body circular pattern of a hub with a blade, 50 copies, which OCCT
  took 90 s to union (every copy's hub coincides with every other's), builds
  in about 2 s now that each copy is trimmed by the body first. The ceiling
  is generous (the tripwire posture of ``test_benchmarks.py``: a gross
  regression, never a drift), and it is far below the 90 s it guards.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import importlib.util
import math
import time
import uuid
from collections import Counter
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any, cast

import pytest
from build123d.topology.shape_core import Shape
from geometry.features import evaluate_tree
from geometry.features.evaluate import reset_rebuild_cache
from geometry.kernel import extrude as extrude_module
from geometry.kernel import hole as hole_module
from geometry.kernel import local_boolean as local_module
from geometry.kernel import stitch as stitch_module
from loft_wire.features import EvaluateTreeRequest

_BUILDERS_PATH = Path(__file__).resolve().parent / "_big_part_builders.py"

#: The 50-copy hub pattern was 90 s; this catches a return to the
#: coincident-face union with 4x room for a loaded runner.
_HUB_PATTERN_CEILING_S = 30.0


def _builders() -> Any:
    spec = importlib.util.spec_from_file_location(
        "_rebuild_local_builders", _BUILDERS_PATH
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def booleans(monkeypatch: pytest.MonkeyPatch) -> Iterator[Counter[str]]:
    """Every build123d (whole-body) boolean, by OCCT operation class name."""
    seen: Counter[str] = Counter()
    original = cast(Callable[..., Any], Shape._bool_op)  # pyright: ignore[reportPrivateUsage]

    def counting(self: Any, args: Any, tools: Any, operation: Any) -> Any:
        seen[type(operation).__name__] += 1
        return original(self, args, tools, operation)

    monkeypatch.setattr(Shape, "_bool_op", counting)
    yield seen


@pytest.fixture
def local_sizes(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[int | None]]:
    """The faces each stitch or local boolean put through the General Fuse
    (``None`` for a case both refused), wherever the kernel calls it."""
    sizes: list[int | None] = []
    original = local_module.local_boolean

    def recording(*args: Any, **kwargs: Any) -> Any:
        local = original(*args, **kwargs)
        sizes.append(None if local is None else local.touched)
        return local

    stitching = stitch_module.stitch

    def stitched(*args: Any, **kwargs: Any) -> Any:
        found = stitching(*args, **kwargs)
        if found is not None:
            sizes.append(2)  # at most: the faces it opens
        return found

    for module in (extrude_module, hole_module):
        monkeypatch.setattr(module, "local_boolean", recording)
        monkeypatch.setattr(module, "stitch", stitched)
    yield sizes


def test_a_big_part_runs_its_cuts_adds_and_holes_locally(
    booleans: Counter[str], local_sizes: list[int | None]
) -> None:
    request = EvaluateTreeRequest.model_validate(_builders().housing_tree(60))
    one_shots = sum(
        1 for item in request.features if item.feature.type in ("pattern", "mirror")
    )
    reset_rebuild_cache()
    evaluation = evaluate_tree(request)
    assert all(result.status == "ok" for result in evaluation.result.features)
    assert evaluation.result.properties is not None
    faces = evaluation.result.properties.topology.faces

    # Every whole-body boolean left is a pattern's or a mirror's one-shot.
    assert booleans["BRepAlgoAPI_Common"] == 0
    assert sum(booleans.values()) <= one_shots, booleans
    # Every single-tool boolean ran locally, on a few faces of a big body.
    ran = [size for size in local_sizes if size is not None]
    assert len(ran) == len(local_sizes) >= 20, local_sizes
    assert max(ran) <= 8 < faces // 10, (ran, faces)


def _hub_pattern(count: int) -> dict[str, Any]:
    """A Ø40 x 10 hub with one 22 x 2 x 6 blade, patterned as a whole body."""

    def uid(n: int) -> str:
        return str(uuid.UUID(int=n))

    xy = {"kind": "datum_plane", "plane": "XY"}
    blade = [
        ((19.0, -1.0), (41.0, -1.0)),
        ((41.0, -1.0), (41.0, 1.0)),
        ((41.0, 1.0), (19.0, 1.0)),
        ((19.0, 1.0), (19.0, -1.0)),
    ]

    def sketch(entities: list[dict[str, Any]]) -> dict[str, Any]:
        params = {"plane": xy, "entities": entities, "constraints": []}
        return {"type": "sketch", "version": 1, "params": params}

    def extrude(profile: str, distance: float) -> dict[str, Any]:
        params = {
            "profile": {"kind": "feature", "feature_id": profile},
            "distance_mm": distance,
            "operation": "add",
            "direction": "normal",
        }
        return {"type": "extrude", "version": 1, "params": params}

    hub = [{"id": "c", "kind": "circle", "center": {"x": 0, "y": 0}, "radius": 20.0}]
    lines = [
        {
            "id": f"b{i}",
            "kind": "line",
            "start": {"x": a[0], "y": a[1]},
            "end": {"x": b[0], "y": b[1]},
        }
        for i, (a, b) in enumerate(blade)
    ]
    pattern = {
        "kind": "circular",
        "axis_point": {"x": 0, "y": 0, "z": 0},
        "axis_direction": {"x": 0, "y": 0, "z": 1},
        "angle_deg": 360.0,
        "count": count,
    }
    return {
        "part_id": uid(0xF00),
        "tree_version": 1,
        "linear_deflection": 0.1,
        "features": [
            {"id": uid(1), "feature": sketch(hub)},
            {"id": uid(2), "feature": extrude(uid(1), 10.0)},
            {"id": uid(3), "feature": sketch(lines)},
            {"id": uid(4), "feature": extrude(uid(3), 6.0)},
            {
                "id": uid(5),
                "feature": {
                    "type": "pattern",
                    "version": 1,
                    "params": {"pattern": pattern},
                },
            },
        ],
    }


def test_a_fifty_copy_hub_pattern_builds_in_seconds() -> None:
    """Hand-checked. Each blade spans x = 19..41, |y| <= 1, z = 0..6; inside
    the r = 20 hub it merges, so it adds ``6 * (2 * 41 - A)`` with
    ``A = ∫ sqrt(400 - y^2) dy over |y| <= 1 = sqrt(399) + 400 asin(0.05)``:
    252.1000375 mm^3. The hub is ``400 pi * 10``. Faces: per blade its top,
    two sides and end (its base merges into the hub's bottom), plus the hub's
    top, bottom and ONE lateral face (it is joined above the blades): 203."""
    request = EvaluateTreeRequest.model_validate(_hub_pattern(50))
    evaluate_tree(EvaluateTreeRequest.model_validate(_hub_pattern(2)))  # warm
    reset_rebuild_cache()
    start = time.perf_counter()
    evaluation = evaluate_tree(request)
    seconds = time.perf_counter() - start
    result = evaluation.result
    assert all(feature.status == "ok" for feature in result.features)
    assert result.properties is not None
    assert result.properties.topology.faces == 203
    inside = math.sqrt(399.0) + 400.0 * math.asin(0.05)
    expected = 400.0 * math.pi * 10.0 + 50 * 6.0 * (2 * 41.0 - inside)
    assert result.properties.volume == pytest.approx(expected, rel=1e-9)
    assert seconds < _HUB_PATTERN_CEILING_S, seconds
