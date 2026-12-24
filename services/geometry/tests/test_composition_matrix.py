"""COMPOSITION MATRIX — the standing gate for "feature N reasons wrongly about
the body feature N-1 produced" (docs/GEOMETRY-QA.md 2026-07-25).

WHY THIS FILE EXISTS. Every golden under ``services/geometry/goldens/``
exercises verbs in (near-)ISOLATION, and every one of the five
silent-wrong-geometry defects found in the 2026-07-24/25 audit was a
COMPOSITION of two features that each passed its own golden:

  1. ``pattern`` x ``hole``      — patterned the whole body instead of arraying
     the cut (51773.8 / 59497.3 vs 31547.6 / 34492.04). FINDINGS #1, `feb4318`.
  2. ``mirror`` x ``hole``       — the whole-body union FILLED the hole and
     returned a featureless brick (32000.0 vs 29989.38). FINDINGS #2, `feb4318`.
  3. ``mirror`` x ``extrude-cut`` about a CLEARING plane — the reflected tool
     landed outside the body, so the mirror was a SILENT NO-OP (30000 vs
     60000). code-review regression B, `fa30220`.
  4. ``mirror`` where an EARLIER cut precedes the mirrored one — the tempting
     "union then re-cut" fix WELDS the earlier pocket shut (29600 correct vs
     30400 for that fix). Non-regression lock, `fa30220`.
  5. ``hole`` edit -> sibling ``hole`` on the SAME face — the sibling reference
     was orphaned (``subshape_unresolved``), and the first fix then silently
     TRANSLATED the resolved plane origin by 0.1156 mm in x AND y. FINDINGS #3
     `2b6b72e` + code-review regression A.

Isolated goldens are STRUCTURALLY BLIND to that class. This module composes
feature PAIRS (plus triples) systematically and asserts correctness by
properties that need no hand-authored golden per combination:

* **Analytic** closed-form volume/area/centroid where the composed shape is
  derivable by hand (the strongest assertion — :func:`_analytic` cases).
* **Shape-independent invariants** (:func:`test_pair_matrix`): a cut-kind
  feature may never INCREASE volume; a mirror about a plane the body does not
  cross must EXACTLY double it; a pattern of a disjoint cut must remove exactly
  ``(count-1) x`` the seed removal; a feature that removes nothing must ERROR,
  never silently return the input; ``suppress`` then ``unsuppress`` must return
  the byte-identical shape; edit-a-parameter-then-revert must return the
  byte-identical shape; a same-face reference must resolve to the SAME plane
  origin after an unrelated sibling edit.
* **Cross-checks** of the two evaluation orders where order must not matter
  (:func:`test_order_independent_pairs`) — plus a NON-commuting control pair, so
  the check is proven to have teeth rather than being vacuously true.

TOLERANCES (never ad-hoc — the two reviewed golden tiers, reused verbatim):

* :data:`PLANAR_TOL` ``1e-9`` — all-planar compositions. The same bound the
  planar goldens carry (``mirror-triangle-prism-2x``,
  ``mirror-cut-clearing-plane-block-40x40x20``). Worst residual measured over
  this module's planar cases: ~3.6e-12 (the bare 40x40x10 plate's own GProp),
  so ~275x headroom.
* :data:`CURVED_TOL` ``1e-8`` — any composition carrying a cylindrical/conical
  face (bore, fillet, revolve) or a ROTATED placement (circular pattern). The
  same bound the curved/rotating goldens carry
  (``pattern-cut-6hole-boltcircle-60x60x10``, ``mirror-hole-feature-plate-40x40x20``,
  whose documented worst residual is 1.46e-11). Worst measured here ~2.4e-11.

Loosening either bound is a reviewed decision requiring a kernel-level
justification recorded here AND in docs/GEOMETRY-QA.md — never a fix for a red
run (CLAUDE.md conventions / geometry-gates skill).

RUNTIME. The whole module is a per-commit gate: ~26 s wall clock on the CI-class
container (measured 2026-07-25), dominated by the 104-cell pair matrix (~6 s)
and the STEP round-trip leg (~6 s). No case needed a slow-tier marker — every
fixture is deliberately sized to the smallest body that still exercises the
seam, so the whole matrix fits the every-commit budget instead of a nightly one.

LIVE DEFECTS. Cases proving a defect found BY this matrix and not yet fixed are
marked ``xfail(strict=True)`` with the measured expected-vs-obtained numbers in
the docstring: the assertion is REAL and unweakened, the suite stays honest
today, and the strict marker turns the suite RED the moment the kernel fix
lands, forcing the marker's removal. See the ``## 2026-07-25`` entry in
docs/GEOMETRY-QA.md for the filed findings (CM-1 .. CM-4).
"""

import copy
import math
import tempfile
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, get_args

import pytest

# Upstream signatures carry Shape[Unknown]/PathLike[Unknown] type params (the
# same gap tessellate.py documents for export_gltf) — scoped ignores only.
from build123d import (
    export_step,  # pyright: ignore[reportUnknownVariableType]
    import_step,  # pyright: ignore[reportUnknownVariableType]
)
from geometry.features import evaluate_tree
from geometry.features.evaluate import TreeEvaluation
from geometry.kernel import measure_shape
from geometry.kernel.healing import body_is_valid
from geometry.schemas import ShapeProperties
from loft_wire.features import FEATURE_REGISTRY, EvaluateTreeRequest

# --- Documented tolerances (see the module docstring) -----------------------------

#: All-planar compositions. The reviewed planar golden tier.
PLANAR_TOL = 1e-9
#: Compositions with a curved face or a rotated placement. The reviewed
#: curved/rotating golden tier.
CURVED_TOL = 1e-8
#: STEP round-trip bound: the CLAUDE.md kernel linear tolerance, the same
#: ``ROUNDTRIP_TOL`` the golden round-trip gate uses (conftest).
ROUNDTRIP_TOL = 1e-7

PART_ID = uuid.UUID("00000000-0000-0000-0000-00000000c0de")
XY_PLANE: dict[str, Any] = {"kind": "datum_plane", "plane": "XY"}

# --- Tree-authoring DSL ---------------------------------------------------------
#
# pytest runs with ``--import-mode=importlib`` (root pyproject), so test modules
# cannot import each other; this module owns its own builders, exactly as
# test_mirror.py / test_hole.py / test_pattern.py each own theirs. They emit the
# same JSON shape the goldens' ``model.json`` files carry, so a failing case can
# be pasted straight into a golden directory.


def _fid(n: int) -> uuid.UUID:
    """A stable, readable feature id (deterministic — no uuid4 anywhere)."""
    return uuid.UUID(f"00000000-0000-0000-0000-{n:012d}")


def _line(
    eid: str, start: tuple[float, float], end: tuple[float, float]
) -> dict[str, Any]:
    return {
        "id": eid,
        "kind": "line",
        "start": {"x": start[0], "y": start[1]},
        "end": {"x": end[0], "y": end[1]},
    }


def _circle(eid: str, cx: float, cy: float, r: float) -> dict[str, Any]:
    return {"id": eid, "kind": "circle", "center": {"x": cx, "y": cy}, "radius": r}


def sketch_of(
    feature_id: uuid.UUID,
    entities: list[dict[str, Any]],
    plane: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """An UNCONSTRAINED sketch of *entities* on *plane* (default the XY origin).

    The one sketch-envelope builder every sketch in this module goes through
    (rectangle, revolve half-profile, sweep profile + path), so the emitted JSON
    shape lives in exactly one place. No constraints means the solver returns the
    authored positions bitwise (zero residual), the same posture every rectangle
    golden uses — so a numeric deviation in a composed case is the KERNEL's,
    never the solver's.
    """
    return {
        "id": str(feature_id),
        "feature": {
            "type": "sketch",
            "version": 1,
            "params": {
                "plane": dict(plane or XY_PLANE),
                "entities": entities,
                "constraints": [],
            },
        },
    }


def rect_sketch(
    feature_id: uuid.UUID,
    x0: float,
    y0: float,
    x1: float,
    y1: float,
    plane: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """A closed rectangle ``[x0,x1] x [y0,y1]``, unconstrained."""
    corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    return sketch_of(
        feature_id,
        [_line(f"e{i + 1}", corners[i], corners[(i + 1) % 4]) for i in range(4)],
        plane,
    )


def revolve_profile_sketch(
    feature_id: uuid.UUID,
    plane: dict[str, Any],
    points: list[tuple[float, float]],
    axis: tuple[tuple[float, float], tuple[float, float]],
) -> dict[str, Any]:
    """A closed polygon profile plus a CONSTRUCTION centerline (``"ax"``)."""
    entities = [
        _line(f"e{i + 1}", points[i], points[(i + 1) % len(points)])
        for i in range(len(points))
    ]
    entities.append({**_line("ax", axis[0], axis[1]), "construction": True})
    return sketch_of(feature_id, entities, plane)


def extrude(
    feature_id: uuid.UUID,
    profile_id: uuid.UUID,
    distance_mm: float,
    operation: Literal["add", "cut"] = "add",
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "extrude",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": str(profile_id)},
                "distance_mm": distance_mm,
                "operation": operation,
                "direction": "normal",
            },
        },
    }


def revolve(
    feature_id: uuid.UUID,
    profile_id: uuid.UUID,
    operation: Literal["add", "cut"] = "add",
    angle_deg: float = 360.0,
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "revolve",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": str(profile_id)},
                "axis": {"kind": "sketch_line", "entity": "ax"},
                "angle_deg": angle_deg,
                "operation": operation,
            },
        },
    }


def sweep(
    feature_id: uuid.UUID,
    profile_id: uuid.UUID,
    path_id: uuid.UUID,
    operation: Literal["add", "cut"] = "add",
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "sweep",
            "version": 1,
            "params": {
                "profile": {"kind": "feature", "feature_id": str(profile_id)},
                "path": {"kind": "feature", "feature_id": str(path_id)},
                "operation": operation,
            },
        },
    }


def loft(
    feature_id: uuid.UUID,
    section_ids: list[uuid.UUID],
    operation: Literal["add", "cut"] = "add",
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "loft",
            "version": 1,
            "params": {
                "profiles": [
                    {"kind": "feature", "feature_id": str(section_id)}
                    for section_id in section_ids
                ],
                "operation": operation,
            },
        },
    }


def face_ref(
    anchor_id: uuid.UUID,
    normal: tuple[float, float, float],
    centroid: tuple[float, float, float],
    area_mm2: float,
) -> dict[str, Any]:
    """A stage-1 planar-face ``SubshapeRef`` — the one grammar hole / shell /
    draft / on_face-datum all resolve (topological-naming.md §4)."""
    return {
        "kind": "subshape",
        "feature_id": str(anchor_id),
        "subshape_type": "face",
        "selector": {
            "selector_version": 1,
            "signature": {
                "subshape_type": "face",
                "surface": "plane",
                "normal": {"x": normal[0], "y": normal[1], "z": normal[2]},
                "centroid": {"x": centroid[0], "y": centroid[1], "z": centroid[2]},
                "area_mm2": area_mm2,
            },
        },
    }


def hole(
    feature_id: uuid.UUID,
    face: dict[str, Any],
    position: tuple[float, float, float],
    diameter_mm: float,
    depth: dict[str, Any] | None = None,
    hole_type: dict[str, Any] | None = None,
    thread: dict[str, Any] | None = None,
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "face": face,
        "position": {"x": position[0], "y": position[1], "z": position[2]},
        "diameter_mm": diameter_mm,
        "depth": depth or {"kind": "through_all"},
    }
    if hole_type is not None:
        params["type"] = hole_type
    if thread is not None:
        params["thread"] = thread
    return {
        "id": str(feature_id),
        "feature": {"type": "hole", "version": 1, "params": params},
    }


def counterbore(diameter_mm: float, depth_mm: float) -> dict[str, Any]:
    return {
        "kind": "counterbore",
        "cbore_diameter_mm": diameter_mm,
        "cbore_depth_mm": depth_mm,
    }


def countersink(diameter_mm: float, angle_deg: float) -> dict[str, Any]:
    return {
        "kind": "countersink",
        "csink_diameter_mm": diameter_mm,
        "csink_angle_deg": angle_deg,
    }


def iso_thread(nominal_diameter_mm: float, pitch_mm: float) -> dict[str, Any]:
    """A cosmetic ISO metric thread callout (makes the hole TAPPED)."""
    return {
        "standard": "iso_metric",
        "nominal_diameter_mm": nominal_diameter_mm,
        "pitch_mm": pitch_mm,
    }


def linear_pattern(
    feature_id: uuid.UUID,
    direction: tuple[float, float, float],
    spacing_mm: float,
    count: int,
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "pattern",
            "version": 1,
            "params": {
                "pattern": {
                    "kind": "linear",
                    "direction": {
                        "x": direction[0],
                        "y": direction[1],
                        "z": direction[2],
                    },
                    "spacing_mm": spacing_mm,
                    "count": count,
                }
            },
        },
    }


def circular_pattern(
    feature_id: uuid.UUID,
    axis_point: tuple[float, float, float],
    axis_direction: tuple[float, float, float],
    angle_deg: float,
    count: int,
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "pattern",
            "version": 1,
            "params": {
                "pattern": {
                    "kind": "circular",
                    "axis_point": {
                        "x": axis_point[0],
                        "y": axis_point[1],
                        "z": axis_point[2],
                    },
                    "axis_direction": {
                        "x": axis_direction[0],
                        "y": axis_direction[1],
                        "z": axis_direction[2],
                    },
                    "angle_deg": angle_deg,
                    "count": count,
                }
            },
        },
    }


def mirror(feature_id: uuid.UUID, plane: dict[str, Any]) -> dict[str, Any]:
    """A mirror with NO ``scope`` key — exactly what a pre-v2 row carries, which
    normalises to ``scope: {"kind": "body"}`` (docs/design/mirror-semantics.md §3.2).
    Every matrix cell that says "mirror" therefore still means the v1 semantic."""
    return {
        "id": str(feature_id),
        "feature": {"type": "mirror", "version": 1, "params": {"plane": plane}},
    }


def mirror_features(
    feature_id: uuid.UUID, plane: dict[str, Any], selection: list[uuid.UUID]
) -> dict[str, Any]:
    """A ``features``-scope mirror (mirror v2): reflect the RECORDED TOOLS of the
    named features and re-apply each one's own boolean, in tree order (§4/§8.1)."""
    return {
        "id": str(feature_id),
        "feature": {
            "type": "mirror",
            "version": 1,
            "params": {
                "plane": plane,
                "scope": {
                    "kind": "features",
                    "features": [
                        {"kind": "feature", "feature_id": str(fid)} for fid in selection
                    ],
                },
            },
        },
    }


def datum_offset(
    feature_id: uuid.UUID, base: Literal["XY", "XZ", "YZ"], offset_mm: float
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"base": base, "offset_mm": offset_mm, "flip": False},
        },
    }


def datum_on_face(
    feature_id: uuid.UUID, face: dict[str, Any], offset_mm: float = 0.0
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "datum",
            "version": 1,
            "params": {"kind": "on_face", "face": face, "offset_mm": offset_mm},
        },
    }


def fillet(
    feature_id: uuid.UUID, radius_mm: float, axis: Literal["X", "Y", "Z"] = "Z"
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "fillet",
            "version": 1,
            "params": {
                "edges": {"kind": "axis_parallel", "axis": axis},
                "radius_mm": radius_mm,
            },
        },
    }


def chamfer(
    feature_id: uuid.UUID, distance_mm: float, axis: Literal["X", "Y", "Z"] = "Z"
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "chamfer",
            "version": 1,
            "params": {
                "edges": {"kind": "axis_parallel", "axis": axis},
                "distance_mm": distance_mm,
            },
        },
    }


def shell(
    feature_id: uuid.UUID, thickness_mm: float, open_faces: list[dict[str, Any]]
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "shell",
            "version": 1,
            "params": {
                "thickness_mm": thickness_mm,
                "faces": {"kind": "faces", "refs": open_faces},
            },
        },
    }


def draft(
    feature_id: uuid.UUID,
    angle_deg: float,
    faces: list[dict[str, Any]],
    base: Literal["XY", "XZ", "YZ"] = "XY",
    offset_mm: float = 0.0,
) -> dict[str, Any]:
    return {
        "id": str(feature_id),
        "feature": {
            "type": "draft",
            "version": 1,
            "params": {
                "faces": {"kind": "faces", "refs": faces},
                "angle_deg": angle_deg,
                "neutral_plane": {
                    "kind": "datum",
                    "base": base,
                    "offset_mm": offset_mm,
                    "flip": False,
                },
            },
        },
    }


def suppress(features: list[dict[str, Any]], target: uuid.UUID) -> list[dict[str, Any]]:
    """A deep copy of *features* with *target*'s envelope ``suppressed`` (§4.3a)."""
    out = copy.deepcopy(features)
    for entry in out:
        if entry["id"] == str(target):
            entry["feature"]["suppressed"] = True
    return out


def without(features: list[dict[str, Any]], target: uuid.UUID) -> list[dict[str, Any]]:
    """*features* with *target* DELETED — the oracle a suppress must match."""
    return [copy.deepcopy(e) for e in features if e["id"] != str(target)]


# --- Evaluation helpers ---------------------------------------------------------


def evaluate(features: list[dict[str, Any]]) -> TreeEvaluation:
    """Evaluate a feature list through the SAME path the REST route and the
    worker share (``evaluate_tree``), at the goldens' 0.1 mm deflection."""
    request = EvaluateTreeRequest.model_validate(
        {
            "part_id": str(PART_ID),
            "tree_version": 1,
            "features": features,
            "linear_deflection": 0.1,
        }
    )
    return evaluate_tree(request)


def statuses(evaluation: TreeEvaluation) -> list[str]:
    return [r.status for r in evaluation.result.features]


def error_codes(evaluation: TreeEvaluation) -> list[str]:
    return [r.error.code for r in evaluation.result.features if r.error is not None]


def properties(evaluation: TreeEvaluation, label: str) -> ShapeProperties:
    """Mass properties of an evaluation that must be fully ``ok``.

    A per-feature error here is a gate failure with the offending codes in the
    message — a composed case exists to lock working capability.
    """
    bad = [
        (str(r.feature_id), r.status, r.error.code if r.error else None)
        for r in evaluation.result.features
        if r.status != "ok"
    ]
    assert not bad, f"{label}: tree did not evaluate clean: {bad}"
    props = evaluation.result.properties
    assert props is not None, f"{label}: evaluated ok but produced no body"
    return props


def fingerprint(evaluation: TreeEvaluation) -> tuple[str, str]:
    """A byte-strength identity of an evaluation: the content-addressed mesh id
    plus the exact repr of every mass property.

    ``mesh_glb_id`` is the sha256 of the GLB, so equality is byte identity of
    the tessellated artifact; the property repr adds the B-rep measurements the
    mesh cannot distinguish. Used by the determinism / suppress-round-trip /
    edit-and-revert legs, where "identical" must mean identical, not "close".
    """
    assert evaluation.result.mesh_glb_id is not None
    return (evaluation.result.mesh_glb_id, geometry_print(evaluation))


def geometry_print(evaluation: TreeEvaluation) -> str:
    """The GEOMETRIC half of :func:`fingerprint`: the exact repr of every mass
    property plus the exact topology counts, with NO mesh-artifact bytes."""
    props = evaluation.result.properties
    assert props is not None
    return repr(
        (
            props.volume,
            props.surface_area,
            (props.centroid.x, props.centroid.y, props.centroid.z),
            (
                props.bounding_box.min.x,
                props.bounding_box.min.y,
                props.bounding_box.min.z,
                props.bounding_box.max.x,
                props.bounding_box.max.y,
                props.bounding_box.max.z,
            ),
            props.topology.model_dump(),
        )
    )


