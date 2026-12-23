"""References saved BEFORE a naming change still resolve to the same geometry.

A saved part stores its picks as signatures with history names
(``topo_name``). Naming the faces of a body-scope mirror's or pattern's copies
(9d9e20d6) renamed the original faces those copies merged with, and saved picks
on them stopped resolving in trees nobody had edited. A test that captures and
resolves with the same code cannot see that, so these references are FROZEN.

ORIGIN of ``fixtures/stored_refs_6dc4c70e.json.gz``: captured with this module's
:func:`capture` running the geometry sources of commit 6dc4c70e, the last one
before 9d9e20d6. It holds, per tree, the feature tree, every face and edge
reference the selection overlay hands out on it, and what each resolved to there
(on the tree as saved, and after an edit that moves the cut's floor by 1 mm). Do
not re-capture it to make this test pass: that would freeze the breakage.
"""

from __future__ import annotations

import copy
import gzip
import json
import sys
from pathlib import Path
from typing import Any

import pytest
from geometry.drawings.anchor import body_naming, resolve_anchor_edge
from geometry.features.evaluate import (
    evaluate_tree,
    rebuild_cache_stats,
    reset_rebuild_cache,
)
from geometry.kernel.edges import annotated_edge_signatures, resolve_edge_durable
from geometry.kernel.faces import face_signature_dto, resolve_face_plane
from loft_wire.features import (
    EdgeSignature,
    EvaluateTreeRequest,
    PlanarFaceSignature,
)

_FROZEN = Path(__file__).parent / "fixtures" / "stored_refs_6dc4c70e.json.gz"
_VARIANTS = ("saved", "edited")

Tree = list[dict[str, Any]]


def _request(features: Tree) -> EvaluateTreeRequest:
    return EvaluateTreeRequest.model_validate(
        {
            "part_id": "00000000-0000-0000-0000-0000000000e0",
            "tree_version": 1,
            "features": features,
        }
    )


def _edited(features: Tree) -> Tree | None:
    """The tree with its offset datum (the cut's sketch plane) 1 mm lower."""
    out = copy.deepcopy(features)
    for item in out:
        params = item["feature"]["params"]
        if item["feature"]["type"] == "datum" and "offset_mm" in params:
            params["offset_mm"] -= 1.0
            return out
    return None


def _point(v: Any) -> list[float]:
    return [round(float(c), 4) + 0.0 for c in (v.X, v.Y, v.Z)]


def _outcomes(features: Tree, refs: dict[str, Any]) -> dict[str, list[Any]]:
    """What each reference resolves to, by every reader that stores one: where
    the face lies, where the edge lies (as a feature resolves it) and where a
    drawing dimension on that edge lands. A refusal is its error's name."""
    evaluation = evaluate_tree(_request(features))
    body, names = evaluation.body, evaluation.face_names()
    assert body is not None
    naming = body_naming(body, names)

    def tried(resolve: Any) -> Any:
        try:
            return resolve()
        except Exception as exc:
            return type(exc).__name__

    def face(stored: Any) -> Any:
        target = PlanarFaceSignature.model_validate(stored)
        plane = resolve_face_plane(body, target, 0.0, face_names=names)
        return [_point(plane.origin), _point(plane.z_dir)]

    def where(edge: Any) -> Any:
        return [_point(edge.position_at(0.5)), round(float(edge.length), 4)]

    def edge(stored: Any) -> Any:
        target = EdgeSignature.model_validate(stored)
        return where(resolve_edge_durable(body, target, face_names=names).edge)

    def drawn(stored: Any) -> Any:
        target = EdgeSignature.model_validate(stored)
        return where(resolve_anchor_edge(body, target, naming=naming).edge)

    return {
        "faces": [tried(lambda s=s: face(s)) for s in refs["faces"]],
        "edges": [tried(lambda s=s: edge(s)) for s in refs["edges"]],
        "drawn": [tried(lambda s=s: drawn(s)) for s in refs["edges"]],
    }


def capture(trees: dict[str, Tree]) -> dict[str, Any]:
    """The frozen file's content for *trees*, under the code running this."""
    out: dict[str, Any] = {}
    for name, features in trees.items():
        evaluation = evaluate_tree(_request(features))
        body, names = evaluation.body, evaluation.face_names()
        assert body is not None
        faces = [
            face_signature_dto(f, n) for f, n in zip(body.faces(), names, strict=True)
        ]
        refs = {
            "faces": [f.model_dump(mode="json") for f in faces if f is not None],
            "edges": [
                e.model_dump(mode="json")
                for e in annotated_edge_signatures(body, names)
            ],
        }
        edited = _edited(features)
        out[name] = {
            "features": features,
            "refs": refs,
            "saved": _outcomes(features, refs),
            "edited": None if edited is None else _outcomes(edited, refs),
        }
    return out


