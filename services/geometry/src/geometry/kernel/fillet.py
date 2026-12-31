"""Constant-radius edge fillet — round selected edges of the body chain.

The kernel half of the fillet feature (feature-tree design §4.3): the feature
layer hands in the current body (a service-internal :class:`Solid`) plus the
resolved edge set (from :func:`geometry.kernel.edges.select_edges` — the shared
geometric edge-selection plumbing, design §2.4, NOT topological naming) and the
validated radius. This module owns only the OCCT/build123d fillet call. Failure
raises the typed exception below with a **sanitized message** (no kernel
internals), which the feature layer maps 1:1 onto the ``fillet_failed``
``FeatureError`` code so geometry outcomes stay values at the boundary.

Determinism (RESEARCH §9): the OCCT fillet is a pure function of
``(body, edges, radius)``.
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false

from build123d import Edge, Face, Solid
from OCP.BRepFilletAPI import BRepFilletAPI_MakeFillet
from OCP.Standard import Standard_Failure
from OCP.StdFail import StdFail_NotDone
from OCP.TopoDS import TopoDS

from geometry.kernel.clock import ClockFailure
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.fillet_guard import (
    chain_turns,
    fillet_problem,
    max_tolerance,
    tangent_chain,
)
from geometry.kernel.fillet_isolation import (
    BlendCrashed,
    BlendTimedOut,
    needs_isolation,
    run_isolated,
    working_copy,
)
from geometry.kernel.healing import clean_shape
from geometry.kernel.lumps import assemble_lumps
from geometry.kernel.naming import OpHistory
from geometry.kernel.occt_lists import items_of
from geometry.kernel.reseam import CANDIDATES as RESEAM_CANDIDATES
from geometry.kernel.reseam import reseam_near
from geometry.kernel.types import BodyShape


class FilletError(RuntimeError):
    """The OCCT fillet failed or produced an unsupported result (e.g. a radius
    too large for the local geometry, self-intersecting the body)."""


class FilletSizeError(FilletError):
    """OCCT could not build the fillet and gave no reason, or built it by merging or
    severing a lump. Usually the radius does not fit the faces beside an edge, but
    an edge no radius fits (a cylinder's seam) ends here too, hence "may"."""

    def __init__(self, radius_mm: float) -> None:
        super().__init__(
            f"The {radius_mm:g} mm radius may not fit next to a picked edge. "
            "Try a smaller radius or other edges."
        )


class FilletTimeoutError(ClockFailure, FilletError):
    """The OCCT fillet ran past its CPU or wall-clock bound (an isolated blend,
    :mod:`geometry.kernel.fillet_isolation`) and was killed."""


def fillet_body(
    body: BodyShape,
    edges: list[Edge],
    radius_mm: float,
    *,
    history: OpHistory | None = None,
) -> BodyShape:
    """Round *edges* of *body* with a constant *radius_mm*; LUMP-COUNT-PRESERVING.

    *body* is a single :class:`~build123d.Solid` (the common case — byte-identical
    to before) OR a multi-lump :class:`~build123d.Compound` (§MB-4). OCCT's
    ``BRepFilletAPI`` fillets the named edges of whichever lumps own them and
    leaves the rest untouched, so a fillet on one lump of a k-lump body keeps all
    k lumps. A result whose lump count differs from the input is a merge/sever
    (unsupported) → :class:`FilletError`.

    Each picked edge rounds its whole tangent chain, as OCCT (and Fusion 360,
    SolidWorks, Onshape) propagate it: the chain
    (:func:`~geometry.kernel.fillet_guard.tangent_chain`) is what is blended
    and checked, so one edge of a tangent loop builds the loop picked whole.

    *history*, when given, receives each edge paired with the fillet face(s) it
    generated (``BRepFilletAPI_MakeFillet::Generated``), for face naming
    (:mod:`geometry.kernel.naming`), and in ``worked_on`` the copy of *body*
    the result was built on (its untouched faces are that copy's).

    *body* is never modified: OCCT fillets in place, so each attempt runs on a
    copy, and a result is only accepted when it passes
    :func:`~geometry.kernel.fillet_guard.fillet_problem` (closed, no looser
    than it may be, faces beyond the fillet's reach intact).

    Every fillet runs in a forked child of the blend server
    (:mod:`geometry.kernel.fillet_isolation`): OCCT can segfault in any blend,
    and a crash must cost this fillet, not the service.

    Raises:
        FilletError: the OCCT fillet failed or crashed, or changed the body's
            lump count (a radius too large for an adjacent face — design §7.6 /
            §MB-4).
        FilletTimeoutError: the isolated blend ran past its time bound.
    """
    if radius_mm <= 0:
        raise ValueError(f"radius_mm must be > 0, got {radius_mm}")
    lump_count = len(body.solids())
    input_tolerance = max_tolerance(body)
    # OCCT rounds each pick's whole tangent chain; every step below (the
    # isolation test, the blend, the guard, the history) works on that chain,
    # so one picked edge of a tangent loop is the loop picked edge by edge.
    edges = tangent_chain(body, edges)
    # OCCT fillets IN PLACE: a failed attempt can leave the input's vertices at
    # any tolerance (74 mm measured), so every attempt works on its own copy and
    # *body*, the caller's and the rebuild cache's, is never touched.
    isolate = needs_isolation(body, edges)
    try:
        work, work_edges, solids = _attempt(
            *working_copy(body, edges), radius_mm, history, isolate=isolate
        )
        problem = fillet_problem(work, work_edges, radius_mm, solids, input_tolerance)
        if problem is not None:
            raise _Rejected(problem)
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        if history is not None:
            history.generated.clear()
        if isinstance(exc, BlendTimedOut):
            log_kernel_failure("fillet", exc)
            raise _timed_out(radius_mm) from exc
        # A closed face's seam ending on or beside a filleted edge defeats the
        # OCCT blend (a parameterisation artefact, not geometry): retry on fresh
        # copies of the untouched input with those seams moved clear, widest gap
        # first (geometry.kernel.reseam), under the same checks.
        try:
            work, work_edges, solids = _retry(
                body, edges, radius_mm, history, input_tolerance, exc, isolate=isolate
            )
        except Exception as retry_exc:  # OCCT failure modes are not a stable taxonomy
            if history is not None:
                history.generated.clear()
            log_kernel_failure("fillet", exc)
            if isinstance(retry_exc, BlendTimedOut):
                raise _timed_out(radius_mm) from retry_exc
            if isinstance(exc, BlendCrashed):
                raise FilletError(
                    f"The {radius_mm:g} mm fillet could not be built on these "
                    "edges. Try another radius, or fillet the edges in separate "
                    "features."
                ) from exc
            if isinstance(exc, _Rejected):
                raise FilletError(
                    f"The {radius_mm:g} mm fillet came out wrong: {exc}. Try a "
                    "smaller radius, or fewer edges."
                ) from exc
            turning = chain_turns(body, edges)
            if turning is not None:
                raise FilletError(
                    f"The picked edges run on smoothly into a chain of {turning} "
                    "edges that turns from an outside corner to an inside one, and "
                    "one fillet cannot follow that turn. Pick edges on one side of it."
                ) from exc
            raise FilletSizeError(radius_mm) from exc
    if history is not None:
        # Report against the CALLER's edges (the names were taken on those),
        # and say which copy the result was built on (names re-anchor on it).
        back = {id(copy): edge for copy, edge in zip(work_edges, edges, strict=True)}
        history.generated = [
            (back.get(id(source), source), face) for source, face in history.generated
        ]
        history.worked_on = work

    if len(solids) != lump_count:
        raise FilletSizeError(radius_mm)
    # clean() removes redundant seam faces/edges the operation can leave behind,
    # keeping topology counts meaningful (and golden-assertable). k==1 returns a
    # bare cleaned Solid (byte-identical); a multi-lump body reassembles in the
    # explicit lump order (RESEARCH §9).
    if lump_count == 1:
        return clean_shape(solids[0])
    return assemble_lumps([clean_shape(solid) for solid in solids])


def _retry(
    body: BodyShape,
    edges: list[Edge],
    radius_mm: float,
    history: OpHistory | None,
    input_tolerance: float,
    first: Exception,
    *,
    isolate: bool,
) -> tuple[BodyShape, list[Edge], list[Solid]]:
    """The fillet on re-seamed copies of *body*, trying the seam placements
    widest gap first; raises *first* when none gives an accepted result (and
    a timed-out blend at once: the time bound is the user's, not per try)."""
    if not isinstance(body, Solid):
        raise first
    for choice in range(RESEAM_CANDIDATES):
        moved = reseam_near(body, edges, choice)
        if moved is None:
            break
        try:
            work, work_edges, solids = _attempt(
                *moved, radius_mm, history, isolate=isolate
            )
        except BlendTimedOut:
            raise
        except Exception:  # OCCT failure modes are not a stable taxonomy
            continue
        problem = fillet_problem(
            work, work_edges, radius_mm, solids, input_tolerance, reseamed=True
        )
        if problem is None:
            return work, work_edges, solids
        if history is not None:
            history.generated.clear()
    raise first


class _Rejected(RuntimeError):
    """The fillet built, but :func:`fillet_problem` found something wrong."""


def _timed_out(radius_mm: float) -> FilletTimeoutError:
    return FilletTimeoutError(
        f"The {radius_mm:g} mm fillet took too long to build and was stopped. Try "
        "fewer edges at a time, or another radius."
    )


def _attempt(
    work: BodyShape,
    work_edges: list[Edge],
    radius_mm: float,
    history: OpHistory | None,
    *,
    isolate: bool,
) -> tuple[BodyShape, list[Edge], list[Solid]]:
    """One fillet of a working copy, in-process or isolated; returns the copy
    the result was built on, its edges and the result's solids."""
    if not isolate:  # test-only seam: production always isolates
        return work, work_edges, _fillet(work, work_edges, radius_mm, history)
    return run_isolated("fillet", work, work_edges, radius_mm, history)


def _fillet(
    body: BodyShape, edges: list[Edge], radius_mm: float, history: OpHistory | None
) -> list[Solid]:
    """The OCCT fillet, as solids. Raises what it raises."""
    # fillet() carries Shape[Unknown] type params upstream (same gap
    # tessellate.py documents for export_gltf) — scoped ignore only.
    result = (
        body.fillet(radius_mm, edges)
        if history is None
        else _fillet_with_history(body, edges, radius_mm, history)
    )
    return list(result.solids())


def _fillet_with_history(
    body: BodyShape, edges: list[Edge], radius_mm: float, history: OpHistory
) -> BodyShape:
    """``Mixin3D.fillet`` (build123d 0.11), call for call, keeping the builder
    so its ``Generated`` history can be read. Raises what it raises."""
    builder = BRepFilletAPI_MakeFillet(body.wrapped)
    for edge in edges:
        builder.Add(radius_mm, edge.wrapped)
    try:
        result = Solid._make_3d_result(builder.Shape())  # pyright: ignore[reportPrivateUsage]
        if not result.is_valid:
            raise Standard_Failure
    except (StdFail_NotDone, Standard_Failure) as err:
        raise ValueError(
            f"Failed creating a fillet with radius of {radius_mm}"
        ) from err
    for edge in edges:
        for produced in items_of(builder.Generated(edge.wrapped)):
            history.generated.append((edge, Face(TopoDS.Face_s(produced))))
    return result