def assert_same_solid(
    got: TreeEvaluation, want: TreeEvaluation, tol: float, label: str
) -> None:
    """Assert TWO DIFFERENT TREES produced the SAME SOLID.

    Topology counts EXACTLY; every mass property within the composition's
    documented tolerance. This — not byte identity — is the correct bar when the
    trees differ, for two measured reasons:

    * a mirror-and-fuse (or pattern-and-fuse) rebuild legitimately hands OCCT
      the same solid with a different internal FACE ORDER, and the tessellator
      walks faces in that order, so the GLB bytes differ while the solid does
      not;
    * re-integrating GProp over a rebuilt B-rep moves the last bits. Measured
      over every identity case in this module (2026-07-25, build123d 0.11.1 /
      OCCT 7.9): volume EXACTLY 0.0 in all cases, topology equal in all cases,
      worst deviation 3.638e-12 (surface area, mirror-about-x=0 applied twice),
      then 2.842e-14 (centroid.y, shell then midplane mirror). The documented
      1e-9 / 1e-8 tiers therefore carry >= 275x headroom and are NOT fitted to
      these numbers.

    Byte identity remains the bar for rebuilding the SAME tree (gate 3), which
    :func:`fingerprint` keeps.
    """
    a = properties(got, label)
    b = properties(want, label)
    assert a.topology == b.topology, (
        f"{label}: topology differs — {a.topology.model_dump()} vs "
        f"{b.topology.model_dump()}"
    )
    for field, x, y in (
        ("volume", a.volume, b.volume),
        ("surface_area", a.surface_area, b.surface_area),
        ("centroid.x", a.centroid.x, b.centroid.x),
        ("centroid.y", a.centroid.y, b.centroid.y),
        ("centroid.z", a.centroid.z, b.centroid.z),
        ("bbox.min.x", a.bounding_box.min.x, b.bounding_box.min.x),
        ("bbox.min.y", a.bounding_box.min.y, b.bounding_box.min.y),
        ("bbox.min.z", a.bounding_box.min.z, b.bounding_box.min.z),
        ("bbox.max.x", a.bounding_box.max.x, b.bounding_box.max.x),
        ("bbox.max.y", a.bounding_box.max.y, b.bounding_box.max.y),
        ("bbox.max.z", a.bounding_box.max.z, b.bounding_box.max.z),
    ):
        assert x == pytest.approx(y, abs=tol), (
            f"{label}: {field} differs — {x!r} vs {y!r} (tol {tol!r})"
        )


# --- The shared 80x80x10 base plate + the disjoint verb placements ---------------
#
# One base body and ONE placement layout for every matrix cell, chosen so that
# the verbs are MUTUALLY DISJOINT in plan and each is strictly interior. That is
# what makes the additivity invariant meaningful: when two features touch
# disjoint material, the composed volume MUST be the sum of the two deltas, and
# any deviation is the composition seam misbehaving rather than an intended
# geometric interaction. Disjointness is argued per placement below and is
# re-proved numerically by ``test_disjoint_pair_volumes_are_additive``.

S_BASE, F_BASE = _fid(1), _fid(2)
S_BOSS, F_BOSS, D_BOSS = _fid(11), _fid(12), _fid(13)
S_POCKET, F_POCKET = _fid(21), _fid(22)
F_HOLE, F_CBORE, F_CSINK, F_TAPPED = _fid(31), _fid(32), _fid(33), _fid(34)
F_PATTERN_L, F_PATTERN_C = _fid(41), _fid(42)
D_CLEAR, D_MID, F_MIRROR = _fid(51), _fid(52), _fid(53)
D_FEAT, F_MIRROR_FEAT = _fid(54), _fid(55)
F_FILLET, F_CHAMFER, F_SHELL, F_DRAFT = _fid(61), _fid(62), _fid(63), _fid(64)
D_REVCUT, S_REVCUT, F_REVCUT = _fid(71), _fid(72), _fid(73)
S_SWEEP, S_SWEEP_PATH, F_SWEEP = _fid(74), _fid(75), _fid(76)
S_LOFT_LOW, D_LOFT_TOP, S_LOFT_HIGH, F_LOFT = _fid(77), _fid(78), _fid(79), _fid(80)

#: The base plate: [0,80] x [0,80] x [0,10] mm. V = 80*80*10 = 64000 mm^3.
#: 80 mm (not 40) is deliberate: every placement below needs room for its
#: PATTERNED and MIRRORED copies to stay strictly interior, which is what makes
#: the "N x the seed removal" and "exactly 2V" invariants well-posed.
PLATE_SIDE = 80.0
PLATE_THICKNESS = 10.0
PLATE: list[dict[str, Any]] = [
    rect_sketch(S_BASE, 0.0, 0.0, PLATE_SIDE, PLATE_SIDE),
    extrude(F_BASE, S_BASE, PLATE_THICKNESS),
]
PLATE_VOLUME = PLATE_SIDE * PLATE_SIDE * PLATE_THICKNESS

#: The plate's +Z face: outward normal +Z, area centroid (40,40,10), area 6400.
TOP_FACE = face_ref(F_BASE, (0.0, 0.0, 1.0), (40.0, 40.0, 10.0), 6400.0)
#: The plate's +X face: outward normal +X, centroid (80,40,5), area 80*10 = 800.
PLUS_X_FACE = face_ref(F_BASE, (1.0, 0.0, 0.0), (80.0, 40.0, 5.0), 800.0)

BOSS_SIDE = 12.0
BOSS_HEIGHT = 5.0
POCKET_SIDE = 12.0
BORE_R = 4.0
#: The tapped verb's thread and its ISO tap drill D - P = 10 - 1.5 = 8.5 mm
#: (r = 4.25). A tapped hole is COSMETIC (geometry/kernel/threads.py): the solid
#: it cuts IS this bore, which is why it takes an ordinary `cut` invariant here.
TAP_NOMINAL, TAP_PITCH = 10.0, 1.5
TAPPED_R = (TAP_NOMINAL - TAP_PITCH) / 2.0
RECESS_R = 8.0
RECESS_DEPTH = 3.0
FILLET_R = 4.0
CHAMFER_D = 4.0
SHELL_T = 2.0
DRAFT_DEG = 5.0
#: Linear pattern step, along +Y (see ``_verbs()`` for why +Y and not +X).
PATTERN_STEP = 20.0
#: The three NON-EXTRUDE cut verbs (CM-5, 2026-07-30). Each placement satisfies
#: FOUR constraints at once (argued per verb in ``_verbs()``): disjoint from every
#: other verb; >= 6 mm from the plate walls, so the ``shell`` column's inward skin
#: does not meet the removal's own skin and pinch the cavity to zero; an x-band
#: that excludes x=40, so the midplane reflection is a DISJOINT second removal;
#: and both replicated placements (the x=40 reflection, the +Y20 pattern copy)
#: strictly interior — which is what makes the analytic ``2 * delta`` assertion
#: well-posed rather than a one-sided bound.
REVCUT_R = 4.0  # revolve-cut: a r4 through-bore on the vertical axis (46,26)
REVCUT_AT = (46.0, 26.0)
SWEEPCUT_R = 3.0  # sweep-cut: a r3 circular profile swept +Z from (34,12)
SWEEPCUT_AT = (34.0, 12.0)
SWEEPCUT_PATH = 15.0  # path length > thickness, so the bore cuts clean through
LOFTCUT_LOW, LOFTCUT_HIGH = 8.0, 6.0  # loft-cut: an 8x8 -> 6x6 tapered pocket
LOFTCUT_AT = (70.0, 20.0)

#: Per-verb analytic volume DELTA against the bare plate (all derived by hand;
#: each is re-checked against the kernel by ``test_single_verb_deltas``).
BOSS_DV = BOSS_SIDE * BOSS_SIDE * BOSS_HEIGHT  # +720: a 12x12x5 prism on top
POCKET_DV = -(POCKET_SIDE * POCKET_SIDE * PLATE_THICKNESS)  # -1440: through-slot
HOLE_DV = -(math.pi * BORE_R**2 * PLATE_THICKNESS)  # -160pi: r4 through-bore
# A tapped hole removes its TAP-DRILL bore and nothing else (the thread is a
# callout, not geometry): -pi*4.25^2*10 = -180.625pi.
TAPPED_DV = -(math.pi * TAPPED_R**2 * PLATE_THICKNESS)
CBORE_DV = HOLE_DV - math.pi * (RECESS_R**2 - BORE_R**2) * RECESS_DEPTH  # bore + ring
# A 90-deg INCLUDED countersink tapers r8 -> r4 over (8-4)/tan(45) = 4 mm.
# Frustum (pi*h/3)(R^2+Rr+r^2) = (4pi/3)(64+32+16) = 448pi/3; the bore already
# removed pi*r^2*h = 64pi of that, so the recess ADDS 448pi/3 - 64pi = 256pi/3.
CSINK_DV = HOLE_DV - (448.0 * math.pi / 3.0 - math.pi * BORE_R**2 * 4.0)
# Four vertical corners rounded at r: each loses (r^2 - pi r^2/4) per unit height.
FILLET_DV = -PLATE_THICKNESS * 4.0 * (FILLET_R**2 - math.pi * FILLET_R**2 / 4.0)
# Four vertical corners bevelled at d: each loses a d/2-leg right triangle.
CHAMFER_DV = -PLATE_THICKNESS * 4.0 * (CHAMFER_D**2 / 2.0)
# Uniform inward wall t, top face left open: the cavity is (80-2t)^2 x (10-t).
SHELL_DV = -((PLATE_SIDE - 2 * SHELL_T) ** 2 * (PLATE_THICKNESS - SHELL_T))
# Tapering the +X wall inward by `a` about XY@0 removes an 80-wide wedge of
# height 10 and setback 10*tan(a).
DRAFT_DV = -(PLATE_SIDE * 0.5 * PLATE_THICKNESS**2 * math.tan(math.radians(DRAFT_DEG)))
# A revolve-CUT of a 4x10 rectangle whose left edge lies ON the axis: a full
# r4 through-bore, i.e. the same removal a simple hole makes, reached by the
# revolve handler instead. -160pi.
REVCUT_DV = -(math.pi * REVCUT_R**2 * PLATE_THICKNESS)
# A sweep-CUT of an r3 circle along a straight +Z path: a r3 through-bore.
SWEEPCUT_DV = -(math.pi * SWEEPCUT_R**2 * PLATE_THICKNESS)
# A loft-CUT between an 8x8 section at z=0 and a 6x6 section at z=10: the
# frustum of a pyramid, exact by the prismatoid rule (h/3)(A1 + A2 + sqrt(A1 A2)).
LOFTCUT_DV = -(
    PLATE_THICKNESS
    / 3.0
    * (LOFTCUT_LOW**2 + LOFTCUT_HIGH**2 + math.sqrt(LOFTCUT_LOW**2 * LOFTCUT_HIGH**2))
)

#: Verb kinds, used to pick the shape-independent invariant in the pair matrix.
VerbKind = Literal["add", "cut", "replicate", "modify"]


@dataclass(frozen=True)
class Verb:
    """One composable modelling verb: the features it appends + its class.

    ``delta`` is the hand-derived volume change the verb makes ON THE BARE PLATE
    (``None`` for a replicate, whose meaning is contextual by design — a pattern
    or mirror reads the immediately-preceding body-affecting feature).
    """

    name: str
    features: list[dict[str, Any]]
    kind: VerbKind
    delta: float | None = None
    #: True when the verb's result is symmetric about the plate's x-midplane
    #: x=40 (so a mirror about that plane is the identity).
    x_symmetric: bool = False
    #: True when the verb introduces a curved face or a rotated placement, so
    #: the composition is asserted at CURVED_TOL rather than PLANAR_TOL.
    curved: bool = False
    #: CUT verbs only: True when this removal's TWO replicated placements —
    #: the ``mirror_midplane`` reflection about x=40 and the ``pattern_linear``
    #: copy 20 mm along +Y — both land STRICTLY INSIDE the plate and disjoint
    #: from the seed removal (argued per placement in :func:`_verbs`). That makes
    #: the composed volume analytic, ``PLATE_VOLUME + 2 * delta``, and turns the
    #: two silent-wrong-geometry classes into arithmetic in EVERY cut row:
    #: a mirror that fills the void reads ``PLATE_VOLUME`` (FINDINGS #2 / CM-1 /
    #: CM-5), and a pattern that unions whole-body copies reads more (FINDINGS #1).
    #: A ``<= 2V`` bound cannot see either — the featureless brick is under it.
    replicated_removal_interior: bool = False


