"""The shape before a step of the timeline, and what the step added and cut.

:func:`shape_of_step` is the whole job, from the request to the wire: the cache, the
replay (:mod:`geometry.features.step_bodies`, in this process and stopped between
features) and the meshes and booleans (:mod:`geometry.kernel.step_pieces`, in a child
that can be killed). :mod:`geometry.step_shape_api` decides WHEN it may run.

CACHED BY CONTENT. The key is the features up to and with the step, where it starts
and the mesh setting, so an edit spoils the steps from it on and nothing before, and
an undo finds what it had. The answer is held here and its meshes in the mesh store;
one whose mesh has gone is made again. The bodies of the last few steps are held too,
as bytes: a long part's second question, for the solids, then needs no replay.
"""

import hashlib
import threading
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import Final, Literal

from loft_wire.features import EvaluateTreeRequest
from loft_wire.step_shapes import (
    STEP_SHAPE_SOLIDS_AT_ONCE,
    StepShape,
    StepShapeRequest,
)

from geometry.drawing_store import ARTIFACT_REVISION
from geometry.features.step_bodies import ReplayedStep, StepStatus, replay_step
from geometry.features.tree import features_have_twist
from geometry.kernel.step_pieces import mesh_step
from geometry.mesh_store import fetch_mesh_glb, store_side_mesh
from geometry.rebuild_cache import prefix_keys

#: Bumped when the answer for unchanged features changes.
_REVISION: Final = 1

#: Answers held: ids and numbers only.
_ANSWERS_MAX: Final = 2048

#: Bodies held as bytes, by their weight. The body of a 200-feature part is about
#: 2 MB, before and after.
_BODIES_MAX_BYTES: Final = 48 * 1024 * 1024


type Solids = Literal["ready", "later", "failed"]


@dataclass(frozen=True)
class _Answer:
    status: StepStatus
    before: str | None
    faces: str | None = None
    added: str | None = None
    removed: str | None = None
    added_mm3: float = 0.0
    removed_mm3: float = 0.0
    solids: Solids = "ready"

    def meshes(self) -> list[str]:
        ids = (self.before, self.faces, self.added, self.removed)
        return [mesh_id for mesh_id in ids if mesh_id is not None]


class _Held:
    """The answers and the bodies, oldest use first."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._answers: OrderedDict[str, _Answer] = OrderedDict()
        self._steps: OrderedDict[str, ReplayedStep] = OrderedDict()

    def answer(self, key: str) -> _Answer | None:
        with self._lock:
            answer = self._answers.get(key)
            if answer is not None:
                self._answers.move_to_end(key)
            return answer

    def step(self, key: str) -> ReplayedStep | None:
        with self._lock:
            step = self._steps.get(key)
            if step is not None:
                self._steps.move_to_end(key)
            return step

    def keep_answer(self, key: str, answer: _Answer) -> None:
        with self._lock:
            self._answers[key] = answer
            self._answers.move_to_end(key)
            while len(self._answers) > _ANSWERS_MAX:
                self._answers.popitem(last=False)

    def keep_step(self, key: str, step: ReplayedStep) -> None:
        with self._lock:
            self._steps[key] = step
            self._steps.move_to_end(key)
            weight = sum(held.bodies.nbytes for held in self._steps.values())
            while weight > _BODIES_MAX_BYTES:
                _, dropped = self._steps.popitem(last=False)
                weight -= dropped.bodies.nbytes

    def clear(self) -> None:
        with self._lock:
            self._answers.clear()
            self._steps.clear()


_HELD = _Held()


def forget_step_shapes() -> None:
    """Empty the cache (a test that wants a cold start)."""
    _HELD.clear()


def step_key(request: StepShapeRequest) -> str:
    """The content address of the step: everything its shapes are a function of. A
    later feature is not in it, not even a mirror that names one of these."""
    tree: EvaluateTreeRequest = request.tree.model_copy(
        update={"features": request.tree.features[: request.end]}
    )
    chain = prefix_keys(tree, capture_scope=())[-1]
    text = f"{_REVISION}/{ARTIFACT_REVISION}/{request.start}/{chain}"
    return hashlib.sha256(text.encode()).hexdigest()


def cached_step_shape(request: StepShapeRequest) -> StepShape | None:
    """The answer to *request* if it is here already, with every mesh it names."""
    answer = _HELD.answer(step_key(request))
    if answer is None or (request.solids and answer.solids == "later"):
        return None
    if any(fetch_mesh_glb(mesh_id) is None for mesh_id in answer.meshes()):
        return None
    return _on_the_wire(answer, request)


def shape_of_step(
    request: StepShapeRequest, *, stop: Callable[[], bool]
) -> StepShape | None:
    """The shape before *request*'s step and what it changed, or ``None`` once *stop*
    says to make way. Blocking; what was finished by then is kept."""
    key = step_key(request)
    step = _HELD.step(key)
    if step is None:
        step = replay_step(request.tree, request.start, request.end, stop=stop)
        if step is None:
            return None
        if step.repeats:
            _HELD.keep_step(key, step)
    changed = step.bodies.after is not None
    long_part = len(request.tree.features) > STEP_SHAPE_SOLIDS_AT_ONCE
    later = changed and long_part and not request.solids
    known = _HELD.answer(key)
    before = None if known is None else known.before
    if before is not None and fetch_mesh_glb(before) is None:
        before = None
    has_body = bool(step.bodies.before.kinds)
    meshes = mesh_step(
        step.bodies,
        request.tree.linear_deflection,
        before=has_body and before is None,
        faces=later,
        solids=not later,
        twisted=features_have_twist(request.tree.features[: request.end]),
        stop=stop,
    )
    if meshes is None:
        return None
    if meshes.before is not None:
        before = store_side_mesh(meshes.before)
    answer = _Answer(status=step.status, before=before)
    if later or not meshes.solids_ok:
        answer = replace(
            answer,
            faces=_stored(meshes.faces),
            solids="later" if later else "failed",
        )
    else:
        answer = replace(
            answer,
            added=_stored(meshes.added),
            removed=_stored(meshes.removed),
            added_mm3=meshes.added_mm3,
            removed_mm3=meshes.removed_mm3,
        )
    if step.repeats:
        _HELD.keep_answer(key, answer)
    return _on_the_wire(answer, request)


def _stored(glb: bytes | None) -> str | None:
    return None if glb is None else store_side_mesh(glb)


def _on_the_wire(answer: _Answer, request: StepShapeRequest) -> StepShape:
    return StepShape(
        tree_version=request.tree.tree_version,
        status=answer.status,
        before_mesh_id=answer.before,
        faces_mesh_id=answer.faces,
        added_mesh_id=answer.added,
        removed_mesh_id=answer.removed,
        added_mm3=answer.added_mm3,
        removed_mm3=answer.removed_mm3,
        solids=answer.solids,
    )
