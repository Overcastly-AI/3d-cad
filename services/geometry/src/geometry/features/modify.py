"""Modify features: fillet, chamfer, shell and draft.

Each resolves picked edges or faces on the body that OWNS them (the active body
when nothing is picked; HOLE-ACTIVE-BODY, :mod:`geometry.features.owner`),
replaces that body with the result and makes it active. None starts a body or
records a reflectable tool, which is why a ``features``-scope mirror refuses
them (mirror-semantics §4.3).
"""

import uuid

from build123d import Edge
from loft_wire.features import (
    BetweenEdgesSelector,
    ChamferFeature,
    DraftFeature,
    EdgeRuleSide,
    EdgeSelector,
    EvaluatedFeatureInput,
    FeatureEdgesSelector,
    FeatureError,
    FeatureWarning,
    FilletFeature,
    PickedEdgesSelector,
    ShellFeature,
)

from geometry.features.naming_hooks import (
    edge_blend_names,
    edge_sources,
    face_sources,
    offset_names,
    tilted_face_names,
)
from geometry.features.owner import (
    BodySet,
    edges_owner_body_id,
    faces_owner_body_id,
)
from geometry.features.state import (
    EvaluationState,
)
from geometry.kernel import (
    ChamferError,
    DraftError,
    FilletError,
    NoEdgesSelectedError,
    ShellError,
    ShellThicknessError,
    SubshapeAmbiguousError,
    SubshapeUnresolvedError,
    build_datum_plane,
    chamfer_body,
    draft_body,
    fillet_body,
    resolve_faces,
    select_edges,
    shell_body,
)
from geometry.kernel.edge_rules import RuleFaceSetUnavailableError
from geometry.kernel.naming import OpHistory
from geometry.kernel.provenance import attribute_faces
from geometry.kernel.shell import offset_history


def edges_target(selector: EdgeSelector, state: BodySet) -> uuid.UUID | FeatureError:
    """The body a fillet / chamfer modifies: the one owning its picked edges,
    or the active body for a predicate selection (which re-selects by rule).

    The preview asks this too, so it can never blend another body than the
    feature does."""
    owner = (
        edges_owner_body_id(selector.refs, state)
        if isinstance(selector, PickedEdgesSelector)
        else state.active_body_id
    )
    if isinstance(owner, FeatureError):
        return owner
    assert owner is not None, "callers gate on an active body"
    return owner


def _select_edges(
    selector: EdgeSelector,
    body_id: uuid.UUID,
    state: EvaluationState,
    *,
    empty_code: str,
    chamfer: bool = False,
) -> list[Edge] | FeatureError:
    """The edges a fillet / chamfer takes on body *body_id*, or its typed error.

    A RULE reads the per-face feature attribution at this point of the tree
    (the faces the viewport lights for each feature), computed here and only
    for a rule. A rule may come back EMPTY; the caller turns that into a
    warning on an ok feature rather than an error.
    """
    body = state.bodies[body_id]
    names = state.body_face_names(body_id)
    owners: list[uuid.UUID | None] = []
    if isinstance(selector, FeatureEdgesSelector | BetweenEdgesSelector) and any(
        side.features for side in _rule_sides(selector)
    ):
        owners = attribute_faces(
            body, state.provenance.freeze(), state.provenance.fingerprint_of
        )
    try:
        return select_edges(
            body,
            selector,
            tally=state.subshape_tally,
            face_names=names,
            owners=owners,
            chamfer=chamfer,
        )
    except NoEdgesSelectedError as exc:
        return FeatureError(code=empty_code, message=str(exc))
    except RuleFaceSetUnavailableError as exc:
        return FeatureError(code="edge_rule_unavailable", message=str(exc))
    except SubshapeUnresolvedError as exc:
        return FeatureError(code="subshape_unresolved", message=str(exc))
    except SubshapeAmbiguousError as exc:
        return FeatureError(code="subshape_ambiguous", message=str(exc))


def _rule_sides(
    selector: FeatureEdgesSelector | BetweenEdgesSelector,
) -> list[EdgeRuleSide]:
    if isinstance(selector, FeatureEdgesSelector):
        return [selector.source]
    return [selector.a, selector.b]


def rule_no_edges_warning(verb: str) -> FeatureWarning:
    """The ``rule_no_edges`` warning: the rule ran and found nothing to *verb*.

    One wording for the feature and the dialog's preview."""
    return FeatureWarning(
        code="rule_no_edges",
        message=(
            f"This rule found no edge to {verb} on this rebuild, so the body is "
            "unchanged. The features or faces it names may have been removed or "
            "no longer meet; edit the rule or pick edges."
        ),
    )