def _verbs() -> dict[str, Verb]:
    """The verb catalogue on the 80x80x10 plate. Placements, argued disjoint:

    * BOSS    [34,46] x [34,46], z 10..15 (plate centre, on a datum at z=10)
    * POCKET  [16,28] x [16,28], through   (SW)
    * HOLE    r4 at (60,20) -> x 56..64, y 16..24 (SE)
    * CBORE   r8 at (60,44) -> x 52..68, y 36..52 (E)
    * CSINK   r8 at (20,44) -> x 12..28, y 36..52 (W)
    * TAPPED  r4.25 at (60,8) -> x 55.75..64.25, y 3.75..12.25 (S) — the M10x1.5
      tap drill (D - P = 8.5). NOT on x=40 deliberately: a cut whose tool is
      symmetric about the mirror midplane reflects onto itself and removes
      nothing, which is finding CM-3's shape, not a routine cell.
    * REVCUT  r4 bore on the vertical axis (46,26) -> x 42..50, y 22..30 (C)
    * SWEEPCUT r3 bore swept +Z from (34,12) -> x 31..37, y 9..15 (S)
    * LOFTCUT 8x8 (z=0) -> 6x6 (z=10) tapered pocket centred (70,20)
      -> x 66..74, y 16..24 (E)
    * FILLET / CHAMFER  the four vertical corners (within 4 mm of a corner)
    * SHELL   the whole body (deliberately global, not disjoint)
    * DRAFT   the +X wall's top 0.875 mm (x > 79.125)

    Pairwise clearances (centre-to-centre or centre-to-nearest-point vs the sum
    of extents): HOLE(60,20)-CBORE(60,44) = 24 > 4+8; HOLE-CSINK = 45 > 12;
    CBORE-CSINK = 40 > 16; POCKET-HOLE nearest = 32 > 4; POCKET-CBORE nearest
    = 35 > 8; POCKET-CSINK = 16 > 8; TAPPED(60,8)-HOLE = 12 > 4.25+4;
    TAPPED-CBORE = 36 > 12.25; TAPPED-POCKET nearest = 32 > 4.25; TAPPED's
    x-band [55.75,64.25] clears the BOSS square's [34,46] by 9.75 mm (and its
    y-band by 21.75); BOSS is >= 6 mm clear of every disc's
    bounding band and >= 6 mm from the pocket; every placement's max x (68) is
    clear of the drafted wall (79.125), and every placement is >= 12 mm from
    any corner, so the corner fillet/chamfer never touches one.

    The three CM-5 cut verbs (clearances, each to its nearest neighbour):
    REVCUT x 42..50 / y 22..30 clears HOLE's x=56 by 6 mm, POCKET's x=28 by
    14 mm and BOSS's y=34 by 4 mm; SWEEPCUT x 31..37 / y 9..15 clears POCKET's
    x=28 by 3 mm (and REVCUT by 7 mm in y); LOFTCUT x 66..74 / y 16..24 clears
    HOLE's x=64 by 2 mm, TAPPED's y=12.25 by 3.75 mm, CBORE's y=36 by 12 mm and
    the drafted wall (79.125) by 5 mm. Each is >= 6 mm from every plate wall, so
    the ``shell`` column's 2 mm inward skin never meets the removal's own skin —
    a removal 4 mm from a wall pinches the cavity to zero width and OCCT then
    either refuses or silently returns the un-hollowed body (measured while
    siting these: a r4 bore 8 mm from the y=0 edge produced
    ``shell_thickness_too_large``, the shell's load-bearing guard doing its job;
    that is a degenerate placement, not a routine cell).
    None of the three x-bands contains x=40 (margins 2 / 3 / 26 mm), which is
    what makes their midplane reflection a DISJOINT second removal rather than
    finding CM-3's reflect-onto-itself no-op.

    Replicated-copy interiority (what makes the pattern/mirror invariants
    well-posed):

    * ``pattern_linear`` steps +Y by 20 (NOT +X): every cut placement sits in
      y <= 52, so its copy lands in y <= 72 — strictly interior and disjoint
      from the seed. (+X would push CSINK's copy off the plate, which is
      finding CM-2's shape and must not be smuggled into a routine cell.)
      For the five verbs flagged ``replicated_removal_interior`` the copy is
      also disjoint from the SEED, so the arrayed removal is exactly 2x: POCKET
      [16,28]^2 -> y 36..48; HOLE (60,20) -> (60,40); REVCUT (46,26) -> (46,46);
      SWEEPCUT (34,12) -> (34,32); LOFTCUT (70,20) -> (70,40).
    * the x=40 reflection of those same five removals is interior and disjoint
      from the seed too: POCKET -> x 52..64; HOLE -> (20,20); REVCUT -> (34,26)
      (4 mm clear of the seed); SWEEPCUT -> (46,12) (9 mm clear); LOFTCUT ->
      x 6..14 (52 mm clear). Those two facts are what let the matrix assert the
      analytic ``PLATE_VOLUME + 2 * delta`` for both replicate columns instead of
      a one-sided bound that a filled void slips under.
    * ``pattern_circular`` is 3 instances at 120 deg about the plate centre.
      count=3 rather than 4 is deliberate: a 90-deg rotation maps the SQUARE
      plate onto itself, so a 4-up whole-body ring is legitimately an identity
      and could not carry the "a pattern must change the body" invariant.
    * ``mirror_features`` is the SAME YZ origin plane x=0 with an explicit
      ``scope: {kind: features, features: [base extrude]}`` — the v2 reading, and the
      only cell where a mirror reflects a NAMED feature's recorded tool instead of
      the body. Reflecting the base prism about x=0 lands it at x in [-80,0], which
      abuts every first-axis body on the shared x=0 face (no verb touches x < 0), so
      the cell adds exactly one plate volume and stays ONE solid. Kept distinct from
      the two whole-body mirror columns on purpose: a new mirror SCOPE is a new
      composer behaviour, and the coverage audit fails if it ships without a row.
    * ``mirror_clearing`` is the YZ origin plane x=0. No first-axis verb ever
      leaves x >= 0 (the linear pattern now moves in +Y), so x=0 touches every
      body without being crossed by it -> the reflection must EXACTLY double
      the volume, which is the assertion that catches defects #2 and #3.
    * ``mirror_midplane`` is x=40, the plate's own x-midplane.
    """
    boss_plane: dict[str, Any] = {"kind": "feature", "feature_id": str(D_BOSS)}
    return {
        "extrude_add": Verb(
            "extrude_add",
            [
                datum_offset(D_BOSS, "XY", PLATE_THICKNESS),
                rect_sketch(S_BOSS, 34.0, 34.0, 46.0, 46.0, boss_plane),
                extrude(F_BOSS, S_BOSS, BOSS_HEIGHT),
            ],
            "add",
            BOSS_DV,
            x_symmetric=True,  # [34,46] is centred on x=40
        ),
        "extrude_cut": Verb(
            "extrude_cut",
            [
                rect_sketch(S_POCKET, 16.0, 16.0, 28.0, 28.0),
                extrude(F_POCKET, S_POCKET, PLATE_THICKNESS, operation="cut"),
            ],
            "cut",
            POCKET_DV,
            replicated_removal_interior=True,
        ),
        "hole_simple": Verb(
            "hole_simple",
            [hole(F_HOLE, TOP_FACE, (60.0, 20.0, PLATE_THICKNESS), 2 * BORE_R)],
            "cut",
            HOLE_DV,
            curved=True,
            replicated_removal_interior=True,
        ),
        # --- the three NON-EXTRUDE cut verbs (CM-5) ---------------------------
        # Rows, not just columns: a mirror/pattern that reasons about the body
        # THESE produce is exactly what had no coverage, and the consequence was
        # the FINDINGS #2 featureless brick for all three (docs/GEOMETRY-QA.md
        # 2026-07-30). Each is the SIMPLEST removal its verb can make, so the
        # delta is closed-form and the row costs one extra sketch.
        "revolve_cut": Verb(
            "revolve_cut",
            [
                # A datum parallel to YZ at x=46: its u axis is world +Y and its
                # v axis world +Z, so a VERTICAL sketch line at u=26 is the world
                # axis through (46,26) — the only way to revolve about an axis
                # that is INTERIOR in plan (an origin YZ/XZ sketch would put it
                # on a plate edge).
                datum_offset(D_REVCUT, "YZ", REVCUT_AT[0]),
                revolve_profile_sketch(
                    S_REVCUT,
                    {"kind": "feature", "feature_id": str(D_REVCUT)},
                    [
                        (REVCUT_AT[1], 0.0),
                        (REVCUT_AT[1] + REVCUT_R, 0.0),
                        (REVCUT_AT[1] + REVCUT_R, PLATE_THICKNESS),
                        (REVCUT_AT[1], PLATE_THICKNESS),
                    ],
                    ((REVCUT_AT[1], 0.0), (REVCUT_AT[1], PLATE_THICKNESS)),
                ),
                revolve(F_REVCUT, S_REVCUT, operation="cut"),
            ],
            "cut",
            REVCUT_DV,
            curved=True,  # the bore's cylindrical face
            replicated_removal_interior=True,
        ),
        "sweep_cut": Verb(
            "sweep_cut",
            [
                sketch_of(
                    S_SWEEP,
                    [_circle("c1", SWEEPCUT_AT[0], SWEEPCUT_AT[1], SWEEPCUT_R)],
                ),
                # The path is applied as a RELATIVE trajectory from the profile's
                # own location (SweepParamsV1 v1 limit), so a vertical line on XZ
                # sweeps the XY circle straight up +Z from z=0. 15 > 10 mm, so the
                # bore leaves the top face cleanly instead of grazing it.
                sketch_of(
                    S_SWEEP_PATH,
                    [_line("p1", (0.0, 0.0), (0.0, SWEEPCUT_PATH))],
                    {"kind": "datum_plane", "plane": "XZ"},
                ),
                sweep(F_SWEEP, S_SWEEP, S_SWEEP_PATH, operation="cut"),
            ],
            "cut",
            SWEEPCUT_DV,
            curved=True,  # the swept bore's cylindrical face
            replicated_removal_interior=True,
        ),
        "loft_cut": Verb(
            "loft_cut",
            [
                rect_sketch(
                    S_LOFT_LOW,
                    LOFTCUT_AT[0] - LOFTCUT_LOW / 2,
                    LOFTCUT_AT[1] - LOFTCUT_LOW / 2,
                    LOFTCUT_AT[0] + LOFTCUT_LOW / 2,
                    LOFTCUT_AT[1] + LOFTCUT_LOW / 2,
                ),
                datum_offset(D_LOFT_TOP, "XY", PLATE_THICKNESS),
                rect_sketch(
                    S_LOFT_HIGH,
                    LOFTCUT_AT[0] - LOFTCUT_HIGH / 2,
                    LOFTCUT_AT[1] - LOFTCUT_HIGH / 2,
                    LOFTCUT_AT[0] + LOFTCUT_HIGH / 2,
                    LOFTCUT_AT[1] + LOFTCUT_HIGH / 2,
                    {"kind": "feature", "feature_id": str(D_LOFT_TOP)},
                ),
                loft(F_LOFT, [S_LOFT_LOW, S_LOFT_HIGH], operation="cut"),
            ],
            "cut",
            LOFTCUT_DV,
            replicated_removal_interior=True,
        ),
        "hole_counterbore": Verb(
            "hole_counterbore",
            [
                hole(
                    F_CBORE,
                    TOP_FACE,
                    (60.0, 44.0, PLATE_THICKNESS),
                    2 * BORE_R,
                    hole_type=counterbore(2 * RECESS_R, RECESS_DEPTH),
                )
            ],
            "cut",
            CBORE_DV,
            curved=True,
        ),
        "hole_countersink": Verb(
            "hole_countersink",
            [
                hole(
                    F_CSINK,
                    TOP_FACE,
                    (20.0, 44.0, PLATE_THICKNESS),
                    2 * BORE_R,
                    hole_type=countersink(2 * RECESS_R, 90.0),
                )
            ],
            "cut",
            CSINK_DV,
            curved=True,
        ),
        "hole_tapped": Verb(
            "hole_tapped",
            [
                hole(
                    F_TAPPED,
                    TOP_FACE,
                    (60.0, 8.0, PLATE_THICKNESS),
                    2 * TAPPED_R,
                    thread=iso_thread(TAP_NOMINAL, TAP_PITCH),
                )
            ],
            "cut",
            TAPPED_DV,
            curved=True,
        ),
        "pattern_linear": Verb(
            "pattern_linear",
            [linear_pattern(F_PATTERN_L, (0.0, 1.0, 0.0), PATTERN_STEP, 2)],
            "replicate",
            x_symmetric=True,  # a +Y translation preserves x-symmetry
        ),
        "pattern_circular": Verb(
            "pattern_circular",
            [
                circular_pattern(
                    F_PATTERN_C, (40.0, 40.0, 0.0), (0.0, 0.0, 1.0), 360.0, 3
                )
            ],
            "replicate",
            curved=True,
        ),
        "mirror_clearing": Verb(
            "mirror_clearing",
            [
                datum_offset(D_CLEAR, "YZ", 0.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_CLEAR)}),
            ],
            "replicate",
        ),
        "mirror_midplane": Verb(
            "mirror_midplane",
            [
                datum_offset(D_MID, "YZ", 40.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_MID)}),
            ],
            "replicate",
            x_symmetric=True,
        ),
        "mirror_features": Verb(
            "mirror_features",
            [
                datum_offset(D_FEAT, "YZ", 0.0),
                mirror_features(
                    F_MIRROR_FEAT,
                    {"kind": "feature", "feature_id": str(D_FEAT)},
                    [F_BASE],
                ),
            ],
            # An ``add``, not a ``replicate``: a `features`-scope mirror naming the
            # BASE extrude reflects that feature's recorded PRISM and re-applies its
            # own boolean (fuse) — mechanically an ADD of one rigid tool, and the
            # kind invariant that fits is "volume strictly increases, the bbox never
            # shrinks". The `replicate` invariants belong to the whole-body readings:
            # `mirror_clearing`'s EXACTLY-2V and `mirror_midplane`'s <= 2V both
            # describe a reflection of the BODY, which this deliberately is not — so
            # those two columns keep meaning exactly what they meant.
            "add",
            # On the bare plate the base prism IS the body, and the plane x=0 touches
            # it without being crossed, so the reflected prism lands disjointly at
            # x in [-80,0] and abuts on the shared x=0 face: + one whole plate.
            PLATE_VOLUME,
        ),
        "fillet": Verb(
            "fillet",
            [fillet(F_FILLET, FILLET_R)],
            "modify",
            FILLET_DV,
            x_symmetric=True,
            curved=True,
        ),
        "chamfer": Verb(
            "chamfer",
            [chamfer(F_CHAMFER, CHAMFER_D)],
            "modify",
            CHAMFER_DV,
            x_symmetric=True,
        ),
        "shell": Verb(
            "shell",
            [shell(F_SHELL, SHELL_T, [TOP_FACE])],
            "modify",
            SHELL_DV,
            x_symmetric=True,
        ),
        "draft": Verb(
            "draft", [draft(F_DRAFT, DRAFT_DEG, [PLUS_X_FACE])], "modify", DRAFT_DV
        ),
    }


def reid(features: list[dict[str, Any]], offset: int) -> list[dict[str, Any]]:
    """A deep copy of *features* with every feature id shifted by *offset*.

    Needed for SELF-composition (a verb applied twice): feature ids must be
    unique within a tree (documents enforces it), so a naive ``a + a`` would be
    an invalid tree rather than a real composition. This rewrites the top-level
    ids AND every id-valued reference inside the params — profile / sketch-plane
    ``FeatureRef``s and ``SubshapeRef.feature_id`` alike — by substituting on the
    id STRINGS, so no per-feature-type knowledge is needed.
    """
    original = [entry["id"] for entry in features]
    mapping = {
        old: str(_fid(int(uuid.UUID(old).hex[-12:], 16) + offset)) for old in original
    }

    def rewrite(node: Any) -> Any:
        if isinstance(node, dict):
            return {k: rewrite(v) for k, v in node.items()}  # pyright: ignore[reportUnknownVariableType,reportUnknownArgumentType]
        if isinstance(node, list):
            return [rewrite(v) for v in node]  # pyright: ignore[reportUnknownVariableType,reportUnknownArgumentType]
        if isinstance(node, str) and node in mapping:
            return mapping[node]
        return node

    return [rewrite(copy.deepcopy(entry)) for entry in features]


VERBS = _verbs()

#: The FIRST axis (the "context" a composed feature must reason about): one
#: representative of every body-affecting family that can precede another.
FIRST_AXIS = [
    "extrude_add",
    "extrude_cut",
    "hole_simple",
    "revolve_cut",
    "sweep_cut",
    "loft_cut",
    "pattern_linear",
    "mirror_midplane",
    "fillet",
    "shell",
    "draft",
]
#: The SECOND axis (the "composer"): every shipped verb, so each one is proved
#: to reason correctly about a body produced by eight different predecessors.
SECOND_AXIS = list(VERBS)


def tol_for(*verbs: Verb) -> float:
    """The documented tolerance tier for a composition: CURVED if any
    participating verb introduces a curved face or a rotated placement."""
    return CURVED_TOL if any(v.curved for v in verbs) else PLANAR_TOL


# --- Expected outcomes for the pair matrix ---------------------------------------
#
# Every (first, second) cell is EXPLICIT. A cell that is not meaningful is
# listed with its reason rather than silently omitted (the brief's rule), and a
# cell that must degrade honestly names the exact per-feature code. Everything
# not listed here must evaluate fully `ok` and satisfy its kind's invariant.


@dataclass(frozen=True)
class ExpectedError:
    """This composition must degrade to ONE typed per-feature error."""

    code: str
    reason: str


PAIR_EXPECTATIONS: dict[tuple[str, str], ExpectedError] = {
    ("extrude_add", "shell"): ExpectedError(
        "shell_failed",
        "A 12x12x5 boss on a 10 mm plate leaves a 5 mm step; a uniform 2 mm "
        "inward offset of that stepped solid self-intersects at the step, which "
        "OCCT refuses. Honest typed error, not a silently thin wall.",
    ),
    ("shell", "extrude_add"): ExpectedError(
        "join_off_body",
        "The boss sits entirely over the shelled cavity, so the union lands "
        "DISJOINT and would take the body from 1 lump to 2. An in-chain add "
        "must preserve the lump count (design §7.6/§MB-4): join_off_body, "
        "start a second body with merge=False instead.",
    ),
    ("shell", "hole_counterbore"): ExpectedError(
        "hole_too_deep",
        "A 3 mm counterbore recess cannot fit the 2 mm shelled wall.",
    ),
    ("shell", "hole_countersink"): ExpectedError(
        "hole_too_deep",
        "A 90-deg countersink from r8 to r4 needs 4 mm; the shelled wall is 2.",
    ),
    ("fillet", "chamfer"): ExpectedError(
        "chamfer_failed",
        "The r4 corner fillets consumed the vertical corner EDGES, so the "
        "axis-parallel-Z predicate now selects the fillet cylinders' SEAM edges, "
        "which cannot be bevelled. Honest typed error, not a mangled corner.",
    ),
}

#: Cells deliberately NOT asserted in the matrix, each with its reason (never
#: silently omitted — the brief's rule). Only the DIAGONAL is skipped, and it is
#: covered instead by ``test_self_composition`` / ``test_self_composition_errors``,
#: which give the second instance DISTINCT feature ids via :func:`reid`.
DIAGONAL_SKIP_REASON = (
    "Self-composition (the same verb twice at the SAME placement) would need two "
    "features with identical ids, which is not a valid tree (documents enforces "
    "unique feature ids). Covered explicitly, with re-issued ids, by "
    "test_self_composition* — including the 'a second identical hole removes "
    "nothing and must error' case."
)
PAIR_SKIPS: dict[tuple[str, str], str] = {
    (name, name): DIAGONAL_SKIP_REASON for name in FIRST_AXIS
}


def pair_ids() -> Iterator[tuple[str, str]]:
    for first in FIRST_AXIS:
        for second in SECOND_AXIS:
            if (first, second) not in PAIR_SKIPS:
                yield (first, second)


# =================================================================================
# SECTION A — the five audited defects, as seeded composition cases
# =================================================================================
#
# Each asserts the analytic value AND states what the pre-fix kernel returned, so
# a future reader can see the assertion is real (it FAILS on the old behaviour).


def test_seed1_pattern_of_a_hole_arrays_the_cut_not_the_body() -> None:
    """SEEDED DEFECT #1 (FINDINGS #1, fixed `feb4318`) — pattern x hole.

    Chain: sketch -> extrude add 10 -> HOLE Ø8 through at (10,20) -> LINEAR
    PATTERN +X, spacing 10, count 3.

    Analytic: a 40x40x10 plate is 16000 mm^3; three DISJOINT r4 through-bores
    (centres x = 10, 20, 30 at y = 20; adjacent gap 10 - 8 = 2 mm, each strictly
    interior since 30 + 4 = 34 < 40) remove exactly 3 x pi*4^2*10 = 480pi, so
    V = 16000 - 480pi = 14492.0355 mm^3.

    PRE-FIX the cut-array inference recognised ONLY extrude-cut, so a Hole
    source fell through to the WHOLE-BODY UNION path: the audit measured
    51773.8 mm^3 on its fixture (FINDINGS #1) and 59497.3 on the fix's fixture
    — i.e. the pattern INCREASED the volume of a cut. This assertion fails on
    that behaviour by ~37000 mm^3.
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    top = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0)
    props = properties(
        evaluate(
            [
                *plate,
                hole(F_HOLE, top, (10.0, 20.0, 10.0), 8.0),
                linear_pattern(F_PATTERN_L, (1.0, 0.0, 0.0), 10.0, 3),
            ]
        ),
        "seed1",
    )

    expected = 16000.0 - 3 * math.pi * 4.0**2 * 10.0
    assert props.volume == pytest.approx(expected, abs=CURVED_TOL)
    # A pattern of a CUT must never grow the body.
    assert props.volume < 16000.0
    # 9 faces = 2 caps + 4 walls + 3 bore cylinders; 18 edges = 2*(4 + 3) loop
    # edges + 4 vertical box corners (a bore's seam is no edge). A whole-body union
    # would report a wholly different count.
    assert props.topology.model_dump() == {"faces": 9, "edges": 18, "shells": 1}


def test_seed2_mirror_of_a_hole_keeps_the_hole() -> None:
    """SEEDED DEFECT #2 (FINDINGS #2, fixed `feb4318`) — mirror x hole.

    Chain (the shipped golden `mirror-hole-feature-plate-40x40x20`'s fixture,
    re-derived here from scratch): 40x40 plate extruded 20 -> HOLE Ø8 through at
    (10,20) -> datum YZ@20 (the x-midplane) -> MIRROR.

    Analytic: 40*40*20 = 32000; the seed bore at x=10 reflects to x=30, giving
    TWO disjoint interior r4 through-bores, so V = 32000 - 2*pi*4^2*20 =
    32000 - 640pi = 29989.3807 mm^3.

    PRE-FIX the mirror reflected the whole FILLED body and unioned it, so the
    reflection's material filled the original bore and the result was the
    featureless brick 32000.0 with 6 faces. This assertion fails on that by
    2010.6 mm^3 and on topology by 2 faces.
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 20.0)]
    top = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 20.0), 1600.0)
    props = properties(
        evaluate(
            [
                *plate,
                hole(F_HOLE, top, (10.0, 20.0, 20.0), 8.0),
                datum_offset(D_MID, "YZ", 20.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_MID)}),
            ]
        ),
        "seed2",
    )

    assert props.volume == pytest.approx(32000.0 - 640 * math.pi, abs=CURVED_TOL)
    assert props.volume < 32000.0, "the mirror filled the hole (FINDINGS #2)"
    # 8 faces = 6 box + 2 bore cylinders; 16 edges = 12 box + 2*2 bore circles.
    assert props.topology.model_dump() == {"faces": 8, "edges": 16, "shells": 1}


def test_seed3_mirror_of_a_cut_about_a_clearing_plane_doubles_the_body() -> None:
    """SEEDED DEFECT #3 (code-review regression B, fixed `fa30220`) —
    mirror x extrude-cut about a CLEARING plane.

    Chain: 40x40 plate extruded 20 -> POCKET [10,20]x[10,30] cut 10 -> datum
    YZ@40 (the block's OWN +X face) -> MIRROR.

    Analytic: the pocketed block is 32000 - 10*20*10 = 30000 mm^3 over
    x in [0,40]. The plane x=40 touches the body but is not crossed by it, so
    the reflection is a second pocketed block over x in [40,80] that fuses on the
    shared face: V = 2 x 30000 = 60000 mm^3, one shell, bbox x in [0,80].

    PRE-FIX `mirror_cut` fired whenever the preceding feature was a cut and never
    checked that a removal happened, so the reflected tool at x in [60,70] cut
    nothing and the mirror was a SILENT NO-OP: 30000 mm^3 at x in [0,40], every
    feature `ok`. This assertion fails on that by 30000 mm^3 and on the bbox.
    """
    evaluation = evaluate(
        [
            rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0),
            extrude(F_BASE, S_BASE, 20.0),
            rect_sketch(S_POCKET, 10.0, 10.0, 20.0, 30.0),
            extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
            datum_offset(D_CLEAR, "YZ", 40.0),
            mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_CLEAR)}),
        ]
    )
    props = properties(evaluation, "seed3")

    assert props.volume == pytest.approx(60000.0, abs=PLANAR_TOL)
    assert props.bounding_box.max.x == pytest.approx(80.0, abs=PLANAR_TOL)
    # 16 faces = 6 outer + 5 pocket faces per half x 2; 1 shell (fused halves).
    assert props.topology.model_dump() == {"faces": 16, "edges": 36, "shells": 1}


def test_seed4_mirror_does_not_weld_an_earlier_cut_shut() -> None:
    """SEEDED DEFECT #4 (the guard on #3's FIX, `fa30220`) — an EARLIER cut must
    survive the mirror.

    Chain: 40x40 plate extruded 20 -> POCKET A [4,8]x[10,30] cut 10 -> POCKET B
    [14,18]x[10,30] cut 10 -> datum YZ@20 -> MIRROR.

    Analytic: only the IMMEDIATELY-preceding cut's tools are recoverable, so the
    mirror reflects B (to x in [22,26]) and leaves A alone:
    V = 32000 - 800 (A) - 800 (B) - 800 (B') = 29600 mm^3, three notches.

    The tempting "general" fix — mirror_union then re-subtract both tool sets —
    returns 30400 mm^3 because the union FILLS pocket A (only B's tools are
    known to re-cut). That is strictly worse than the bug it fixes, so this
    case pins 29600 as a NON-regression: it fails at 30400 by 800 mm^3 and on
    the face count (16 instead of 21).
    """
    props = properties(
        evaluate(
            [
                rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0),
                extrude(F_BASE, S_BASE, 20.0),
                rect_sketch(S_POCKET, 4.0, 10.0, 8.0, 30.0),
                extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
                rect_sketch(_fid(23), 14.0, 10.0, 18.0, 30.0),
                extrude(_fid(24), _fid(23), 10.0, operation="cut"),
                datum_offset(D_MID, "YZ", 20.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_MID)}),
            ]
        ),
        "seed4",
    )

    assert props.volume == pytest.approx(29600.0, abs=PLANAR_TOL)
    # 6 outer + 5 per notch x 3 notches = 21. A welded-shut pocket A reads 16.
    assert props.topology.faces == 21
    assert props.topology.shells == 1


