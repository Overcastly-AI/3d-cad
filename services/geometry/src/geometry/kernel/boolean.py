"""Boolean between two independently-built bodies (multi-body §Decisions-3).

The kernel half of the ``boolean`` feature (docs/design/multi-body.md §MB-1/§MB-2):
where :func:`geometry.kernel.extrude.combine_body` booleans a freshly-built tool
prism INTO the running body chain, this module booleans two whole BODIES the part
already holds — each built independently under MB-0's ``merge=False`` seam.

All three OCCT booleans are license-clean (OCCT is the kernel) and share the
build123d method surface ``combine_body`` already uses:

* ``union``     — ``Solid.fuse``      (``BRepAlgoAPI_Fuse``);
* ``subtract``  — ``Solid.cut``       (``BRepAlgoAPI_Cut``);
* ``intersect`` — ``Solid.intersect`` (``BRepAlgoAPI_Common``).

THE SINGLE-CONNECTED-SOLID DEFAULT (§Decisions-3, relaxed by §MB-4): by default
the result MUST be exactly one connected solid. ``result.solids()`` counts the
lumps OCCT produced:

* ``> 1`` solids → :class:`BooleanDisjointError` (→ ``boolean_disjoint``) UNLESS
  the caller opts in with ``allow_disjoint`` (§MB-4), in which case the >1 lumps
  are kept as ONE multi-lump body (a lump-sorted ``Compound``). The default error
  covers the common case where a union of non-touching bodies — or a
  subtract/intersect that leaves ≥2 disconnected pieces (a severing cut, a
  two-region intersect) — is a positioning bug, not an intent. When it IS the
  intent, ``allow_disjoint`` combines the lumps into one body: an
  ``EvaluationState.bodies`` value is then a ``Compound`` (§MB-4 widened the map
  from ``dict[UUID, Solid]`` to ``dict[UUID, BodyShape]``).
* ``0`` solids (or a ``None`` result — build123d returns ``None`` for an empty
  ``intersect``) → the material vanished. For ``subtract``/``intersect`` this is a
  MEANINGFUL empty result — the tool consumes the whole target, or the operands
  do not overlap — reported as :class:`BooleanEmptyError` (→ ``boolean_empty``),
  never a crash or a null body. For ``union`` (which never removes material) an
  empty result is instead a kernel failure (:class:`BooleanError`).

Determinism (RESEARCH §9): fuse/cut/common + ``clean`` are pure OCCT algorithms
on identical inputs and no iteration over an unordered container participates, so
the same two bodies boolean to a byte-identical result across interpreter
restarts.
"""

from typing import Literal

from build123d import ShapeList, Solid

from geometry.kernel.boolean_guard import (
    BooleanError,
    MeasuredBody,
    fuzzy_boolean_solids,
    guarded_boolean,
)
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.healing import (
    BodyReading,
    clean_and_read,
    measured_solid,
    shape_volume,
)
from geometry.kernel.lumps import assemble_lumps
from geometry.kernel.types import BodyShape


class BooleanDisjointError(BooleanError):
    """A boolean whose result is >1 disconnected solid (§MB-1/§MB-2).

    A union of non-touching bodies, or a subtract/intersect that leaves ≥2
    disconnected pieces (a severing cut, a two-region intersect). Distinct from
    the generic :class:`BooleanError` so the feature layer maps it to the
    ``boolean_disjoint`` code — a real authoring limit in v1 (the result is
    genuinely multiple lumps; multi-lump compound bodies are MB-4), not the
    catch-all ``boolean_failed``.
    """


class BooleanEmptyError(BooleanError):
    """A subtract/intersect that produced no solid (§MB-2).

    The tool consumes the WHOLE target (an empty subtract), or the operands do
    not overlap (an empty intersect). A meaningful, honest empty result — mapped
    to the ``boolean_empty`` code — never a crash or a silently null body.
    Distinct from :class:`BooleanError` (a genuine kernel failure) and
    :class:`BooleanDisjointError` (a >1-solid result).
    """


#: What the Combine dialog calls each operation.
_COMBINE: dict[str, str] = {
    "union": "Union",
    "subtract": "Subtract",
    "intersect": "Intersect",
}


def boolean_bodies(
    target: BodyShape,
    tool: BodyShape,
    operation: Literal["union", "subtract", "intersect"],
    *,
    allow_disjoint: bool = False,
) -> BodyShape:
    """:func:`boolean_bodies_measured`, for a caller that does not keep volumes."""
    return boolean_bodies_measured(
        target, tool, operation, allow_disjoint=allow_disjoint
    ).shape


