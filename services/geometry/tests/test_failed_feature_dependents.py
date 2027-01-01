"""A failed feature stops only what needs it (docs/RESEARCH.md §39).

Every tree here is broken one feature at a time: the feature really runs, then
its result is thrown away, the bodies it worked on are WRECKED (as a failed OCCT
operation may leave them, CM-6b) and it reports a failure. Then, for every later
feature:

* it is ``ok``, and the part is byte for byte (mesh, properties, sketch data,
  STEP) the part with the broken feature, and all that waits for it, SUPPRESSED;
* or it is not, and names the broken feature as the cause.

And nothing lands elsewhere: a later feature changes the body it changes in the
unbroken tree, and no pick lands on another face or edge: each one that resolved
did so on the exact signature or the history name, on the face or edge it resolves
to in the unbroken tree. That is judged by history name, since the broken feature
may be what moved it (a draft), and by position where the body has no name for it.
"""

# reportPrivateUsage: the breakage is injected at the evaluator's own dispatch
# seam, and the picks are watched at the resolvers' one matcher each.
# pyright: reportPrivateUsage=false, reportPrivateImportUsage=false

from __future__ import annotations

import copy
import importlib.util
import json
import random
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from geometry.features import modify
from geometry.features import tree as tree_module
from geometry.features.ref_backfill import ref_names_report
from geometry.features.state import EvaluationState
from geometry.features.tree import (
    TreeEvaluation,
    evaluate_tree,
    reset_rebuild_cache,
    warm_rebuild_cache,
)
from geometry.kernel import edges as edges_module
from geometry.kernel import faces as faces_module
from geometry.kernel.draft import DraftTimeoutError
from geometry.kernel.export import export_step_bytes
from geometry.kernel.name_match import base_face_name
from geometry.kernel.shell import ShellTimeout
from geometry.overlay import evaluate_overlay
from geometry.rebuild_cache import RUNG_SPACING
from loft_wire.features import (
    EvaluatedFeatureInput,
    EvaluateTreeRequest,
    FeatureError,
    FeatureResult,
)
from loft_wire.overlay import OverlayRequest
from loft_wire.ref_names import apply_ref_names

GOLDENS = Path(__file__).resolve().parent.parent / "goldens"

Payload = dict[str, Any]
#: Per feature and stored signature: every certain answer the matchers gave.
Picks = dict[tuple[uuid.UUID, str], set[tuple[str, ...]]]
#: Per feature: the bodies (by the feature that started each) it changed or made,
#: with the volume it left each at.
Acted = dict[uuid.UUID, dict[uuid.UUID, float]]


def _request(payload: Payload) -> EvaluateTreeRequest:
    return EvaluateTreeRequest.model_validate(payload)


def _cold(payload: Payload) -> TreeEvaluation:
    reset_rebuild_cache()
    return evaluate_tree(_request(payload))


def _bytes(evaluation: TreeEvaluation) -> str:
    """The part itself: everything on the result but the features' statuses."""
    return evaluation.result.model_dump_json(
        exclude={"features", "last_good_feature_id"}
    )


def _step(evaluation: TreeEvaluation) -> bytes | None:
    return None if evaluation.body is None else export_step_bytes(evaluation.body)


# --- breaking a feature ---------------------------------------------------------


@contextmanager
def _broken(broken: uuid.UUID, tries: list[uuid.UUID] | None = None) -> Generator[None]:
    """Make *broken* fail after its kernel work, leaving wrecked bodies."""
    dispatch = tree_module._dispatch

    def failing(
        item: EvaluatedFeatureInput, state: EvaluationState
    ) -> FeatureError | None:
        if tries is not None:
            tries.append(item.id)
        error = dispatch(item, state)
        if item.id != broken or error is not None:
            return error
        if item.feature.type in {"sketch", "sketch_3d"}:
            state.solved_sketches.pop(item.id, None)
            state.solved_sketches_3d.pop(item.id, None)
            return FeatureError(code="sketch_unsolvable", message="Broken.")
        if item.feature.type == "datum":
            state.datum_planes.pop(item.id, None)
            return FeatureError(code="datum_edge_unsupported", message="Broken.")
        state.bodies.clear()
        state.topo_names.clear()
        state.active_body_id = None
        return FeatureError(code=f"{item.feature.type}_failed", message="Broken.")

    tree_module._dispatch = failing
    try:
        yield
    finally:
        tree_module._dispatch = dispatch


