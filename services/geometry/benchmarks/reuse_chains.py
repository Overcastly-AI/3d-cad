"""PROTOTYPE: chains of edits, each build starting from the last reused one, against
a cold build of the same tree (RESEARCH 15f).

    python services/geometry/benchmarks/reuse_chains.py chains 6 20270401
    python services/geometry/benchmarks/reuse_chains.py times
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false
# pyright: reportPrivateUsage=false

import copy
import json
import os
import random
import re
import struct
import sys
import time
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
from build123d import Face, Wire
from geometry.features import tree as tree_module
from geometry.features.tree import TreeEvaluation, evaluate_tree
from geometry.kernel import faces as faces_module
from geometry.kernel.export import export_step_bytes
from geometry.kernel.healing import body_is_valid
from geometry.kernel.local_boolean import faces_of
from geometry.rebuild_cache import PrefixCache
from loft_wire.features import EvaluateTreeRequest
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from reuse_carry import Carrier
from reuse_later_features import (
    _median,
    _scaled,
    _unsigned,
    face_bits,
    kept_bits,
    random_edit,
    surface_form,
)
from reuse_parts import Tree, gearbox, half, housing, two_bodies


def _region_of_a_copy(wire: Wire) -> Face | None:
    """What :func:`geometry.kernel.faces._region_of_wire` gives, and the wire left as
    it is. ``Face(wire)`` raises the tolerances of the wire's edges, so LOOKING for a
    pick changes every face looked at, and a carried feature does not look again."""
    return _region_of_wire(Wire(BRepBuilderAPI_Copy(wire.wrapped, True, False).Shape()))


_region_of_wire = faces_module._region_of_wire
faces_module._region_of_wire = _region_of_a_copy


def _request(tree: Tree) -> EvaluateTreeRequest:
    return EvaluateTreeRequest.model_validate(tree)


def _cache() -> Any:
    held = tree_module._REBUILD_CACHE
    return PrefixCache(held._capacity)


def cold(tree: Tree) -> TreeEvaluation:
    """*tree* built with an empty cache of its own, and nothing carried."""
    held, tree_module._REBUILD_CACHE = tree_module._REBUILD_CACHE, _cache()
    try:
        return evaluate_tree(_request(tree))
    finally:
        tree_module._REBUILD_CACHE = held


def _unsigned_mesh(glb: bytes | None) -> Any:
    """*glb* with ``-0.0`` as ``0.0``: a fillet rewrites one as the other in the faces
    it does not touch, and that reaches a few coordinates of the mesh."""
    if glb is None:
        return None
    size = struct.unpack("<I", glb[12:16])[0]
    told, data = json.loads(glb[20 : 20 + size]), glb[28 + size :]
    values: list[bytes] = []
    for one in told["accessors"]:
        view = told["bufferViews"][one["bufferView"]]
        start = view.get("byteOffset", 0) + one.get("byteOffset", 0)
        kind = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[one["componentType"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[one["type"]]
        read = np.frombuffer(data, kind, one["count"] * width, start)
        values.append((read + read.dtype.type(0)).tobytes())
    return told, values


def _named(made: TreeEvaluation) -> Any:
    out: list[Any] = []
    for key, body in made.bodies.items():
        names = made.topo_names[key]
        for face in faces_of(body.wrapped):
            entry = names._lookup(face)
            other = None if names.copies is None else names.copies._lookup(face)
            out.append(
                [
                    e and (e.name, e.base, sorted(e.aliases), sorted(e.past))
                    for e in (entry, other)
                ]
            )
    return out


def _parts(made: TreeEvaluation) -> dict[str, Callable[[], Any]]:
    """All that is compared, each asked for only when it is."""

    def faces() -> list[Any]:
        return [f for b in made.bodies.values() for f in faces_of(b.wrapped)]

    report = made.result.model_dump(mode="json", exclude={"mesh_glb_id"})
    return {
        "mesh": lambda: _unsigned_mesh(made.glb),
        "report": lambda: report,
        "surfaces and edges": lambda: [face_bits(f) for f in faces()],
        "tolerances and 2D curves": lambda: [kept_bits(f) for f in faces()],
        # OCCT reads a face's tolerance of 0 as 1e-7, and a fillet writes 0.
        "surface forms": lambda: [
            re.sub(r"(?m)^([01])  0 ", r"\1  1e-07 ", surface_form(f)) for f in faces()
        ],
        "names": lambda: _named(made),
        "owners": made.face_owners,
        "pick outcomes": lambda: {
            str(k): repr(v) for k, v in made.ref_outcomes.items()
        },
        "kind of body": lambda: [type(b).__name__ for b in made.bodies.values()],
        "step": lambda: (
            None if made.body is None else _unsigned(export_step_bytes(made.body))
        ),
    }


def differences(ours: TreeEvaluation, theirs: TreeEvaluation) -> list[str]:
    a, b = _parts(ours), _parts(theirs)
    bad: list[str] = []
    for name in a:
        x, y = a[name](), b[name]()
        if x != y:
            bad.append(name)
            if isinstance(x, list) and len(x) == len(y):
                at = [i for i, (p, q) in enumerate(zip(x, y, strict=True)) if p != q]
                print("  ", name, "differ at", at[:20], flush=True)
                if name.startswith("tol"):
                    for (c, p), (_, q) in zip(x[at[0]], y[at[0]], strict=False):
                        if p != q:
                            print(
                                "    ",
                                c[1][:3],
                                [t for t in zip(p, q, strict=False) if t[0] != t[1]],
                            )
    if not all(body_is_valid(body) for body in ours.bodies.values()):
        bad.append("not valid")
    return bad


# --- Edits -----------------------------------------------------------------------


def _suppress(tree: Tree, rng: random.Random) -> tuple[Tree, str]:
    edited = copy.deepcopy(tree)
    at = rng.randrange(len(tree["features"]) // 6, len(tree["features"]) * 2 // 3)
    feature = edited["features"][at]["feature"]
    feature["suppressed"] = not feature.get("suppressed", False)
    return edited, f"suppress {at} {feature['suppressed']}"


def _names(value: Any, found: set[str]) -> set[str]:
    if isinstance(value, dict):
        for inner in value.values():
            _names(inner, found)
    elif isinstance(value, list):
        for inner in value:
            _names(inner, found)
    elif isinstance(value, str):
        found.add(value)
    return found


def _reorder(tree: Tree, rng: random.Random) -> tuple[Tree, str]:
    """One feature a few places later, past none that names it."""
    edited = copy.deepcopy(tree)
    features = edited["features"]
    while True:
        at = rng.randrange(2, len(features) * 2 // 3)
        item, to = features[at], at
        while to + 1 < len(features) and to < at + 6:
            if item["id"] in _names(features[to + 1]["feature"], set()):
                break
            to += 1
        if to > at:
            to = rng.randrange(at + 1, to + 1)
            features.insert(to, features.pop(at))
            return edited, f"reorder {at} to {to}"


def _fail(tree: Tree, rng: random.Random) -> tuple[Tree, str]:
    """A size that cannot be built: a round or a hole far too large."""
    edited = copy.deepcopy(tree)
    order = list(range(3, len(tree["features"]) * 3 // 4))
    rng.shuffle(order)
    for at in order:
        feature = edited["features"][at]["feature"]
        key = {"fillet": "radius_mm", "hole": "diameter_mm"}.get(feature["type"])
        if key is not None:
            feature["params"][key] = 0.001 if key == "diameter_mm" else 900.0
            return edited, f"broken {at} {feature['type']}"
        if feature["type"] == "sketch":
            feature["params"]["entities"] = feature["params"]["entities"][:1]
            if feature["params"]["entities"][0]["kind"] == "line":
                return edited, f"broken {at} sketch"
    raise AssertionError("nothing to break")


def _with_picks(made: TreeEvaluation, tree: Tree, rng: random.Random) -> Tree | None:
    """*tree* and a hole on a face of *made* picked now, as the viewport would."""
    from geometry.kernel.faces import planar_faces

    body_id = made.active_body_id
    if body_id is None:
        return None
    body = made.bodies[body_id]
    names = made.topo_names[body_id].face_names(body)
    found = [r for r in planar_faces(body, names) if r.signature.area_mm2 > 60]
    record = rng.choice(found)
    signature = record.signature.model_dump(mode="json")
    more = copy.deepcopy(tree)
    ids = [i["id"] for i in tree["features"]]
    more["features"].append(
        {
            "id": "00000000-0000-4000-8000-0000000000ff",
            "feature": {
                "type": "hole",
                "version": 1,
                "params": {
                    "face": {
                        "kind": "subshape",
                        "feature_id": ids[-1],
                        "subshape_type": "face",
                        "selector": {"selector_version": 1, "signature": signature},
                    },
                    "position": signature["centroid"],
                    "diameter_mm": 1.5,
                    "depth": {"kind": "blind", "depth_mm": 1.0},
                },
            },
        }
    )
    return more


def _note_story(story: list[Tree | None], name: str) -> None:
    """Keep the trees of a wrong chain, and say whether resuming alone, with nothing
    carried, is as wrong."""
    print("  with nothing carried:", replay(story, carrying=False), flush=True)
    folder = os.environ.get("REUSE_STORIES")
    if folder:
        file = Path(folder) / f"{name.replace(' ', '-')}.json"
        file.write_text(json.dumps(story))


def replay(story: list[Tree | None], *, carrying: bool) -> list[str]:
    """The differences of the last of *story*'s builds; ``None`` is a
    restart, and an empty one the loss of the checkpoints."""
    tree_module._REBUILD_CACHE, carrier = _cache(), Carrier()
    carrier.enabled = carrying
    for tree in story[:-1]:
        if tree is None:
            tree_module._REBUILD_CACHE, carrier = _cache(), Carrier()
            carrier.enabled = carrying
        elif not tree:
            tree_module._REBUILD_CACHE = _cache()
        else:
            made = carrier.build(_request(tree))
            differences(made, made)
            del made
    last = story[-1]
    assert last is not None
    return differences(carrier.build(_request(last)), cold(last))


def chains(count: int, seed: int, only: str = "") -> int:
    parts = {
        "gearbox": gearbox(),
        "two bodies": two_bodies(),
        "tray": housing(60),
        "half": half(),
    }
    wrong = 0
    grand: Counter[str] = Counter()
    for number in range(count):
        name = only or list(parts)[number % len(parts)]
        rng = random.Random(seed + number)
        tree = parts[name]
        carrier = Carrier()
        tree_module._REBUILD_CACHE = _cache()
        carrier.build(_request(tree))
        story: list[Tree | None] = [tree]
        undo: list[Tree] = []
        redo: list[Tree] = []
        steps = rng.randrange(10, 21)
        restart, broken_at = steps // 2, -1
        usual, hurt = 99, False
        total: Counter[str] = Counter()
        for step in range(steps):
            roll = rng.random()
            before = tree
            if broken_at == step - 1 and undo:
                redo.append(tree)
                tree, what = undo.pop(), "healed"
                before = None
            elif undo and roll < (0.75 if hurt else 0.12):
                redo.append(tree)
                tree, what = undo.pop(), "undo"
                before = None
            elif redo and roll < 0.24:
                undo.append(tree)
                tree, what = redo.pop(), "redo"
                before = None
            elif roll < 0.32:
                tree, what = _suppress(tree, rng)
            elif roll < 0.42:
                tree, what = _reorder(tree, rng)
            elif roll < 0.48:
                (tree, what), broken_at = _fail(tree, rng), step
            else:
                tree, at, more = random_edit(tree, rng)
                what = f"{at} {tree['features'][at]['feature']['type']}: {more}"
            if before is not None:
                undo.append(before)
                redo.clear()
            if step == restart:
                carrier = Carrier()
                tree_module._REBUILD_CACHE = _cache()
                what += " (worker restarted)"
                story.append(None)
            story.append(tree)
            if rng.random() < 0.2:
                # Its checkpoints went for another part; what it kept did not.
                tree_module._REBUILD_CACHE = _cache()
                what += " (checkpoints gone)"
                story.insert(-1, {})
            carrier.counts.clear()
            ours = carrier.build(_request(tree))
            theirs = cold(tree)
            bad = differences(ours, theirs)
            total.update(carrier.counts)
            line = f"{name} chain {number} step {step} {what}"
            failed = sum(r.status == "error" for r in theirs.result.features)
            print(
                f"{line}: reused {carrier.counts['reused']}, failed {failed}",
                flush=True,
            )
            usual, hurt = min(usual, failed), failed > min(usual, failed)
            if bad:
                wrong += 1
                print("WRONG", line, bad, flush=True)
                _note_story(story, f"{name} {number} {step}")
            del ours
            if step % 4 == 3 or step == steps - 1:
                picked = _with_picks(theirs, tree, rng)
                if picked is not None:
                    bad = differences(carrier.build(_request(picked)), cold(picked))
                    if bad:
                        wrong += 1
                        print("WRONG after a pick", line, bad, flush=True)
                        _note_story([*story, picked], f"{name} {number} {step} pick")
                    story.append(picked)
            del theirs
            if bad:
                break
        grand.update({f"{name}: {key}": value for key, value in total.items()})
    for key, value in grand.most_common():
        print(f"    {value:5d} {key}")
    print("wrong:", wrong)
    return wrong


def times(rounds: int = 3) -> None:
    """CPU seconds of an early edit with and without carrying, taking turns."""
    tray, box = housing(200), gearbox()
    boss = copy.deepcopy(box)
    boss["features"][8]["feature"]["params"]["entities"][0]["radius"] *= 0.98
    for name, tree, edited in (
        ("tray, hole 3% smaller", tray, _scaled(tray, 8, "diameter_mm", 0.97)),
        ("gearbox, first boss smaller", box, boss),
    ):
        rows: list[tuple[float, float, float, float]] = []
        for _ in range(rounds):
            row: list[float] = []
            for carrying in (False, True):
                tree_module._REBUILD_CACHE = _cache()
                carrier = Carrier()
                build = carrier.build if carrying else evaluate_tree
                for one in (tree, edited):
                    request = _request(one)
                    carrier.counts.clear()
                    carrier.spent.clear()
                    start = time.process_time()
                    made = build(request)
                    row.append(time.process_time() - start)
                    del made
                if carrying:
                    print(dict(carrier.counts), dict(carrier.spent), flush=True)
            rows.append((row[0], row[1], row[2], row[3]))
        first, edit, first_c, edit_c = (_median([r[i] for r in rows]) for i in range(4))
        print(
            f"{name}: opening {first:.2f} s, carrying {first_c:.2f}; edit {edit:.2f}, "
            f"carrying {edit_c:.2f}",
            flush=True,
        )


def main() -> int:
    match sys.argv[1:]:
        case ["chains", count, seed, *only]:
            return 1 if chains(int(count), int(seed), *only) else 0
        case ["times"]:
            times()
        case _:
            print(__doc__)
    return 0


if __name__ == "__main__":
    sys.exit(main())
