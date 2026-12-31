"""The meshes of one step: the part before it, and what it added and cut.

All of it runs in a forked child of the warm kernel server
(:mod:`geometry.kernel.fillet_isolation`), not for fear of a crash but because it
must never delay modeling. A boolean between two bodies of a 200-feature part takes
up to a second, holds Python's lock throughout and cannot be interrupted, while a
child can be killed the moment somebody edits or the pointer leaves. The child also
runs at the lowest priority the system has.

What was ADDED is the bodies after the step minus those before it, what was REMOVED
the reverse, over the bodies the step touched: one it left alone cannot swallow a
new body that overlaps it. The two must account for the change in volume, or they
are not shown (:data:`_BALANCE_SHARE`).
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

import contextlib
import os
import tempfile
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Final

from build123d import Compound, Solid
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.TopTools import TopTools_ListOfShape
from py_kit.logging import get_logger

from geometry.kernel.fillet_isolation import (
    BlendCrashed,
    BlendFailed,
    BlendTimedOut,
    call_isolated,
    encode_frame,
    make_compound,
    read_shapes,
    write_shapes,
)
from geometry.kernel.healing import shape_volume
from geometry.kernel.provenance import FaceProvenance, attribute_faces
from geometry.kernel.tessellate import tessellate_glb
from geometry.kernel.types import BodyShape

_logger = get_logger("geometry.kernel")

STEP_OP: Final = "step-pieces"

#: CPU seconds one step's meshes may take, and the wall clock behind it. A
#: 200-feature part takes about 1.5.
_CPU_SECONDS: Final = 20.0
_WALL_SECONDS: Final = 60.0

#: How far added minus removed may be from the change in volume, as a share of the
#: part and at least this many mm^3. A piece smaller than that is nothing.
_BALANCE_SHARE: Final = 1e-6
_BALANCE_FLOOR_MM3: Final = 1e-3

_BEFORE: Final = uuid.UUID(int=0)
_STEP: Final = uuid.UUID(int=1)


@dataclass(frozen=True)
class SavedBodies:
    """A body set as bytes, which nothing built later can change in place."""

    data: bytes
    kinds: tuple[str, ...]

    @classmethod
    def of(cls, bodies: Sequence[BodyShape]) -> "SavedBodies":
        return cls(
            write_shapes([body.wrapped for body in bodies]) if bodies else b"",
            tuple("Solid" if isinstance(b, Solid) else "Compound" for b in bodies),
        )

    def load(self) -> list[BodyShape]:
        shapes = read_shapes(self.data) if self.kinds else []
        return [
            (Solid if kind == "Solid" else Compound)(shape)
            for kind, shape in zip(self.kinds, shapes, strict=True)
        ]


@dataclass(frozen=True)
class StepBodies:
    """What the kernel built around one step."""

    before: SavedBodies
    #: ``None`` when the step changed no body.
    after: SavedBodies | None
    #: Positions in *before* and *after* of the bodies the step touched.
    touched_before: tuple[int, ...] = ()
    touched_after: tuple[int, ...] = ()

    @property
    def nbytes(self) -> int:
        return len(self.before.data) + len(self.after.data if self.after else b"")


@dataclass(frozen=True)
class StepMeshes:
    """What :func:`mesh_step` was asked for; ``None`` where there is nothing."""

    before: bytes | None
    faces: bytes | None
    added: bytes | None
    removed: bytes | None
    added_mm3: float
    removed_mm3: float
    #: Whether the solids could be made (true when they were not asked for).
    solids_ok: bool


NO_MESHES: Final = StepMeshes(None, None, None, None, 0.0, 0.0, solids_ok=True)


def one_shape(bodies: Sequence[BodyShape]) -> BodyShape:
    """The bodies as ONE shape: the bare solid of a single one, or a flat compound
    of every body's lumps (multi-body §MB-4)."""
    if len(bodies) == 1:
        return bodies[0]
    return Compound([solid for body in bodies for solid in body.solids()])


def mesh_step(
    step: StepBodies,
    linear_deflection: float,
    *,
    before: bool,
    faces: bool,
    solids: bool,
    twisted: bool,
    stop: Callable[[], bool],
) -> StepMeshes | None:
    """The meshes asked for, or ``None`` once *stop* says so.

    When the solids fail the faces come in their place. Raises ``BlendFailed`` (or
    its crash and time-out siblings) when not even the plain meshes can be made.
    """
    after = step.after
    header: dict[str, Any] = {
        "op": STEP_OP,
        "cpu": _CPU_SECONDS,
        "deflection": linear_deflection,
        "twisted": twisted,
        "kinds": [step.before.kinds, () if after is None else after.kinds],
        "split": len(step.before.data),
        "touched": [step.touched_before, step.touched_after],
        "want": [before, faces and after is not None, solids and after is not None],
    }
    data = step.before.data + (b"" if after is None else after.data)
    # A killed child cannot clean up after itself.
    with tempfile.TemporaryDirectory(prefix="loft-step-") as scratch:
        header["scratch"] = scratch
        try:
            answer = call_isolated(header, data, _WALL_SECONDS, stop)
        except (BlendCrashed, BlendTimedOut):
            if not solids or after is None:
                raise
            # The solids are the only part of this that can go wrong for long.
            header["want"] = [before, True, False]
            answer = call_isolated(header, data, _WALL_SECONDS, stop)
            if answer is not None:
                answer[0]["solids_ok"] = False
    if answer is None:
        return None
    reply, blob = answer
    if reply.get("status") != "ok":
        raise BlendFailed(str(reply.get("error", "unknown")))
    if not reply["solids_ok"]:
        _logger.warning("step_solids_failed", reason=reply.get("why") or "crashed")
    parts: list[bytes | None] = []
    at = 0
    for size in reply["sizes"]:
        parts.append(blob[at : at + size] if size else None)
        at += size
    return StepMeshes(
        before=parts[0],
        faces=parts[1],
        added=parts[2],
        removed=parts[3],
        added_mm3=float(reply["added_mm3"]),
        removed_mm3=float(reply["removed_mm3"]),
        solids_ok=bool(reply["solids_ok"]),
    )