# --- watching the picks ---------------------------------------------------------


def _rounded(*values: float) -> tuple[str, ...]:
    return tuple(f"{value + 0.0:.4f}" for value in values)


@contextmanager
def _watched(picks: Picks, acted: Acted) -> Generator[None]:
    """Record what every certain match of a feature's own refs landed on, and
    which bodies the feature then changed."""
    dispatch = tree_module._dispatch
    match_faces = faces_module._match_planar_faces
    match_records = faces_module.match_face_records_tiered
    match_edges = edges_module._match_edge_records
    current: list[uuid.UUID] = []

    def note(target: Any, answer: tuple[str, ...]) -> None:
        if current:
            key = (current[-1], target.model_dump_json())
            picks.setdefault(key, set()).add(answer)

    def note_face(target: Any, found: Any) -> Any:
        records, tier = found
        if len(records) == 1 and tier in ("exact", "named"):
            normal, at = records[0].signature.normal, records[0].signature.centroid
            offset = normal.x * at.x + normal.y * at.y + normal.z * at.z
            name = records[0].name
            if name is not None:
                note(target, ("name", base_face_name(str(name))))
            else:
                note(target, ("at", *_rounded(normal.x, normal.y, normal.z, offset)))
        return found

    def note_edge(body: Any, names: Any, target: Any, found: Any) -> Any:
        records, tier = found
        if len(records) == 1 and tier in ("exact", "named"):
            edge = records[0].edge
            pair = edges_module.face_name_pairs(body, [edge], names or [])[0]
            if pair is not None:
                note(target, ("name", *sorted(base_face_name(n) for n in pair)))
            else:
                at = records[0].signature.midpoint
                note(target, ("at", *_rounded(at.x, at.y, at.z)))
        return found

    def watching(
        item: EvaluatedFeatureInput, state: EvaluationState
    ) -> FeatureError | None:
        current.append(item.id)
        before = dict(state.bodies)
        try:
            error = dispatch(item, state)
            if error is None:
                acted[item.id] = {
                    body_id: body.volume
                    for body_id, body in state.bodies.items()
                    if before.get(body_id) is not body
                }
            return error
        finally:
            current.pop()

    tree_module._dispatch = watching
    faces_module._match_planar_faces = lambda b, n, t: note_face(
        t, match_faces(b, n, t)
    )
    faces_module.match_face_records_tiered = lambda r, t: note_face(
        t, match_records(r, t)
    )
    edges_module._match_edge_records = lambda b, r, t, n=None: note_edge(
        b, n, t, match_edges(b, r, t, n)
    )
    try:
        yield
    finally:
        tree_module._dispatch = dispatch
        faces_module._match_planar_faces = match_faces
        faces_module.match_face_records_tiered = match_records
        edges_module._match_edge_records = match_edges


# --- the property ---------------------------------------------------------------


def _suppressing(payload: Payload, ids: set[str]) -> Payload:
    twin = copy.deepcopy(payload)
    for item in twin["features"]:
        if item["id"] in ids:
            item["feature"]["suppressed"] = True
    return twin


def _names_the_cause(result: FeatureResult, broken: uuid.UUID) -> bool:
    return result.error is not None and result.error.upstream_feature_id == broken


def _same_numbers(one: TreeEvaluation, other: TreeEvaluation) -> None:
    assert one.bodies.keys() == other.bodies.keys()
    for body_id, body in one.bodies.items():
        twin = other.bodies[body_id]
        assert body.volume == pytest.approx(twin.volume, rel=1e-9)
        assert body.area == pytest.approx(twin.area, rel=1e-9)
        assert len(body.faces()) == len(twin.faces())


