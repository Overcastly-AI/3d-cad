"""What a stored pick without a name is, on the body it is resolved against.

:func:`note_picks` runs in every evaluation, just before a feature is built, for
the picks saved before history names existed. It looks at the active body and its
face names, exactly what the handler is about to pass its resolvers, and decides
whether the pick may be named. The name backfill
(:mod:`geometry.features.ref_backfill`) reads the outcomes, so a part is not built
a second time to find them. A named pick costs nothing here.

THE RULE, and why it is this strict. A name stored on a pick outranks every
geometric tier but the exact one on the next rebuild (§14), so a wrong name is
a wrong part after the user's next size edit, with every feature ``ok``. So a
name is reported ONLY when all of this holds, and otherwise the pick keeps no
name and resolves exactly as it does today:

1. the STRICT tier alone pins EXACTLY ONE subshape: faces by
   :func:`planar_signatures_match` (tier 1), edges by
   :func:`edge_signatures_match` (the strict tier of every edge consumer). A
   pick that matches only through the durable, adjacent or named tiers was
   made on a different version of the part; which subshape it meant is the
   resolver's best guess, and a guess is never written down;
2. that subshape has a history name, computed by the pick side's own code
   (``face_names[i]`` as the overlay stamps it, :func:`edge_names` with
   ``runs=False`` as the overlay stamps it, :meth:`EdgeEnds.at` for
   ``end_a``), so the fields equal what a fresh pick would store;
3. the ROUND TRIP holds: the name alone pins the same subshape (``IsSame``)
   through the resolver's own named lookup, and the production resolver,
   given the signature with the name, answers ``exact`` on that subshape.
   Otherwise the outcome is ``name_not_unique`` and nothing is written.

An edge's ``end_a`` and adjacent-face names ride along only where they too
are unambiguous; a missing one stays null, as the pick side leaves it.

A pick that is not exact is still resolved, read-only, so the report says
which tier would carry it today (``not_exact:<tier>``), ``unresolved`` or
``ambiguous``. Nothing here changes what is built.
"""

from dataclasses import dataclass
from functools import cached_property
from typing import cast

from build123d import Edge, Face
from loft_wire.features import EvaluatedFeatureInput, PlanarFaceSignature, SubshapeRef
from loft_wire.ref_names import (
    AnySubshapeRef,
    RefNameOutcome,
    RefNameOutcomeKind,
    iter_subshape_ref_paths,
    ref_is_unnamed,
    signature_digest,
)
from loft_wire.signatures import EdgeSignature

from geometry.features.state import EvaluationState
from geometry.kernel.edges import (
    EdgeRecord,
    ResolvedEdge,
    edge_signatures_match,
    enumerate_edges,
    look_ahead_edges,
    resolve_edge_durable,
    resolve_edges_each,
)
from geometry.kernel.faces import (
    FaceResolutionError,
    PlanarCandidates,
    PlanarFaceRecord,
    SubshapeUnresolvedError,
    look_ahead,
)
from geometry.kernel.failures import log_kernel_failure
from geometry.kernel.naming import EdgeEnds, edge_names
from geometry.kernel.types import BodyShape


def _same(a: Face | Edge, b: Face | Edge) -> bool:
    """OCCT identity (``IsSame``: the same TShape at the same location)."""
    same = a.wrapped.IsSame(b.wrapped)  # pyright: ignore[reportUnknownMemberType, reportOptionalMemberAccess, reportUnknownVariableType, reportUnknownArgumentType]
    return bool(same)  # pyright: ignore[reportUnknownArgumentType]


@dataclass
class _Body:
    """The body one feature's picks resolve against, with its names; the
    expensive enumerations are computed once per feature, on first use."""

    shape: BodyShape
    face_names: list[str | None]

    @cached_property
    def faces(self) -> PlanarCandidates:
        return PlanarCandidates(self.shape, self.face_names)

    @cached_property
    def edges(self) -> list[EdgeRecord]:
        return enumerate_edges(self.shape)

    def edge_name(self, edge: Edge) -> str | None:
        # runs=False: the pick side (the overlay) names an edge only when it
        # alone bounds its two faces, and so does this.
        return edge_names(self.shape, self.face_names, [edge])[0]

    @cached_property
    def ends(self) -> EdgeEnds:
        return EdgeEnds(self.shape, self.face_names)


def note_picks(item: EvaluatedFeatureInput, state: EvaluationState) -> None:
    """Record in *state* what each unnamed pick of *item* is on the body its
    resolvers are about to see. Reads the body, and changes nothing else.

    A kernel error here says nothing about the feature, which reads the body in its
    own way and may well build: it is logged, and the picks have no outcome."""
    try:
        _note_picks(item, state)
    except Exception as exc:  # OCCT failure modes are not a stable taxonomy
        log_kernel_failure("note_picks", exc)
        state.ref_outcomes.pop(item.id, None)
        look_ahead(None)
        look_ahead_edges(None, [])