# --- SEEDED DEFECT #5 — the same-face reference chain ----------------------------
#
# The FINDINGS #3 / regression-A fixture, authored as the real user story so BOTH
# halves of the defect are observable through `evaluate_tree`:
#
#   1. plate 40x40x10                  (top face: area 1600, centroid (20,20,10))
#   2. HOLE A at (8,8), diameter EDITED (its face ref = the pristine signature)
#   3. HOLE B at (30,20) Ø6            (its face ref = the post-A signature)
#   4. on_face DATUM on the top face   (its face ref = the post-A+B signature)
#   5. sketch [-5,5]^2 on that datum -> extrude 4 -> a 10x10x4 boss
#
# Editing A's diameter Ø6 -> Ø8 moves the shared top face's AREA and CENTROID but
# not its supporting plane, so:
#   * PRE-FINDINGS-#3 the strict signature match orphaned B and the datum
#     (`subshape_unresolved`), i.e. features 3-5 went red on an unrelated edit;
#   * POST-#3 / PRE-regression-A the resilient tier resolved them but returned the
#     matched face's CURRENT area centroid, silently TRANSLATING the datum (hence
#     the boss) by 0.1156 mm in x AND y on the audit's fixture.

A_POS, B_POS = (8.0, 8.0), (30.0, 20.0)
HOLE_B_D = 6.0
SIB_S, SIB_E = _fid(71), _fid(72)
SIB_A, SIB_B, SIB_DATUM = _fid(73), _fid(74), _fid(75)


def _top_face_signature(
    bores: list[tuple[float, float, float]],
) -> tuple[float, tuple[float, float, float]]:
    """Analytic (area, centroid) of the 40x40 top face after the given bores.

    Pure first-moment arithmetic over the 1600 mm^2 square minus each bore disc
    — the same quantity the kernel computes from the B-rep, derived by hand so
    the stored signatures in the fixture are authored, never recorded.
    """
    area = 1600.0
    mx = my = 1600.0 * 20.0
    for x, y, diameter in bores:
        disc = math.pi * (diameter / 2.0) ** 2
        area -= disc
        mx -= disc * x
        my -= disc * y
    return area, (mx / area, my / area, 10.0)


def _sibling_chain(diameter_a: float) -> list[dict[str, Any]]:
    area_a, centroid_a = _top_face_signature([(*A_POS, HOLE_B_D)])
    area_ab, centroid_ab = _top_face_signature([(*A_POS, HOLE_B_D), (*B_POS, HOLE_B_D)])
    pristine = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0)
    after_a = face_ref(F_BASE, (0.0, 0.0, 1.0), centroid_a, area_a)
    after_ab = face_ref(F_BASE, (0.0, 0.0, 1.0), centroid_ab, area_ab)
    datum_plane_ref: dict[str, Any] = {
        "kind": "feature",
        "feature_id": str(SIB_DATUM),
    }
    return [
        rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0),
        extrude(F_BASE, S_BASE, 10.0),
        hole(SIB_A, pristine, (*A_POS, 10.0), diameter_a),
        hole(SIB_B, after_a, (*B_POS, 10.0), HOLE_B_D),
        datum_on_face(SIB_DATUM, after_ab),
        rect_sketch(SIB_S, -5.0, -5.0, 5.0, 5.0, datum_plane_ref),
        extrude(SIB_E, SIB_S, 4.0),
    ]


@pytest.mark.parametrize("diameter_a", [6.0, 8.0])
def test_seed5_sibling_face_reference_is_stable_under_a_neighbours_edit(
    diameter_a: float,
) -> None:
    """SEEDED DEFECT #5 (FINDINGS #3 `2b6b72e` + code-review regression A).

    Both halves, asserted through the tree:

    * every feature evaluates ``ok`` at BOTH diameters (pre-#3: hole B and the
      on-face datum went ``subshape_unresolved`` at Ø8, taking the boss with
      them under the strict-prefix rule);
    * the resolved datum plane origin is EXACTLY the STORED signature centroid
      and does NOT move with the edit (pre-regression-A it returned the matched
      face's CURRENT centroid, translating the datum — and every sketch/mate
      seated on it — by 0.1734 mm in x and 0.1766 mm in y on this fixture);
    * the composed volume and centroid match the closed form, with the boss
      centred on the STORED origin (so a translated datum is visible in the
      centroid too, ~4.5e-3 mm — 4.5e6 x the tolerance).
    """
    evaluation = evaluate(_sibling_chain(diameter_a))
    assert statuses(evaluation) == ["ok"] * 7, error_codes(evaluation)
    props = properties(evaluation, f"seed5 Ø{diameter_a}")

    _area_ab, stored = _top_face_signature([(*A_POS, HOLE_B_D), (*B_POS, HOLE_B_D)])
    plane = evaluation.datum_planes[SIB_DATUM]
    assert tuple(plane.origin) == pytest.approx(stored, abs=PLANAR_TOL), (
        "the same-face reference resolved to a TRANSLATED origin — every sketch "
        "and datum seated on that face silently moved (regression A)"
    )
    assert tuple(plane.z_dir) == pytest.approx((0.0, 0.0, 1.0), abs=PLANAR_TOL)

    bore_a = math.pi * (diameter_a / 2.0) ** 2 * 10.0
    bore_b = math.pi * (HOLE_B_D / 2.0) ** 2 * 10.0
    boss = 10.0 * 10.0 * 4.0
    volume = 16000.0 - bore_a - bore_b + boss
    assert props.volume == pytest.approx(volume, abs=CURVED_TOL)

    # First moments: plate + boss (centred on the STORED datum origin) minus the
    # two bores. z: plate 5, bores 5, boss 12.
    def moment(plate_c: float, a_c: float, b_c: float, boss_c: float) -> float:
        return (
            16000.0 * plate_c - bore_a * a_c - bore_b * b_c + boss * boss_c
        ) / volume

    assert props.centroid.x == pytest.approx(
        moment(20.0, A_POS[0], B_POS[0], stored[0]), abs=CURVED_TOL
    )
    assert props.centroid.y == pytest.approx(
        moment(20.0, A_POS[1], B_POS[1], stored[1]), abs=CURVED_TOL
    )
    assert props.centroid.z == pytest.approx(
        moment(5.0, 5.0, 5.0, 12.0), abs=CURVED_TOL
    )


def test_seed5_edit_then_revert_restores_the_identical_shape() -> None:
    """The round-trip half of defect #5: Ø6 -> Ø8 -> Ø6 must return the
    BYTE-identical body, and the intermediate must genuinely differ.

    Byte identity (the content-addressed mesh id, not just matching mass
    properties) proves the rebuild is a pure function of the tree — a resolver
    that accumulated drift across edits, or a cached body, would show here.
    """
    first, edited, reverted = (
        fingerprint(evaluate(_sibling_chain(d))) for d in (6.0, 8.0, 6.0)
    )
    assert first != edited, "the diameter edit changed nothing"
    assert reverted == first, "edit-then-revert did not restore the identical shape"


# =================================================================================
# SECTION B — hand-derived analytic compositions
# =================================================================================


def test_single_verb_deltas() -> None:
    """Every verb's HAND-DERIVED delta against the bare plate.

    The matrix's baseline: if a single verb's own analytic value were wrong,
    every additivity/invariant assertion built on it would be meaningless. Also
    pins the base plate itself (36000 mm^3, 6/12/1).
    """
    base = properties(evaluate(PLATE), "plate")
    assert base.volume == pytest.approx(PLATE_VOLUME, abs=PLANAR_TOL)
    assert base.topology.model_dump() == {"faces": 6, "edges": 12, "shells": 1}

    for name, verb in VERBS.items():
        if verb.delta is None:
            continue  # replicate verbs are contextual by design (see Verb.delta)
        props = properties(evaluate(PLATE + verb.features), f"plate+{name}")
        assert props.volume == pytest.approx(
            PLATE_VOLUME + verb.delta, abs=tol_for(verb)
        ), f"{name}: analytic delta {verb.delta} not reproduced"


#: Pairs whose material changes are DISJOINT, so the composed volume must be the
#: exact sum of the two hand-derived deltas. Each is argued in ``_verbs()``.
#:
#: NOT included, deliberately: any pair of ``extrude_add``/``extrude_cut`` with
#: ``fillet``/``chamfer``. Those verbs select edges by the GLOBAL
#: ``axis_parallel: Z`` predicate, so a boss or a pocket CONTRIBUTES vertical
#: edges of its own and the composed delta is not the sum of the two isolated
#: deltas. That is correct behaviour, not additivity — and it is asserted
#: analytically in its own right by
#: ``test_edge_predicate_reaches_a_boss_added_after_the_base`` and
#: ``test_edge_predicate_reaches_a_pockets_internal_corners``.
ADDITIVE_PAIRS = [
    ("extrude_add", "extrude_cut"),
    ("extrude_add", "hole_simple"),
    ("extrude_add", "hole_counterbore"),
    ("extrude_add", "hole_countersink"),
    ("extrude_cut", "hole_simple"),
    ("extrude_cut", "hole_counterbore"),
    ("extrude_cut", "hole_countersink"),
    ("hole_simple", "hole_counterbore"),
    ("hole_simple", "hole_countersink"),
    ("hole_simple", "hole_tapped"),
    ("hole_simple", "fillet"),
    ("hole_simple", "chamfer"),
    ("hole_simple", "draft"),
    ("extrude_cut", "draft"),
    ("hole_counterbore", "draft"),
    ("hole_countersink", "draft"),
    ("hole_counterbore", "fillet"),
    ("hole_countersink", "chamfer"),
]


@pytest.mark.parametrize(("first", "second"), ADDITIVE_PAIRS, ids=lambda p: str(p))
def test_disjoint_pair_volumes_are_additive(first: str, second: str) -> None:
    """DISJOINT composition is EXACTLY additive, in BOTH orders.

    The sharpest general statement of "feature N must reason correctly about the
    body feature N-1 produced": when the two features touch disjoint material,
    V(A then B) = V(plate) + dA + dB, independent of order. A composed feature
    that re-derived its tool from the wrong body, double-counted the seed, or
    filled a neighbouring void shows up here as a volume that is not the sum.
    """
    a, b = VERBS[first], VERBS[second]
    assert a.delta is not None and b.delta is not None
    expected = PLATE_VOLUME + a.delta + b.delta
    tol = tol_for(a, b)

    forward = properties(evaluate(PLATE + a.features + b.features), f"{first}+{second}")
    backward = properties(
        evaluate(PLATE + b.features + a.features), f"{second}+{first}"
    )
    assert forward.volume == pytest.approx(expected, abs=tol)
    assert backward.volume == pytest.approx(expected, abs=tol)
    assert forward.topology == backward.topology


def test_pattern_of_a_disjoint_cut_removes_exactly_n_times_the_seed() -> None:
    """A pattern of N instances of a CUT removes exactly N x the single removal
    when the placements are disjoint — for extrude-cut and every hole source
    alike (simple, counterbore, countersink, TAPPED).

    The tapped case is not redundant: a tapped hole records its cut tools through
    the same per-feature channel (``record_cut_tools``), so a pattern of one must
    array the BORE — a thread callout must not divert the source inference back
    to the whole-body union path (FINDINGS #1's shape).

    The generalisation of seed #1 across every cut source the inference
    recognises. Uses the shared layout, whose +Y/20 mm copies are argued
    strictly interior and disjoint from their seed in ``_verbs()``.
    """
    pattern = VERBS["pattern_linear"]
    for name in (
        "extrude_cut",
        "hole_simple",
        "hole_counterbore",
        "hole_countersink",
        "hole_tapped",
    ):
        verb = VERBS[name]
        assert verb.delta is not None
        props = properties(
            evaluate(PLATE + verb.features + pattern.features), f"{name}+pattern"
        )
        # count = 2 -> the seed plus one copy, each removing |delta|.
        assert props.volume == pytest.approx(
            PLATE_VOLUME + 2 * verb.delta, abs=tol_for(verb, pattern)
        ), f"{name}: a 2-up pattern of the cut did not remove 2x the seed"


def test_circular_pattern_of_a_hole_removes_exactly_n_bores() -> None:
    """The ROTATED cut-array: 3 bores at 120 deg about the plate centre remove
    exactly 3 x pi r^2 h. Rotation (unlike translation) exercises the trig
    placement path, which is why this case sits at CURVED_TOL."""
    props = properties(
        evaluate(
            PLATE + VERBS["hole_simple"].features + VERBS["pattern_circular"].features
        ),
        "hole+circular",
    )
    assert props.volume == pytest.approx(PLATE_VOLUME + 3 * HOLE_DV, abs=CURVED_TOL)
    # 2 caps + 4 walls + 3 bore cylinders = 9 faces; 2*(4+3) + 4 = 18 edges.
    assert props.topology.model_dump() == {"faces": 9, "edges": 18, "shells": 1}


def test_shell_and_hole_compose_analytically_in_both_orders() -> None:
    """A case where ORDER LEGITIMATELY MATTERS, with both answers hand-derived —
    the control that proves the order-independence suite is not vacuous.

    * HOLE then SHELL: the bore exists when the body is hollowed, so the wall
      offset wraps it as a 2 mm tube through the cavity. The cavity becomes
      ((80-4)^2 - pi*(4+2)^2) * 8, so
      V = 64000 - 160pi - (76^2 - 36pi)*8 = 17792 + 128pi.
    * SHELL then HOLE: the cavity is already empty, so a through-bore only
      pierces the 2 mm floor: V = 17792 - pi*4^2*2.
    """
    hole_then_shell = properties(
        evaluate(PLATE + VERBS["hole_simple"].features + VERBS["shell"].features),
        "hole+shell",
    )
    shell_then_hole = properties(
        evaluate(PLATE + VERBS["shell"].features + VERBS["hole_simple"].features),
        "shell+hole",
    )

    shelled = PLATE_VOLUME + SHELL_DV  # 17792
    assert hole_then_shell.volume == pytest.approx(
        shelled + 128 * math.pi, abs=CURVED_TOL
    )
    assert shell_then_hole.volume == pytest.approx(
        shelled - math.pi * BORE_R**2 * SHELL_T, abs=CURVED_TOL
    )
    assert hole_then_shell.volume != shell_then_hole.volume


def test_edge_predicate_reaches_a_boss_added_after_the_base() -> None:
    """A fillet/chamfer's ``axis_parallel: Z`` predicate is GLOBAL over the body
    that exists at its point in the tree, so it also rounds/bevels the four
    vertical edges of a boss added earlier.

    Analytic, and a real composition statement: the modifier's delta is a
    function of the COMPOSED body, not of the base. The 12x12x5 boss contributes
    four 5 mm-tall vertical edges, so

      fillet:  d = -10*4*(r^2 - pi r^2/4)  -  5*4*(r^2 - pi r^2/4)
      chamfer: d = -10*4*(d^2/2)           -  5*4*(d^2/2)

    A predicate that silently missed the boss's edges (or double-counted the
    plate's) fails here; so would a fillet applied to the pre-boss body.
    """
    corner_fillet = FILLET_R**2 - math.pi * FILLET_R**2 / 4.0
    corner_chamfer = CHAMFER_D**2 / 2.0
    for name, per_corner in (("fillet", corner_fillet), ("chamfer", corner_chamfer)):
        props = properties(
            evaluate(PLATE + VERBS["extrude_add"].features + VERBS[name].features),
            f"boss+{name}",
        )
        expected = (
            PLATE_VOLUME
            + BOSS_DV
            - PLATE_THICKNESS * 4.0 * per_corner
            - BOSS_HEIGHT * 4.0 * per_corner
        )
        assert props.volume == pytest.approx(expected, abs=tol_for(VERBS[name])), (
            f"boss+{name}: the edge predicate did not see the boss's four "
            "vertical edges (or saw the wrong body)"
        )


def test_edge_predicate_reaches_a_pockets_internal_corners() -> None:
    """The same predicate over a CONCAVE composition: a through-pocket's four
    internal vertical corners.

    Rounding/bevelling a CONCAVE edge ADDS material (it fills the void's corner),
    and the pocket is a through-cut of the SAME 10 mm height as the plate with
    exactly four vertical corners of the same radius — so the added material
    EXACTLY cancels the plate's four convex corners and the composed volume is
    the bare pocketed volume, to the tolerance. The topology must still change
    (4 -> 8 rounded corners), which is what makes this a change, not a no-op.

    This is why the matrix's ``modify`` invariant is "the body changed" (byte
    fingerprint) rather than "the volume decreased": an exact cancellation is a
    correct result that a naive volume-only rule would call a silent no-op.
    """
    pocketed = properties(evaluate(PLATE + VERBS["extrude_cut"].features), "pocketed")
    for name in ("fillet", "chamfer"):
        props = properties(
            evaluate(PLATE + VERBS["extrude_cut"].features + VERBS[name].features),
            f"pocket+{name}",
        )
        assert props.volume == pytest.approx(
            pocketed.volume, abs=tol_for(VERBS[name])
        ), f"pocket+{name}: the convex/concave corner volumes did not cancel"
        assert props.topology.faces > pocketed.topology.faces
        assert props.topology.edges > pocketed.topology.edges


def test_draft_tilts_two_of_the_four_vertical_edges_out_of_the_predicate() -> None:
    """DRAFT then FILLET removes exactly HALF the fillet volume.

    Tapering the +X wall by 5 deg tilts the two vertical edges it shares with the
    +/-Y walls out of Z-parallel, so the ``axis_parallel: Z`` predicate then
    matches only the TWO edges at x=0: d = -10*2*(r^2 - pi r^2/4), half of the
    un-drafted fillet's delta.

    A composed feature whose selector was evaluated against the PRE-draft body
    would round all four and fail here by exactly the other half.
    """
    props = properties(
        evaluate(PLATE + VERBS["draft"].features + VERBS["fillet"].features),
        "draft+fillet",
    )
    assert props.volume == pytest.approx(
        PLATE_VOLUME + DRAFT_DV + FILLET_DV / 2.0, abs=CURVED_TOL
    )


def test_revolve_composes_with_hole_and_a_circular_pattern() -> None:
    """A NON-prismatic base composed with a cut and a rotated cut-array.

    Ring: the profile x in [10,20], z in [0,15] on XZ revolved 360 deg about the
    sketch centerline (the Z axis) -> an annulus r 10..20, h 15, so
    V = pi(20^2 - 10^2)*15 = 4500pi. Its +Z face is the annulus of area 300pi.
    Then a Ø6 through-bore at (15,0) on that face (-9pi*15 = -135pi) and a 6-up
    circular pattern of it about the axis (6 disjoint bores at r 15, adjacent
    centre gap 15 mm >> 6 mm): V = 4500pi - 6*135pi = 3690pi.
    """
    ring = [
        revolve_profile_sketch(
            S_BASE,
            {"kind": "datum_plane", "plane": "XZ"},
            [(10.0, 0.0), (20.0, 0.0), (20.0, 15.0), (10.0, 15.0)],
            ((0.0, 0.0), (0.0, 15.0)),
        ),
        revolve(F_BASE, S_BASE),
    ]
    ring_top = face_ref(F_BASE, (0.0, 0.0, 1.0), (0.0, 0.0, 15.0), 300 * math.pi)

    bare = properties(evaluate(ring), "ring")
    assert bare.volume == pytest.approx(4500 * math.pi, abs=CURVED_TOL)

    drilled = properties(
        evaluate([*ring, hole(F_HOLE, ring_top, (15.0, 0.0, 15.0), 6.0)]), "ring+hole"
    )
    assert drilled.volume == pytest.approx(
        4500 * math.pi - 135 * math.pi, abs=CURVED_TOL
    )

    arrayed = properties(
        evaluate(
            [
                *ring,
                hole(F_HOLE, ring_top, (15.0, 0.0, 15.0), 6.0),
                circular_pattern(
                    F_PATTERN_C, (0.0, 0.0, 0.0), (0.0, 0.0, 1.0), 360.0, 6
                ),
            ]
        ),
        "ring+hole+circular",
    )
    assert arrayed.volume == pytest.approx(3690 * math.pi, abs=CURVED_TOL)