def _check_breaking(
    payload: Payload, index: int, intact: Picks, intact_acted: Acted
) -> tuple[int, int]:
    """Break feature *index* of *payload*; returns (later built, later waiting)."""
    broken = uuid.UUID(payload["features"][index]["id"])
    picks: Picks = {}
    acted: Acted = {}
    tries: list[uuid.UUID] = []
    with _watched(picks, acted), _broken(broken, tries):
        evaluation = _cold(payload)
    results = {r.feature_id: r for r in evaluation.result.features}
    assert [r.feature_id for r in evaluation.result.features] == [
        uuid.UUID(f["id"]) for f in payload["features"]
    ]
    assert results[broken].status == "error"
    assert tries.count(broken) == 1, "a failed feature is never tried twice"
    later = evaluation.result.features[index + 1 :]
    built = [r for r in later if r.status == "ok"]
    unbuilt = [r for r in later if r.status in ("error", "skipped")]
    for result in unbuilt:
        assert _names_the_cause(result, broken), result
        assert (result.status == "skipped") == (
            result.error is not None and result.error.code == "waiting_for_feature"
        )

    # Exactly the part with the broken feature, and what waits for it, suppressed.
    out = {str(broken), *(str(r.feature_id) for r in unbuilt)}
    twin = _cold(_suppressing(payload, out))
    of_twin = {r.feature_id: r for r in twin.result.features}
    for result in built:
        assert of_twin[result.feature_id] == result
    exact = _bytes(evaluation) == _bytes(twin)
    if exact:
        assert _step(evaluation) == _step(twin)
    else:
        # A sealed Shell of some bodies is not byte-reproducible even in a sound
        # tree (docs/BACKLOG.md, SHELL-SEALED-BYTES). Only such a twin is excused,
        # and only from its last digits.
        again = {_bytes(_cold(_suppressing(payload, out))) for _ in range(3)}
        assert len(again | {_bytes(twin)}) > 1, "differs from its suppressed twin"
        _same_numbers(evaluation, twin)

    # No pick moved: certain tiers only, on what the unbroken tree finds.
    for result in built:
        resolved = result.subshape_resolution
        if resolved is not None and payload["features"][index]["feature"][
            "type"
        ] not in ("sketch", "sketch_3d", "datum"):
            assert resolved.durable == 0
            assert resolved.adjacent == 0
    ok = {r.feature_id for r in built}
    for key, answers in picks.items():
        if key[0] in ok and key in intact:
            assert answers <= intact[key], (key, answers, intact[key])

    _check_bodies(payload, out, acted, intact_acted)

    # The cache agrees with the cold pass: resumed whole, and grown from a warm.
    with _broken(broken):
        first = _cold(payload)
        again = evaluate_tree(_request(payload))
        reset_rebuild_cache()
        warm_rebuild_cache(
            _request({**payload, "features": payload["features"][: index + 1]})
        )
        grown = evaluate_tree(_request(payload))
    for other in (first, again, grown):
        assert other.result.features == evaluation.result.features
        if exact:
            assert other.result == evaluation.result
        else:
            _same_numbers(other, evaluation)
    reset_rebuild_cache()
    return len(built), len(unbuilt)


def _check_bodies(payload: Payload, out: set[str], acted: Acted, intact: Acted) -> None:
    """Every feature that built changed the body it changes in the unbroken tree,
    and left it at the same volume where nothing unbuilt had worked on it."""
    touched: set[uuid.UUID] = set()  # bodies the unbuilt features work on
    used_up: set[uuid.UUID] = set()  # ... or combine into another
    for item in payload["features"]:
        feature_id, params = uuid.UUID(item["id"]), item["feature"]["params"]
        if item["id"] in out:
            touched |= intact.get(feature_id, {}).keys()
            if item["feature"]["type"] == "boolean":
                used_up.add(uuid.UUID(params["tool"]["feature_id"]))
            continue
        now, then = acted.get(feature_id, {}), intact.get(feature_id, {})
        if params.get("cut_bodies") == "all":
            # It cuts what is there: also a body that should have been used up.
            assert now.keys() - used_up <= then.keys(), feature_id
            assert then.keys() - now.keys() <= touched, feature_id
        else:
            assert now.keys() == then.keys(), feature_id
        if item["feature"]["type"] == "boolean":
            operands = {uuid.UUID(params[k]["feature_id"]) for k in ("target", "tool")}
            touched |= operands if operands & touched else set()
        for body_id in now.keys() & then.keys() - touched:
            assert now[body_id] == pytest.approx(then[body_id], rel=1e-9), feature_id


