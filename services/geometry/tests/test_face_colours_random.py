"""APPEARANCE-PER-FACE under random edits: no colour ever lands on a wrong face.

Faces are coloured on two blocks with slots and pockets cut through both, a union
of the two, and swept bodies, which are
then moved, resized, inserted, reordered, suppressed, deleted and copied, all on
one coarse grid, so that features keep landing exactly where others were. What
made each face is worked out from the features' own dimensions, never from a
name, and every colour that is shown must lie on a face its feature made, on the
body it was put on.
"""

import importlib.util
import json
import random
import uuid
from dataclasses import dataclass, replace
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from geometry.appearance import place, resolve_appearances
from geometry.features import TreeEvaluation, evaluate_tree
from loft_wire.appearance_resolve import ResolveAppearancesRequest
from loft_wire.face_appearances import FaceAppearance, remap_face_appearances
from loft_wire.features import EvaluateTreeRequest

_BUILDER = Path(__file__).resolve().parent / "_colour_builder.py"


def _load_builder() -> ModuleType:
    spec = importlib.util.spec_from_file_location("_colour_builder", _BUILDER)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = _load_builder()

#: What made a face: the operation, which of its faces, and on which block.
Maker = tuple[str, str, str]
Box = tuple[tuple[float, float], tuple[float, float], tuple[float, float]]


@dataclass(frozen=True)
class Op:
    """A block, slot, pocket or swept body: a rectangle on XY, taken up in Z. A
    join makes the two blocks, which stand clear of each other, one body."""

    id: str
    kind: str
    x: float
    y: float
    w: float
    d: float
    suppressed: bool = False
    blocks: tuple[str, str] = ("", "")

    @property
    def box(self) -> Box:
        height = {"block": 10.0, "slot": 5.0, "pocket": 10.0, "sweep": 20.0}[self.kind]
        return (self.x, self.x + self.w), (self.y, self.y + self.d), (0.0, height)

    def features(self) -> list[dict[str, Any]]:
        if self.kind == "join":
            target, tool = (
                {"kind": "feature", "feature_id": block} for block in self.blocks
            )
            union: dict[str, Any] = {"operation": "union", "target": target}
            union |= {"tool": tool, "allow_disjoint": True}
            made = {"type": "boolean", "version": 1, "params": union}
            return [{"id": self.id, "feature": made}]
        (x0, x1), (y0, y1), (_, height) = self.box
        ids = [str(uuid.uuid5(uuid.UUID(self.id), part)) for part in "sp"]
        sketch = {**B.rect(1, x0, y0, x1, y1), "id": ids[0]}
        profile = {"kind": "feature", "feature_id": ids[0]}
        if self.kind == "sweep":
            path = B.rect(1, x0, 0, x1, 0)
            path["id"] = ids[1]
            path["feature"]["params"]["plane"]["plane"] = "XZ"
            path["feature"]["params"]["entities"] = [
                {
                    "id": "p1",
                    "kind": "line",
                    "start": {"x": x0, "y": 0},
                    "end": {"x": x0, "y": height},
                }
            ]
            params = {
                "profile": profile,
                "path": {"kind": "feature", "feature_id": ids[1]},
                "operation": "add",
                "merge": False,
            }
            made = {"type": "sweep", "version": 1, "params": params}
            return [sketch, path, {"id": self.id, "feature": made}]
        cut = self.kind != "block"
        made = B.extrude(
            2,
            1,
            height,
            "cut" if cut else "add",
            **({"cut_bodies": "all"} if cut else {"merge": False}),
        )
        made["id"] = self.id
        made["feature"]["params"]["profile"] = profile
        return [sketch, made]

    def makes(self, face: Box) -> set[str]:
        """Which of this operation's faces *face* is, or is a part of: the two
        lie in one plane and overlap there. (A face joined from two operations'
        is larger than either's own.)"""
        out: set[str] = set()
        if self.kind == "join":
            return out
        for axis, (a, b) in enumerate(face):
            others = [i for i in range(3) if i != axis]
            if b - a > 1e-6 or not all(
                min(face[i][1], self.box[i][1]) - max(face[i][0], self.box[i][0]) > 1e-6
                for i in others
            ):
                continue
            out |= {
                f"{'xyz'[axis]}{end}"
                for end, at in enumerate(self.box[axis])
                if abs(a - at) < 1e-6
            }
        return out