def test_triple_hole_pattern_then_clearing_mirror() -> None:
    """A TRIPLE: hole -> linear pattern -> mirror about a clearing plane.

    Chain: 40x40x10 plate -> Ø8 bore at (10,20) -> 3-up +X pattern (x = 10,20,30)
    -> datum YZ@0 -> mirror. The three-bore plate is 16000 - 480pi; the plane
    x=0 is its own -X face, so the reflection fuses on that face:
    V = 2(16000 - 480pi) = 28984.071 mm^3 over x in [-40,40].

    Composition depth matters: the pattern must array the hole's cut (defect #1)
    AND the mirror must then double the ALREADY-DRILLED body (defect #2/#3). A
    regression in either shows up as 2x16000, 16000-480pi, or 32000.
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    top = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0)
    props = properties(
        evaluate(
            [
                *plate,
                hole(F_HOLE, top, (10.0, 20.0, 10.0), 8.0),
                linear_pattern(F_PATTERN_L, (1.0, 0.0, 0.0), 10.0, 3),
                datum_offset(D_CLEAR, "YZ", 0.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_CLEAR)}),
            ]
        ),
        "triple hole+pattern+mirror",
    )
    assert props.volume == pytest.approx(2 * (16000.0 - 480 * math.pi), abs=CURVED_TOL)
    assert props.bounding_box.min.x == pytest.approx(-40.0, abs=PLANAR_TOL)
    assert props.bounding_box.max.x == pytest.approx(40.0, abs=PLANAR_TOL)
    assert props.topology.shells == 1


def test_mirror_of_a_tapped_hole_keeps_the_hole_and_doubles_the_plate() -> None:
    """A TAPPED hole is a first-class CUT for the mirror, not a body-wide union.

    Chain: 40x40x10 plate -> M10x1.5 tapped hole (Ø8.5 tap drill) at (10,20) ->
    datum YZ@0 -> mirror about the clearing plane x=0.

    Analytic: the drilled plate is 16000 - pi*4.25^2*10 = 16000 - 180.625pi; the
    plane x=0 is the plate's own -X face, so the reflection fuses on it and the
    result is EXACTLY twice that (two bores, at x = 10 and x = -10).

    This is defect #2's assertion applied to the new hole type: the thread callout
    must not divert `record_cut_tools`, or the mirror would reflect the whole
    FILLED body, weld the bore shut and read 2 x 16000 = 32000 (a featureless
    brick). It is also why a tapped hole needs no mirror/pattern code of its own —
    it records the same bore tool a simple hole does.
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    top = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0)
    tapped = hole(
        F_TAPPED,
        top,
        (10.0, 20.0, 10.0),
        2 * TAPPED_R,
        thread=iso_thread(TAP_NOMINAL, TAP_PITCH),
    )
    drilled = 16000.0 - math.pi * TAPPED_R**2 * 10.0

    bored = properties(evaluate([*plate, tapped]), "plate+tapped")
    assert bored.volume == pytest.approx(drilled, abs=CURVED_TOL)

    props = properties(
        evaluate(
            [
                *plate,
                tapped,
                datum_offset(D_CLEAR, "YZ", 0.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_CLEAR)}),
            ]
        ),
        "tapped+clearing mirror",
    )
    assert props.volume == pytest.approx(2.0 * drilled, abs=CURVED_TOL)
    # Two bores, one lump: 6 plate faces + 2 cylinders (the fused plate keeps its
    # box faces; the seam plane x=0 is interior and consumed by the fuse).
    assert props.topology.shells == 1
    assert props.bounding_box.min.x == pytest.approx(-40.0, abs=PLANAR_TOL)


def test_triple_pocket_fillet_shell_is_a_valid_single_lump() -> None:
    """A TRIPLE with no closed form: pocket -> fillet -> shell.

    No analytic volume exists for the filleted-then-shelled cavity, so this
    asserts the invariants that must hold anyway: strictly less material than
    the un-shelled body, one shell, and — the real point — that the three
    modifiers compose at all instead of degrading. Its numeric fidelity is
    covered by the STEP round-trip leg.
    """
    pocketed = properties(evaluate(PLATE + VERBS["extrude_cut"].features), "pocket")
    props = properties(
        evaluate(
            PLATE
            + VERBS["extrude_cut"].features
            + VERBS["fillet"].features
            + VERBS["shell"].features
        ),
        "pocket+fillet+shell",
    )
    assert 0.0 < props.volume < pocketed.volume
    assert props.topology.shells == 1
    assert props.topology.faces > pocketed.topology.faces


# =================================================================================
# SECTION C — the pair matrix: shape-independent invariants over every cell
# =================================================================================


def _assert_valid_solid(props: ShapeProperties, label: str) -> None:
    assert props.volume > 0.0, f"{label}: non-positive volume {props.volume}"
    assert props.surface_area > 0.0, f"{label}: non-positive area"
    assert props.topology.shells >= 1, f"{label}: no shell"
    assert props.topology.faces >= 4, f"{label}: fewer faces than a tetrahedron"


@pytest.mark.parametrize(("first", "second"), list(pair_ids()), ids=lambda p: str(p))
def test_pair_matrix(first: str, second: str) -> None:
    """THE MATRIX. For every (first, second) cell: either the declared typed
    error, or a valid solid satisfying the SECOND verb's kind invariant.

    Invariants, none of which needs a per-combination golden:

    * ``add``       — volume STRICTLY increases; the bbox never shrinks.
    * ``cut``       — volume STRICTLY decreases (a cut may never grow the body,
                      the FINDINGS #1 symptom) and the bbox never grows.
    * ``modify``    — the body CHANGES (no silent no-op) and the bbox never grows
                      (fillet/chamfer/shell/draft are all inward).
    * ``replicate`` — volume is in (0, 2V] for a mirror (a reflect-and-union can
                      never exceed 2V, a reflected cut can only remove), and a
                      CLEARING mirror is EXACTLY 2V (this is the assertion that
                      catches defects #2 and #3, in all eleven contexts). A
                      pattern must CHANGE the body — never a silent no-op.

    AFTER A CUT a replicate takes two STRONGER assertions (added with the CM-5
    rows 2026-07-30, because the bounds above are exactly what let CM-5 hide — a
    mirror that FILLS the void reads ``PLATE_VOLUME``, comfortably under ``2V``,
    and the filled body is not byte-identical to the base either, so neither
    universal check fires):

    * the composed volume is ANALYTIC — ``PLATE_VOLUME + 2 * delta`` — whenever
      the row declares ``replicated_removal_interior``, i.e. the reflected /
      copied removal lands strictly inside and clear of the seed. That is one
      arithmetic identity per cut row for both replicate columns, and it fails by
      a whole removal volume when the void gets filled, when the whole body gets
      replicated instead of the tool, or when the replication does nothing;
    * the FACE COUNT may never DROP. Filling a void destroys its faces (the
      measured CM-5 symptom was 7 faces -> 6, the bare plate), while every honest
      reading of "replicate" — a disjoint second lump, an overlapping merge, a
      reflected removal, an arrayed removal — keeps or adds faces. This one needs
      no placement argument, so it holds for the rotated ``pattern_circular``
      column too.

    An ERROR cell additionally asserts the strict-prefix contract: the reported
    last-good body is EXACTLY the first verb's body, so a failed composition
    never leaves a half-applied one behind.
    """
    a, b = VERBS[first], VERBS[second]
    tol = tol_for(a, b)
    base = evaluate(PLATE + a.features)
    before = properties(base, f"plate+{first}")
    evaluation = evaluate(PLATE + a.features + b.features)
    label = f"{first} x {second}"

    expected_error = PAIR_EXPECTATIONS.get((first, second))
    if expected_error is not None:
        assert error_codes(evaluation) == [expected_error.code], (
            f"{label}: expected the typed {expected_error.code} "
            f"({expected_error.reason}) — got {error_codes(evaluation)}"
        )
        assert fingerprint(evaluation) == fingerprint(base), (
            f"{label}: the last-good body is not the first verb's body — a "
            "failed feature must leave the body untouched (strict prefix §4.3)"
        )
        return

    props = properties(evaluation, label)
    _assert_valid_solid(props, label)

    # Mirroring an x-symmetric body about its own midplane is the ONE legitimate
    # identity in the matrix: the reflection coincides with the body. Assert the
    # SOLID is unchanged (topology exactly, properties within tolerance — a
    # mirror that perturbed a symmetric body shows here) and stop; the "must
    # change the body" rule below does not apply.
    if second == "mirror_midplane" and a.x_symmetric:
        assert_same_solid(
            evaluation,
            base,
            tol,
            f"{label} (mirroring an x-symmetric body about its own midplane must "
            "be the identity)",
        )
        return

    # UNIVERSAL "no silent no-op": a feature that reports ok must have CHANGED
    # the body in some observable way. Volume alone is not enough — a fillet can
    # remove convex material and add exactly as much back at a concave edge (see
    # test_edge_predicate_reaches_a_pockets_internal_corners) — so this compares
    # the byte-strength fingerprint (mesh sha256 + every mass property + exact
    # topology counts).
    assert fingerprint(evaluation) != fingerprint(base), (
        f"{label}: the second feature reported ok but produced a BYTE-IDENTICAL "
        "body — a silent no-op (compare findings CM-2 / CM-3)"
    )

    if b.kind == "add":
        assert props.volume > before.volume + tol, f"{label}: an add lost material"
        assert props.bounding_box.max.z >= before.bounding_box.max.z - tol
    elif b.kind == "cut":
        assert props.volume < before.volume - tol, (
            f"{label}: a CUT did not remove material "
            f"({before.volume!r} -> {props.volume!r})"
        )
        assert props.bounding_box.max.x <= before.bounding_box.max.x + tol
        assert props.bounding_box.max.y <= before.bounding_box.max.y + tol
    elif b.kind == "modify":
        # An inward modifier may not GROW the envelope. Its volume may be
        # unchanged (the convex/concave fillet cancellation above), which the
        # universal fingerprint check already covers.
        assert props.bounding_box.max.x <= before.bounding_box.max.x + tol
        assert props.bounding_box.max.y <= before.bounding_box.max.y + tol
        assert props.bounding_box.max.z <= before.bounding_box.max.z + tol
    else:
        assert b.kind == "replicate"
        if a.kind == "cut":
            # Replicating a body that HAS a void may never destroy that void's
            # faces. The CM-1 / CM-5 symptom is exactly a face-count collapse to
            # the featureless brick, and unlike the volume bounds below this needs
            # no placement argument, so it covers the rotated column too.
            assert props.topology.faces >= before.topology.faces, (
                f"{label}: replicating a body with a void DESTROYED faces "
                f"({before.topology.faces} -> {props.topology.faces}) — the "
                "reflection/copy filled the removal (findings #2 / CM-1 / CM-5)"
            )
        if second == "mirror_clearing":
            assert props.volume == pytest.approx(2.0 * before.volume, abs=tol), (
                f"{label}: a mirror about a plane the body does NOT cross must "
                f"EXACTLY double the volume ({before.volume!r} -> "
                f"{props.volume!r}, expected {2.0 * before.volume!r}). A silent "
                "no-op reads 1x (defect #3); a whole-body union that fills the "
                "body's own voids reads more than 2x minus the voids (defect #2)."
            )
        elif second == "mirror_midplane":
            # Asymmetric first (the symmetric case returned above as an
            # identity): a reflect-and-union can never exceed 2V, and a
            # reflected CUT can only remove.
            assert props.volume <= 2.0 * before.volume + tol, (
                f"{label}: a mirror produced MORE than twice the body"
            )
            _assert_replicated_removal_is_analytic(a, props, tol, label)
        else:
            assert props.volume != pytest.approx(before.volume, abs=tol), (
                f"{label}: the pattern was a SILENT NO-OP — the body is "
                f"unchanged at {props.volume!r} and every feature reported ok"
            )
            if second == "pattern_linear":
                _assert_replicated_removal_is_analytic(a, props, tol, label)


def _assert_replicated_removal_is_analytic(
    first: Verb, props: ShapeProperties, tol: float, label: str
) -> None:
    """A cut REPLICATED once must read ``PLATE_VOLUME + 2 * delta``, exactly.

    Applies to the two replicate columns whose second placement is documented
    interior and seed-disjoint for every flagged cut row (``mirror_midplane``'s
    reflection about x=40, ``pattern_linear``'s copy 20 mm along +Y — see
    :func:`_verbs`). Two removals of a hand-derived size is arithmetic, so this
    discriminates every wrong reading by a whole removal volume:

    * the mirror FILLED the void -> ``PLATE_VOLUME`` (CM-5 measured 63999.99 vs
      62994.69 for the revolve-cut row, and that filled body is a valid single
      lump that satisfies every other invariant in this cell);
    * the whole BODY was replicated instead of the recorded tool -> about
      ``2 * (PLATE_VOLUME + delta)``;
    * the replication was a no-op -> ``PLATE_VOLUME + delta``.
    """
    if first.kind != "cut" or not first.replicated_removal_interior:
        return
    assert first.delta is not None, f"{label}: a cut row must declare its delta"
    expected = PLATE_VOLUME + 2.0 * first.delta
    assert props.volume == pytest.approx(expected, abs=tol), (
        f"{label}: replicating the removal must remove it TWICE — expected "
        f"{expected!r} (plate {PLATE_VOLUME!r} + 2 x {first.delta!r}), got "
        f"{props.volume!r}. {PLATE_VOLUME!r} means the void was FILLED (the "
        f"findings #2 / CM-5 featureless brick); {PLATE_VOLUME + first.delta!r} "
        f"means the replication did nothing."
    )


def _verb_feature_type(verb: Verb) -> str:
    """The feature TYPE of the body-affecting feature a verb ends with.

    Every verb's own last entry is its body op (the sketches/datums it needs come
    first), which is what lets the coverage audit below map catalogue rows onto
    the shipped registry instead of onto a hand-written list.
    """
    return str(verb.features[-1]["feature"]["type"])


#: Feature types that ALWAYS remove material, so
#: :func:`_material_removing_feature_types` has no ``operation`` literal to find.
#: Hand-listed WITH the reason; each still has to satisfy the audit below.
INHERENTLY_SUBTRACTIVE = {
    "hole": "a hole feature is a removal by definition (bore + any recess)",
    "sheet_metal_corner_relief": "notches the corner where two flanges meet",
}

#: Material-removing types with NO row on the FIRST axis, each with its reason.
#: Being on this list is a REVIEWED act; the audit fails on a type that is
#: neither a row nor listed here, which is what makes "a cut verb missing from the
#: predecessor axis" impossible to reintroduce silently.
CUT_ROW_EXEMPT = {
    "boolean": (
        "a boolean SUBTRACT needs a second operand BODY, which no single-body "
        "plate row can express; covered by test_boolean.py + the "
        "boolean-subtract-two-cubes-overlap golden"
    ),
    "sheet_metal_corner_relief": (
        "cuts only into a folded SHEET body (base flange + flanges), not the "
        "80x80x10 plate this matrix composes on; covered by "
        "test_sheet_metal_corner_relief*.py against a sheet fixture"
    ),
    "pipe": "a circle swept through sweep_cut's own _cut_active funnel; test_pipe.py "
    "proves a pipe cut mirrored and patterned (the CM-5 shape)",
}

#: Registered types that do not touch the body at all — they contribute
#: references, not geometry, so they are not matrix material.
NON_BODY_AFFECTING = {"sketch", "sketch_3d", "datum"}

#: Body-affecting types with NO catalogue verb, each with its reason. Same
#: posture as :data:`CUT_ROW_EXEMPT`: an omission has to be argued in writing.
CATALOGUE_EXEMPT = {
    "boolean": "needs a second operand body — see CUT_ROW_EXEMPT",
    "pipe": "a sweep of a circle (sweep_cut is the row) — see CUT_ROW_EXEMPT",
    "rib": "needs an open sketch and walls, not a plate; test_rib.py composes it",
    "import": "needs an on-disk STEP fixture rather than params, so it cannot be a "
    "plate row; covered by test_imports.py + the two import-step goldens",
    "sheet_metal_base_flange": "starts its OWN sheet body; the sheet suites compose it",
    "sheet_metal_edge_flange": "folds a sheet body — see above",
    "sheet_metal_hem": "folds a sheet body — see above",
    "sheet_metal_corner_relief": "notches a sheet body — see above",
}


def _material_removing_feature_types() -> set[str]:
    """Every SHIPPED feature type that can remove material, from the registry.

    Derived, not hand-listed — a hand-listed axis is precisely how three cut
    verbs stayed invisible to this matrix (docs/GEOMETRY-QA.md 2026-07-30, CM-5).
    Two sources, both mechanical:

    * a params model carrying an ``operation`` field whose ``Literal`` admits
      ``"cut"`` / ``"subtract"`` (extrude, revolve, sweep, loft, boolean);
    * :data:`INHERENTLY_SUBTRACTIVE`, for types that always remove and so have no
      discriminator to introspect.

    A new subtractive verb with an ``operation`` param is caught with no edit
    here at all.
    """
    removing: set[str] = set(INHERENTLY_SUBTRACTIVE)
    for feature_type, model in FEATURE_REGISTRY.models().items():
        params = model.model_fields["params"].annotation
        operation = getattr(params, "model_fields", {}).get("operation")
        if operation is None:
            continue
        if {"cut", "subtract"} & set(get_args(operation.annotation)):
            removing.add(feature_type)
    return removing


def test_pair_matrix_covers_every_shipped_verb() -> None:
    """Coverage audit (gate 1): the axes must cover the SHIPPED feature registry.

    Three checks, in increasing strength:

    1. every catalogue verb appears on the SECOND axis (so each is proved to
       compose after eleven different predecessors);
    2. every registered feature type that can REMOVE material has a ``cut`` verb
       on the FIRST axis, or an explicitly-reasoned :data:`CUT_ROW_EXEMPT` entry.
       This is the check that did not exist before 2026-07-30: the old audit
       compared the axes against a hand-written ``families`` set — against
       itself — so revolve/sweep/loft cuts were not "missing", they were never
       askable. A cut verb absent from the PREDECESSOR axis is the same
       structural blindness that let CM-1 and CM-2 hide, because the matrix
       exists to test "feature N reasons wrongly about the body feature N-1 made";
    3. every registered BODY-AFFECTING type appears somewhere in the catalogue,
       or is exempt with a reason (:data:`CATALOGUE_EXEMPT`).

    A new feature type that ships without a matrix row/column fails HERE, so the
    gap is a red gate rather than a quiet omission.
    """
    assert set(SECOND_AXIS) == set(VERBS)

    first_axis_cut_types = {
        _verb_feature_type(VERBS[name])
        for name in FIRST_AXIS
        if VERBS[name].kind == "cut"
    }
    required = _material_removing_feature_types() - set(CUT_ROW_EXEMPT)
    assert required == first_axis_cut_types, (
        "every shipped material-removing feature type needs a cut ROW on the "
        "FIRST axis (a replicate/modifier reasoning about the body it produced is "
        "exactly what this matrix exists to test) or a reasoned CUT_ROW_EXEMPT "
        f"entry: missing {sorted(required - first_axis_cut_types)}, unexpected "
        f"{sorted(first_axis_cut_types - required)}"
    )

    catalogued = {_verb_feature_type(verb) for verb in VERBS.values()}
    body_affecting = set(FEATURE_REGISTRY.models()) - NON_BODY_AFFECTING
    assert body_affecting - set(CATALOGUE_EXEMPT) == catalogued, (
        "every shipped body-affecting feature type needs a catalogue verb or a "
        "reasoned CATALOGUE_EXEMPT entry: missing "
        f"{sorted(body_affecting - set(CATALOGUE_EXEMPT) - catalogued)}, "
        f"unexpected {sorted(catalogued - body_affecting)}"
    )

    # |FIRST| x |SECOND| cells, minus the explicitly-skipped diagonal.
    assert len(list(pair_ids())) == len(FIRST_AXIS) * len(SECOND_AXIS) - len(PAIR_SKIPS)