def _check_tree(payload: Payload, indices: list[int] | None = None) -> tuple[int, int]:
    intact: Picks = {}
    acted: Acted = {}
    with _watched(intact, acted):
        whole = _cold(payload)
    assert {r.status for r in whole.result.features} <= {"ok", "suppressed"}
    built = waiting = 0
    for index in range(len(payload["features"]) - 1) if indices is None else indices:
        if payload["features"][index]["feature"].get("suppressed"):
            continue
        counts = _check_breaking(payload, index, intact, acted)
        built, waiting = built + counts[0], waiting + counts[1]
    return built, waiting


def _named(payload: Payload) -> Payload:
    """*payload* with every pick that can be named carrying its history name."""
    report = ref_names_report(_request(payload))
    out = copy.deepcopy(payload)
    for item in out["features"]:
        mine = [o for o in report.outcomes if str(o.feature_id) == item["id"]]
        item["feature"]["params"], _ = apply_ref_names(item["feature"]["params"], mine)
    return out


# --- goldens --------------------------------------------------------------------


def _small_goldens() -> list[str]:
    names: list[str] = []
    for path in sorted(GOLDENS.glob("*/model.json")):
        features = json.loads(path.read_text()).get("features")
        refused = (path.parent / "expected.json").read_text().find('"refusals"') >= 0
        if features is not None and 4 <= len(features) <= 9 and not refused:
            names.append(path.parent.name)
    return names


@pytest.mark.parametrize("name", _small_goldens())
def test_breaking_any_feature_of_a_golden(name: str) -> None:
    payload = json.loads((GOLDENS / name / "model.json").read_text())
    _check_tree(_named(payload))


# --- random trees ---------------------------------------------------------------


