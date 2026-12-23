"""Linear/circular pattern — replicate a source solid; union it or cut it.

The kernel half of the pattern feature (feature-tree design §4.3; BACKLOG #7,
BACKLOG #3 pattern-a-cut / showcase F1).

v1 DESIGN DECISION (recorded in docs/GEOMETRY-QA.md 2026-07-12/2026-07-13): a
pattern places rigid copies of a source solid at a linear row / circular ring
of placements about world-space direction/axis vectors — never picked
sub-geometry, so (like revolve's axis) it is independent of topological naming
(#1). Placement 0 is the seed (already in the body); placements ``1..count-1``
are transformed copies. TWO combine modes, both exact rigid transforms with no
solid-delta extraction:

* ADD (the original, BACKLOG #7): the source solid IS the current evaluated
  body, and the copies are BOOLEAN-UNIONED into the single body chain (design
  §7.6) — the boss/prism array. :func:`linear_pattern` / :func:`circular_pattern`.
* CUT (BACKLOG #3 / showcase F1): the source solid is the removal TOOL of the
  immediately-preceding cut feature (a bolt-circle hole, a lightening hole), and
  the copies are BOOLEAN-CUT from the current body — so one hole-cut + a circular
  pattern removes N holes, not N bodies. :func:`linear_pattern_cut` /
  :func:`circular_pattern_cut`. The feature layer reconstructs the tool from the
  source feature's already-solved profile (evaluate.py), so this kernel is
  mode-agnostic: it is handed the solid(s) to replicate and the placements.

VACUOUS-CUT FALLBACK — the CUT mode's second honest reading (CM-2, 2026-07-25;
the same reading :func:`geometry.kernel.mirror.mirror_cut` shipped in `fa30220`).
"Array the removal" is only the user's meaning when a replicated tool can reach
the body. Replicate a pocketed 40 mm plate at ``+X`` spacing 40 and every copy of
the TOOL lands beyond the ``+X`` face: ``body.cut(...)`` returned the body
unchanged and the pattern was a SILENT NO-OP (measured: 14400.0 mm^3 in, 14400.0
out, every feature ``ok``). So when NO copy reaches the body
(:func:`geometry.kernel.removal.removal_reaches_body` — the ONE shared predicate,
purely topological, no epsilon) the pattern reads the request as "replicate the
BODY", whose copies already carry the seed cut, and takes the ADD path. A copy set
that reaches the body ANYWHERE keeps the cut path, so every established patterned
cut is byte-identical.

Documented limitations (GEOMETRY-QA): the ADD mode arrays the WHOLE body-so-far
(feature-scoped ADD patterning of one boss's tool is future work); the CUT mode
arrays the IMMEDIATELY-preceding cut feature's tool (an intervening fillet/etc.
falls back to ADD — the source is inferred from tree order, not a picked
reference; reviewed and locked, and unlike the mirror's version of the same
shadowing that fallback only reads the request differently, it never destroys
geometry — see ``geometry.features.evaluate._pattern_cut_tools`` vs
``_mirror_cut_tools``). Either way the result must be ONE connected solid (§7.6): a
disjoint union or a cut that severs the body raises :class:`PatternDisjointError`
until multi-body parts land.

All pattern value validation lives here (not as pydantic Field constraints —
see the DTO note in :mod:`loft_wire.features`): the typed exceptions below
carry **sanitized messages**, which the feature layer maps 1:1 onto per-feature
``pattern_*`` error codes so geometry outcomes stay values at the boundary.

Determinism (RESEARCH §9): placements are a pure function of the params in
ascending instance order; the OCCT transform + fuse/cut are pure algorithms on
identical inputs; no unordered iteration participates.
"""

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from build123d import Axis, Edge, GeomType, Solid, Vector
from loft_wire.features import MAX_PATTERN_COUNT

from geometry.kernel.boolean_guard import ChainVolume, guarded_variadic
from geometry.kernel.lumps import assemble_lumps
from geometry.kernel.removal import removal_reaches_body
from geometry.kernel.types import BodyShape

#: Minimum magnitude (mm-agnostic) for a direction/axis vector to define a
#: direction. Aligned with the kernel linear tolerance posture (1e-7 m); below
#: it the vector has no usable direction.
MIN_DIRECTION_MAGNITUDE = 1e-9