# =================================================================================
# SECTION D — order-independence cross-checks
# =================================================================================

#: Pairs whose two evaluation orders MUST agree exactly (disjoint material, so
#: no interaction can depend on which came first).
#: NOT included (order LEGITIMATELY matters, and is asserted elsewhere):
#: shell x hole (``test_shell_and_hole_compose_analytically_in_both_orders``),
#: pocket/boss x fillet/chamfer (the global edge predicate sees the pocket's or
#: boss's own vertical edges only if they already exist —
#: ``test_edge_predicate_reaches_*``), draft x fillet
#: (``test_draft_tilts_two_of_the_four_vertical_edges_out_of_the_predicate``).
COMMUTING_PAIRS = [
    ("extrude_cut", "hole_simple"),
    ("hole_tapped", "hole_simple"),
    ("hole_simple", "hole_counterbore"),
    ("hole_simple", "hole_countersink"),
    ("hole_simple", "fillet"),
    ("hole_simple", "chamfer"),
    ("hole_simple", "draft"),
    ("extrude_add", "extrude_cut"),
    ("extrude_cut", "hole_counterbore"),
    ("hole_counterbore", "hole_simple"),
]


@pytest.mark.parametrize(("first", "second"), COMMUTING_PAIRS, ids=lambda p: str(p))
def test_order_independent_pairs(first: str, second: str) -> None:
    """Two features on disjoint material commute: identical mass properties and
    identical topology counts in either order.

    Order-dependence here would mean a feature is reading state it should not
    (a stale tool, a resolved face from the wrong body).
    """
    a, b = VERBS[first], VERBS[second]
    tol = tol_for(a, b)
    forward = properties(evaluate(PLATE + a.features + b.features), f"{first}+{second}")
    backward = properties(
        evaluate(PLATE + b.features + a.features), f"{second}+{first}"
    )

    assert forward.volume == pytest.approx(backward.volume, abs=tol)
    assert forward.surface_area == pytest.approx(backward.surface_area, abs=tol)
    assert forward.centroid.x == pytest.approx(backward.centroid.x, abs=tol)
    assert forward.centroid.y == pytest.approx(backward.centroid.y, abs=tol)
    assert forward.centroid.z == pytest.approx(backward.centroid.z, abs=tol)
    assert forward.topology == backward.topology


# --- SELF-composition: the matrix diagonal, with re-issued ids -------------------
#
# The diagonal is skipped in the matrix because two features cannot share an id
# (see ``DIAGONAL_SKIP_REASON``); these cases apply each verb TWICE at the same
# placement with the second instance's ids shifted by :func:`reid`, which is what
# an "I did that again" user action really looks like.

#: verb -> the typed error the second application must produce.
SELF_COMPOSITION_ERRORS = {
    # The DIAGONAL that used to be finding CM-3's shape: a duplicated cut
    # reported `ok` and returned the input body (14400.0 both times). Since the
    # 2026-07-25 fix it degrades exactly as the Hole always has.
    "extrude_cut": "cut_removed_nothing",
    # The same guard on the other three cut funnels (CM-5 rows): a second
    # identical revolve/sweep/loft cut finds the material already gone, and
    # `combine_body`'s reachability predicate refuses BEFORE the boolean.
    "revolve_cut": "cut_removed_nothing",
    "sweep_cut": "cut_removed_nothing",
    "loft_cut": "cut_removed_nothing",
    "hole_simple": "hole_off_body",
    "hole_counterbore": "hole_off_body",
    "hole_countersink": "hole_off_body",
    "hole_tapped": "hole_off_body",
    "fillet": "fillet_failed",
    "chamfer": "chamfer_failed",
    # The second shell asks for walls of SHELL_T inside walls SHELL_T thick: no
    # cavity fits, and since SHELL-WRONG-SOLID that picks the code, however
    # OCCT failed (it raises here, which used to read `shell_failed`).
    "shell": "shell_thickness_too_large",
    "draft": "subshape_unresolved",
}

#: verb -> reason the second application is a legitimate IDENTITY.
SELF_COMPOSITION_IDENTITIES = {
    "extrude_add": "Unioning the identical boss again adds no material.",
    "mirror_clearing": (
        "After mirroring about x=0 the body is symmetric about x=0, so the second "
        "reflection coincides with it."
    ),
    "mirror_midplane": (
        "The plate is already symmetric about x=40, so both mirrors are the identity."
    ),
    "mirror_features": (
        "Both mirrors reflect the SAME recorded tool (the base extrude's prism) about "
        "the SAME plane x=0, so the second reflection lands exactly where the first "
        "one already fused it and the fuse is the identity. NB the second instance's "
        "own ids are re-issued by reid(), but its SELECTION still names the base "
        "extrude — which is the point: the selection is a reference to a feature, not "
        "to a position in the tree."
    ),
    "pattern_circular": (
        "A 3-up 120-degree ring about the plate centre leaves a body with exact "
        "3-fold rotational symmetry about that axis, so a SECOND identical ring "
        "maps it onto itself. (Measured 81148.74831559186 mm^3 both times, 26 "
        "faces / 72 edges / 1 shell -- correct, and the reason the matrix's "
        "'a pattern must change the body' rule is applied off the DIAGONAL only.)"
    ),
}

#: verb -> reason the second application legitimately CHANGES the body further.
SELF_COMPOSITION_PROGRESSES = {
    "pattern_linear": "A second +Y row extends the body again.",
}


@pytest.mark.parametrize("name", sorted(SELF_COMPOSITION_ERRORS), ids=str)
def test_self_composition_errors_honestly(name: str) -> None:
    """Applying a verb TWICE at the same placement degrades to ONE typed error
    (never a raise, never a silently unchanged body reported as ok).

    ``hole_*`` is the flagship: the second drill finds no material and answers
    ``hole_off_body`` — the "a feature that removes nothing must raise" rule,
    which ``extrude_cut`` now satisfies too (``cut_removed_nothing``, CM-3 fixed
    2026-07-25; it used to report every feature ``ok`` and return the input body).
    """
    verb = VERBS[name]
    first = evaluate(PLATE + verb.features)
    again = evaluate(PLATE + verb.features + reid(verb.features, 500))
    assert error_codes(again) == [SELF_COMPOSITION_ERRORS[name]], error_codes(again)
    assert fingerprint(again) == fingerprint(first), (
        f"{name} x {name}: the failed second application did not leave the "
        "first's body untouched (strict prefix, feature-tree design 4.3)"
    )


@pytest.mark.parametrize("name", sorted(SELF_COMPOSITION_IDENTITIES), ids=str)
def test_self_composition_identities_are_exact(name: str) -> None:
    """The self-compositions that are legitimately the IDENTITY reproduce the
    first application's SOLID: topology counts exactly, every mass property
    within the documented tolerance (see :func:`assert_same_solid`)."""
    verb = VERBS[name]
    first = evaluate([*PLATE, *verb.features])
    again = evaluate([*PLATE, *verb.features, *reid(verb.features, 500)])
    assert statuses(again)[-1] == "ok", error_codes(again)
    assert_same_solid(
        again,
        first,
        tol_for(verb),
        f"{name} x {name} should be the identity: {SELF_COMPOSITION_IDENTITIES[name]}",
    )


@pytest.mark.parametrize("name", sorted(SELF_COMPOSITION_PROGRESSES), ids=str)
def test_self_composition_progresses(name: str) -> None:
    """The self-compositions that must go FURTHER (a second pattern really adds
    instances) change the body and grow it."""
    verb = VERBS[name]
    before = properties(evaluate(PLATE + verb.features), name)
    props = properties(
        evaluate(PLATE + verb.features + reid(verb.features, 500)), f"{name} x {name}"
    )
    assert props.volume > before.volume + tol_for(verb), (
        f"{name} x {name} should progress: {SELF_COMPOSITION_PROGRESSES[name]}"
    )


def test_self_composition_taxonomy_is_exhaustive() -> None:
    """EVERY verb is classified as error / identity / progress under
    self-composition — no unclassified diagonal left.

    ``extrude_cut`` was the one exemption while finding CM-3 was live (a
    duplicated cut removed nothing yet reported ok); with the fix it joins the
    error class, so the exemption is gone and a new verb cannot be quietly left
    unclassified.
    """
    classified = (
        set(SELF_COMPOSITION_ERRORS)
        | set(SELF_COMPOSITION_IDENTITIES)
        | set(SELF_COMPOSITION_PROGRESSES)
    )
    assert set(VERBS) - classified == set()


# =================================================================================
# SECTION E — determinism, suppress round-trip, edit-and-revert over compositions
# =================================================================================

#: Representative composed chains, each exercising a different seam, used by the
#: determinism / suppress / edit-revert legs. The (features, last-feature-id,
#: edit-path, edited-value) tuple lets one parametrization drive all three.
CompositionChain = tuple[str, list[dict[str, Any]], uuid.UUID]


def _chains() -> list[CompositionChain]:
    return [
        (
            "hole+pattern",
            PLATE + VERBS["hole_simple"].features + VERBS["pattern_linear"].features,
            F_PATTERN_L,
        ),
        (
            "hole+mirror_mid",
            PLATE + VERBS["hole_simple"].features + VERBS["mirror_midplane"].features,
            F_MIRROR,
        ),
        (
            "pocket+mirror_clear",
            PLATE + VERBS["extrude_cut"].features + VERBS["mirror_clearing"].features,
            F_MIRROR,
        ),
        (
            "cbore+fillet",
            PLATE + VERBS["hole_counterbore"].features + VERBS["fillet"].features,
            F_FILLET,
        ),
        (
            "csink+chamfer",
            PLATE + VERBS["hole_countersink"].features + VERBS["chamfer"].features,
            F_CHAMFER,
        ),
        (
            "pocket+shell",
            PLATE + VERBS["extrude_cut"].features + VERBS["shell"].features,
            F_SHELL,
        ),
        (
            "boss+draft",
            PLATE + VERBS["extrude_add"].features + VERBS["draft"].features,
            F_DRAFT,
        ),
        (
            "hole+circular",
            PLATE + VERBS["hole_simple"].features + VERBS["pattern_circular"].features,
            F_PATTERN_C,
        ),
        # CM-5: a mirror that reflects a REVOLVE cut's recorded tool — the newly
        # widened cut slot, held to the same determinism / suppress-round-trip bar
        # as the extrude-cut chains.
        (
            "revolve_cut+mirror_mid",
            PLATE + VERBS["revolve_cut"].features + VERBS["mirror_midplane"].features,
            F_MIRROR,
        ),
    ]


CHAINS = _chains()
each_chain = pytest.mark.parametrize(
    ("features", "last_id"),
    [(features, last_id) for _name, features, last_id in CHAINS],
    ids=[name for name, _f, _l in CHAINS],
)


@each_chain
def test_composed_rebuild_is_deterministic(
    features: list[dict[str, Any]], last_id: uuid.UUID
) -> None:
    """Gate 3 over COMPOSITIONS: rebuilding the same composed tree three times
    yields the byte-identical GLB and identical mass-property reprs.

    The goldens cover determinism for single verbs; a composed tree adds the
    boolean/tool-reconstruction paths, whose OCCT traversal order is exactly
    where non-determinism would hide.
    """
    del last_id
    prints = {fingerprint(evaluate(features)) for _ in range(3)}
    assert len(prints) == 1, f"composed rebuild is not deterministic: {prints}"


@each_chain
def test_suppress_then_unsuppress_returns_the_identical_shape(
    features: list[dict[str, Any]], last_id: uuid.UUID
) -> None:
    """``suppress(F)`` then ``unsuppress(F)`` is the identity, and ``suppress(F)``
    equals DELETING F — byte-identically, for every composed chain.

    The composition angle: suppressing the final feature must leave the
    preceding body exactly as it was, and un-suppressing must re-derive the
    composed body from scratch rather than from a stale cache.
    """
    plain = fingerprint(evaluate(features))
    suppressed = evaluate(suppress(features, last_id))
    deleted = evaluate(without(features, last_id))

    assert [r.status for r in suppressed.result.features if r.status == "suppressed"], (
        "the target feature was not reported suppressed"
    )
    assert fingerprint(suppressed) == fingerprint(deleted), (
        "a suppressed feature is not equivalent to a deleted one"
    )
    assert fingerprint(suppressed) != plain, (
        "suppressing the last feature changed nothing"
    )
    assert fingerprint(evaluate(features)) == plain, "un-suppressing did not restore"


#: (chain name, the JSON path to a numeric param, the perturbed value). Every
#: edit is a real user edit of the COMPOSED feature or its predecessor.
EDIT_CASES: list[tuple[str, list[dict[str, Any]], list[str | int], float]] = [
    (
        "pattern spacing",
        PLATE + VERBS["hole_simple"].features + VERBS["pattern_linear"].features,
        ["params", "pattern", "spacing_mm"],
        18.0,
    ),
    (
        "hole diameter under a pattern",
        PLATE + VERBS["hole_simple"].features + VERBS["pattern_linear"].features,
        ["params", "diameter_mm"],
        6.0,
    ),
    (
        "counterbore depth under a fillet",
        PLATE + VERBS["hole_counterbore"].features + VERBS["fillet"].features,
        ["params", "type", "cbore_depth_mm"],
        2.0,
    ),
    (
        "fillet radius over a counterbore",
        PLATE + VERBS["hole_counterbore"].features + VERBS["fillet"].features,
        ["params", "radius_mm"],
        3.0,
    ),
    (
        "shell thickness over a pocket",
        PLATE + VERBS["extrude_cut"].features + VERBS["shell"].features,
        ["params", "thickness_mm"],
        1.5,
    ),
    (
        "draft angle over a boss",
        PLATE + VERBS["extrude_add"].features + VERBS["draft"].features,
        ["params", "angle_deg"],
        8.0,
    ),
    (
        "circular pattern count over a hole",
        PLATE + VERBS["hole_simple"].features + VERBS["pattern_circular"].features,
        ["params", "pattern", "count"],
        4,
    ),
    (
        "revolve angle under a mirror",
        PLATE + VERBS["revolve_cut"].features + VERBS["mirror_midplane"].features,
        ["params", "angle_deg"],
        180.0,
    ),
]


def _edited(
    features: list[dict[str, Any]], path: list[str | int], value: float
) -> list[dict[str, Any]]:
    """A deep copy of *features* with the LAST feature holding *path* re-valued.

    Walks the envelope's params by the given key path; the target is the last
    feature that actually carries it, so an edit is unambiguous even when two
    features share a key name.
    """
    out = copy.deepcopy(features)
    for entry in reversed(out):
        node: Any = entry["feature"]
        try:
            for key in path[:-1]:
                node = node[key]
            if path[-1] in node:
                node[path[-1]] = value
                return out
        except (KeyError, TypeError):
            continue
    raise AssertionError(f"no feature carries the param path {path}")


@pytest.mark.parametrize(
    ("features", "path", "value"),
    [(f, p, v) for _n, f, p, v in EDIT_CASES],
    ids=[name for name, _f, _p, _v in EDIT_CASES],
)
def test_parameter_edit_and_revert_round_trips(
    features: list[dict[str, Any]], path: list[str | int], value: float
) -> None:
    """The parameter-edit-and-rebuild pass over each composed chain: edit a
    numeric param, then revert it, and the body must be BYTE-identical to the
    original — while the edited intermediate must genuinely differ.

    Both halves matter. "Differs" proves the edit actually reached the composed
    feature (a param the composition ignored would silently pass); "identical"
    proves the rebuild is a pure function of the tree, with no drift accumulated
    through the tool reconstruction / face re-resolution the composition needs.
    """
    original = fingerprint(evaluate(features))
    edited = fingerprint(evaluate(_edited(features, path, value)))
    assert edited != original, f"editing {path} changed nothing in the composed body"
    assert fingerprint(evaluate(features)) == original, (
        f"reverting {path} did not restore"
    )


# =================================================================================
# SECTION F — STEP round-trip fidelity of COMPOSED bodies (gate 2)
# =================================================================================

#: Composed bodies whose B-rep must survive STEP unchanged. The golden
#: round-trip gate covers single-verb models; these are the boolean-heavy
#: compositions, which is where an export/import defect would actually land.
ROUNDTRIP_CHAINS = [
    (
        "hole+pattern",
        PLATE + VERBS["hole_simple"].features + VERBS["pattern_linear"].features,
    ),
    (
        "hole+mirror_clearing",
        PLATE + VERBS["hole_simple"].features + VERBS["mirror_clearing"].features,
    ),
    (
        "cbore+csink",
        PLATE + VERBS["hole_counterbore"].features + VERBS["hole_countersink"].features,
    ),
    ("pocket+fillet", PLATE + VERBS["extrude_cut"].features + VERBS["fillet"].features),
    ("pocket+shell", PLATE + VERBS["extrude_cut"].features + VERBS["shell"].features),
    ("hole+shell", PLATE + VERBS["hole_simple"].features + VERBS["shell"].features),
    ("boss+chamfer", PLATE + VERBS["extrude_add"].features + VERBS["chamfer"].features),
    (
        "hole+circular_pattern",
        PLATE + VERBS["hole_simple"].features + VERBS["pattern_circular"].features,
    ),
    # CM-5: the reflected revolve-cut body — two cylindrical bores produced by the
    # mirror's cut path, the geometry the widened slot newly makes reachable.
    (
        "revolve_cut+mirror_mid",
        PLATE + VERBS["revolve_cut"].features + VERBS["mirror_midplane"].features,
    ),
]


def _roundtrip(
    features: list[dict[str, Any]], name: str
) -> tuple[ShapeProperties, ShapeProperties]:
    """Build, export to STEP, re-import, re-measure. Returns (original, reimported)."""
    evaluation = evaluate(features)
    properties(evaluation, name)
    shape = evaluation.body
    assert shape is not None
    original = measure_shape(shape)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / f"{name}.step"
        assert export_step(shape, path), f"{name}: STEP export failed"
        reimported_shape = import_step(path)
        solids = list(reimported_shape.solids())
        assert solids, f"{name}: re-imported STEP carries no solid"
        reimported = measure_shape(solids[0] if len(solids) == 1 else reimported_shape)
    return original, reimported