class _Random:
    """A random part: every pick is read off the overlay, as the app's is."""

    def __init__(self, seed: int) -> None:
        self.rng = random.Random(seed)
        self.features: list[Payload] = []
        self.anchor = ""
        base = self.sketch({"kind": "datum_plane", "plane": "XY"}, 0, 0, 80, 60)
        self.extrude(base, 10)

    def payload(self) -> Payload:
        return {
            "part_id": str(uuid.UUID(int=0xFA11)),
            "tree_version": 1,
            "features": copy.deepcopy(self.features),
            "linear_deflection": 0.1,
        }

    def add(self, kind: str, params: Payload, version: int = 1) -> str:
        feature_id = str(uuid.UUID(int=0xFA11_0000 + len(self.features) + 1))
        feature = {"type": kind, "version": version, "params": params}
        self.features.append({"id": feature_id, "feature": feature})
        if evaluate_tree(_request(self.payload())).result.features[-1].status != "ok":
            self.features.pop()  # a random feature that does not build is no use
            return ""
        if kind not in ("sketch", "datum"):
            self.anchor = feature_id
        return feature_id

    def sketch(self, plane: Payload, x: float, y: float, w: float, h: float) -> str:
        at = [
            (x - w / 2, y - h / 2),
            (x + w / 2, y - h / 2),
            (x + w / 2, y + h / 2),
            (x - w / 2, y + h / 2),
        ]
        lines = [
            {
                "id": f"l{i}",
                "kind": "line",
                "start": {"x": at[i][0], "y": at[i][1]},
                "end": {"x": at[(i + 1) % 4][0], "y": at[(i + 1) % 4][1]},
            }
            for i in range(4)
        ]
        return self.add(
            "sketch", {"plane": plane, "entities": lines, "constraints": []}
        )

    def extrude(self, profile: str, distance: float, **more: Any) -> str:
        if not profile:
            return ""
        params = {
            "profile": {"kind": "feature", "feature_id": profile},
            "distance_mm": distance,
            "operation": "add",
            "direction": "normal",
            **more,
        }
        return self.add("extrude", params)

    def overlay(self) -> Any:
        return evaluate_overlay(OverlayRequest(tree=_request(self.payload())))

    def pick(self, signature: Any, kind: str) -> Payload:
        return {
            "kind": "subshape",
            "feature_id": self.anchor,
            "subshape_type": kind,
            "selector": {
                "selector_version": 1,
                "signature": signature.model_dump(mode="json"),
            },
        }

    def flat_top(self) -> Any:
        faces = [
            f.signature
            for f in self.overlay().faces
            if f.signature is not None
            and f.signature.normal.z > 0.99
            and f.signature.area_mm2 > 60
        ]
        return self.rng.choice(faces)

    def bodies(self) -> list[str]:
        return [str(b) for b in evaluate_tree(_request(self.payload())).bodies]

    def several_bodies_step(self) -> None:
        """A step whose outcome depends on which body is active."""
        rng = self.rng
        x, y, size = rng.uniform(-30, 45), rng.uniform(-20, 20), rng.uniform(6, 16)
        xy: Payload = {"kind": "datum_plane", "plane": "XY"}
        bodies = self.bodies()
        match rng.choice(
            [
                *("block", "scoped", "combine", "again", "single") * 2,
                *("sealed", "active cut", "join", "single"),
            ]
        ):
            case "block":
                self.extrude(self.sketch(xy, x, y, size, size), 14, merge=False)
            case "sealed":
                faces: Payload = {"kind": "faces", "refs": []}
                self.add("shell", {"thickness_mm": 0.5, "faces": faces})
            case "scoped":
                one = {"kind": "feature", "feature_id": rng.choice(bodies)}
                scope = rng.choice(["all", [one]])
                cut = self.sketch(xy, x, y, size / 2, size / 2)
                self.extrude(cut, 30, operation="cut", cut_bodies=scope)
            case "active cut":
                self.extrude(self.sketch(xy, x, y, 60, 2), 30, operation="cut")
            case "join":
                self.extrude(self.sketch(xy, x, y, 60, 3), 16)
            case "combine" if len(bodies) > 1:
                target, tool = rng.sample(bodies, 2)
                self.add(
                    "boolean",
                    {
                        "operation": rng.choice(["union", "subtract"]),
                        "target": {"kind": "feature", "feature_id": target},
                        "tool": {"kind": "feature", "feature_id": tool},
                    },
                )
            case "again":
                made = [
                    f["id"] for f in self.features if f["feature"]["type"] == "extrude"
                ]
                scope = {
                    "kind": "features",
                    "features": [{"kind": "feature", "feature_id": rng.choice(made)}],
                }
                if rng.random() < 0.5:
                    plane = {"kind": "datum_plane", "plane": rng.choice(["YZ", "XZ"])}
                    self.add("mirror", {"plane": plane, "scope": scope})
                else:
                    row = {
                        "kind": "linear",
                        "direction": {"x": 0.0, "y": 1.0, "z": 0.0},
                        "spacing_mm": 5.0,
                        "count": 2,
                    }
                    self.add("pattern", {"pattern": row, "scope": scope})
            case _:
                self.step()

    def step(self) -> None:
        rng = self.rng
        x, y = rng.uniform(-30, 30), rng.uniform(-20, 20)
        size = rng.uniform(5, 14)
        xy: Payload = {"kind": "datum_plane", "plane": "XY"}
        match rng.choice(
            [
                *("boss", "pocket", "hole", "fillet") * 2,
                *("chamfer", "rule", "island", "through", "shell", "pattern", "onto"),
            ]
        ):
            case "boss" | "pocket" as kind:
                face = self.flat_top()
                datum = self.add(
                    "datum",
                    {
                        "kind": "on_face",
                        "face": self.pick(face, "face"),
                        "offset_mm": 0,
                    },
                )
                if datum:
                    plane = {"kind": "feature", "feature_id": datum}
                    cut = {"operation": "cut", "direction": "reverse"}
                    self.extrude(
                        self.sketch(plane, 0, 0, size / 2, size / 2),
                        rng.uniform(2, 6),
                        **(cut if kind == "pocket" else {}),
                    )
            case "hole":
                face = self.flat_top()
                at = face.centroid
                self.add(
                    "hole",
                    {
                        "face": self.pick(face, "face"),
                        "position": {"x": at.x + 1, "y": at.y + 1, "z": at.z},
                        "diameter_mm": rng.uniform(1, 3),
                        "depth": {"kind": "through_all"},
                    },
                )
            case "fillet" | "chamfer" as kind:
                edges = [
                    e.signature
                    for e in self.overlay().edges
                    if e.signature is not None and e.signature.curve == "line"
                ]
                refs = [self.pick(e, "edge") for e in rng.sample(edges, 2)]
                size_key = "radius_mm" if kind == "fillet" else "distance_mm"
                edges_of = {"kind": "edges", "refs": refs}
                self.add(kind, {size_key: rng.uniform(0.3, 1), "edges": edges_of})
            case "rule":
                self.add(
                    "fillet",
                    {
                        "radius_mm": rng.uniform(0.2, 0.6),
                        "edges": {"kind": "axis_parallel", "axis": "Z"},
                    },
                )
            case "island":
                self.extrude(self.sketch(xy, 90 + x, y, size, size), 8, merge=False)
            case "through":
                self.extrude(
                    self.sketch(xy, x, y, size, size),
                    30,
                    operation="cut",
                )
            case "onto":
                self.extrude(self.sketch(xy, x, y, size, size), rng.uniform(11, 20))
            case "shell":
                faces = {"kind": "faces", "refs": [self.pick(self.flat_top(), "face")]}
                self.add("shell", {"thickness_mm": 1.0, "faces": faces})
            case _:
                self.add(
                    "pattern",
                    {
                        "pattern": {
                            "kind": "linear",
                            "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                            "spacing_mm": 7.0,
                            "count": 2,
                        }
                    },
                )


