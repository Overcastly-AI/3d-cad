"""DESIGN-INTENT-REFS step 3: the sheet-metal bracket's base edit, end to end.

THE FINDING (hard-parts QA rerun 2026-10-01, docs/VISION.md "Hard parts"). A
60x40x2 sheet-metal bracket: two 90 deg flanges on the +-X edges, a 45 deg
relieved flange on -Y, a closed hem on +Y, a through hole on the +X flange near
its bend. Retyping the base 60 -> 70 left Hole1 ``subshape_ambiguous`` ("2
planar faces match") and Edge flange1 warning "edge moved".

THE CAUSE, reproduced here rather than inferred. The hole's face (the +X
flange's outer leg, x 34 -> 44) no longer matches exactly, and the tier that
models a face moving along its normal (same normal, area and in-plane
centroid) also admits the -X flange's INNER leg face: same normal +X, same
20x40 area, same (y, z) centroid. Geometry cannot tell them apart, and the
step 1-2 names could not either, because neither the base flange nor the folds
had a naming hook: every face of the bracket was unnamed. Edge flange1's edge
moved off its own line, so only the adjacency tier found it.

THE FIX names the base flange like an extrude (sides by sketch entity, skins
``start`` / ``end``), each fold face by the role of its cross-section edge
(``bend_inner``, ``inner``, ``tip``, ``outer``, ``bend_outer``, caps
``cap:<the face its edge ends on there>``), and a face a clean merges (a
flange's cap flush with the base's side) by every name merged into it. The
hole's face is then "Edge flange1's outer flat" whatever the base size. The
control strips the names and must still fail; the oracle is a re-pick at 70,
and the golden's volume is checked against a closed form and an independent
build.
"""

import hashlib
import importlib.util
import json
import math
from collections.abc import Callable, Sequence
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from build123d import (
    export_step,  # pyright: ignore[reportUnknownVariableType]
    import_step,  # pyright: ignore[reportUnknownVariableType]
)
from geometry.features.evaluate import reset_rebuild_cache
from geometry.harness import evaluate_model, load_model_request
from geometry.kernel import measure_shape
from geometry.kernel.faces import face_signature_dto
from geometry.schemas import ShapeProperties
from loft_wire.features import EvaluateTreeRequest

_HERE = Path(__file__).resolve().parent
_BUILDER_PATH = _HERE / "_bracket_builder.py"
_GOLDEN = _HERE.parent / "goldens-sheet-metal" / "revise-base-70-hole-on-flange"