def _warn_no_rule_edges(state: EvaluationState, verb: str) -> None:
    state.feature_warning = rule_no_edges_warning(verb)


def _evaluate_fillet(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Round selected edges of the current body chain (body-affecting, §4.3).

    Fillet operates on the implicit single body (design §7.6), so it needs a
    prior body-affecting feature (``no_target_body`` otherwise). Edges are
    resolved by the geometric selector (design §2.4 — NOT topological naming):
    an empty match is ``no_fillet_edges``; a kernel failure is
    ``fillet_failed``. the active body is only replaced on success (strict-prefix
    rule tessellates the last-good body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, FilletFeature), "registry dispatches on type='fillet'"
    params = feature.params

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_target_body",
            message=(
                "Fillet requires an existing body, but no body-affecting "
                "feature precedes this one; add an extrude first."
            ),
        )

    body_id = edges_target(params.edges, state)
    if isinstance(body_id, FeatureError):
        return body_id
    active = state.bodies[body_id]
    names = state.body_face_names(body_id)
    edges = _select_edges(params.edges, body_id, state, empty_code="no_fillet_edges")
    if isinstance(edges, FeatureError):
        return edges
    if not edges:
        _warn_no_rule_edges(state, "round")
        state.active_body_id = body_id
        return None

    history, sources = OpHistory(), edge_sources(active, names, edges)
    try:
        filleted = fillet_body(active, edges, params.radius_mm, history=history)
    except FilletError as exc:
        return FeatureError(code="fillet_failed", message=str(exc))
    state.set_body(
        body_id,
        filleted,
        edge_blend_names(item.id, "fillet", history, sources),
        worked_on=history.worked_on,
    )
    state.active_body_id = body_id
    return None


def _evaluate_chamfer(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Bevel selected edges of the current body chain (body-affecting, §4.3).

    The chamfer sibling of :func:`_evaluate_fillet` — same shape, same edge
    plumbing (:func:`select_edges`, design §2.4), same single-body requirement
    (``no_target_body`` otherwise, design §7.6). An empty match is
    ``no_chamfer_edges``; a kernel failure is ``chamfer_failed``. The active body
    is only replaced on success (strict-prefix rule tessellates the last-good
    body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, ChamferFeature), "registry dispatches on type='chamfer'"
    params = feature.params

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_target_body",
            message=(
                "Chamfer requires an existing body, but no body-affecting "
                "feature precedes this one; add an extrude first."
            ),
        )

    body_id = edges_target(params.edges, state)
    if isinstance(body_id, FeatureError):
        return body_id
    active = state.bodies[body_id]
    names = state.body_face_names(body_id)
    edges = _select_edges(
        params.edges, body_id, state, empty_code="no_chamfer_edges", chamfer=True
    )
    if isinstance(edges, FeatureError):
        return edges
    if not edges:
        _warn_no_rule_edges(state, "bevel")
        state.active_body_id = body_id
        return None

    history, sources = OpHistory(), edge_sources(active, names, edges)
    try:
        chamfered = chamfer_body(active, edges, params.distance_mm, history=history)
    except ChamferError as exc:
        return FeatureError(code="chamfer_failed", message=str(exc))
    state.set_body(
        body_id,
        chamfered,
        edge_blend_names(item.id, "chamfer", history, sources),
        worked_on=history.worked_on,
    )
    state.active_body_id = body_id
    return None