def _random_payload(seed: int, length: int, *, bodies: bool = False) -> Payload:
    tree = _Random(seed)
    for _ in range(length * 4):
        if len(tree.features) >= length:
            break
        if bodies:
            tree.several_bodies_step()
        else:
            tree.step()
    reset_rebuild_cache()
    return tree.payload()


@pytest.mark.parametrize("seed", range(12))
def test_breaking_any_feature_of_a_random_tree(seed: int) -> None:
    payload = _random_payload(seed, 14)
    assert len(payload["features"]) >= 12
    built, _waiting = _check_tree(payload)
    # Not vacuous: the old rule built nothing after a failure.
    assert built > 0


@pytest.mark.parametrize("seed", range(100, 108))
def test_breaking_any_feature_of_a_random_tree_of_several_bodies(seed: int) -> None:
    payload = _named(_random_payload(seed, 14, bodies=True))
    assert len(payload["features"]) >= 12
    built, _waiting = _check_tree(payload)
    assert built > 0


def _island_after_the_plate(last: str) -> Payload:
    """The plate, a separate block, a hole on the plate (which makes the plate
    active again), and then a feature of "the active body"."""
    tree = _Random(0)
    xy: Payload = {"kind": "datum_plane", "plane": "XY"}
    tree.extrude(tree.sketch(xy, 90, 0, 20, 20), 8, merge=False)
    top = max(
        (f.signature for f in tree.overlay().faces if f.signature is not None),
        key=lambda s: (s.normal.z > 0.99, s.area_mm2),
    )
    assert tree.add(
        "hole",
        {
            "face": tree.pick(top, "face"),
            "position": {"x": -20, "y": 0, "z": 10},
            "diameter_mm": 5,
            "depth": {"kind": "through_all"},
        },
    )
    across = tree.sketch(xy, 60, 0, 60, 4) if last != "shell" else ""
    if last == "shell":
        faces: Payload = {"kind": "faces", "refs": []}
        assert tree.add("shell", {"thickness_mm": 1.0, "faces": faces})
    elif last == "cut":
        assert tree.extrude(across, 30, operation="cut")
    else:
        assert tree.extrude(across, 30)
    return _named(tree.payload())


@pytest.mark.parametrize("last", ["shell", "cut", "join"])
def test_the_active_body_is_not_the_one_that_is_left(last: str) -> None:
    """With the plate failed, its hole waits and only the block is there: the
    shell, cut or join after it meant the plate, and must not take the block."""
    payload = _island_after_the_plate(last)
    _check_tree(payload)
    plate = uuid.UUID(payload["features"][1]["id"])
    with _broken(plate):
        result = _cold(payload).result
    assert [f.status for f in result.features[-1:]] == ["skipped"]
    # The block alone: 20 x 20 x 8, by hand.
    assert result.properties is not None
    assert result.properties.volume == pytest.approx(3_200.0, abs=1e-6)
    reset_rebuild_cache()