def _note_picks(item: EvaluatedFeatureInput, state: EvaluationState) -> None:
    refs = [
        (path, ref)
        for path, ref in iter_subshape_ref_paths(item.feature.params)
        if ref_is_unnamed(ref)
    ]
    if not refs:
        return
    shape = state.active_body
    body = None if shape is None else _Body(shape, state.face_names())
    state.ref_outcomes[item.id] = tuple(
        _outcome(item, path, ref, body) for path, ref in refs
    )
    if body is not None and "faces" in vars(body):
        look_ahead(body.faces)
    if body is not None and "edges" in vars(body):
        look_ahead_edges(body.shape, body.edges)


def _outcome(
    item: EvaluatedFeatureInput, path: str, ref: AnySubshapeRef, body: _Body | None
) -> RefNameOutcome:
    signature = ref.selector.signature
    base = RefNameOutcome(
        feature_id=item.id,
        path=path,
        kind="face" if isinstance(ref, SubshapeRef) else "edge",
        signature_sha256=signature_digest(signature),
        outcome="unresolved",
    )
    if body is None:
        return base
    if isinstance(signature, PlanarFaceSignature):
        update = _face_names(body, signature)
    else:
        update = _edge_names(body, signature)
    return base.model_copy(update=update)


def _face_names(body: _Body, signature: PlanarFaceSignature) -> dict[str, object]:
    faces = body.faces
    strict = faces.strict(signature)
    if len(strict) > 1:
        return {"outcome": "ambiguous"}
    if not strict:
        # Read-only: which tier would carry this pick today (no name to try).
        matches, tier = faces.match(signature)
        return {"outcome": _not_exact(len(matches), tier)}
    record = strict[0]
    if record.name is None:
        return {"outcome": "no_name"}
    name = str(record.name)
    if not _face_round_trip(faces, record, signature, name):
        return {"outcome": "name_not_unique"}
    return {"outcome": "named", "topo_name": name}


def _face_round_trip(
    faces: PlanarCandidates,
    record: PlanarFaceRecord,
    signature: PlanarFaceSignature,
    name: str,
) -> bool:
    """The name alone pins *record* (aliases included, as the resolver reads
    them), and the production matcher with the name answers exact on it."""
    held = faces.named(name)
    if held is None or not _same(held.face, record.face):
        return False
    named = signature.model_copy(update={"topo_name": name})
    matches, tier = faces.match(named)
    return tier == "exact" and len(matches) == 1 and _same(matches[0].face, record.face)


def _edge_names(body: _Body, signature: EdgeSignature) -> dict[str, object]:
    strict = [r for r in body.edges if edge_signatures_match(r.signature, signature)]
    if len(strict) > 1:
        return {"outcome": "ambiguous"}
    if not strict:
        (answer,) = resolve_edges_each(
            body.shape,
            [signature],
            face_names=body.face_names,
            records=body.edges,
        )
        if isinstance(answer, ResolvedEdge):
            return {"outcome": f"not_exact:{answer.tier}"}
        unresolved = isinstance(answer, SubshapeUnresolvedError)
        return {"outcome": _not_exact(0 if unresolved else 2, "durable")}
    record = strict[0]
    name = body.edge_name(record.edge)
    if name is None:
        return {"outcome": "no_name"}
    if not _edge_round_trip(body, record, signature, name):
        return {"outcome": "name_not_unique"}
    current = record.signature
    end_a = None
    if signature.end_a_topo_name is None:
        point = (current.end_a.x, current.end_a.y, current.end_a.z)
        end_a = body.ends.at(record.edge, point)
    adjacent = (
        None
        if signature.adjacent_faces is None
        else [
            _adjacent_name(body, face, record.edge) for face in signature.adjacent_faces
        ]
    )
    return {
        "outcome": "named",
        "topo_name": name,
        "end_a_topo_name": None if end_a is None else str(end_a),
        "adjacent_topo_names": adjacent,
    }


def _edge_round_trip(
    body: _Body, record: EdgeRecord, signature: EdgeSignature, name: str
) -> bool:
    # No other edge holds the name: one that did would leave both unnamed.
    named = signature.model_copy(update={"topo_name": name})
    try:
        resolved = resolve_edge_durable(
            body.shape, named, face_names=body.face_names, records=body.edges
        )
    except FaceResolutionError:
        return False
    return resolved.tier == "exact" and _same(resolved.edge, record.edge)


def _adjacent_name(body: _Body, face: PlanarFaceSignature, edge: Edge) -> str | None:
    """The name of a stored adjacent face, when it still matches ONE face
    exactly, that face bounds *edge*, and its name pins it alone."""
    if face.topo_name is not None:
        return None
    strict = body.faces.strict(face)
    if len(strict) != 1 or strict[0].name is None:
        return None
    record = strict[0]
    if not any(_same(e, edge) for e in record.face.edges()):
        return None
    name = str(record.name)
    held = body.faces.named(name)
    if held is None or not _same(held.face, record.face):
        return None
    return name


def _not_exact(count: int, tier: str) -> RefNameOutcomeKind:
    if count == 0:
        return "unresolved"
    if count > 1:
        return "ambiguous"
    return cast(RefNameOutcomeKind, f"not_exact:{tier}")