def _load_builder() -> ModuleType:
    spec = importlib.util.spec_from_file_location("_bracket_builder", _BUILDER_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = _load_builder()
AUTHORED_W: float = B.AUTHORED_W
REVISED_W: float = B.REVISED_W
authored_tree = B.authored_tree
revised = B.revised
strip_names = B.strip_names
evaluate = B.evaluate
statuses = B.statuses
_request = B._request

_ALL_OK = [(f"7c0{i}", "ok", None) for i in range(1, 8)]


def _closed_form(base_w: float, *, hole: bool = True) -> float:
    """The bracket's volume (the golden's derivation): plate, two R2 90 deg
    flanges with 20 mm legs, the R0.1 closed hem with its 6 mm return, the R2
    45 deg 15 mm flange 50 wide less its 2 mm reliefs (one per span end
    INSIDE the edge: at base 55 the span 5..55 ends at the corner), less the
    Ø5 bore through each side leg."""
    t = 2.0
    plate = base_w * 40.0 * t
    side = 40.0 * (math.pi / 4 * 12.0 + 20.0 * t)
    hem = base_w * (math.pi / 2 * (2.1**2 - 0.1**2) + 6.0 * t)
    front = 50.0 * (math.pi / 8 * 12.0 + 15.0 * t)
    bores = 2.0 * math.pi * 2.5**2 * t if hole else 0.0
    reliefs = 2 if base_w > 5.0 + 50.0 else 1
    return plate + 2.0 * side + hem + front - reliefs * t**3 - bores


def test_the_authored_bracket_is_qas_part() -> None:
    """At 60 the tree is QA's bracket: 11 529.75 mm^3 with the hole (QA's hand
    calculation), and every pick the overlay captured carries a name."""
    tree = authored_tree(AUTHORED_W)
    built = evaluate(tree)
    assert statuses(built) == _ALL_OK
    assert built.body.volume == pytest.approx(_closed_form(AUTHORED_W), abs=1e-6)
    assert round(built.body.volume, 2) == 11529.75
    refs = [
        f["feature"]["params"].get("edge") or f["feature"]["params"].get("face")
        for f in tree[2:]
    ]
    names = [ref["selector"]["signature"]["topo_name"] for ref in refs]
    assert None not in names
    assert names[-1] == f"{B.FLANGE1_ID}:outer"


def test_CONTROL_without_names_the_base_edit_makes_the_hole_ambiguous() -> None:
    """The reproduction. Names stripped, the edit fails exactly as QA saw it:
    Hole1 ``subshape_ambiguous`` and Edge flange1 found only by adjacency. If
    this ever passes, the geometric tiers have changed and the rest of this
    file proves nothing."""
    collapsed = evaluate(strip_names(revised(authored_tree(AUTHORED_W), REVISED_W)), 2)
    assert statuses(collapsed) == [
        *_ALL_OK[:6],
        ("7c07", "error", "subshape_ambiguous"),
    ]
    by_id = {r.feature_id: r for r in collapsed.result.features}
    flange1 = by_id[B.FLANGE1_ID].subshape_resolution
    assert flange1 is not None and flange1.worst_tier == "adjacent"


def test_named_picks_rebuild_every_feature_after_the_base_edit() -> None:
    rebuilt = evaluate(revised(authored_tree(AUTHORED_W), REVISED_W), 2)
    assert statuses(rebuilt) == _ALL_OK
    tiers = {
        str(r.feature_id)[-4:]: r.subshape_resolution.worst_tier
        for r in rebuilt.result.features
        if r.subshape_resolution is not None
    }
    # Edge flange2's edge did not move (the -X/-Y corner is anchored).
    assert tiers == {
        "7c03": "named",
        "7c04": "exact",
        "7c05": "named",
        "7c06": "named",
        "7c07": "named",
    }


def _artifact(features: list[dict[str, Any]], version: int) -> tuple[str, Any]:
    blob, meta = evaluate_model(
        EvaluateTreeRequest.model_validate(_request(features, version))
    )
    return hashlib.sha256(blob).hexdigest(), meta


@pytest.mark.parametrize("upto", [3, 5, 6, 7])
def test_the_rescued_bracket_is_byte_identical_to_an_exact_re_pick(upto: int) -> None:
    """The correctness claim. A name pointing at the wrong face would also
    rebuild (a hole on Edge flange2's inner face drills the same two bores);
    the oracle is the body an engineer gets by re-picking at 70, compared at
    every fold and at the hole."""
    rescued_hash, rescued = _artifact(
        revised(authored_tree(AUTHORED_W), REVISED_W)[:upto], 3
    )
    exact_hash, exact = _artifact(authored_tree(REVISED_W)[:upto], 4)
    assert rescued_hash == exact_hash
    assert rescued.properties == exact.properties


def test_the_rebuilt_volume_agrees_with_the_closed_form() -> None:
    rebuilt = evaluate(revised(authored_tree(AUTHORED_W), REVISED_W), 5)
    assert rebuilt.body.volume == pytest.approx(_closed_form(REVISED_W), abs=1e-6)
    # QA's after-edit figure, before the hole: 12 597.41.
    no_hole = evaluate(revised(authored_tree(AUTHORED_W), REVISED_W)[:6], 6)
    assert round(no_hole.body.volume, 2) == 12597.41


def test_the_edit_back_and_beyond_rebuilds_from_the_same_stored_names() -> None:
    tree = authored_tree(AUTHORED_W)
    for version, width in enumerate((REVISED_W, 80.0, 55.0, AUTHORED_W), start=7):
        rebuilt = evaluate(revised(tree, width), version)
        assert statuses(rebuilt) == _ALL_OK, (width, statuses(rebuilt))
        assert rebuilt.body.volume == pytest.approx(_closed_form(width), abs=1e-6)


def test_the_name_decides_the_face_whatever_the_stored_shape_says() -> None:
    """The name comes first (FACE-REF-JUMP): the shape is stale after an edit.
    With Edge flange1's TIP as the stored name, the hole is the one a direct
    pick of the tip makes, not a tie between the faces the old shape fits."""
    tip = f"{B.FLANGE1_ID}:tip"

    def drilled(signature: dict[str, Any], version: int) -> tuple[str, Any]:
        tree = revised(authored_tree(AUTHORED_W), REVISED_W)
        face = tree[6]["feature"]["params"]["face"]
        face["selector"]["signature"] = signature
        return _artifact(tree, version)

    before = evaluate(revised(authored_tree(AUTHORED_W), REVISED_W)[:6], 12)
    names = before.face_names()
    picked = face_signature_dto(before.body.faces()[names.index(tip)], tip)
    assert picked is not None
    stale = revised(authored_tree(AUTHORED_W), REVISED_W)[6]["feature"]["params"]
    signature = {**stale["face"]["selector"]["signature"], "topo_name": tip}
    named_hash, named = drilled(signature, 13)
    direct_hash, direct = drilled(picked.model_dump(mode="json"), 14)
    assert named_hash == direct_hash
    assert named.properties == direct.properties


# --- an edge turned past square: the ends must not swap (review 2026-10-01) -------

_FILLET_ID = "00000000-0000-0000-0000-0000000b7c08"


def _turned(top_x: float, **span: float) -> list[dict[str, Any]]:
    """A 2 mm base flange on (-30,-20) (30,-20) (top_x,20) (-30,20), with a
    20 mm 90 deg flange on its slanted edge. top_x 25 -> 35 turns that edge
    past square to X, so the lexicographic order of its two ends swaps while
    each end stays on the same side face."""
    corners = [(-30.0, -20.0), (30.0, -20.0), (top_x, 20.0), (-30.0, 20.0)]
    sketch = B.sketch(B.AUTHORED_W)
    sketch["feature"]["params"]["entities"] = [
        B._line(f"e{i + 1}", corners[i], corners[(i + 1) % 4]) for i in range(4)
    ]
    tree = [sketch, B.base_flange()]
    (slanted,) = [
        e.signature
        for e in B._overlay(tree).edges
        if e.signature is not None
        and e.signature.curve == "line"
        and {
            (round(p.x, 6), round(p.y, 6), round(p.z, 6))
            for p in (e.signature.end_a, e.signature.end_b)
        }
        == {(30.0, -20.0, 2.0), (top_x, 20.0, 2.0)}
    ]
    tree.append(B._flange(B.FLANGE1_ID, B.BASE_ID, slanted, 20.0, 90.0, **span))
    return tree


def _tip_corner(tree: list[dict[str, Any]], *, top: bool) -> Any:
    """The short edge of the flange's tip at the +Y (or -Y) end."""
    corners = [
        e.signature
        for e in B._overlay(tree).edges
        if e.signature is not None
        and e.signature.curve == "line"
        and abs(e.signature.end_a.z - 24.0) < 1e-6
        and abs(e.signature.end_b.z - 24.0) < 1e-6
        and e.signature.length_mm < 3.0
    ]
    return (max if top else min)(corners, key=lambda sig: sig.midpoint.y)


def _with_fillet(tree: list[dict[str, Any]], sig: Any) -> list[dict[str, Any]]:
    return [
        *tree,
        {
            "id": _FILLET_ID,
            "feature": {
                "type": "fillet",
                "version": 1,
                "params": {
                    "edges": {
                        "kind": "edges",
                        "refs": [B._edge_ref(B.FLANGE1_ID, sig)],
                    },
                    "radius_mm": 0.5,
                },
            },
        },
    ]


def test_a_cap_pick_stays_at_its_end_when_the_edge_turns_past_square() -> None:
    """capflip: a fillet on the tip corner at the +Y end, picked at 25 (named
    after the cap there). At 35 it must land at the +Y end again, byte for
    byte a re-pick there, never at the -Y end (0.21 mm^3 apart), which the
    coordinate-ordered cap names of 42b4482 did with every feature ok."""
    authored = _turned(25.0)
    tree = _with_fillet(authored, _tip_corner(authored, top=True))
    edited = [_turned(35.0)[0], *tree[1:]]
    at_35 = _turned(35.0)
    rescued_hash, _ = _artifact(edited, 61)
    top_hash, _ = _artifact(_with_fillet(at_35, _tip_corner(at_35, top=True)), 62)
    bottom_hash, _ = _artifact(_with_fillet(at_35, _tip_corner(at_35, top=False)), 63)
    assert bottom_hash != top_hash
    assert rescued_hash == top_hash


def _quad(corners: Sequence[tuple[float, float]], edge: tuple[Any, Any], **span: float):
    """A 2 mm base flange on *corners* with a 20 mm 90 deg flange on its top
    edge between the corners *edge* (at z = 2), restricted to *span*."""
    sketch = B.sketch(B.AUTHORED_W)
    sketch["feature"]["params"]["entities"] = [
        B._line(f"e{i + 1}", corners[i], corners[(i + 1) % len(corners)])
        for i in range(len(corners))
    ]
    tree = [sketch, B.base_flange()]
    want = {(float(x), float(y), 2.0) for x, y in edge}
    (sig,) = [
        e.signature
        for e in B._overlay(tree).edges
        if e.signature is not None
        and e.signature.curve == "line"
        and {
            (round(p.x, 6), round(p.y, 6), round(p.z, 6))
            for p in (e.signature.end_a, e.signature.end_b)
        }
        == want
    ]
    tree.append(B._flange(B.FLANGE1_ID, B.BASE_ID, sig, 20.0, 90.0, **span))
    return tree, sig


def _same_solid(a: Any, b: Any) -> bool:
    """Same topology and no material in either that the other lacks."""
    return (
        len(a.faces()) == len(b.faces()) and (a - b).volume + (b - a).volume < 1e-6  # pyright: ignore[reportUnknownMemberType]
    )


@pytest.mark.parametrize(
    ("before", "after"),
    [
        # offflip: the slanted edge turns past square to X (25 -> 35).
        (
            [(-30, -20), (30, -20), (25, 20), (-30, 20)],
            [(-30, -20), (30, -20), (35, 20), (-30, 20)],
        ),
        # rot.py 60 -> 0: a turn past square that keeps the canonical
        # direction's sign (a turn of phi and of 180 - phi look alike).
        (
            [(0, 0), (40, 0), (40, 10), (60, 30)],
            [(0, 0), (40, 0), (40, 10), (0, 30)],
        ),
        # rot.py 60 -> 10: the same edge turned less.
        (
            [(0, 0), (40, 0), (40, 10), (60, 30)],
            [(0, 0), (40, 0), (40, 10), (10, 30)],
        ),
    ],
    ids=["offflip-25-35", "rot-60-0", "rot-60-10"],
)
def test_a_partial_flange_stays_at_its_anchored_end_when_the_edge_turns(
    before: list[tuple[float, float]], after: list[tuple[float, float]]
) -> None:
    """A 5 mm flange at offset 2 from the slanted edge's end_a, picked before
    the edit. Every turn here moves the edge off its line, and a turn can
    carry end_a to the other end (by coordinate order) with or without the
    canonical direction flipping, so geometry cannot say which end the offset
    was from. The pick's ``end_a_topo_name`` (the face the edge ended on
    there) does: the flange must land at THAT end, the solid a re-pick gets
    with the offset measured from that end."""
    span = {"width_mm": 5.0, "offset_mm": 2.0}
    edge_before, edge_after = (before[2], before[3]), (after[2], after[3])
    authored, sig = _quad(before, edge_before, **span)
    assert sig.end_a_topo_name is not None
    edited = [_quad(after, edge_after)[0][0], *authored[1:]]
    rescued = evaluate(edited, 64)
    assert statuses(rescued)[-1] == ("7c03", "ok", None)
    # The anchored end: the one the stored end_a's corner moved to.
    anchor = next(
        a
        for b, a in zip(before, after, strict=True)
        if (b[0], b[1], 2.0) == (sig.end_a.x, sig.end_a.y, sig.end_a.z)
    )
    _repicked, now = _quad(after, edge_after)
    length = now.length_mm
    starts_at_a = (now.end_a.x, now.end_a.y) == anchor
    offset = 2.0 if starts_at_a else length - 2.0 - 5.0
    oracle = evaluate(_quad(after, edge_after, width_mm=5.0, offset_mm=offset)[0], 65)
    assert _same_solid(rescued.body, oracle.body)
    other = evaluate(
        _quad(
            after,
            edge_after,
            width_mm=5.0,
            offset_mm=length - 7.0 if starts_at_a else 2.0,
        )[0],
        66,
    )
    assert not _same_solid(rescued.body, other.body)


def test_a_partial_flange_without_an_end_anchor_refuses_a_moved_edge() -> None:
    """A selector stored before ``end_a_topo_name`` existed has no anchor: on
    an edge that left its line it is refused, never placed at a guessed end."""
    before = [(0, 0), (40, 0), (40, 10), (60, 30)]
    after = [(0, 0), (40, 0), (40, 10), (0, 30)]
    authored, _sig = _quad(before, (before[2], before[3]), width_mm=5.0, offset_mm=2.0)
    authored[2]["feature"]["params"]["edge"]["selector"]["signature"].pop(
        "end_a_topo_name"
    )
    edited = [_quad(after, (after[2], after[3]))[0][0], *authored[1:]]
    assert statuses(evaluate(edited, 67))[-1] == ("7c03", "error", "subshape_ambiguous")


# --- the golden -------------------------------------------------------------------


def _golden() -> tuple[Any, dict[str, Any]]:
    request = load_model_request((_GOLDEN / "model.json").read_text(encoding="utf-8"))
    expected = json.loads((_GOLDEN / "expected.json").read_text(encoding="utf-8"))
    return request, expected


def test_the_golden_model_is_the_builders() -> None:
    """model.json is generated by ``_bracket_builder.py``; a drift between the
    two would let this file and the golden test different trees."""
    on_disk = json.loads((_GOLDEN / "model.json").read_text(encoding="utf-8"))
    assert on_disk == json.loads(json.dumps(B.golden_model()))


def test_the_golden_rebuilds_to_its_expected_properties() -> None:
    request, expected = _golden()
    _blob, meta = evaluate_model(request)
    tol = expected["tolerance"]
    props, want = meta.properties, expected["properties"]
    assert props.volume == pytest.approx(want["volume"], abs=tol)
    assert props.volume == pytest.approx(_closed_form(REVISED_W), abs=tol)
    assert props.surface_area == pytest.approx(want["surface_area"], abs=tol)
    for axis in "xyz":
        assert getattr(props.centroid, axis) == pytest.approx(
            want["centroid"][axis], abs=tol
        )
        for end in ("min", "max"):
            assert getattr(getattr(props.bounding_box, end), axis) == pytest.approx(
                want["bounding_box"][end][axis], abs=tol
            )
    assert props.topology.model_dump() == expected["topology"]
    assert (meta.mesh.vertices, meta.mesh.triangles) == (
        expected["mesh"]["vertices"],
        expected["mesh"]["triangles"],
    )


def test_the_golden_is_deterministic_cold_and_resumed() -> None:
    """Same tree in, same bytes out: two cold rebuilds, and one resumed from
    the rebuild cache at the hem."""
    request, _expected = _golden()
    reset_rebuild_cache()
    first, _ = evaluate_model(request)
    reset_rebuild_cache()
    second, _ = evaluate_model(request)
    reset_rebuild_cache()
    tree = B.golden_model()["features"]
    prefix = evaluate(tree[:6], 31)
    del prefix  # releases the checkpoint for the next rebuild to resume
    resumed, _ = _artifact(tree, 32)
    assert first == second
    assert hashlib.sha256(first).hexdigest() == resumed


def test_the_golden_survives_a_step_round_trip(
    tmp_path: Path,
    assert_roundtrip_preserved: Callable[[str, ShapeProperties, ShapeProperties], None],
) -> None:
    request, _expected = _golden()
    built = evaluate(B.golden_model()["features"], 41)
    del request
    original = measure_shape(built.body)
    path = tmp_path / "bracket.step"
    assert export_step(built.body, path)
    solids = import_step(path).solids()
    assert len(solids) == 1
    assert_roundtrip_preserved(_GOLDEN.name, measure_shape(solids[0]), original)