@pytest.mark.parametrize("operation", ["union", "subtract"])
def test_nothing_lands_on_the_tool_of_a_failed_combine(operation: str) -> None:
    """A hole picked on a face the tool gave the combined body: with the Combine
    failed the tool is still there, but it is not the body the hole was in."""
    tree = _Random(0)
    xy: Payload = {"kind": "datum_plane", "plane": "XY"}
    plate = tree.features[1]["id"]
    block = tree.extrude(tree.sketch(xy, 0, 0, 20, 20), 6, merge=False)
    if operation == "union":
        block = tree.extrude(tree.sketch(xy, 30, 0, 40, 20), 25, merge=False)
    ref = {"kind": "feature", "feature_id": plate}
    combine = tree.add(
        "boolean",
        {
            "operation": operation,
            "target": ref,
            "tool": {"kind": "feature", "feature_id": block},
        },
    )
    height = 25.0 if operation == "union" else 6.0
    face = next(
        f.signature
        for f in tree.overlay().faces
        if f.signature is not None
        and abs(f.signature.normal.z) > 0.99
        and abs(f.signature.centroid.z - height) < 1e-6
    )
    at = face.centroid
    assert tree.add(
        "hole",
        {
            "face": tree.pick(face, "face"),
            "position": {"x": at.x, "y": at.y, "z": at.z},
            "diameter_mm": 3,
            "depth": {"kind": "blind", "depth_mm": 2},
        },
    )
    payload = _named(tree.payload())
    _check_tree(payload)
    with _broken(uuid.UUID(combine)):
        hole = _cold(payload).result.features[-1]
    assert hole.status == "skipped"
    assert hole.error is not None
    assert str(hole.error.upstream_feature_id) == combine
    reset_rebuild_cache()


# --- features that search the body -------------------------------------------------


def _plate_then(*later: tuple[str, Payload]) -> Payload:
    """An 80 x 60 x 10 plate, a boss on it, then *later* features."""
    tree = _Random(0)
    tree.extrude(tree.sketch({"kind": "datum_plane", "plane": "XY"}, 10, 0, 20, 20), 25)
    for kind, params in later:
        assert tree.add(kind, params), kind
    return tree.payload()


@pytest.mark.parametrize(
    ("kind", "params"),
    [
        ("fillet", {"radius_mm": 1.0, "edges": {"kind": "all_edges"}}),
        ("fillet", {"radius_mm": 1.0, "edges": {"kind": "axis_parallel", "axis": "Z"}}),
        ("chamfer", {"distance_mm": 1.0, "edges": {"kind": "all_edges"}}),
        (
            "pattern",
            {
                "pattern": {
                    "kind": "linear",
                    "direction": {"x": 1.0, "y": 0.0, "z": 0.0},
                    "spacing_mm": 70.0,
                    "count": 2,
                }
            },
        ),
    ],
)
def test_a_feature_that_searches_the_body_waits(kind: str, params: Payload) -> None:
    """A rule or a whole-body copy would find other edges or another shape on a
    body the boss is missing from, and nothing about it would look wrong."""
    payload = _plate_then((kind, params))
    boss = uuid.UUID(payload["features"][3]["id"])
    with _broken(boss):
        result = _cold(payload).result
    waiting = result.features[-1]
    assert waiting.status == "skipped"
    assert waiting.error is not None
    assert waiting.error.code == "waiting_for_feature"
    assert waiting.error.upstream_feature_id == boss
    # The plate alone: 80 x 60 x 10, by hand.
    assert result.properties is not None
    assert result.properties.volume == pytest.approx(48_000.0, abs=1e-6)
    reset_rebuild_cache()