class PatternCountError(ValueError):
    """The instance count is below 1 (a pattern has at least the seed) or above
    the :data:`~loft_wire.features.MAX_PATTERN_COUNT` work bound (audit
    G2 — an unbounded count loops the kernel building bodies + booleans)."""


class PatternSpacingError(ValueError):
    """The linear spacing is zero or negative (instances would coincide)."""


class PatternDirectionError(ValueError):
    """The linear direction vector is (near) zero-length — no direction."""


class PatternAxisError(ValueError):
    """The circular axis direction is (near) zero-length — no axis to spin
    about."""


class PatternAngleError(ValueError):
    """The circular sweep angle is outside (0, 360] with more than one
    instance (a zero sweep collapses every copy onto the seed)."""


class PatternParallelError(ValueError):
    """A linear pattern's two directions are parallel, so its grid collapses
    onto one line and instances coincide (PATTERN-GRID)."""


class PatternDisjointError(RuntimeError):
    """The pattern's instances do not merge into a single connected solid
    (§7.6 single body chain); v1 has no multi-body parts."""


class PatternError(RuntimeError):
    """The OCCT union/cut of an instance failed or produced an unsupported
    result (e.g. a patterned cut consumed the whole body)."""


class PatternUnreachableError(PatternError):
    """No PLACED copy of a selected feature's removal tool can reach the body.

    The honest end of the VACUOUS-CUT FALLBACK, for a ``features``-scope pattern
    only (docs/design/pattern-scope.md §4 — the same split
    :class:`geometry.kernel.mirror.MirrorUnreachableError` makes between
    ``mirror_cut``'s fallback and ``mirror_feature_unreachable``). The ``body``
    scope is GUESSING between two workflows, so falling back to replicating the
    body beats a silent no-op; an explicit selection has nothing to guess, so
    "the second hole lands off the part" is an error, not a doubled part. §1.2 of
    that design measures the flip this retires: 30798.1512 at ``spacing_mm`` 8,
    40594.6904 at 12, both reporting ``ok``.

    A subclass of :class:`PatternError` so a caller that does not distinguish the
    two still degrades to ``pattern_failed`` rather than escaping as a 500.
    """


def _check_count(count: int) -> None:
    if count < 1:
        raise PatternCountError(
            f"Pattern count must be at least 1 (the seed instance is instance "
            f"0), got {count}."
        )
    # Defense-in-depth twin of the parse-time `le=MAX_PATTERN_COUNT` DTO bound
    # (audit G2): the evaluate path can never reach here over the ceiling, but
    # a direct kernel caller must hit the same wall, not an unbounded loop.
    if count > MAX_PATTERN_COUNT:
        raise PatternCountError(
            f"Pattern count must be at most {MAX_PATTERN_COUNT} (per-request "
            f"work bound), got {count}."
        )


def check_pattern_count(count: int) -> None:
    """Validate the instance count — the ONE guard both scopes share.

    :func:`linear_pattern` / :func:`circular_pattern` call it through
    :func:`_check_count`; a ``features``-scope pattern
    (docs/design/pattern-scope.md §3) never enters those, because it places the
    SELECTED features' recorded tools rather than the body, so it calls this
    directly. Without it a ``count = 0`` selection would produce no placements and
    read as a silent no-op — the exact failure shape the scope exists to remove.

    Raises:
        PatternCountError: below 1, or above the MAX_PATTERN_COUNT work bound.
    """
    _check_count(count)


#: A copy whose box overlaps the body's by less than this (mm) along any axis
#: only touches it (abutting tiles): it is fused as it is.
_TOUCH_MM = 1e-3


def _trimmed(body: BodyShape, copies: Sequence[BodyShape]) -> list[BodyShape]:
    """Each copy less the material it shares with *body*: the same union
    (B union C is B union (C less B)), without the coincident faces
    (PERF-REBUILD-LOCAL).

    A whole-body copy of an axisymmetric part (a hub with blades, rotated
    about its own axis) coincides with the body, and with every other copy, on
    the hub. OCCT's union then splits every coincident pair of faces against
    each other: N^2 pairs of N edges each, measured 5.6 s at 24 copies and 90 s
    at 50 on a hub with one blade (the 50x "never finished"). Less the body,
    each copy is only its blade, and the union meets the body once per copy:
    0.97 s at 50, the same volume and topology.

    A copy whose box does not overlap the body's in volume is passed as it is;
    so is any copy whose trim raises or leaves no solid, and if any trim fails
    the copies go to the union untrimmed."""
    body_box = body.bounding_box()
    trimmed: list[BodyShape] = []
    for copy in copies:
        box = copy.bounding_box()
        overlap = (
            min(box.max.X, body_box.max.X) - max(box.min.X, body_box.min.X),
            min(box.max.Y, body_box.max.Y) - max(box.min.Y, body_box.min.Y),
            min(box.max.Z, body_box.max.Z) - max(box.min.Z, body_box.min.Z),
        )
        if min(overlap) <= _TOUCH_MM:
            trimmed.append(copy)
            continue
        try:
            rest = copy.cut(body)  # pyright: ignore[reportUnknownMemberType]
        except Exception:  # OCCT failure modes are not a stable taxonomy
            return list(copies)
        trimmed.extend(rest.solids())
    return trimmed