# --- in the child ---------------------------------------------------------------------


def serve_step(header: dict[str, Any], data: bytes) -> bytes:
    """The reply frame for one :func:`mesh_step` request."""
    with contextlib.suppress(OSError):
        os.nice(19)
    tempfile.tempdir = header["scratch"]
    deflection, twisted = float(header["deflection"]), bool(header["twisted"])
    want_before, want_faces, want_solids = header["want"]

    def mesh(shape: BodyShape) -> bytes:
        return tessellate_glb(shape, deflection, twisted=twisted)[0]

    try:
        split = int(header["split"])
        saved_before = SavedBodies(data[:split], tuple(header["kinds"][0]))
        saved_after = SavedBodies(data[split:], tuple(header["kinds"][1]))
        added = removed = b""
        volumes = (0.0, 0.0)
        solids_ok, why = True, ""
        # Each job loads bodies of its own: a boolean may rewrite its arguments and
        # a mesh leaves its triangles on them, so what one job makes would depend
        # on which others were asked for.
        if want_solids:
            before, after = saved_before.load(), saved_after.load()
            pieces = None
            try:
                pieces = _pieces(
                    [before[i] for i in header["touched"][0]],
                    [after[i] for i in header["touched"][1]],
                )
                why = "volumes do not add up"
            except Exception as exc:  # OCCT failure modes are not a stable taxonomy
                why = f"{type(exc).__name__}: {exc}"
            solids_ok = pieces is not None
            if pieces is not None:
                volumes = (pieces.added_mm3, pieces.removed_mm3)
                added = b"" if pieces.added is None else mesh(pieces.added)
                removed = b"" if pieces.removed is None else mesh(pieces.removed)
        faces = b""
        if want_faces or not solids_ok:
            made = _made_faces(saved_before.load(), saved_after.load())
            faces = b"" if made is None else mesh(made)
        blobs = [
            mesh(one_shape(saved_before.load()))
            if want_before and saved_before.kinds
            else b"",
            faces,
            added,
            removed,
        ]
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        return encode_frame({"status": "failed", "error": type(exc).__name__})
    reply = {
        "status": "ok",
        "sizes": [len(blob) for blob in blobs],
        "added_mm3": volumes[0],
        "removed_mm3": volumes[1],
        "solids_ok": solids_ok,
        "why": why,
    }
    return encode_frame(reply, b"".join(blobs))


@dataclass(frozen=True)
class _Pieces:
    added: BodyShape | None
    removed: BodyShape | None
    added_mm3: float
    removed_mm3: float


def _pieces(before: list[BodyShape], after: list[BodyShape]) -> _Pieces | None:
    """What *after* has that *before* has not and the reverse; ``None`` when the two
    do not account for the change in volume, so one of them is wrong."""
    added, removed = _minus(after, before), _minus(before, after)
    gained, lost = _volume(added), _volume(removed)
    had, has = _volume(before), _volume(after)
    slack = max(_BALANCE_FLOOR_MM3, _BALANCE_SHARE * max(had, has))
    if min(gained, lost) < -slack or abs((gained - lost) - (has - had)) > slack:
        return None
    if gained <= slack:
        added, gained = [], 0.0
    if lost <= slack:
        removed, lost = [], 0.0
    return _Pieces(
        one_shape(added) if added else None,
        one_shape(removed) if removed else None,
        gained,
        lost,
    )


def _volume(bodies: Sequence[BodyShape]) -> float:
    return sum(shape_volume(body) for body in bodies)


def _minus(bodies: list[BodyShape], others: list[BodyShape]) -> list[BodyShape]:
    """The solids of *bodies* outside every one of *others*. The bodies go in as
    separate arguments, since two of a part's bodies may overlap."""
    solids = [solid for body in bodies for solid in body.solids()]
    tools = [solid for body in others for solid in body.solids()]
    if not solids or not tools:
        return list(solids)
    arguments, cutters = TopTools_ListOfShape(), TopTools_ListOfShape()
    for solid in solids:
        arguments.Append(solid.wrapped)
    for solid in tools:
        cutters.Append(solid.wrapped)
    cut = BRepAlgoAPI_Cut()
    cut.SetArguments(arguments)
    cut.SetTools(cutters)
    cut.SetRunParallel(False)
    cut.Build()
    if not cut.IsDone():
        raise RuntimeError("the difference of the two bodies failed")
    return list(Compound(make_compound([cut.Shape()])).solids())


def _made_faces(before: list[BodyShape], after: list[BodyShape]) -> BodyShape | None:
    """The faces of *after* on a surface *before* did not have: what the face
    provenance gives the step (:func:`attribute_faces`)."""
    shape = one_shape(after)
    history = [(_BEFORE, one_shape(before))] if before else []
    owners = attribute_faces(
        shape, FaceProvenance.of_bodies([*history, (_STEP, shape)])
    )
    made = [
        face.wrapped
        for face, owner in zip(shape.faces(), owners, strict=True)
        if owner == _STEP
    ]
    return Compound(make_compound(made)) if made else None