def test_a_cut_does_not_fall_on_the_body_left_active() -> None:
    """Plate, then a separate block that fails, then a cut of "the active body",
    which was the block: it must not cut the plate instead."""
    tree = _Random(0)
    xy = {"kind": "datum_plane", "plane": "XY"}
    block = tree.extrude(tree.sketch(xy, 30, 0, 40, 40), 30, merge=False)
    tree.extrude(tree.sketch(xy, 30, 0, 5, 5), 40, operation="cut")
    payload = tree.payload()
    with _broken(uuid.UUID(block)):
        result = _cold(payload).result
    cut = result.features[-1]
    assert cut.status == "skipped"
    assert cut.error is not None
    assert str(cut.error.upstream_feature_id) == block
    assert result.properties is not None
    assert result.properties.volume == pytest.approx(48_000.0, abs=1e-6)
    reset_rebuild_cache()


# --- a long tree: the replay starts from a ladder rung ----------------------------


def test_a_failure_past_a_rung_replays_from_it() -> None:
    """In a tree longer than the rung spacing the clean state is a cached fork,
    not a rebuild from nothing. The part must not be able to tell."""
    path = Path(__file__).resolve().parent / "_big_part_builders.py"
    spec = importlib.util.spec_from_file_location("_big_part_builders", path)
    assert spec is not None and spec.loader is not None
    builders = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(builders)
    payload = builders.housing_tree(2 * RUNG_SPACING + 6)
    cuts = [
        i
        for i, item in enumerate(payload["features"])
        if i > RUNG_SPACING and item["feature"]["type"] in ("extrude", "hole")
    ]
    built, _ = _check_tree(payload, [cuts[0], cuts[-2]])
    assert built > 0


def test_a_failure_that_may_not_repeat_is_not_cached() -> None:
    """A time limit is not a property of the tree: built again, it is tried again."""
    payload = _random_payload(3, 6)
    broken = uuid.UUID(payload["features"][1]["id"])
    dispatch = tree_module._dispatch
    seen: list[uuid.UUID] = []

    def timing_out(
        item: EvaluatedFeatureInput, state: EvaluationState
    ) -> FeatureError | None:
        seen.append(item.id)
        if item.id == broken:
            state.failure_may_not_repeat = True
            return FeatureError(code="fillet_failed", message="Too slow.")
        return dispatch(item, state)

    reset_rebuild_cache()
    tree_module._dispatch = timing_out
    try:
        first = evaluate_tree(_request(payload)).result
        again = evaluate_tree(_request(payload)).result
    finally:
        tree_module._dispatch = dispatch
    assert first == again
    assert seen.count(broken) == 2
    healed = evaluate_tree(_request(payload)).result
    assert {f.status for f in healed.features} == {"ok"}
    reset_rebuild_cache()


@pytest.mark.parametrize(
    ("operation", "kernel_call", "error"),
    [
        ("shell", "shell_body", ShellTimeout),
        ("draft", "draft_body", DraftTimeoutError),
    ],
)
def test_a_shell_or_draft_that_ran_out_of_time_is_tried_again(
    operation: str,
    kernel_call: str,
    error: type[Exception],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The kernel's own time limits, not a stand-in for them."""
    tree = _Random(0)
    if operation == "shell":
        opened = {"kind": "faces", "refs": [tree.pick(tree.flat_top(), "face")]}
        tree.add("shell", {"thickness_mm": 1.0, "faces": opened})
    else:
        side = next(
            f.signature
            for f in tree.overlay().faces
            if f.signature.surface == "plane" and abs(f.signature.normal.x) > 0.9
        )
        walls = {"kind": "faces", "refs": [tree.pick(side, "face")]}
        base = {"kind": "datum", "base": "XY", "offset_mm": 0.0, "flip": False}
        tree.add("draft", {"angle_deg": 3.0, "neutral_plane": base, "faces": walls})
    payload = tree.payload()
    assert payload["features"][-1]["feature"]["type"] == operation

    def too_slow(*_args: object, **_kwargs: object) -> object:
        raise error("It took too long.")

    reset_rebuild_cache()
    with monkeypatch.context() as patched:
        patched.setattr(modify, kernel_call, too_slow)
        late = evaluate_tree(_request(payload)).result
    assert late.features[-1].status == "error"
    assert evaluate_tree(_request(payload)).result.features[-1].status == "ok"
    reset_rebuild_cache()