def _frozen() -> dict[str, Any]:
    return json.loads(gzip.decompress(_FROZEN.read_bytes()))


_NAMES = (
    "pocket mirror",
    "pocket mirror adjoining",
    "hole mirror overlapping",
    "pocket pattern overlapping",
    "hole pattern",
    "mirror-cut-clearing-plane-block-40x40x20",
    "mirror-revolve-groove-clear-of-plane-40x40x10",
)


@pytest.mark.parametrize("cached", [False, True], ids=["fresh", "cached"])
@pytest.mark.parametrize("variant", _VARIANTS)
@pytest.mark.parametrize("name", _NAMES)
def test_every_stored_reference_resolves_to_the_same_geometry(
    name: str, variant: str, cached: bool
) -> None:
    case = _frozen()[name]
    before = case[variant]
    if before is None:
        pytest.skip("no offset datum to edit in this tree")
    features = case["features"] if variant == "saved" else _edited(case["features"])
    assert features is not None
    reset_rebuild_cache()
    if cached:
        evaluate_tree(_request(features[:-1]))  # the tree before its last feature
        hits = rebuild_cache_stats().hits
    now = _outcomes(features, case["refs"])
    if cached:
        assert rebuild_cache_stats().hits > hits  # pyright: ignore[reportPossiblyUnboundVariable]
    lost = {
        f"{kind}[{i}]": (old, new)
        for kind, olds in before.items()
        for i, (old, new) in enumerate(zip(olds, now[kind], strict=True))
        if not isinstance(old, str) and new != old
    }
    assert not lost


def test_the_frozen_references_cover_names_that_a_merge_could_change() -> None:
    """The file is worth its size: hundreds of named faces, edges and drawn
    edges that resolved, in every tree."""
    frozen = _frozen()
    assert set(frozen) == set(_NAMES)
    for name in _NAMES:
        saved, refs = frozen[name]["saved"], frozen[name]["refs"]
        assert any(r["topo_name"] for r in refs["faces"])
        assert any(r["topo_name"] for r in refs["edges"])
        for kind in ("faces", "edges", "drawn"):
            assert sum(not isinstance(o, str) for o in saved[kind]) >= 4, name


def test_a_saved_chamfer_on_a_mirrored_pocket_floor_still_builds() -> None:
    """The review's repro, end to end: a 0.3 chamfer on a floor edge of a pocket
    whose mirror image adjoins it, saved with its 6dc4c70e names."""
    case = _frozen()["pocket mirror adjoining"]
    built: list[float] = []
    for index, stored in enumerate(case["refs"]["edges"]):
        on_floor = {stored[end]["z"] for end in ("end_a", "end_b")} == {12.0}
        if stored["curve"] != "line" or not on_floor:
            continue
        ref = {
            "kind": "subshape",
            "feature_id": case["features"][-1]["id"],
            "subshape_type": "edge",
            "selector": {"selector_version": 1, "signature": stored},
        }
        chamfer = {
            "id": "00000000-0000-0000-0000-0000000000aa",
            "feature": {
                "type": "chamfer",
                "version": 1,
                "params": {
                    "edges": {"kind": "edges", "refs": [ref]},
                    "distance_mm": 0.3,
                },
            },
        }
        evaluation = evaluate_tree(_request([*case["features"], chamfer]))
        assert evaluation.result.features[-1].error is None, index
        assert evaluation.body is not None
        built.append(round(float(evaluation.body.volume), 2))
    # 40x40x20 less the 24x10x8 pocket, plus the 0.3 chamfer's wedge along
    # one floor edge: 0.045 mm2 x 24 or x 10.
    assert sorted(built) == [30080.45, 30080.45, 30081.08, 30081.08]


if __name__ == "__main__":  # python test_stored_refs_frozen.py trees.json out.json.gz
    _trees = json.loads(Path(sys.argv[1]).read_text())
    _text = json.dumps(capture(_trees), separators=(",", ":"), sort_keys=True)
    Path(sys.argv[2]).write_bytes(gzip.compress(_text.encode(), mtime=0))