def _tree(ops: list[Op]) -> dict[str, Any]:
    return B.tree([f for op in ops if not op.suppressed for f in op.features()])


def _evaluate(ops: list[Op]) -> TreeEvaluation | None:
    made = evaluate_tree(EvaluateTreeRequest.model_validate(_tree(ops)))
    whole = made.body is not None and all(
        feature.status == "ok" for feature in made.result.features
    )
    return made if whole else None


def _makers(evaluation: TreeEvaluation, ops: list[Op]) -> list[set[Maker]]:
    assert evaluation.body is not None
    live = [op for op in ops if not op.suppressed]
    join = next((i for i, op in enumerate(live) if op.kind == "join"), len(live))
    found: list[tuple[list[tuple[str, str, bool]], str]] = []
    for face in evaluation.body.faces():
        box = face.bounding_box()
        spans = tuple(
            (getattr(box.min, axis), getattr(box.max, axis)) for axis in "XYZ"
        )
        sides = [
            (op.id, side, i > join)
            for i, op in enumerate(live)
            for side in op.makes(spans)  # pyright: ignore[reportArgumentType]
        ]
        found.append((sides, "near" if box.center().Y < 50 else "far"))
    blocks: dict[tuple[str, str, bool], set[str]] = {}
    for sides, block in found:
        for side in sides:
            blocks.setdefault(side, set()).add(block)
    out: list[set[Maker]] = []
    for sides, block in found:
        made: set[Maker] = set()
        for op, side, joined in sides:
            if not joined:
                made.add((op, side, block))
            elif len(blocks[op, side, joined]) == 2:
                made.add((op, side, f"joined {block}"))
            else:  # one body, and its only such face: it may move across
                made |= {(op, side, "joined near"), (op, side, "joined far")}
        out.append(made)
    return out


_EDITS = (
    "insert",
    "move",
    "move",
    "resize",
    "swap",
    "reorder",
    "suppress",
    "delete",
    "block",
)