def _fuse_and_finalize(
    body: BodyShape,
    copies: Sequence[BodyShape],
    count: int,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Boolean-union every *copy* onto *body*; require the LUMP COUNT unchanged.

    A single variadic ``fuse`` (as :func:`geometry.kernel.extrude.combine_body`
    does its boolean) so the result type stays a plain shape, then ``clean()``
    collapses the redundant seams a union leaves behind — keeping topology
    counts meaningful (and golden-assertable). The result must have the SAME lump
    count as *body* (``k`` — 1 for the common single-body case, byte-identical to
    before; k>1 only if a multi-lump body's copies fuse lump-for-lump). A union
    that lands MORE disjoint lumps is the §7.6/§MB-4 violation.

    Raises:
        PatternError: the OCCT union failed.
        PatternDisjointError: the union changed the body's lump count.
    """
    lump_count = len(body.solids())

    def finish(solids: list[Solid]) -> BodyShape:
        if len(solids) != lump_count:
            raise PatternDisjointError(
                f"The pattern's {count} instances do not merge into {lump_count} "
                f"connected lump(s) — the union left {len(solids)} disjoint lumps. "
                "Overlap or abut the instances (reduce the spacing/angle); a "
                "spreading array of a multi-lump body is not supported (design "
                "§MB-4)."
            )
        if lump_count == 1:
            return solids[0]
        return assemble_lumps(solids)

    return guarded_variadic(
        body,
        copies,
        "union",
        # fuse carries Shape[Unknown] type params upstream (same gap
        # tessellate.py documents for export_gltf) — scoped ignore only.
        plain=lambda: body.fuse(*_trimmed(body, copies)),  # pyright: ignore[reportUnknownMemberType, reportUnknownLambdaType]
        finish=finish,
        kernel_failure=lambda exc: PatternError(
            f"Pattern union failed in the kernel ({type(exc).__name__}); an "
            "instance may self-intersect the body."
        ),
        refusal=PatternError,
        chain=chain,
    )


def _cut_and_finalize(
    body: BodyShape,
    tools: Sequence[BodyShape],
    count: int,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Boolean-CUT every *tool* copy from *body*; require the LUMP COUNT unchanged.

    The subtractive twin of :func:`_fuse_and_finalize` (BACKLOG #3 / showcase
    F1): a single variadic ``cut`` (as :func:`geometry.kernel.extrude.combine_body`
    does its boolean) removes every patterned tool copy in one operation, then
    ``clean()`` collapses the redundant seams the cut leaves behind — keeping
    topology counts meaningful (and golden-assertable). The result must have the
    SAME lump count as *body* (``k``; 1 for the common single-body case,
    byte-identical to before). A cut that consumes the whole body, or severs /
    drops a lump, is the §7.6/§MB-4 violation.

    Raises:
        PatternError: the OCCT cut failed or removed the entire body.
        PatternDisjointError: the cut changed the body's lump count.
    """
    lump_count = len(body.solids())

    def finish(solids: list[Solid]) -> BodyShape:
        if len(solids) == 0:
            raise PatternError(
                f"The pattern's {count} cut instances removed the entire body — "
                "nothing remains. Reduce the count or the tool size."
            )
        if len(solids) != lump_count:
            raise PatternDisjointError(
                f"The pattern's {count} cut instances changed the body from "
                f"{lump_count} to {len(solids)} disjoint lumps. Move the cuts so "
                "they do not slice a lump apart (design §7.6 / §MB-4)."
            )
        if lump_count == 1:
            return solids[0]
        return assemble_lumps(solids)

    return guarded_variadic(
        body,
        tools,
        "subtract",
        # cut carries Shape[Unknown] type params upstream (same gap
        # tessellate.py documents for export_gltf) — scoped ignore only.
        plain=lambda: body.cut(*tools),  # pyright: ignore[reportUnknownMemberType, reportUnknownLambdaType]
        finish=finish,
        kernel_failure=lambda exc: PatternError(
            f"Pattern cut failed in the kernel ({type(exc).__name__}); a tool "
            "copy may graze or self-intersect the body."
        ),
        refusal=PatternError,
        chain=chain,
    )


def _linear_unit(direction: tuple[float, float, float]) -> Vector:
    """Validate a linear direction to its unit vector (shared by add/cut)."""
    dx, dy, dz = direction
    magnitude = math.sqrt(dx * dx + dy * dy + dz * dz)
    if magnitude <= MIN_DIRECTION_MAGNITUDE:
        raise PatternDirectionError(
            "Linear pattern direction vector is zero-length; it has no "
            "direction to array along."
        )
    return Vector(dx / magnitude, dy / magnitude, dz / magnitude)


def linear_pattern_placements(
    sources: Sequence[BodyShape],
    direction: tuple[float, float, float],
    spacing_mm: float,
    count: int,
) -> list[BodyShape]:
    """Copies of every *source* at placements ``k = 1..count-1`` along a row.

    Validated once (spacing then direction) and enumerated placement-outer,
    source-inner so a single source (the ADD body) reproduces the original
    ``[body.translate(...) for k in ...]`` order byte-for-byte.

    PUBLIC because a ``features``-scope mirror reflects a pattern's PLACEMENTS
    rather than re-deriving its parameters (docs/design/mirror-semantics.md §4.5),
    so the feature layer records exactly the placements this produced. Same
    function, one definition (CLAUDE.md DRY) — the recorded contribution can
    therefore never drift from what the pattern actually applied.

    Raises:
        PatternSpacingError: ``spacing_mm <= 0`` (with copies to place).
        PatternDirectionError: the direction vector is (near) zero-length.
    """
    if spacing_mm <= 0.0:
        raise PatternSpacingError(
            f"Linear pattern spacing must be > 0, got {spacing_mm} mm; "
            "instances would coincide."
        )
    unit = _linear_unit(direction)
    return [
        source.translate(unit * (spacing_mm * k))
        for k in range(1, count)
        for source in sources
    ]


def circular_pattern_placements(
    sources: Sequence[BodyShape],
    axis_point: tuple[float, float, float],
    axis_direction: tuple[float, float, float],
    angle_deg: float,
    count: int,
) -> list[BodyShape]:
    """Copies of every *source* at placements ``k = 1..count-1`` about a ring.

    Validated once (axis then angle) and enumerated placement-outer,
    source-inner so a single source (the ADD body) reproduces the original
    ``[body.rotate(...) for k in ...]`` order byte-for-byte.

    PUBLIC for the same reason as :func:`linear_pattern_placements`, and here the
    reason is load-bearing rather than tidy: a reflection REVERSES handedness, so a
    mirror that re-derived a circular pattern from its axis + positive ``angle_deg``
    would wind the ring the wrong way (right on a symmetric ring, visibly wrong on a
    partial one). Reflecting these finished placements cannot make that mistake
    (mirror-semantics §4.5).

    Raises:
        PatternAxisError: the axis direction is (near) zero-length.
        PatternAngleError: ``angle_deg`` outside (0, 360] with copies to place.
    """
    dx, dy, dz = axis_direction
    magnitude = math.sqrt(dx * dx + dy * dy + dz * dz)
    if magnitude <= MIN_DIRECTION_MAGNITUDE:
        raise PatternAxisError(
            "Circular pattern axis direction is zero-length; it defines no "
            "axis to rotate about."
        )
    if not 0.0 < angle_deg <= 360.0:
        raise PatternAngleError(
            f"Circular pattern sweep must be in (0, 360] degrees with more "
            f"than one instance, got {angle_deg}; a zero sweep collapses every "
            "copy onto the seed."
        )
    axis = Axis(Vector(*axis_point), Vector(dx, dy, dz))
    step = angle_deg / count
    return [
        source.rotate(axis, step * k)  # pyright: ignore[reportUnknownMemberType]
        for k in range(1, count)
        for source in sources
    ]


def linear_pattern(
    body: BodyShape,
    direction: tuple[float, float, float],
    spacing_mm: float,
    count: int,
    *,
    copies: list[BodyShape] | None = None,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Array *body* into a row of *count* along the world *direction* (ADD).

    Instance 0 is *body* itself; instances ``1..count-1`` are placed at
    ``spacing_mm * k`` along the unit direction and fused in. ``count == 1``
    returns *body* unchanged (a no-op pattern).

    *copies*, when given, receives the placed instances ``1..count-1`` in order
    (the faces a naming hook names, :mod:`geometry.kernel.naming`). *chain*
    carries the body's volume in and the result's out
    (:class:`~geometry.kernel.boolean_guard.ChainVolume`).

    Raises:
        PatternCountError: ``count < 1``.
        PatternSpacingError: ``spacing_mm <= 0`` (with copies to place).
        PatternDirectionError: the direction vector is (near) zero-length.
        PatternDisjointError: the instances do not merge into one solid.
        PatternError: the OCCT union failed.
    """
    _check_count(count)
    if count == 1:
        return body  # seed only — nothing to replicate
    placed = linear_pattern_placements([body], direction, spacing_mm, count)
    if copies is not None:
        copies.extend(placed)
    return _fuse_and_finalize(body, placed, count, chain)


def circular_pattern(
    body: BodyShape,
    axis_point: tuple[float, float, float],
    axis_direction: tuple[float, float, float],
    angle_deg: float,
    count: int,
    *,
    copies: list[BodyShape] | None = None,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Array *body* into a ring of *count* about the world axis (ADD).

    Instance 0 is *body*; instances ``1..count-1`` are rotated ``angle_deg /
    count * k`` about the axis (through *axis_point* along *axis_direction*)
    and fused in — so the closing position at ``angle_deg`` is EXCLUSIVE and a
    360° sweep is a clean full ring. ``count == 1`` returns *body* unchanged.

    *copies*, when given, receives the placed instances ``1..count-1`` in order
    (the faces a naming hook names, :mod:`geometry.kernel.naming`). *chain*
    carries the body's volume in and the result's out
    (:class:`~geometry.kernel.boolean_guard.ChainVolume`).

    Raises:
        PatternCountError: ``count < 1``.
        PatternAxisError: the axis direction is (near) zero-length.
        PatternAngleError: ``angle_deg`` outside (0, 360] with copies to place.
        PatternDisjointError: the instances do not merge into one solid.
        PatternError: the OCCT union failed.
    """
    _check_count(count)
    if count == 1:
        return body
    placed = circular_pattern_placements(
        [body], axis_point, axis_direction, angle_deg, count
    )
    if copies is not None:
        copies.extend(placed)
    return _fuse_and_finalize(body, placed, count, chain)


def linear_pattern_cut(
    body: BodyShape,
    tools: Sequence[Solid],
    direction: tuple[float, float, float],
    spacing_mm: float,
    count: int,
    *,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Array the cut *tools* into a row of *count* and remove them from *body*.

    The subtractive twin of :func:`linear_pattern` (BACKLOG #3 / showcase F1):
    the seed cut (placement 0) is already in *body*; a copy of every tool is
    placed at ``spacing_mm * k`` for ``k = 1..count-1`` and cut from the body,
    so a single hole-cut + this pattern removes *count* holes. ``count == 1``
    returns *body* unchanged.

    VACUOUS-CUT FALLBACK (the shared reading — module docstring, CM-2): when NO
    translated copy can reach the body
    (:func:`geometry.kernel.removal.removal_reaches_body`) the pattern replicates
    the WHOLE body instead (:func:`linear_pattern`), exactly as
    :func:`geometry.kernel.mirror.mirror_cut` does — never a silent no-op.

    Raises:
        PatternCountError: ``count < 1``.
        PatternSpacingError: ``spacing_mm <= 0`` (with copies to place).
        PatternDirectionError: the direction vector is (near) zero-length.
        PatternDisjointError: the cut severed the body into >1 solid, or the
            fallback's whole-body copies do not merge into one lump.
        PatternError: the OCCT cut failed or removed the entire body.
    """
    _check_count(count)
    if count == 1:
        return body
    copies = linear_pattern_placements(tools, direction, spacing_mm, count)
    if not removal_reaches_body(body, copies):
        return linear_pattern(body, direction, spacing_mm, count, chain=chain)
    return _cut_and_finalize(body, copies, count, chain)


def circular_pattern_cut(
    body: BodyShape,
    tools: Sequence[Solid],
    axis_point: tuple[float, float, float],
    axis_direction: tuple[float, float, float],
    angle_deg: float,
    count: int,
    *,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Array the cut *tools* into a ring of *count* and remove them from *body*.

    The subtractive twin of :func:`circular_pattern` (BACKLOG #3 / showcase F1
    — the bolt-circle / lightening-hole ring): the seed cut (placement 0) is
    already in *body*; a copy of every tool is rotated ``angle_deg / count * k``
    about the axis for ``k = 1..count-1`` and cut from the body, so the closing
    position at ``angle_deg`` is EXCLUSIVE and a 360° sweep is a clean full ring
    of holes. ``count == 1`` returns *body* unchanged.

    VACUOUS-CUT FALLBACK (the shared reading — module docstring, CM-2): when NO
    rotated copy can reach the body
    (:func:`geometry.kernel.removal.removal_reaches_body`) the pattern replicates
    the WHOLE body instead (:func:`circular_pattern`), exactly as
    :func:`geometry.kernel.mirror.mirror_cut` does — never a silent no-op.

    Raises:
        PatternCountError: ``count < 1``.
        PatternAxisError: the axis direction is (near) zero-length.
        PatternAngleError: ``angle_deg`` outside (0, 360] with copies to place.
        PatternDisjointError: the cut severed the body into >1 solid, or the
            fallback's whole-body copies do not merge into one lump.
        PatternError: the OCCT cut failed or removed the entire body.
    """
    _check_count(count)
    if count == 1:
        return body
    copies = circular_pattern_placements(
        tools, axis_point, axis_direction, angle_deg, count
    )
    if not removal_reaches_body(body, copies):
        return circular_pattern(
            body, axis_point, axis_direction, angle_deg, count, chain=chain
        )
    return _cut_and_finalize(body, copies, count, chain)


def cut_placed_tools(
    body: BodyShape,
    placed: Sequence[BodyShape],
    count: int,
    *,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Subtract already-placed tool copies from *body*, with NO fallback.

    The ``features``-scope half of the CUT path (docs/design/pattern-scope.md §4).
    It is :func:`linear_pattern_cut` / :func:`circular_pattern_cut` with the one
    difference the design turns on: where those two catch an unreachable removal and
    silently replicate the WHOLE BODY instead (the vacuous-cut fallback, right for a
    scope that is guessing), this RAISES — an explicit selection has nothing to
    guess, so a removal that lands off the part is an honest
    ``pattern_feature_unreachable``.

    Everything else is the shared :func:`_cut_and_finalize`: one variadic
    ``body.cut``, one ``clean()``, and the §7.6/§MB-4 lump-count invariant. Reusing
    it is what keeps the two scopes from drifting apart.

    Raises:
        PatternUnreachableError: no placed copy can reach the body.
        PatternDisjointError: the cut changed the body's lump count.
        PatternError: the OCCT cut failed or removed the entire body.
    """
    if not removal_reaches_body(body, placed):
        raise PatternUnreachableError(
            "The repeated removal lands entirely outside the body, so patterning "
            "it would remove nothing. Check the spacing/angle and the selection."
        )
    return _cut_and_finalize(body, placed, count, chain)


def fuse_placed_tools(
    body: BodyShape,
    placed: Sequence[BodyShape],
    count: int,
    *,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Fuse already-placed ADDITIVE tool copies into *body*.

    The ``features``-scope half of the ADD path (docs/design/pattern-scope.md §3):
    the recorded tool of an additive verb — an extrude's prism, a revolve's solid, a
    swept/lofted solid, an imported body, an inner pattern's placements — is placed
    at this pattern's placements and fused. Shares :func:`_fuse_and_finalize` with
    :func:`linear_pattern` / :func:`circular_pattern`, so it keeps the SAME
    single-connected-solid invariant (§7.6): a boss array whose instances land clear
    of one another is a ``pattern_disjoint`` error, exactly as the ``body`` scope's
    spreading array is, rather than a silently multi-lump part.

    Raises:
        PatternDisjointError: the instances do not merge into the body's lump count.
        PatternError: the OCCT union failed.
    """
    return _fuse_and_finalize(body, placed, count, chain)


# --- PATTERN-GRID: placements as data (docs/RESEARCH.md §30) ----------------------
#
# A pattern's instances are a list of rigid transforms, one per instance index.
# :class:`Placement` carries that list (with each instance's ``(i, j)`` index for
# naming and skipping), so the body path, the cut path, the ``features`` path and
# the recorded contribution all place copies through ONE function and cannot
# drift. The single-row, no-skip case enumerates ``k = 1 .. count - 1`` with the
# same arithmetic as before, so every shipped pattern is byte-identical.


@dataclass(frozen=True)
class LinearDirection:
    """One direction of a linear pattern, as the kernel reads it.

    ``extent`` reads ``spacing_mm`` as the seed-to-last distance (step =
    ``spacing_mm / (count - 1)``); ``symmetric`` adds ``count - 1`` instances on
    the far side; ``flip`` reverses the direction.
    """

    direction: tuple[float, float, float]
    spacing_mm: float
    count: int
    extent: bool = False
    flip: bool = False
    symmetric: bool = False

    def indices(self) -> list[int]:
        """Instance indices along this direction, seed first: ``0, 1 .. n-1``,
        then ``-1 .. -(n-1)`` when symmetric."""
        forward = list(range(self.count))
        if not self.symmetric:
            return forward
        return [*forward, *(-k for k in range(1, self.count))]

    def step(self) -> float:
        if self.extent and self.count > 1:
            return self.spacing_mm / (self.count - 1)
        return self.spacing_mm


@dataclass(frozen=True)
class Placement:
    """Where a pattern's copies go: one rigid transform per placed instance.

    ``labels`` holds each placed instance's ``(i, j)`` index (the seed ``(0, 0)``
    and skipped instances are absent); ``total`` is the instance count the user
    asked for, seed and skipped instances included, for messages.
    """

    labels: tuple[tuple[int, int], ...]
    total: int
    place: Callable[[BodyShape, int], BodyShape]

    def apply(self, sources: Sequence[BodyShape]) -> list[BodyShape]:
        """Copies of every *source* at every placement, placement-outer and
        source-inner (the order the shipped helpers always used)."""
        return [
            self.place(source, n) for n in range(len(self.labels)) for source in sources
        ]


def instance_label(index: tuple[int, int]) -> str:
    """The naming label of instance ``(i, j)``: ``i3`` on a single row (the label
    every shipped pattern already uses), ``i2j1`` on a grid, ``m`` for minus."""

    def number(value: int) -> str:
        return str(value) if value >= 0 else f"m{-value}"

    i, j = index
    return f"i{number(i)}" if j == 0 else f"i{number(i)}j{number(j)}"


def _check_direction(direction: LinearDirection) -> Vector:
    """Validate one direction (count, spacing, then direction) to its unit."""
    _check_count(direction.count)
    if direction.spacing_mm <= 0.0:
        raise PatternSpacingError(
            f"Linear pattern spacing must be > 0, got {direction.spacing_mm} mm; "
            "instances would coincide."
        )
    unit = _linear_unit(direction.direction)
    return -unit if direction.flip else unit


def linear_placement(
    first: LinearDirection,
    second: LinearDirection | None = None,
    skip: frozenset[tuple[int, int]] = frozenset(),
) -> Placement:
    """The placements of a linear row or grid, in a fixed order.

    Instances are ``(i, j)`` over the two directions' index lists, ``j`` outer
    and ``i`` inner, seed and *skip* left out. Instance ``(i, j)`` is translated
    by ``i`` steps along the first direction plus ``j`` along the second; the
    ``j == 0`` row uses exactly the pre-grid arithmetic (``unit * (step * i)``).

    Raises:
        PatternCountError: a direction's count is below 1, or the grid's total
            is past MAX_PATTERN_COUNT.
        PatternSpacingError: a direction's spacing is <= 0.
        PatternDirectionError: a direction vector is (near) zero-length.
        PatternParallelError: the two directions are parallel.
    """
    unit_1 = _check_direction(first)
    step_1 = first.step()
    rows = [0]
    unit_2 = Vector(0.0, 0.0, 0.0)
    step_2 = 0.0
    if second is not None:
        unit_2 = _check_direction(second)
        if unit_1.cross(unit_2).length <= MIN_DIRECTION_MAGNITUDE:
            raise PatternParallelError(
                "The pattern's two directions are parallel, so the second one "
                "would place instances on top of the first row. Pick a direction "
                "across the first."
            )
        step_2 = second.step()
        rows = second.indices()
    columns = first.indices()
    total = len(columns) * len(rows)
    _check_count(total)
    labels = tuple(
        (i, j) for j in rows for i in columns if (i, j) != (0, 0) and (i, j) not in skip
    )
    offsets: list[Vector] = []
    for i, j in labels:
        if j == 0:
            offsets.append(unit_1 * (step_1 * i))
        elif i == 0:
            offsets.append(unit_2 * (step_2 * j))
        else:
            offsets.append(unit_1 * (step_1 * i) + unit_2 * (step_2 * j))
    return Placement(labels, total, lambda source, n: source.translate(offsets[n]))


def circular_placement(
    axis_point: tuple[float, float, float],
    axis_direction: tuple[float, float, float],
    angle_deg: float,
    count: int,
    skip: frozenset[int] = frozenset(),
) -> Placement:
    """The placements of a ring: ``k = 1 .. count - 1`` at ``angle_deg / count *
    k`` about the axis, *skip* left out (the closing position stays exclusive).

    Raises:
        PatternCountError: ``count`` outside 1 .. MAX_PATTERN_COUNT.
        PatternAxisError: the axis direction is (near) zero-length.
        PatternAngleError: ``angle_deg`` outside (0, 360].
    """
    _check_count(count)
    dx, dy, dz = axis_direction
    magnitude = math.sqrt(dx * dx + dy * dy + dz * dz)
    if magnitude <= MIN_DIRECTION_MAGNITUDE:
        raise PatternAxisError(
            "Circular pattern axis direction is zero-length; it defines no "
            "axis to rotate about."
        )
    if not 0.0 < angle_deg <= 360.0:
        raise PatternAngleError(
            f"Circular pattern sweep must be in (0, 360] degrees with more "
            f"than one instance, got {angle_deg}; a zero sweep collapses every "
            "copy onto the seed."
        )
    axis = Axis(Vector(*axis_point), Vector(dx, dy, dz))
    step = angle_deg / count
    labels = tuple((k, 0) for k in range(1, count) if k not in skip)
    return Placement(
        labels,
        count,
        lambda source, n: source.rotate(axis, step * labels[n][0]),  # pyright: ignore[reportUnknownMemberType]
    )


def pattern_union(
    body: BodyShape,
    placement: Placement,
    *,
    copies: list[BodyShape] | None = None,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Fuse whole-body copies of *body* at every placement (the ADD path).

    *body* unchanged when nothing is placed. *copies* receives the placed bodies.
    """
    if not placement.labels:
        return body
    placed = placement.apply([body])
    if copies is not None:
        copies.extend(placed)
    return _fuse_and_finalize(body, placed, placement.total, chain)


def pattern_cut(
    body: BodyShape,
    tools: Sequence[Solid],
    placement: Placement,
    *,
    copies: list[BodyShape] | None = None,
    placed_tools: list[BodyShape] | None = None,
    chain: ChainVolume | None = None,
) -> BodyShape:
    """Cut *tools* at every placement, with the VACUOUS-CUT FALLBACK (module
    docstring): when no placed copy reaches the body, replicate the body.

    For naming, *placed_tools* receives the tool copies the cut path subtracted,
    or *copies* the body copies the fallback fused; never both."""
    if not placement.labels:
        return body
    placed = placement.apply(tools)
    if not removal_reaches_body(body, placed):
        return pattern_union(body, placement, copies=copies, chain=chain)
    result = _cut_and_finalize(body, placed, placement.total, chain)
    if placed_tools is not None:
        placed_tools.extend(placed)
    return result


def canonical_axis_sense(direction: Vector) -> Vector:
    """*direction* turned so its largest-magnitude component is positive.

    The sense of a picked circle's or cylinder's axis is whatever orientation the
    kernel gave the curve, which an upstream edit can reverse. A stored pick
    records its sense separately (the feature layer aligns to it); this is the
    tie-break when it records none."""
    components = (direction.X, direction.Y, direction.Z)
    largest = max(components, key=abs)
    return -direction if largest < 0 else direction


def edge_axis(edge: Edge) -> tuple[Vector, Vector] | None:
    """The axis a picked edge defines: a straight edge's own line, or the line
    through a circular edge's centre normal to its plane. ``None`` for any other
    curve (it defines no axis)."""
    if edge.geom_type == GeomType.LINE:
        start, end = edge.position_at(0), edge.position_at(1)
        return Vector(start), Vector(end) - Vector(start)
    if edge.geom_type == GeomType.CIRCLE:
        return Vector(edge.arc_center), Vector(edge.normal())
    return None