def _evaluate_shell(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Hollow the current body to a uniform wall, opening picked faces (§4.3).

    Shell modifies the implicit single body (design §7.6), so it needs a prior
    body-affecting feature (``no_prior_body`` otherwise). The faces to REMOVE
    (leave open) are resolved by the picked-FACE resolver
    (:func:`resolve_faces` — the SAME stage-1 planar-face signature the
    ``on_face`` datum uses, NOT a parallel taxonomy): a ref that no longer
    resolves is ``subshape_unresolved``, a congruent twin ``subshape_ambiguous``.
    An EMPTY faces list is a valid sealed (fully-enclosed) hollow — never an
    error. A thickness that collapses the cavity is ``shell_thickness_too_large``
    (OCCT's silent too-thick path, caught by the material-removed invariant); a
    kernel offset failure is ``shell_failed`` (belt-and-braces). The active body
    is only replaced on success (strict-prefix rule tessellates the last-good
    body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, ShellFeature), "registry dispatches on type='shell'"
    params = feature.params

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "Shell requires an existing body, but no body-affecting feature "
                "precedes this one; add a feature that creates a body first."
            ),
        )

    body_id = faces_owner_body_id(params.faces.refs, state)
    if isinstance(body_id, FeatureError):
        return body_id
    assert body_id is not None, "an active body exists"
    active = state.bodies[body_id]
    names = state.body_face_names(body_id)
    try:
        faces = resolve_faces(
            active,
            [ref.selector.signature for ref in params.faces.refs],
            tally=state.subshape_tally,
            face_names=names,
        )
    except SubshapeUnresolvedError as exc:
        return FeatureError(code="subshape_unresolved", message=str(exc))
    except SubshapeAmbiguousError as exc:
        return FeatureError(code="subshape_ambiguous", message=str(exc))

    worked = OpHistory()
    try:
        shelled = shell_body(
            active,
            faces,
            params.thickness_mm,
            sharp=params.shell_type == "sharp",
            history=worked,
        )
    except ShellThicknessError as exc:
        return FeatureError(code="shell_thickness_too_large", message=str(exc))
    except ShellError as exc:
        return FeatureError(code="shell_failed", message=str(exc))
    # Each inner wall is named from the face it offsets (DESIGN-INTENT-REFS
    # step 3): ``<shell id>:offset:<that face's name>``. The shell ran on a
    # copy of the body (kernel/working_faces.py), whose faces are the result's
    # kept faces; the copy keeps the body's face order, so the names align.
    source_body = active if worked.worked_on is None else worked.worked_on
    sources = face_sources(source_body, names)
    history = OpHistory(
        generated=[*offset_history(source_body, shelled, params.thickness_mm)]
    )
    state.set_body(
        body_id,
        shelled,
        offset_names(item.id, history, sources),
        worked_on=worked.worked_on,
    )
    state.active_body_id = body_id
    return None


def _evaluate_draft(
    item: EvaluatedFeatureInput, state: EvaluationState
) -> FeatureError | None:
    """Taper picked faces of the current body by a constant angle (§4.3).

    Draft modifies the implicit single body (design §7.6), so it needs a prior
    body-affecting feature (``no_prior_body`` otherwise). The faces to TAPER are
    resolved by the picked-FACE resolver (:func:`resolve_faces` — the SAME
    stage-1 planar-face signature shell / the ``on_face`` datum use, NOT a
    parallel taxonomy): a ref that no longer resolves is ``subshape_unresolved``,
    a congruent twin ``subshape_ambiguous``. Unlike shell, an EMPTY selection has
    nothing to taper → ``no_draft_faces`` (draft is not a no-op). The neutral
    plane (the fixed plane, whose normal is the pull direction) is built from a
    principal datum through the SAME :func:`build_datum_plane` an offset datum
    uses (no picked geometry — independent of topological naming). A kernel draft
    failure (angle too large / undraftable face — OCCT RAISES, never a silent bad
    body) is ``draft_failed``. the active body is only replaced on success
    (strict-prefix rule tessellates the last-good body, §4.3).
    """
    feature = item.feature
    assert isinstance(feature, DraftFeature), "registry dispatches on type='draft'"
    params = feature.params

    active = state.active_body
    if active is None:
        return FeatureError(
            code="no_prior_body",
            message=(
                "Draft requires an existing body, but no body-affecting feature "
                "precedes this one; add a feature that creates a body first."
            ),
        )

    body_id = faces_owner_body_id(params.faces.refs, state)
    if isinstance(body_id, FeatureError):
        return body_id
    assert body_id is not None, "an active body exists"
    active = state.bodies[body_id]
    names = state.body_face_names(body_id)
    try:
        faces = resolve_faces(
            active,
            [ref.selector.signature for ref in params.faces.refs],
            tally=state.subshape_tally,
            face_names=names,
        )
    except SubshapeUnresolvedError as exc:
        return FeatureError(code="subshape_unresolved", message=str(exc))
    except SubshapeAmbiguousError as exc:
        return FeatureError(code="subshape_ambiguous", message=str(exc))

    if not faces:
        return FeatureError(
            code="no_draft_faces",
            message=(
                "Draft must taper at least one face, but the picked-face "
                "selection is empty; pick the faces to taper."
            ),
        )

    neutral = build_datum_plane(
        params.neutral_plane.base,
        params.neutral_plane.offset_mm,
        params.neutral_plane.flip,
    )
    history = OpHistory()
    sources = face_sources(active, names)
    try:
        drafted = draft_body(active, faces, neutral, params.angle_deg, history=history)
    except DraftError as exc:
        return FeatureError(code="draft_failed", message=str(exc))
    state.set_body(
        body_id,
        drafted,
        tilted_face_names(history, sources),
        worked_on=history.worked_on,
    )
    state.active_body_id = body_id
    return None