class _Part:
    def __init__(self, seed: int) -> None:
        self.rng = random.Random(seed)
        self.minted = 0
        self.ops = [
            Op(self.new_id(), "block", 0, 0, 80, 40),
            Op(self.new_id(), "block", 0, 60, 80, 40),
        ]
        #: Each stored colour, and what made the face it was put on.
        self.stored: list[tuple[FaceAppearance, set[Maker]]] = []

    def new_id(self) -> str:
        self.minted += 1
        return str(uuid.UUID(int=self.rng.getrandbits(100) << 16 | self.minted))

    def new_op(self) -> Op:
        rng = self.rng
        kind = rng.choice(["slot", "pocket", "sweep", "sweep", "join"])
        if kind == "join" and all(op.kind != "join" for op in self.ops):
            blocks = (self.ops[0].id, self.ops[1].id)
            return Op(self.new_id(), kind, 0, 0, 0, 0, blocks=blocks)
        if kind == "join":
            kind = "slot"
        x = 10.0 * rng.randrange(0, 8)
        if kind == "slot":
            return Op(self.new_id(), kind, x, -10, 10, 120)
        y = 10.0 * rng.choice([1, 2, 7, 8]) if kind == "pocket" else 120.0
        return Op(self.new_id(), kind, x, y, 10, 10)

    def edited(self) -> list[Op]:
        """The operations after one random edit; the blocks stay first."""
        rng, ops = self.rng, list(self.ops)
        kind = rng.choice(_EDITS)
        at = rng.randrange(2, len(ops)) if len(ops) > 2 else None
        if kind == "block":
            shift, width = 10.0 * rng.randrange(-2, 3), rng.choice([60.0, 80.0, 100.0])
            block = rng.randrange(2)
            ops[block] = replace(ops[block], x=ops[block].x + shift, w=width)
        elif kind == "insert" or at is None:
            ops.insert(rng.randrange(2, len(ops) + 1), self.new_op())
        elif kind == "move":
            ops[at] = replace(ops[at], x=ops[at].x + 10.0 * rng.choice([-2, -1, 1, 2]))
        elif kind == "resize":
            ops[at] = replace(ops[at], w=rng.choice([10.0, 20.0]))
        elif kind == "swap":
            other = rng.randrange(2, len(ops))
            here, there = ops[at], ops[other]
            ops[at], ops[other] = replace(here, x=there.x), replace(there, x=here.x)
        elif kind == "reorder":
            tail = ops[2:]
            rng.shuffle(tail)
            ops = [*ops[:2], *tail]
        elif kind == "suppress":
            ops[at] = replace(ops[at], suppressed=not ops[at].suppressed)
        else:
            del ops[at]
        return ops

    def paint(self, evaluation: TreeEvaluation) -> None:
        """Colour one face, as the panel does."""
        faces = resolve_appearances(
            ResolveAppearancesRequest.model_validate(
                {"tree": _tree(self.ops), "with_faces": True}
            )
        ).faces
        index = self.rng.randrange(len(faces))
        face = faces[index]
        if face is None:
            return
        at = (face.base_feature_id, face.topo_name)
        if any((e.base_feature_id, e.topo_name) == at for e, _ in self.stored):
            return
        made = _makers(evaluation, self.ops)[index]
        assert made, "the test does not know what made this face"
        color = f"#{len(self.stored):06x}"
        entry = FaceAppearance(**face.model_dump(), finish="custom", color=color)
        [placed] = place(evaluation, [], [entry]).entries
        assert placed.faces == [index]
        self.stored.append((entry, made))

    def copy(self) -> None:
        """Go on with a copy of the part: every id is new."""
        old = {f["id"] for op in self.ops for f in op.features()}
        ids = {op.id: self.new_id() for op in self.ops}
        blocks = (ids[self.ops[0].id], ids[self.ops[1].id])
        ops = [replace(op, id=ids[op.id], blocks=blocks) for op in self.ops]
        mapping = {
            a["id"]: b["id"]
            for one, two in zip(self.ops, ops, strict=True)
            for a, b in zip(one.features(), two.features(), strict=True)
        }
        assert set(mapping) == old
        moved = remap_face_appearances(
            [entry.model_dump(mode="json") for entry, _ in self.stored], mapping
        )
        self.stored = [
            (
                FaceAppearance.model_validate(entry),
                {(ids.get(o, o), s, b) for o, s, b in made},
            )
            for entry, (_, made) in zip(moved or [], self.stored, strict=True)
        ]
        self.ops = ops

    def check(self, evaluation: TreeEvaluation) -> tuple[int, int]:
        """Every shown colour lies on a face its feature made. Returns how many
        entries are shown, and how many are not."""
        makers = _makers(evaluation, self.ops)
        entries = [entry for entry, _ in self.stored]
        shown = 0
        placed = place(evaluation, [], entries).entries
        for (entry, made), found in zip(self.stored, placed, strict=True):
            shown += bool(found.faces)
            for face in found.faces:
                assert makers[face] & made, (
                    entry.topo_name,
                    made,
                    makers[face],
                    json.dumps([op.__dict__ for op in self.ops]),
                )
        return shown, len(entries) - shown


@pytest.mark.parametrize("seed", range(10))
def test_no_edit_puts_a_colour_on_a_face_its_feature_did_not_make(seed: int) -> None:
    part = _Part(seed)
    for _ in range(4):
        part.ops.append(part.new_op())
    while (evaluation := _evaluate(part.ops)) is None:
        part.ops = [*part.ops[:2], *(part.new_op() for _ in range(4))]
    shown = hidden = joined = 0
    for step in range(16):
        for _ in range(3):
            part.paint(evaluation)
        before = part.ops
        part.ops = part.edited()
        after = _evaluate(part.ops)
        if after is None:
            part.ops = before
            continue
        if step % 5 == 4:
            counts = part.check(after)
            part.copy()
            copied = _evaluate(part.ops)
            assert copied is not None
            # The copy shows exactly what the part did.
            assert part.check(copied) == counts
            after = copied
        evaluation = after
        joined += len(evaluation.result.bodies) < 2 + sum(
            op.kind == "sweep" and not op.suppressed for op in part.ops
        )
        now = part.check(evaluation)
        shown, hidden = shown + now[0], hidden + now[1]
    # The edits both keep colours and lose some.
    assert shown > 40 and hidden > 5, (shown, hidden)