@pytest.mark.parametrize(
    ("name", "features"), ROUNDTRIP_CHAINS, ids=[n for n, _f in ROUNDTRIP_CHAINS]
)
def test_composed_body_survives_a_step_roundtrip(
    name: str, features: list[dict[str, Any]]
) -> None:
    """Gate 2 over compositions: mass properties within ``ROUNDTRIP_TOL`` and
    topology counts EXACTLY, model -> STEP -> re-import.

    A deviation is a defect to root-cause to export, import, or the kernel —
    never tolerance noise (geometry-gates rules).
    """
    original, reimported = _roundtrip(features, name)
    for field, got, want in (
        ("volume", reimported.volume, original.volume),
        ("surface_area", reimported.surface_area, original.surface_area),
        ("centroid.x", reimported.centroid.x, original.centroid.x),
        ("centroid.y", reimported.centroid.y, original.centroid.y),
        ("centroid.z", reimported.centroid.z, original.centroid.z),
        ("bbox.min.x", reimported.bounding_box.min.x, original.bounding_box.min.x),
        ("bbox.max.x", reimported.bounding_box.max.x, original.bounding_box.max.x),
        ("bbox.max.z", reimported.bounding_box.max.z, original.bounding_box.max.z),
    ):
        assert got == pytest.approx(want, abs=ROUNDTRIP_TOL), (
            f"{name}: round-trip {field} drifted — exported {want!r}, "
            f"re-imported {got!r} (tol {ROUNDTRIP_TOL!r})"
        )
    assert reimported.topology == original.topology, (
        f"{name}: topology changed across the STEP round-trip — exported "
        f"{original.topology.model_dump()}, re-imported "
        f"{reimported.topology.model_dump()}"
    )


# =================================================================================
# SECTION G — LIVE DEFECTS this matrix found (assertions REAL, xfail(strict))
# =================================================================================
#
# Each case below is a composition the matrix caught on HEAD 446a872. The
# assertions are the correct ones, unweakened; `xfail(strict=True)` records that
# the kernel does not satisfy them YET, so the suite is honest today and turns
# RED the moment the fix lands (forcing the marker's removal). Filed in
# docs/GEOMETRY-QA.md 2026-07-25 as CM-1 .. CM-4.


#: CM-1's residual, CLOSED 2026-07-29 by mirror v2 (docs/design/mirror-semantics.md)
#: — and closed the way the design says it must be: by giving the mirror an EXPLICIT
#: SELECTION, not by making the implicit mirror smarter. The boss row below is
#: therefore SPLIT in two, and both halves are locked:
#:
#: * ``boss (features scope)`` — ``scope: {features: [hole, boss]}`` reflects the
#:   bore tool and the boss prism in tree order: **30629.3807**, the number the
#:   ``xfail(strict=True)`` marker used to record as unreachable. Marker removed.
#: * ``boss (implicit body scope)`` — the SAME chain with a bare ``mirror {plane}``
#:   still returns **30309.3807** (hole mirrored, boss single), and that value is now
#:   asserted as the DELIBERATE v1/`body`-scope semantic rather than tolerated as a
#:   shortfall. §5 of the design: 30629.3807 from an implicit mirror would require
#:   guessing that the user meant *hole and boss* rather than *hole*, which §1 proves
#:   cannot be guessed correctly for every chain — a bare mirror has one answer, and
#:   `test_mirror_preserves_a_cut_that_precedes_the_mirrored_one` (29600.0) pins what
#:   it has to be.
#:
#: A reviewer expecting the marker to vanish with the assertion untouched should read
#: that second bullet first: the mutual exclusion was never a kernel deficiency, and
#: the fix is the contract.


#: The intervening BOSS chain of CM-1 (§1's chain A), shared by the two locked
#: readings below: 40x40x20 plate -> HOLE Ø8 @(10,20) -> datum XY@20 -> 8x8x5 boss
#: at x in [30,38] -> datum YZ@20. The boss is an ADD, not a modifier at all, which
#: is what proved the original shadowing was about "the predecessor is not a cut"
#: rather than about modifiers specifically.
CM1_BOSS_BETWEEN: list[dict[str, Any]] = [
    datum_offset(D_BOSS, "XY", 20.0),
    rect_sketch(
        S_BOSS, 30.0, 30.0, 38.0, 38.0, {"kind": "feature", "feature_id": str(D_BOSS)}
    ),
    extrude(F_BOSS, S_BOSS, 5.0),
]


def _cm1_chain(
    between: list[dict[str, Any]], mirror_feature: dict[str, Any]
) -> list[dict[str, Any]]:
    """The CM-1 fixture: plate -> hole -> <between> -> datum YZ@20 -> <mirror>."""
    return [
        rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0),
        extrude(F_BASE, S_BASE, 20.0),
        hole(
            F_HOLE,
            face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 20.0), 1600.0),
            (10.0, 20.0, 20.0),
            8.0,
        ),
        *between,
        datum_offset(D_MID, "YZ", 20.0),
        mirror_feature,
    ]


@pytest.mark.parametrize(
    ("label", "between", "between_delta"),
    [
        # A CHAMFER of the four vertical corners: 4 * (d^2/2) per unit height.
        ("chamfer", [chamfer(F_CHAMFER, 3.0)], -(4.0 * 20.0 * (3.0**2 / 2.0))),
        # A FILLET of the same four corners: 4 * (r^2 - pi r^2 / 4) per height.
        (
            "fillet",
            [fillet(F_FILLET, 3.0)],
            -(20.0 * 4.0 * (3.0**2 - math.pi * 3.0**2 / 4.0)),
        ),
        # The BOSS chain under an IMPLICIT mirror: the boss is NOT duplicated
        # (+320, one boss), which is the locked `body`-scope answer — see the note
        # above and `test_cm1_boss_is_mirrored_by_an_explicit_selection`.
        ("boss (implicit body scope)", CM1_BOSS_BETWEEN, 8.0 * 8.0 * 5.0),
    ],
)
def test_cm1_mirror_keeps_the_hole_across_an_intervening_feature(
    label: str, between: list[dict[str, Any]], between_delta: float
) -> None:
    """CM-1 — the FINDINGS #2 fixture with ONE unrelated feature inserted.

    Chain: 40x40 plate extruded 20 -> HOLE Ø8 at (10,20) -> <feature> ->
    datum YZ@20 -> MIRROR (no `scope` key — the v1 semantic, and what every
    pre-v2 persisted mirror normalises to). The inserted feature is 20+ mm from the
    bore, so the correct answer is the seed-2 answer plus that feature's own
    (mirror-aware) delta: the bore at x=10 must STILL reflect to x=30.

    Obtained pre-fix: the bore was COMPLETELY FILLED — the volume equalled the
    modified plate with no hole at all, and the topology carried NO cylindrical
    face — i.e. exactly the P0 symptom `feb4318` fixed for the
    cut-immediately-before-mirror case (chamfer 31640.0, fillet 31845.4867, boss
    32640.0).

    FIXED 2026-07-25 (kernel): the feature layer RECORDS each cut's removal tools
    (`EvaluationState.record_cut_tools`) and the mirror reads the MOST RECENT cut of
    the active body (`_mirror_cut_tools`) instead of sniffing the immediately-
    preceding feature, so no intervening feature can shadow the removal. The
    pattern deliberately keeps the immediate-predecessor rule
    (`_pattern_cut_tools`) — its fallback only reads the request differently, and
    two tests lock it. Measured now: chamfer 29629.38070170254, fillet
    29834.867379348696 (both within CURVED_TOL of the analytic values above), each
    with the two bores present (12 faces).

    The BOSS row is the one that used to be `xfail(strict=True)` at 30629.3807. It
    now asserts **30309.3807** — hole mirrored, boss single — as the DELIBERATE
    `body`-scope semantic (mirror-semantics §5), and its 30629.3807 sibling lives in
    the test below with an explicit selection. The marker is gone because the
    CONTRACT changed, not because the assertion was weakened: see the note above
    `CM1_BOSS_BETWEEN`.
    """
    del label
    props = properties(
        evaluate(
            _cm1_chain(
                between, mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_MID)})
            )
        ),
        "cm1",
    )
    expected = 32000.0 + between_delta - 2 * math.pi * 4.0**2 * 20.0
    assert props.volume == pytest.approx(expected, abs=CURVED_TOL)


def test_cm1_boss_is_mirrored_by_an_explicit_selection() -> None:
    """CM-1's residual, CLOSED — **30629.3807** with `features: [hole, boss]`.

    The number the `xfail(strict=True)` marker used to record as unreachable, now
    reached the only way it can be: the tree STATES that both the hole and the boss
    are to be mirrored (mirror v2, docs/design/mirror-semantics.md §5). In tree order
    the hole's recorded bore tool reflects to x=30 and is CUT, then the boss's prism
    reflects to x in [2,10] and is FUSED:
    31314.6904 -> 30309.3807 -> **30629.3807**.

    Why this is a contract fix and not a kernel fix, stated where the marker used to
    be: reaching 30629.3807 by INFERENCE requires "union the reflected body then
    re-subtract every tool set", and that welds chain B's earlier pocket shut
    (`test_seed4_mirror_does_not_weld_an_earlier_cut_shut`, 29600.0 correct vs
    30400.0 for that rule). Under one implicit rule the two expectations are mutually
    exclusive — §1 measured all three numbers. With the intent in the DTO they are
    simply two different requests, and BOTH are locked: this test and the
    `boss (implicit body scope)` parametrization above assert 30629.3807 and
    30309.3807 on the SAME feature chain, 320 mm^3 and 5 faces apart.

    Golden: `mirror-features-hole-boss-plate-40x40x20`. Full v2 coverage (tree order,
    typed refusals, nesting, pattern placements): `test_mirror_features.py`.
    """
    props = properties(
        evaluate(
            _cm1_chain(
                CM1_BOSS_BETWEEN,
                mirror_features(
                    F_MIRROR,
                    {"kind": "feature", "feature_id": str(D_MID)},
                    [F_HOLE, F_BOSS],
                ),
            )
        ),
        "cm1 boss, features scope",
    )
    boss = 8.0 * 8.0 * 5.0
    bore = math.pi * 4.0**2 * 20.0
    assert props.volume == pytest.approx(32000.0 + 2 * boss - 2 * bore, abs=CURVED_TOL)
    assert props.volume == pytest.approx(30629.380701702532, abs=CURVED_TOL)
    # 6 plate + 2 bore cylinders + 2 x (4 boss walls + 1 boss top). The implicit
    # reading reads 13 faces (one boss), so topology discriminates too.
    # Edges: 12 plate + 2 x 2 bore circles + 2 x 12 boss.
    assert props.topology.model_dump() == {"faces": 18, "edges": 40, "shells": 1}
    # Both bores and both bosses straddle the mirror plane symmetrically in x.
    assert props.centroid.x == pytest.approx(20.0, abs=CURVED_TOL)


@pytest.mark.parametrize(
    ("label", "cut", "cut_delta"),
    [
        (
            "pocket",
            [
                rect_sketch(S_POCKET, 4.0, 10.0, 12.0, 30.0),
                extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
            ],
            -(8.0 * 20.0 * 10.0),
        ),
        (
            "hole",
            [
                hole(
                    F_HOLE,
                    face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0),
                    (20.0, 20.0, 10.0),
                    8.0,
                )
            ],
            -(math.pi * 4.0**2 * 10.0),
        ),
    ],
)
def test_cm2_pattern_of_a_clearing_translation_is_not_a_silent_no_op(
    label: str, cut: list[dict[str, Any]], cut_delta: float
) -> None:
    """CM-2 — the seed-3 (clearing-plane) shape, expressed as a PATTERN.

    Chain: 40x40x10 plate -> <cut> -> LINEAR PATTERN +X, spacing 40, count 2.
    The plate is 40 wide, so the replicated cut tool lands entirely beyond the
    body's +X face and can remove nothing. `mirror` answers this by falling back
    to a whole-body replicate (giving the completed 80 mm part, a copy of the cut
    in each half); `pattern` silently returned the input body.

    FIXED 2026-07-25 (kernel): `linear_pattern_cut` / `circular_pattern_cut` now
    ask the SHARED `removal_reaches_body` predicate `mirror_cut` already used, and
    take the whole-body ADD path when NO replicated tool can reach the body.
    Pre-fix: pocket source 14400.0 (unchanged, every feature `ok`) vs 28800.0
    expected; hole source 15497.34517542563 vs 30994.690350851266.
    """
    del label
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    single = 16000.0 + cut_delta
    props = properties(
        evaluate(plate + cut + [linear_pattern(F_PATTERN_L, (1.0, 0.0, 0.0), 40.0, 2)]),
        "cm2",
    )
    assert props.volume == pytest.approx(2.0 * single, abs=CURVED_TOL)


@pytest.mark.parametrize(
    ("label", "features"),
    [
        (
            "beside the body",
            [
                rect_sketch(S_POCKET, 100.0, 100.0, 110.0, 110.0),
                extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
            ],
        ),
        (
            "above the body",
            [
                datum_offset(D_BOSS, "XY", 20.0),
                rect_sketch(
                    S_POCKET,
                    10.0,
                    10.0,
                    20.0,
                    20.0,
                    {"kind": "feature", "feature_id": str(D_BOSS)},
                ),
                extrude(F_POCKET, S_POCKET, 5.0, operation="cut"),
            ],
        ),
        (
            "the same pocket cut twice",
            [
                rect_sketch(S_POCKET, 4.0, 10.0, 12.0, 30.0),
                extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
                rect_sketch(_fid(91), 4.0, 10.0, 12.0, 30.0),
                extrude(_fid(92), _fid(91), 10.0, operation="cut"),
            ],
        ),
        (
            "a revolve-cut clear of the body",
            [
                revolve_profile_sketch(
                    _fid(93),
                    {"kind": "datum_plane", "plane": "XZ"},
                    [(100.0, 0.0), (110.0, 0.0), (110.0, 5.0), (100.0, 5.0)],
                    ((0.0, 0.0), (0.0, 5.0)),
                ),
                revolve(_fid(94), _fid(93), operation="cut"),
            ],
        ),
    ],
)
def test_cm3_a_cut_that_removes_nothing_must_error(
    label: str, features: list[dict[str, Any]]
) -> None:
    """CM-3 — "a feature that removes nothing must raise, never silently return
    the input", applied to extrude-cut and revolve-cut.

    This is also the matrix's ``extrude_cut`` DIAGONAL (see
    ``test_self_composition_taxonomy_is_exhaustive``): "cut it again" used to be
    the one self-composition that was neither an honest error nor a declared
    identity, because the kernel reported it as a successful no-op.

    FIXED 2026-07-25 (kernel): ``combine_body`` asks the SHARED
    ``removal_reaches_body`` predicate BEFORE the boolean — "removed nothing" is
    invisible afterwards — and raises ``CutRemovedNothingError``, which the feature
    layer surfaces as the typed ``cut_removed_nothing`` (the Hole's
    ``hole_off_body`` for every other subtractive verb). Pre-fix all four chains
    returned the input body (16000.0 / 14400.0) with every feature ``ok``.
    """
    del label
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    evaluation = evaluate([*plate, *features])
    assert error_codes(evaluation), (
        "a cut that removed nothing reported every feature ok and returned the "
        f"input body ({evaluation.result.properties})"
    )