def boolean_bodies_measured(
    target: BodyShape,
    tool: BodyShape,
    operation: Literal["union", "subtract", "intersect"],
    *,
    allow_disjoint: bool = False,
    target_volume: float | None = None,
    tool_volume: float | None = None,
) -> MeasuredBody:
    """Boolean two whole part bodies; return the new body (one or more lumps).

    *target* is the surviving body, *tool* the consumed body (multi-body
    §Decisions-3). ``union`` fuses, ``subtract`` cuts *tool* out of *target*, and
    ``intersect`` keeps their common volume — each an OCCT boolean via the
    build123d method surface, whose face merge (``UnifySameDomain``) removes the
    redundant seam faces/edges the boolean leaves at the former body boundary (so
    topology counts stay meaningful and golden-assertable — exactly as
    :func:`combine_body` does in-chain).

    By default the result MUST be exactly one connected solid; a >1-solid result
    is a :class:`BooleanDisjointError`. When *allow_disjoint* is set (the opt-in
    multi-lump path, §MB-4) a >1-solid result is instead accepted as ONE
    multi-lump body — a lump-sorted :class:`~build123d.Compound` (deterministic
    order, RESEARCH §9) — rather than raised. An EMPTY result is
    :class:`BooleanEmptyError` / :class:`BooleanError` regardless of the flag.

    The result passes the boolean integrity guard
    (:func:`~geometry.kernel.boolean_guard.guarded_boolean`, BOOLEAN-COINCIDENT-
    TUBE): volume within the operands' bounds, one outer shell and closed void
    shells per lump, else one fuzzy retry, else a refusal. *target_volume* /
    *tool_volume* are the operands' volumes when the caller already knows them;
    the returned :class:`~geometry.kernel.boolean_guard.MeasuredBody` carries the
    result's.

    Raises:
        BooleanDisjointError: the result is >1 disconnected solid and
            *allow_disjoint* is False — a union of non-touching bodies, or a
            subtract/intersect that leaves ≥2 pieces (the single-connected-solid
            invariant, §Decisions-3).
        BooleanEmptyError: a ``subtract``/``intersect`` produced no solid — the
            tool consumed the whole target, or the operands do not overlap.
        BooleanIntegrityError: the result broke the guard and the fuzzy retry
            did not repair it (a coincident or tangent contact).
        BooleanError: the kernel boolean raised, or a ``union`` produced no solid.
    """

    def attempt(fuzzy: float | None) -> tuple[BodyShape, BodyReading]:
        return _attempt(target, tool, operation, allow_disjoint, fuzzy)

    return guarded_boolean(
        attempt,
        operation,
        (target, tool),
        shape_volume(target) if target_volume is None else target_volume,
        shape_volume(tool) if tool_volume is None else tool_volume,
    )


def _attempt(
    target: BodyShape,
    tool: BodyShape,
    operation: Literal["union", "subtract", "intersect"],
    allow_disjoint: bool,
    fuzzy: float | None,
) -> tuple[BodyShape, BodyReading]:
    """One run of the boolean (plain, or at *fuzzy* mm) with its result rules.

    One face merge per run (RESEARCH §15a step 1): the plain boolean's is
    build123d's own, so its lumps are only measured; the raw fuzzy repair's is
    the guarded :func:`~geometry.kernel.healing.clean_and_read`.
    """
    finish = measured_solid if fuzzy is None else clean_and_read
    try:
        if fuzzy is not None:
            solids = fuzzy_boolean_solids(target, tool, operation, fuzzy)
        else:
            solids = _plain_solids(target, tool, operation)
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        log_kernel_failure("combine", exc)
        raise BooleanError(
            f"{_COMBINE[operation]} failed: the two bodies may only touch along an "
            "edge or a face. Move one so that they clearly overlap."
        ) from exc

    if len(solids) == 0:
        if operation == "union":
            # A union never removes material, so an empty result is a kernel
            # failure, not a meaningful empty.
            raise BooleanError(
                "Union failed: joining the two bodies left nothing. "
                "Move one so that they clearly overlap."
            )
        if operation == "subtract":
            raise BooleanEmptyError(
                "The tool body covers the whole target, so the subtract leaves "
                "nothing. Make the tool smaller, or swap target and tool."
            )
        raise BooleanEmptyError(
            "The two bodies do not overlap, so the intersect leaves nothing. Move "
            "one so that they overlap."
        )
    if len(solids) > 1:
        if allow_disjoint:
            # Opt-in multi-lump body (§MB-4): keep the >1 lumps as ONE body — a
            # lump-sorted Compound of the merged lumps (the explicit total order
            # imposed for determinism).
            return _lumps([finish(solid) for solid in solids])
        if operation == "subtract":
            detail = (
                f"The subtract splits the target into {len(solids)} separate pieces."
            )
        elif operation == "intersect":
            detail = (
                f"The two bodies overlap in {len(solids)} separate places, so the "
                "intersect leaves separate pieces."
            )
        else:
            detail = (
                f"The two bodies do not touch, so the union leaves {len(solids)} "
                "separate pieces."
            )
        raise BooleanDisjointError(
            f"{detail} Move the bodies so the result stays in one piece, or turn on "
            "'Keep as one body'."
        )
    return finish(solids[0])


def _lumps(lumps: list[tuple[Solid, BodyReading]]) -> tuple[BodyShape, BodyReading]:
    """A multi-lump body (lump-sorted, :func:`assemble_lumps`) and its reading."""
    reading = sum((lump[1] for lump in lumps), BodyReading(()))
    return assemble_lumps([lump[0] for lump in lumps]), reading


def _plain_solids(
    target: BodyShape,
    tool: BodyShape,
    operation: Literal["union", "subtract", "intersect"],
) -> list[Solid]:
    """The solids of the plain (build123d) boolean, the path every body takes."""
    # fuse/cut/intersect carry Shape[Unknown] type params upstream (the same
    # gap combine_body / tessellate.py document); intersect returns a
    # ShapeList (or None for an empty common) rather than a Shape. Extract the
    # solid list per branch so the mixed return type never leaks — scoped
    # ignores only, exactly like combine_body.
    if operation == "union":
        return list(target.fuse(tool).solids())  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    if operation == "subtract":
        return list(target.cut(tool).solids())  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    # intersect — the closed Literal's only remaining member. An empty
    # intersect returns None (build123d); a non-empty one a ShapeList whose
    # .solids() is the lump list. Annotate so the mixed partially-unknown
    # return does not leak past this line.
    common: ShapeList[Solid] | None = target.intersect(tool)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    return list(common.solids()) if common is not None else []  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