def test_cm4_pocket_fillet_shell_survives_a_step_roundtrip() -> None:
    """CM-4 — gate 2 on the one composition that used to fail it.

    Its own fixture, deliberately NOT the shared 80 mm plate: the drift was
    geometry-specific (a 40x40x10 plate, a [4,12]x[10,30] through-pocket, an r3
    corner fillet and a 2 mm open-top shell). On the 80 mm layout the same triple
    always round-tripped with exact topology.

    Obtained pre-fix: faces 36 == 36 but edges 96 -> 98 (LINE 64 -> 66), volume
    delta 8.3e-11 — the GEOMETRY survived, the topology metadata did not, which
    orphans a picked-edge signature and doubles an edge in a drawing view.

    FIXED 2026-07-25 (kernel): the split originated on **READ**, but the reader
    was healing an input we should not have written. The WRITE is faithful — the
    exported STEP carries exactly 96 ``EDGE_CURVE`` + 64 ``VERTEX_POINT`` records
    for the 96-edge / 64-vertex body — and the body itself is
    ``BRepCheck``-INVALID: this shell offsets the outer wall (x=0 -> x=2) and the
    pocket wall (x=4 -> x=2) onto the SAME plane, so the 4 mm rib between them
    stays solid, the cavity pinches to zero width, and OCCT leaves the smaller
    coincident face's corners (y=13, y=27) sitting mid-edge on the larger face's
    34 mm edge instead of splitting it. The STEP reader sews on import and
    inserts them, hence +2 edges with no new vertices. ``shell_body`` passes
    every hollowed lump through :func:`geometry.kernel.healing.conform_solid`,
    which no-ops on a valid body and made this one conformal (36 faces / 97
    edges / 64 vertices, valid; dV -2.7e-12, dA 0.0).

    RE-TARGETED 2026-07-30 (finding SH-1). Healing that body was treating the
    symptom: underneath the T-junction the pinched cavity is a **zero-width slit**
    (112 mm² of coincident faces with no material between them) that no repair
    pass removes, so ``shell`` now REFUSES t=2 mm on this layout with
    ``shell_thickness_too_large`` instead of shipping a cracked body — asserted
    below, with the last-good body proven untouched (the matrix's 🛑 convention).
    Gate 2 stays on this geometry-specific layout at **t=1.9 mm**, 0.1 mm below
    the pinch: sound body, and its round-trip must still be topologically exact —
    which is what CM-4 was really about. The heal keeps its own kernel-level
    evidence in ``tests/test_healing.py`` (raw ``hollow``, no ``shell_body``).
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 10.0)]
    top = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 10.0), 1600.0)
    pocket_and_fillet = [
        rect_sketch(S_POCKET, 4.0, 10.0, 12.0, 30.0),
        extrude(F_POCKET, S_POCKET, 10.0, operation="cut"),
        fillet(F_FILLET, 3.0),
    ]

    pinched = evaluate([*plate, *pocket_and_fillet, shell(F_SHELL, 2.0, [top])])
    assert statuses(pinched) == ["ok", "ok", "ok", "ok", "ok", "error"]
    assert error_codes(pinched) == ["shell_thickness_too_large"]
    assert pinched.result.last_good_feature_id == F_FILLET
    last_good = pinched.result.properties
    assert last_good is not None
    assert last_good.volume == pytest.approx(14400.0, abs=CURVED_TOL), (
        "the refused shell must leave the filleted-pocket body untouched "
        "(1600 - 9(4-pi) outer minus 160 - 9(4-pi) pocket = 1440 mm² x 10)"
    )

    original, reimported = _roundtrip(
        [*plate, *pocket_and_fillet, shell(F_SHELL, 1.9, [top])],
        "pocket_fillet_shell",
    )
    assert reimported.volume == pytest.approx(original.volume, abs=ROUNDTRIP_TOL)
    assert reimported.topology == original.topology


#: CM-5's three fixtures: (verb, the analytic volume once the removal is reflected,
#: the face count of the two-void body). Each verb's delta is hand-derived in the
#: constants block; the mirrored body is the plate less TWO of them.
CM5_ROWS = [
    ("revolve_cut", PLATE_VOLUME + 2.0 * REVCUT_DV, 8),
    ("sweep_cut", PLATE_VOLUME + 2.0 * SWEEPCUT_DV, 8),
    ("loft_cut", PLATE_VOLUME + 2.0 * LOFTCUT_DV, 14),
]


@pytest.mark.parametrize(
    ("verb", "expected", "faces"), CM5_ROWS, ids=[row[0] for row in CM5_ROWS]
)
def test_cm5_mirror_reflects_a_revolve_sweep_or_loft_cut(
    verb: str, expected: float, faces: int
) -> None:
    """CM-5 — FINDINGS #2, alive for the three NON-EXTRUDE cuts until 2026-07-30.

    Chain: 80x80x10 plate -> <revolve|sweep|loft> CUT -> datum YZ@40 -> MIRROR
    (no ``scope`` key: the v1 / ``body``-scope semantic every persisted mirror
    normalises to).

    Obtained pre-fix — the literal featureless brick, for all three verbs:
    **63999.999999999985 mm^3, 6 faces / 12 edges**, i.e. the BARE PLATE. The cut
    never reached the v1 cut slot (only extrude-cut and Hole wrote it), so
    ``_mirror_cut_tools`` had nothing on record, the mirror took ``mirror_union``,
    and the reflection filled the void. Every feature reported ``ok``. Correct:
    **62994.6904** (revolve, two r4 bores), **63434.5133** (sweep, two r3 bores),
    **63013.3333** (loft, two 8x8->6x6 frusta) — each the plate less TWICE its
    verb's hand-derived delta.

    FIXED by widening ``record_cut_tools`` to the shared ``_cut_active`` funnel
    (``geometry.features.evaluate``), which is the ONE place all three land, so no
    verb can be forgotten again. The widening only ADDS records for verbs that had
    none: both v1 readers' RULES are unchanged, and both were measured to return an
    identical tool list on all 242 reader calls the suite makes plus all 42
    goldens and the ten locked chains byte-identically (docs/GEOMETRY-QA.md
    2026-07-30).

    Why this is here and not only in the pair matrix: the matrix's
    ``(<verb>, mirror_midplane)`` cells now assert the same numbers analytically,
    but this states the defect, its symptom and its fix in one place a reader will
    find from the findings list.
    """
    features = PLATE + VERBS[verb].features + VERBS["mirror_midplane"].features
    props = properties(evaluate(features), f"cm5 {verb}")
    assert props.volume == pytest.approx(expected, abs=tol_for(VERBS[verb])), (
        f"cm5 {verb}: the mirror did not reflect the removal — "
        f"{PLATE_VOLUME!r} would mean the void was FILLED"
    )
    assert props.topology.faces == faces, (
        f"cm5 {verb}: expected the two-void topology ({faces} faces); the "
        "featureless brick reads 6"
    )
    assert props.topology.shells == 1


@pytest.mark.parametrize("verb", [row[0] for row in CM5_ROWS], ids=str)
def test_cm5_pattern_arrays_a_revolve_sweep_or_loft_cut(verb: str) -> None:
    """The pattern half of CM-5, and the ASYMMETRY that is deliberately preserved.

    The pattern's source rule is unchanged and still LOCKED to the immediate
    predecessor (``_pattern_cut_tools``, BACKLOG #3 option a): what the widening
    changes is only that a revolve/sweep/loft cut can now BE that predecessor, so
    the rule finally applies to it. A 2-up +Y pattern therefore arrays the removal
    (``PLATE_VOLUME + 2 * delta``) where it used to union whole-body copies
    (measured pre-fix for the revolve row: 79497.3452 = an 80x100 plate carrying
    ONE bore).

    The asymmetry with the mirror is intact: a pattern whose predecessor is NOT
    the cut still reads "array the body-so-far", which is a legitimate reading, and
    ``test_documented_limit_intervening_feature_shadows_a_pattern_cut_source`` below
    locks it — for the mirror the same shadowing DESTROYED geometry, which is why
    only the mirror's rule reaches past intervening features.
    """
    features = PLATE + VERBS[verb].features + VERBS["pattern_linear"].features
    delta = VERBS[verb].delta
    assert delta is not None
    props = properties(evaluate(features), f"cm5 pattern {verb}")
    assert props.volume == pytest.approx(
        PLATE_VOLUME + 2.0 * delta, abs=tol_for(VERBS[verb])
    )
    assert props.bounding_box.max.y == pytest.approx(PLATE_SIDE, abs=PLANAR_TOL), (
        "the pattern replicated the whole BODY (the plate grew in +Y) instead of "
        "arraying the recorded removal"
    )


# --- Documented v1 limits, LOCKED with their measured values ---------------------
#
# Not defects: deliberate v1 semantics whose numbers must not drift silently.
# Recording them here means a future change to the rule is a visible, reviewed
# test change rather than a quiet behavioural shift.


def test_documented_limit_mirror_reflects_only_the_last_cut() -> None:
    """v1 LIMIT (documented, `fa30220` / GEOMETRY-QA 2026-07-13): a mirror
    reflects only the IMMEDIATELY-preceding cut's tools, so with TWO holes the
    result has THREE bores, not four.

    Chain: 40x40x20 plate -> HOLE A Ø8 at (10,10) -> HOLE B Ø8 at (10,30) ->
    datum YZ@20 -> MIRROR. A stays put, B reflects to (30,30):
    V = 32000 - 3*pi*4^2*20 = 28984.071 mm^3 (four bores would be 27978.761).
    The alternative — union-then-recut — would WELD A shut (seed #4), so this is
    the deliberate lesser evil, not an oversight.
    """
    plate = [rect_sketch(S_BASE, 0.0, 0.0, 40.0, 40.0), extrude(F_BASE, S_BASE, 20.0)]
    pristine = face_ref(F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 20.0), 1600.0)
    after_a = face_ref(
        F_BASE, (0.0, 0.0, 1.0), (20.0, 20.0, 20.0), 1600.0 - math.pi * 16.0
    )
    props = properties(
        evaluate(
            [
                *plate,
                hole(_fid(81), pristine, (10.0, 10.0, 20.0), 8.0),
                hole(_fid(82), after_a, (10.0, 30.0, 20.0), 8.0),
                datum_offset(D_MID, "YZ", 20.0),
                mirror(F_MIRROR, {"kind": "feature", "feature_id": str(D_MID)}),
            ]
        ),
        "documented: mirror reflects the last cut only",
    )
    assert props.volume == pytest.approx(
        32000.0 - 3 * math.pi * 4.0**2 * 20.0, abs=CURVED_TOL
    )


def test_documented_limit_intervening_feature_shadows_a_pattern_cut_source() -> None:
    """v1 LIMIT (documented, GEOMETRY-QA 2026-07-13): "a cut shadowed by an
    intervening body-affecting feature falls back to the whole-body union path".

    Chain: 80x80x10 plate -> POCKET -> CHAMFER -> LINEAR PATTERN +Y/20/2. The
    chamfer shadows the pocket, so the pattern replicates the WHOLE body: the
    copy at y in [20,100] overlaps the seed, the union spans y in [0,100], and
    the volume EXCEEDS the pocketed body instead of removing a second pocket.
    Locked so that generalising the inference (the documented forward scope item)
    becomes a visible, reviewed test change.

    NB: for `mirror` the same shadowing is NOT benign — it FILLS the cut. That
    asymmetry is finding CM-1 above.
    """
    pocketed = properties(evaluate(PLATE + VERBS["extrude_cut"].features), "pocketed")
    props = properties(
        evaluate(
            PLATE
            + VERBS["extrude_cut"].features
            + VERBS["chamfer"].features
            + VERBS["pattern_linear"].features
        ),
        "documented: intervening chamfer shadows the pattern's cut source",
    )
    assert props.volume > pocketed.volume
    assert props.bounding_box.min.y == pytest.approx(0.0, abs=PLANAR_TOL)
    assert props.bounding_box.max.y == pytest.approx(
        PLATE_SIDE + PATTERN_STEP, abs=PLANAR_TOL
    )


def test_observed_limit_a_crossing_mirror_erases_an_asymmetric_modifier() -> None:
    """OBSERVATION (CM-1's unfixable half — design limit, NOT a filed defect).

    A mirror about a plane the body CROSSES reflects-and-unions, so it fills in
    ANY asymmetric material removal — including one made by a MODIFIER, which
    leaves no reflectable "tool" behind at all.

    Chain: 80x80x10 plate -> DRAFT 5 deg on the +X wall -> datum YZ@40 ->
    MIRROR. The drafted wedge sits only on the +X side, so the reflection fills
    it and the result is the FULL 64000 mm^3 box with 6 faces: the draft is
    silently erased. Unlike CM-1 (a cut, whose tools exist and could be
    reflected) there is nothing for a cut-aware mirror to reflect here, so this
    is inherent to the v1 reflect-and-union design.

    Locked with its measured value so that a future mirror redesign has to
    change this test deliberately, and so the asymmetry with CM-1 stays visible.
    """
    drafted = properties(evaluate([*PLATE, *VERBS["draft"].features]), "drafted")
    props = properties(
        evaluate(
            [*PLATE, *VERBS["draft"].features, *VERBS["mirror_midplane"].features]
        ),
        "draft then crossing mirror",
    )
    assert drafted.volume == pytest.approx(PLATE_VOLUME + DRAFT_DV, abs=PLANAR_TOL)
    assert props.volume == pytest.approx(PLATE_VOLUME, abs=PLANAR_TOL)
    assert props.topology.model_dump() == {"faces": 6, "edges": 12, "shells": 1}


def test_observed_limit_draft_propagates_along_a_tangent_chain() -> None:
    """OBSERVATION (P3 doc/UX, NOT a geometry defect) — a draft applied to ONE
    picked face tapers EVERY face in its tangent-continuous chain.

    Chain: 80x80x10 plate -> FILLET r4 on the four vertical corners -> DRAFT
    5 deg naming ONLY the +X face. The r4 fillets make all four side walls
    tangent-continuous, and OCCT's ``BRepOffsetAPI_DraftAngle`` propagates along
    that chain, so all FOUR walls come back tapered (each planar side face's
    normal gains a +Z component of sin 5 deg = 0.0872) and the four fillet
    cylinders become cones.

    Measured removal 1361.7627 mm^3 against 314.9581 mm^3 for the named face
    alone (80 -> 72 mm wall after the fillet: 72 * 0.5 * 10^2 * tan5). It is
    OCCT-correct and usually what a molded part wants, but a picked-face UI does
    not say so — hence the doc/UX finding. On the UN-filleted plate (no tangent
    chain) only the named face tapers, which
    ``test_single_verb_deltas`` pins analytically.
    """
    filleted = properties(evaluate([*PLATE, *VERBS["fillet"].features]), "filleted")
    props = properties(
        evaluate([*PLATE, *VERBS["fillet"].features, *VERBS["draft"].features]),
        "fillet then draft",
    )
    wall = PLATE_SIDE - 2 * FILLET_R
    named_face_only = (
        wall * 0.5 * PLATE_THICKNESS**2 * math.tan(math.radians(DRAFT_DEG))
    )
    removed = filleted.volume - props.volume
    assert removed > 4.0 * named_face_only, (
        "the draft no longer propagates along the tangent chain — removed "
        f"{removed!r} mm^3 where the named face alone accounts for "
        f"{named_face_only!r}"
    )
    # Every planar side face now carries the pull-direction component.
    assert props.topology.faces == filleted.topology.faces
    assert props.bounding_box.max.z == pytest.approx(PLATE_THICKNESS, abs=CURVED_TOL)


# =================================================================================
# CM-6 — a SIMPLIFICATION that welded a void shut, and a body nobody validated
# (docs/QA-REVIEW.md QA-1, docs/GEOMETRY-QA.md 2026-07-30)
# =================================================================================

#: CM-6's chain, exactly as QA-1 reported it: a 40x40x10 block, x/y in [0,40], with
#: a REVOLVED annular groove (r4..r8, z 2..10) about an axis at x=8 on the XZ plane,
#: mirrored about that same XZ plane. Two independent degeneracies meet in it, and
#: the sweep below (``_cm6_chain``'s ``axis_x``) is what separated them:
#:
#: * the groove STRADDLES the mirror plane, so the already-cut body no longer shares
#:   volume with its own reflected tool -> ``removal_reaches_body`` is False ->
#:   ``mirror_cut`` falls back to ``mirror_union``. That reading is CORRECT here (the
#:   body lies wholly on one side of the plane, so "complete the symmetric half" is
#:   the only meaning available) and is NOT the defect;
#: * the groove's outer wall is TANGENT to the block's own x=0 wall (axis 8 + r8 =
#:   40 - 40), so the mirrored body pinches to a knife edge along x=0, y=0. THAT is
#:   what OCCT's ``ShapeUpgrade_UnifySameDomain`` cannot handle: the fuse is right
#:   and valid, and ``clean()`` then welds the void shut.
#:
#: Measured at axis_x = 8.0 / 8.5 / 9 / 10 / 12 / 20 with everything else held: only
#: the exact tangency inflates. So "a body-scope mirror welds a straddling void" is
#: not the rule — the rule is "a simplification is not allowed to change material",
#: which is what ``geometry.kernel.healing.clean_shape`` now enforces.
CM6_BLOCK = 40.0
CM6_THICK = 10.0
CM6_AXIS_X = 8.0
CM6_R_INNER, CM6_R_OUTER = 4.0, 8.0
CM6_Z0, CM6_Z1 = 2.0, 10.0

S_CM6, F_CM6_BASE = _fid(0xC61), _fid(0xC62)
S_CM6_GROOVE, F_CM6_GROOVE = _fid(0xC63), _fid(0xC64)
F_CM6_MIRROR = _fid(0xC65)
S_CM6_LATER, F_CM6_LATER = _fid(0xC66), _fid(0xC67)

#: Half the ring's material sits inside the block (the ring straddles y=0, the block
#: does not), so the cut removes pi*(8^2-4^2)*8 / 2 = 192*pi.
CM6_CUT_VOLUME = CM6_BLOCK**2 * CM6_THICK - math.pi * 192.0
#: The mirror doubles the block and brings the ring's other half into material, so
#: the WHOLE ring is removed once: 32000 - 384*pi. The welded answer is 31865.9587,
#: i.e. +1072.330 mm^3 (3.48 %) — this assertion discriminates by four orders.
CM6_MIRRORED_VOLUME = 2.0 * CM6_BLOCK**2 * CM6_THICK - math.pi * 384.0


def _cm6_chain(axis_x: float, mirror_plane: str) -> list[dict[str, Any]]:
    """Block -> revolved annular groove (CUT) -> body-scope mirror."""
    return [
        rect_sketch(S_CM6, 0.0, 0.0, CM6_BLOCK, CM6_BLOCK),
        extrude(F_CM6_BASE, S_CM6, CM6_THICK),
        revolve_profile_sketch(
            S_CM6_GROOVE,
            {"kind": "datum_plane", "plane": "XZ"},
            [
                (axis_x + CM6_R_INNER, CM6_Z0),
                (axis_x + CM6_R_OUTER, CM6_Z0),
                (axis_x + CM6_R_OUTER, CM6_Z1),
                (axis_x + CM6_R_INNER, CM6_Z1),
            ],
            ((axis_x, -5.0), (axis_x, 20.0)),
        ),
        revolve(F_CM6_GROOVE, S_CM6_GROOVE, operation="cut"),
        mirror(F_CM6_MIRROR, {"kind": "datum_plane", "plane": mirror_plane}),
    ]


def test_cm6_a_mirror_over_a_tangent_groove_keeps_the_void() -> None:
    """CM-6 (QA-1) — the headline: 31865.9587 mm^3 of silently welded material.

    Pre-fix, every feature reported ``ok``, ``Shape.is_valid`` was FALSE, and the
    body was tessellated into the viewport, measured and exported to STEP:
    **31865.9587 mm^3, 12 faces** against an analytic **30793.6284**. The fix is not
    in the mirror at all — ``mirror_union`` was the right reading and its ``fuse``
    (with build123d's own face merge) was already exact — but in the SECOND merge
    the kernel ran on that result: first guarded by ``clean_shape``, now not run
    at all (one merge per boolean, RESEARCH §15a step 1).

    The cut step is asserted too (15396.8142 = 16000 - 192*pi): if the groove ever
    stops straddling the plane, the mirror assertion would still pass for the wrong
    reason.
    """
    cut_only = properties(evaluate(_cm6_chain(CM6_AXIS_X, "XZ")[:4]), "cm6 cut")
    assert cut_only.volume == pytest.approx(CM6_CUT_VOLUME, abs=CURVED_TOL)

    evaluation = evaluate(_cm6_chain(CM6_AXIS_X, "XZ"))
    props = properties(evaluation, "cm6 mirror")
    assert props.volume == pytest.approx(CM6_MIRRORED_VOLUME, abs=CURVED_TOL), (
        "the mirrored body is not twice the cut body — 31865.9587 means the "
        "simplifier welded the two half-voids shut again"
    )
    assert props.volume == pytest.approx(2.0 * cut_only.volume, abs=CURVED_TOL)
    # 9 planar + 3 cylindrical. The extra face over the 11 of the same solid built
    # directly is the outer wall's seam, which the fuse's one merge leaves.
    assert props.topology.faces == 12
    # The kernel's 24 less the seam of the closed inner wall, at x = 12.
    assert props.topology.edges == 23
    assert props.topology.shells == 1
    assert props.bounding_box.min.y == pytest.approx(-CM6_BLOCK, abs=PLANAR_TOL)
    assert props.bounding_box.max.y == pytest.approx(CM6_BLOCK, abs=PLANAR_TOL)
    # The body is symmetric about the mirror plane, so its centroid must sit ON it.
    assert props.centroid.y == pytest.approx(0.0, abs=PLANAR_TOL)


def test_cm6_the_clear_of_plane_control_is_unchanged() -> None:
    """The control QA-1 shipped with, so the gate proves the fix DISCRIMINATES.

    The same chain with the groove moved clear of the mirror plane (axis at x=20,
    mirrored about YZ) was always correct — a ratio of 2.0000000000000004 — and must
    STAY correct, at the CLEANED topology (14 faces / 36 edges). A "fix" that simply
    stopped simplifying would pass the test above and fail this one.
    """
    cut_only = properties(evaluate(_cm6_chain(20.0, "YZ")[:4]), "cm6 clear cut")
    props = properties(evaluate(_cm6_chain(20.0, "YZ")), "cm6 clear mirror")
    assert cut_only.volume == pytest.approx(CM6_CUT_VOLUME, abs=CURVED_TOL)
    assert props.volume == pytest.approx(CM6_MIRRORED_VOLUME, abs=CURVED_TOL)
    assert props.volume == pytest.approx(2.0 * cut_only.volume, abs=CURVED_TOL)
    assert props.topology.faces == 14
    assert props.topology.edges == 36
    assert props.topology.shells == 1


def test_cm6_a_later_pocket_builds_the_analytic_body() -> None:
    """CM-6, the later-pocket chain: one face merge per boolean builds it right.

    The mirrored body above pinches to a knife edge along the tangency. A pocket
    cut 30 mm away (touching none of the groove) used to be refused
    ``invalid_body``: after build123d's own face merge, the kernel merged the
    result a SECOND time, and that ``UnifySameDomain`` rewrote TShapes the cut
    shared with the last-good body and welded the void shut inside it
    (30793.6284 -> 31865.9587 with nobody assigning to it). With one merge per
    boolean (RESEARCH §15a step 1) the cut builds the analytic body: the
    mirrored 32000 - 384*pi less the 6 x 10 x 10 pocket, 30193.6284 mm^3,
    one shell, valid. The tree-level ``invalid_body`` refusal keeps its live
    evidence in ``test_boolean_coincident_tube`` (tubes ending at y = 110.5).
    """
    evaluation = evaluate(
        [
            *_cm6_chain(CM6_AXIS_X, "XZ"),
            rect_sketch(S_CM6_LATER, 30.0, 10.0, 36.0, 20.0),
            extrude(F_CM6_LATER, S_CM6_LATER, CM6_THICK, operation="cut"),
        ]
    )
    assert statuses(evaluation) == ["ok"] * 7
    props = properties(evaluation, "cm6 later pocket")
    pocket = 6.0 * 10.0 * CM6_THICK
    assert props.volume == pytest.approx(CM6_MIRRORED_VOLUME - pocket, abs=CURVED_TOL)
    assert props.volume == pytest.approx(30193.6284, abs=1e-4)
    assert props.topology.shells == 1
    assert evaluation.body is not None and body_is_valid(evaluation.body)
