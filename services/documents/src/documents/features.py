"""``/api/v1/parts/{part_id}/features`` — the ordered feature tree.

Implements the write rules of docs/design/feature-tree.md: reference validity
(§2.2 — same part, strictly earlier, type-compatible), materialized
``feature_dependencies`` edges rewritten in the same transaction (§2.3), the
409-with-dependents delete pre-check (§2.3), optimistic concurrency via
``tree_version`` (stale write → **422**, keeping 409 unambiguous for the
dependents conflict — §1.2), rollback-bar semantics (§3), and dense-integer
renumbering (§1.2).

Renumbering is written collision-free under IMMEDIATE unique checking
(suffix shifts walk in index order; reorders run in two phases through a
disjoint index range), so the same code is correct on Postgres — where
``uq_features_part_order`` is additionally DEFERRABLE — and on the SQLite
test dialect, which cannot defer unique constraints (documents/db.py).

Trust model, principal header, and uniform-404 ownership scoping are shared
with :mod:`documents.parts`; feature routes authorize against the OWNING part
(§1.2) — features carry no ACLs of their own.
"""

import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from loft_plugins import PLUGIN_UPDATE_UNAVAILABLE
from loft_wire.appearances import BodyAppearance
from loft_wire.body_names import BodyName
from loft_wire.face_appearances import FaceAppearance
from loft_wire.features import (
    AuthoredEnvelope,
    CustomFeature,
    EvaluatedFeatureInput,
    EvaluateTreeRequest,
    FeatureCreate,
    FeatureDependent,
    FeatureDependents,
    FeatureMutationResponse,
    FeatureReorderRequest,
    FeatureResponse,
    FeatureSuppressRequest,
    FeatureTreeResponse,
    FeatureUpdate,
    PluginUpdateRequest,
    RollbackBarMove,
    UndoRedoRequest,
)
from loft_wire.in_context import carry_resolved
from loft_wire.legacy_twist import (
    EXTRUDE_TWIST_DEPRECATED_CODE,
    EXTRUDE_TWIST_DEPRECATED_MESSAGE,
    authors_extrude_twist,
)
from loft_wire.materials import MaterialAssignment, with_member_materials
from loft_wire.names import clean_name
from loft_wire.parts import EVALUATE_BEFORE_DESCRIPTION
from loft_wire.plugin_update import PluginUpdateResponse
from loft_wire.ref_names import carry_ref_names
from loft_wire.tree_edits import SkippedPluginUpdate
from py_kit import (
    ApiError,
    ConflictError,
    NotFoundError,
    ValidationApiError,
    get_logger,
)
from py_kit.db import SessionDep
from pydantic import ValidationError
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db, history
from documents.custom_features import (
    SentMembers,
    authored_references,
    check_tree_size,
    expanded_size,
    host_id,
    is_body_affecting,
    member_targets,
    plugin_update_of,
    plugin_warnings,
    prepare_custom_write,
    reexpand_hosts,
    reexpand_pickers,
    reexpand_reordered,
    stored_host_id,
    updated_envelope,
)
from documents.expansion import check_budget, check_deadline, deadline, off_loop
from documents.fastener_rows import fastener_of
from documents.feature_expressions import (
    enter_units,
    evaluation_features,
    formula_warnings,
    load_feature,
    resolve_for_write,
)
from documents.hole_points import with_point_ids
from documents.id_remap import naming_ids_of
from documents.in_context import check_links
from documents.offer_cache import publish_effects, staged_effects
from documents.parts import Principal, get_owned_part, section_view_feature_refs
from documents.ref_backfill import backfill_written_params
from documents.references import check_new_references

_logger = get_logger("documents.features")

router = APIRouter(prefix="/api/v1/parts", tags=["features"])


# --- shared plumbing --------------------------------------------------------------


def ensure_fresh(part: db.Part, expected_tree_version: int) -> None:
    """Optimistic-concurrency gate: stale writes are 422 (design §1.2).

    422 — NOT 409 — so the two write-failure modes are distinguishable by
    status alone (409 stays reserved for the delete-with-dependents conflict).
    """
    if part.tree_version != expected_tree_version:
        raise ValidationApiError(
            "Stale tree version: the part's feature tree changed since it "
            "was last read.",
            code="stale_tree_version",
            details={
                "provided": expected_tree_version,
                "current": part.tree_version,
            },
        )


async def _ordered_features(
    session: AsyncSession, part_id: uuid.UUID
) -> list[db.Feature]:
    """The part's tree, ``ORDER BY order_index`` (total by uniqueness).

    ``populate_existing`` refreshes identity-map instances whose
    ``order_index`` was renumbered via Core UPDATEs in this transaction.
    """
    result = await session.execute(
        select(db.Feature)
        .where(db.Feature.part_id == part_id)
        .order_by(db.Feature.order_index)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _get_feature(
    session: AsyncSession, part: db.Part, feature_id: uuid.UUID
) -> db.Feature:
    """A feature of *part*, or 404 (unknown id == another part's id)."""
    feature = await session.get(db.Feature, feature_id)
    if feature is None or feature.part_id != part.id:
        raise NotFoundError("Feature not found.", code="feature_not_found")
    return feature


def reject_import_with_prior_body(
    envelope: AuthoredEnvelope,
    position: int,
    features: list[db.Feature],
) -> None:
    """Guard the import base-feature invariant (docs/design/step-import.md §1).

    An ``import`` SETS the part's base body, so — like the geometry service's
    per-feature ``import_with_prior_body`` rebuild error (§5) — it is only valid
    when no body-producing feature precedes it. Enforcing it at write time turns
    the "STEP onto a part that already has a body" case into a legible 422 at
    upload/create, rather than a feature that is persisted only to fail every
    later evaluation. Non-body-affecting features before the import (an early
    datum or sketch) are fine — only a prior body is rejected.
    """
    if envelope.type != "import":
        return
    prior_body = next(
        (
            feature
            for feature in features
            if feature.order_index < position and is_body_affecting(feature)
        ),
        None,
    )
    if prior_body is not None:
        raise ValidationApiError(
            "An import sets the part's base body, so it cannot follow another "
            "body-producing feature.",
            code="import_with_prior_body",
            details={
                "prior_feature_id": str(prior_body.id),
                "prior_feature_type": prior_body.type,
            },
        )


def reject_new_extrude_twist(
    envelope: AuthoredEnvelope, stored: db.Feature | None = None
) -> None:
    """Refuse authoring a deprecated extrude twist (:mod:`loft_wire.legacy_twist`).

    *stored* is the row a PATCH replaces. A stored legacy twist carried
    through unchanged, or removed, passes; setting or changing one is a 422
    pointing to Sweep with twist.
    """
    if authors_extrude_twist(envelope, None if stored is None else stored.params):
        raise ValidationApiError(
            EXTRUDE_TWIST_DEPRECATED_MESSAGE,
            code=EXTRUDE_TWIST_DEPRECATED_CODE,
            details={
                "field": "twist_angle_deg",
                "use": "sweep",
                "plugin": "loft.twisted_prism",
            },
        )


def validate_references(
    envelope: AuthoredEnvelope,
    order_index: int,
    features_by_id: dict[uuid.UUID, db.Feature],
) -> list[uuid.UUID]:
    """Apply the §2.2 write rules; return the referenced feature ids.

    1. same part — the lookup map is built from this part's features only, so
       a cross-part (or unknown) id fails here; the composite FKs are the DB
       backstop.
    2. strictly earlier — target ``order_index`` < the referrer's.
    3. type-compatible — the slot's ``allowed_types`` from py-kit.

    A reference to a custom feature's generated MEMBER (a pick on its
    geometry, RESEARCH §23) is checked against the member's type and the
    custom feature's position, and its edge is the custom feature's row.
    """
    members = member_targets(list(features_by_id.values()))
    target_ids: list[uuid.UUID] = []
    for reference in authored_references(envelope):
        ref_id = reference.ref.feature_id
        target = features_by_id.get(ref_id)
        target_type = None if target is None else target.type
        if target is None and ref_id in members:
            target, target_type = members[ref_id]
        if target is None or target_type is None:
            raise ValidationApiError(
                f"Referenced feature {ref_id} does not exist in this part.",
                code="reference_not_found",
                details={"slot": reference.slot, "feature_id": str(ref_id)},
            )
        if target.order_index >= order_index:
            raise ValidationApiError(
                f"Referenced feature {ref_id} must come strictly earlier in the tree.",
                code="reference_not_earlier",
                details={"slot": reference.slot, "feature_id": str(ref_id)},
            )
        allowed = reference.allowed_types
        if "*" not in allowed and target_type not in allowed:
            raise ValidationApiError(
                f"Slot {reference.slot!r} cannot reference a {target_type!r} feature.",
                code="reference_type_invalid",
                details={
                    "slot": reference.slot,
                    "feature_id": str(ref_id),
                    "actual_type": target_type,
                    "allowed_types": sorted(allowed),
                },
            )
        target_ids.append(target.id)
    return target_ids


async def _rewrite_edges(
    session: AsyncSession,
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    target_ids: list[uuid.UUID],
) -> None:
    """Rewrite the feature's materialized dependency edges (design §2.3)."""
    await session.execute(
        delete(db.FeatureDependency).where(
            db.FeatureDependency.feature_id == feature_id
        )
    )
    for target_id in sorted(set(target_ids)):
        session.add(
            db.FeatureDependency(
                part_id=part_id,
                feature_id=feature_id,
                references_feature_id=target_id,
            )
        )


async def _shift_indexes(
    session: AsyncSession, part_id: uuid.UUID, from_index: int, by: int
) -> None:
    """Shift ``order_index`` of every feature at/after *from_index* by ±1.

    Row-at-a-time in collision-free order (descending for +1, ascending for
    -1) so the shuffle is legal even under IMMEDIATE unique checking (SQLite).
    """
    result = await session.execute(
        select(db.Feature.id, db.Feature.order_index)
        .where(db.Feature.part_id == part_id, db.Feature.order_index >= from_index)
        .order_by(db.Feature.order_index.desc() if by > 0 else db.Feature.order_index)
    )
    for feature_id, order_index in result.all():
        await session.execute(
            update(db.Feature)
            .where(db.Feature.id == feature_id)
            .values(order_index=order_index + by)
        )


async def _reframe_hosts(
    session: AsyncSession, part: db.Part, hosts: list[uuid.UUID | None]
) -> None:
    """Re-expand the hosts (walls) of a written hosted feature (a door), on
    the tree as written; refuses the write when a host cannot frame it
    (:func:`documents.custom_features.reexpand_hosts`)."""
    if any(host is not None for host in hosts):
        rows = await _ordered_features(session, part.id)
        await off_loop(reexpand_hosts, part, rows, hosts)


def _stored_envelope(row: db.Feature) -> AuthoredEnvelope | None:
    """The stored feature, or ``None`` when it no longer loads."""
    try:
        return load_feature(row)[0]
    except ValidationError:
        return None


def _bar_index(part: db.Part, features: Sequence[db.Feature]) -> int | None:
    """The rollback bar's ``order_index``, or None when the bar is at the tip."""
    if part.rollback_feature_id is None:
        return None
    for feature in features:
        if feature.id == part.rollback_feature_id:
            return feature.order_index
    # Unreachable by invariant (bar always points into the part, §1.2/§3);
    # fail loudly rather than mislabel rolled-back rows.
    raise RuntimeError(
        f"rollback bar {part.rollback_feature_id} not found in part {part.id}"
    )


def _to_response(
    feature: db.Feature,
    bar_index: int | None,
    part: db.Part,
    rows: Sequence[db.Feature],
) -> FeatureResponse:
    """Row → DTO: envelope reassembled, params upcast on read (design §1.4),
    its stored formulas' bare-number warnings (FORMULA-BARE-UNIT) and a
    roof's tails through the wall sheathing (ROOF-THROUGH-SHEATHING-UPDATE),
    read against the part's ordered *rows*."""
    envelope = load_feature(feature)[0]
    return FeatureResponse(
        id=feature.id,
        part_id=feature.part_id,
        order_index=feature.order_index,
        name=feature.name,
        feature=envelope,
        rolled_back=bar_index is not None and feature.order_index > bar_index,
        created_at=feature.created_at,
        updated_at=feature.updated_at,
        formula_warnings=formula_warnings(part, envelope),
        plugin_warnings=plugin_warnings(part, feature, rows),
        plugin_update=plugin_update_of(part, feature, rows),
        naming_ids=naming_ids_of(part, feature),
    )


def _tree_of(
    part: db.Part, features: Sequence[db.Feature], can_undo: bool, can_redo: bool
) -> FeatureTreeResponse:
    """The tree response of the loaded *features*: each row's offer is a dry
    run (:func:`plugin_update_of`), so this runs off the loop."""
    bar_index = _bar_index(part, features)
    return FeatureTreeResponse(
        part_id=part.id,
        tree_version=part.tree_version,
        rollback_feature_id=part.rollback_feature_id,
        features=[
            _to_response(feature, bar_index, part, features) for feature in features
        ],
        can_undo=can_undo,
        can_redo=can_redo,
        fastener=fastener_of(features),
    )


def _staged[**P, T](
    build: Callable[P, T], *args: P.args, **kwargs: P.kwargs
) -> tuple[T, dict[Any, Any]]:
    """*build* with its dry runs staged (:func:`staged_effects`): for a
    response read before its commit."""
    with staged_effects() as staged:
        return build(*args, **kwargs), staged


async def tree_response(session: AsyncSession, part: db.Part) -> FeatureTreeResponse:
    features = await _ordered_features(session, part.id)
    can_undo, can_redo = await history.PART_HISTORY.availability(session, part)
    return await off_loop(_tree_of, part, features, can_undo, can_redo)


async def commit_with_tree(
    session: AsyncSession,
    part: db.Part,
    what: str,
    instead: str = "Try again in a moment.",
) -> FeatureTreeResponse:
    """Commit a write and answer with its tree, the tree read BEFORE the
    commit (in the same transaction, so the same rows) and the commit
    refused past the request's budget (PLUGIN-UPDATE-OFFLOOP): once a write
    commits, nothing slow is left before its answer, so the gateway never
    times out on work that was done."""
    features = await _ordered_features(session, part.id)
    can_undo, can_redo = await history.PART_HISTORY.availability(session, part)
    tree, staged = await off_loop(_staged, _tree_of, part, features, can_undo, can_redo)
    check_budget(what, instead)
    await session.commit()
    publish_effects(staged)
    return tree


async def commit_with_feature(
    session: AsyncSession, part: db.Part, feature: db.Feature, what: str
) -> FeatureMutationResponse:
    """:func:`commit_with_tree` for a write that answers with one feature."""
    rows = await _ordered_features(session, part.id)
    response, staged = await off_loop(
        _staged, _to_response, feature, _bar_index(part, rows), part, rows
    )
    check_budget(what)
    await session.commit()
    publish_effects(staged)
    return FeatureMutationResponse(feature=response, tree_version=part.tree_version)


# --- routes -----------------------------------------------------------------------


@router.get("/{part_id}/features")
async def get_feature_tree(
    part_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> FeatureTreeResponse:
    """The ordered feature tree (uniform 404 for unknown/foreign parts)."""
    part = await get_owned_part(session, owner_id, part_id)
    return await tree_response(session, part)


async def evaluation_prefix(
    session: AsyncSession,
    part: db.Part,
    *,
    before: uuid.UUID | None = None,
    members_out: SentMembers | None = None,
) -> list[EvaluatedFeatureInput]:
    """The part's evaluation-ready feature prefix (design §4.2 / §3 / §1.4).

    The shared body behind :func:`get_evaluation_request` AND the assembly
    evaluation-request (``documents.assemblies``, which needs the SAME prefix per
    instanced part — DRY, one rollback/upcast implementation). The rollback bar is
    applied HERE (only the prefix up to and including the bar, §3) and every params
    blob is upcast to its current version on read (§1.4), so geometry only ever sees
    a current-version, rollback-applied list — never a hint that rollback exists.

    ``before`` replaces the stored bar with a transient one for this read only:
    the features strictly before that feature, which is exactly the prefix a bar
    on the preceding feature would give (Edit feature's input body). Nothing is
    written. A feature that is not this part's is a 404.
    """
    features = await _ordered_features(session, part.id)
    if before is None:
        bar_index = _bar_index(part, features)
    else:
        stop = next((feature for feature in features if feature.id == before), None)
        if stop is None:
            raise NotFoundError("Feature not found.", code="feature_not_found")
        bar_index = stop.order_index - 1
    # Every formula is resolved against the part's parameters here, once, so
    # geometry receives numbers only (PART-PARAMETERS, RESEARCH §20). Each
    # custom feature is expanded: off the loop.
    return await off_loop(
        evaluation_features,
        part,
        [
            feature
            for feature in features
            if bar_index is None or feature.order_index <= bar_index
        ],
        members_out,
    )


def part_materials(part: db.Part) -> MaterialAssignment | None:
    """The part's stored material assignment, or ``None`` when it has none.

    The ONE read of the ``parts.materials`` column (CLAUDE.md DRY): the part
    evaluation-request and the assembly evaluation-request both go through here,
    so an instanced part is evaluated with exactly the materials the part itself
    is evaluated with. ``None`` out means no material anywhere in the document,
    which geometry reports as NO mass — not zero (docs/design/materials.md §2).
    """
    if not part.materials:
        return None
    return MaterialAssignment.model_validate(part.materials)


def part_body_names(part: db.Part) -> list[BodyName]:
    """The part's stored body renames (BODY-NAMES), ``[]`` when it has none:
    the one read of the ``parts.body_names`` column."""
    return [
        # Cleaned, not refused: a rename stored before the names rule
        # (loft_wire.names) must not fail every read of the part.
        BodyName.model_validate({**entry, "name": clean_name(str(entry["name"]))})
        for entry in part.body_names or []
    ]


def part_appearances(part: db.Part) -> list[BodyAppearance]:
    """The part's stored body appearances (APPEARANCE), ``[]`` when every body
    is drawn in the default grey: the one read of ``parts.appearances``."""
    return [BodyAppearance.model_validate(entry) for entry in part.appearances or []]


def part_face_appearances(part: db.Part) -> list[FaceAppearance]:
    """The part's coloured faces (APPEARANCE-PER-FACE), ``[]`` when none is."""
    return [FaceAppearance.model_validate(e) for e in part.face_appearances or []]


def check_readable(part: db.Part) -> None:
    """Refuse (422) a copied or imported *part*, before it is stored, whose
    header could not be read back: one such row fails every list it is in."""
    try:
        part_materials(part)
        part_body_names(part)
        part_appearances(part)
        part_face_appearances(part)
    except ValidationError as exc:
        raise ValidationApiError(
            "This part's materials, body names or appearances are damaged, so it "
            "was not copied.",
            code="part_copy_invalid",
            details={"errors": exc.error_count()},
        ) from exc


def evaluation_materials(part: db.Part, sent: SentMembers) -> MaterialAssignment | None:
    """The materials an evaluation of *part* is sent with: the stored
    assignment plus every plugin member's own material (the members *sent*
    by :func:`evaluation_prefix`), the user's per-body override winning
    (:func:`loft_wire.materials.with_member_materials`). Part, assembly and
    cut-list requests all go through here, so a member weighs the same in each.
    """
    return with_member_materials(
        part_materials(part),
        {
            member_id: member.metadata.material
            for member_id, (_envelope, member) in sent.items()
            if member.metadata is not None
        },
    )


@router.get("/{part_id}/evaluation-request")
async def get_evaluation_request(
    part_id: uuid.UUID,
    owner_id: Principal,
    session: SessionDep,
    before: Annotated[
        uuid.UUID | None, Query(description=EVALUATE_BEFORE_DESCRIPTION)
    ] = None,
) -> EvaluateTreeRequest:
    """The evaluation-ready feature list (design §4.2), for the gateway to
    forward to the geometry service verbatim.

    Documents owns everything geometry must never know about: the rollback
    bar is applied HERE (only the prefix up to and including the bar is
    returned, §3), params are upcast to current versions on read (§1.4), and
    the order is the total ``order_index`` order. ``tree_version`` rides
    along as the cache/correlation key, and the part's material assignment
    rides along because mass is derived from it (materials.md §2) — the one
    thing on this request that is not pure geometry intent.
    """
    part = await get_owned_part(session, owner_id, part_id)
    sent: SentMembers = {}
    features = await evaluation_prefix(session, part, before=before, members_out=sent)
    return EvaluateTreeRequest(
        part_id=part.id,
        tree_version=part.tree_version,
        features=features,
        materials=evaluation_materials(part, sent),
    )


@router.get("/{part_id}/features/{feature_id}")
async def get_feature(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureResponse:
    """One feature of an owned part."""
    part = await get_owned_part(session, owner_id, part_id)
    feature = await _get_feature(session, part, feature_id)
    features = await _ordered_features(session, part.id)
    return await off_loop(
        _to_response, feature, _bar_index(part, features), part, features
    )


@router.post("/{part_id}/features", status_code=status.HTTP_201_CREATED)
async def create_feature(
    part_id: uuid.UUID,
    request: FeatureCreate,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureMutationResponse:
    """Append a feature — or, while rolled back, insert it immediately after
    the bar and move the bar to it (design §3)."""
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    pre_op = await history.PART_HISTORY.baseline_state(session, part)

    features = await _ordered_features(session, part.id)
    # Write-side twin of the EvaluateTreeRequest `max_length=MAX_TREE_FEATURES`
    # parse bound (audit G2): a part must never accumulate a tree the
    # evaluation contract rejects, or every later evaluate/export read of the
    # part would fail constructing the DTO (a persistent 500, not a work bound).
    # Counted as geometry receives it: a custom feature by its members (a
    # custom one is re-counted with its own expansion in prepare_custom_write).
    check_tree_size(expanded_size(features) + 1)
    features_by_id = {feature.id: feature for feature in features}
    bar_index = _bar_index(part, features)
    position = len(features) if bar_index is None else bar_index + 1

    feature_id = uuid.uuid4()
    envelope: AuthoredEnvelope = enter_units(part, request.feature)
    if isinstance(envelope, CustomFeature):
        # Inputs name real, earlier features before the plugin reads them.
        validate_references(envelope, position, features_by_id)
        envelope = await off_loop(
            prepare_custom_write, part, envelope, feature_id, position, features
        )
    else:
        envelope = with_point_ids(resolve_for_write(part, envelope), new=True)
    reject_import_with_prior_body(envelope, position, features)
    reject_new_extrude_twist(envelope)
    target_ids = validate_references(envelope, position, features_by_id)
    await check_links(session, owner_id, part, envelope)

    await _shift_indexes(session, part.id, position, +1)
    feature = db.Feature(
        id=feature_id,
        part_id=part.id,
        order_index=position,
        name=request.name,
        type=envelope.type,
        param_version=envelope.version,
        params=envelope.params.model_dump(mode="json"),
        # A feature CAN be born suppressed (slice-1 review 🔴: create must NOT
        # silently drop `suppressed: true`) — persist the envelope flag verbatim.
        suppressed=envelope.suppressed,
        expressions=envelope.expressions,
    )
    session.add(feature)
    await session.flush()  # row must exist before its edges (FK)
    await _rewrite_edges(session, part.id, feature.id, target_ids)
    # A door or window is framed by its wall: the wall re-expands with it.
    await _reframe_hosts(session, part, [host_id(envelope)])
    if part.rollback_feature_id is not None:
        part.rollback_feature_id = feature.id  # bar follows the insert (§3)
    part.tree_version += 1
    await history.PART_HISTORY.record(session, part, pre_op)
    response = await commit_with_feature(session, part, feature, "Adding the feature")
    _logger.info(
        "feature_created",
        part_id=str(part.id),
        feature_id=str(feature.id),
        feature_type=feature.type,
        order_index=feature.order_index,
        tree_version=part.tree_version,
    )
    return response


@router.patch("/{part_id}/features/{feature_id}")
async def update_feature(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    request: FeatureUpdate,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureMutationResponse:
    """Rename and/or replace params. ANY mutation bumps ``tree_version``
    (uniform rule, design §1.2) — including a name-only change."""
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    evaluated = part.last_eval_tree_version == part.tree_version
    pre_op = await history.PART_HISTORY.baseline_state(session, part)
    feature = await _get_feature(session, part, feature_id)

    if request.feature is not None:
        if request.feature.type != feature.type:
            raise ValidationApiError(
                "A feature's type is immutable; delete and recreate to "
                "change its kind.",
                code="feature_type_immutable",
                details={"current": feature.type, "provided": request.feature.type},
            )
        check_new_references(request.feature, lambda: load_feature(feature)[0])
        features = await _ordered_features(session, part.id)
        features_by_id = {row.id: row for row in features}
        hosts_before = stored_host_id(feature)
        envelope: AuthoredEnvelope = enter_units(part, request.feature, feature)
        if isinstance(envelope, CustomFeature):
            validate_references(envelope, feature.order_index, features_by_id)
            envelope = await off_loop(
                prepare_custom_write,
                part,
                envelope,
                feature.id,
                feature.order_index,
                features,
                feature,
            )
        else:
            envelope = with_point_ids(
                resolve_for_write(part, envelope), _stored_envelope(feature)
            )
        reject_new_extrude_twist(envelope, feature)
        target_ids = validate_references(envelope, feature.order_index, features_by_id)
        await check_links(session, owner_id, part, envelope, feature)
        # The context assembly owns a link's last resolved value: a save from a
        # tree read before its write-back keeps the stored one.
        incoming = carry_resolved(
            feature.params, envelope.params.model_dump(mode="json")
        )
        # A save from a tree read before a background history-name write
        # (DESIGN-INTENT-BACKFILL, which does not bump tree_version) keeps the
        # names THAT WRITE gave every pick it did not change. The source is
        # the backfill's own journal, never the stored row: a name that came
        # from anywhere else (a fresh pick) is the client's to keep or drop,
        # and a stored row that no longer loads is never read here.
        written = await backfill_written_params(session, part.id, feature.id)
        feature.param_version = envelope.version
        feature.expressions = envelope.expressions
        feature.params = (
            incoming if written is None else carry_ref_names(written, incoming)
        )
        # The envelope carries `suppressed`; a params replace persists it too so
        # an update never resets the flag (the dedicated toggle is the usual
        # path, but a full-envelope PATCH must round-trip it — feature-tree §4.3a).
        feature.suppressed = envelope.suppressed
        await _rewrite_edges(session, part.id, feature.id, target_ids)
        await _reframe_hosts(session, part, [hosts_before, host_id(envelope)])
        # A roof on its walls re-lays when a picked wall changes: refused
        # if that drops, or renumbers, a member a later feature references.
        rows = await _ordered_features(session, part.id)
        await off_loop(reexpand_pickers, part, rows, feature.id)
    if request.name is not None:
        feature.name = request.name

    part.tree_version += 1
    if evaluated and request.feature is None:
        # A name cannot change what the tree evaluates to (parts.update_part), and
        # the page keeps what it built, so nothing else would record it again.
        part.last_eval_tree_version = part.tree_version
    await history.PART_HISTORY.record(session, part, pre_op)
    response = await commit_with_feature(session, part, feature, "Saving the feature")
    _logger.info(
        "feature_updated",
        part_id=str(part.id),
        feature_id=str(feature.id),
        tree_version=part.tree_version,
    )
    return response


def _apply_plugin_update(
    part: db.Part, features: Sequence[db.Feature], row: db.Feature
) -> list[uuid.UUID]:
    """Re-pin *row* to its update's release (OPENING-UPDATE) as an edit of
    its params would: the inputs carried by the update's map, re-expanded
    against the tree as it now stands, then its hosts (a door's wall) and
    the features that pick it (a wall's roof) re-laid. Refused (422/409)
    exactly as that edit would be. Returns the row's new dependency edges,
    for the caller to write.

    Runs in the expansion lane (:func:`documents.expansion.off_loop`): it
    reads and writes the loaded *features* only, never the session. The
    tree's order cannot change during an update, so *features* is the tree
    as it now stands throughout."""
    features_by_id = {feature.id: feature for feature in features}
    hosts_before = stored_host_id(row)
    envelope: AuthoredEnvelope = updated_envelope(part, row, features)
    assert isinstance(envelope, CustomFeature)
    validate_references(envelope, row.order_index, features_by_id)
    envelope = prepare_custom_write(
        part, envelope, row.id, row.order_index, features, row
    )
    target_ids = validate_references(envelope, row.order_index, features_by_id)
    row.param_version = envelope.version
    row.expressions = envelope.expressions
    row.params = envelope.params.model_dump(mode="json")
    hosts = [hosts_before, host_id(envelope)]
    if any(host is not None for host in hosts):
        reexpand_hosts(part, features, hosts)
    reexpand_pickers(part, features, row.id)
    return target_ids


@dataclass(frozen=True)
class _UpdatePlan:
    """What :func:`_plan_plugin_updates` did to the loaded rows: the rows it
    updated, in tree order, each with its new dependency edges, and what
    Update all left (None for named features)."""

    updated: list[tuple[db.Feature, list[uuid.UUID]]]
    skipped: list[SkippedPluginUpdate] | None


#: What an Update all past the budget asks the user to do instead.
_UPDATE_FEWER = "Update the features a few at a time."


def _plan_plugin_updates(
    part: db.Part,
    features: Sequence[db.Feature],
    feature_ids: Sequence[uuid.UUID] | None,
    until: float | None,
) -> _UpdatePlan:
    """The body of :func:`update_plugin_features` that expands plugins, in
    the expansion lane: the targets chosen, then each updated in tree order
    on the loaded rows. Refused past *until* (the request's commit budget)
    between features, with nothing written: the caller has not flushed."""
    skipped: list[SkippedPluginUpdate] | None = None
    if feature_ids is None:
        offered = [
            (row, offer)
            for row in features
            if (offer := plugin_update_of(part, row, features)) is not None
        ]
        if not offered:
            raise ValidationApiError(
                "No feature of this part has a newer release to update to.",
                code=PLUGIN_UPDATE_UNAVAILABLE,
            )
        skipped = [
            SkippedPluginUpdate(
                feature_id=row.id,
                name=row.name[:200],
                reason="separate",
                message=f"{offer.summary[:900]} Update it on its own.",
            )
            for row, offer in offered
            if offer.separate
        ]
        targets = [row for row, offer in offered if not offer.separate]
    else:
        by_id = {row.id: row for row in features}
        missing = [str(i) for i in feature_ids if i not in by_id]
        if missing:
            raise NotFoundError(
                "Feature not found.",
                code="feature_not_found",
                details={"feature_ids": missing},
            )
        targets = sorted(
            {by_id[i] for i in feature_ids}, key=lambda row: row.order_index
        )
    what = "Update all" if feature_ids is None else "The update"
    updated: list[tuple[db.Feature, list[uuid.UUID]]] = []
    for row in targets:
        check_deadline(until, what, _UPDATE_FEWER)
        if skipped is None:
            updated.append((row, _apply_plugin_update(part, features, row)))
            continue
        refusal, edges = _try_plugin_update(part, features, row)
        if refusal is not None:
            skipped.append(
                SkippedPluginUpdate(
                    feature_id=row.id,
                    name=row.name[:200],
                    reason="refused",
                    code=refusal.code[:80],
                    message=refusal.message[:1000],
                )
            )
            continue
        updated.append((row, edges))
    return _UpdatePlan(updated=updated, skipped=skipped)


def _try_plugin_update(
    part: db.Part, features: Sequence[db.Feature], row: db.Feature
) -> tuple[ApiError | None, list[uuid.UUID]]:
    """:func:`_apply_plugin_update`, or its refusal with every row it
    touched restored (the params of each row: its hosts' and pickers'
    re-expansions), so Update all can go on past it. A write always
    REPLACES a row's params (a JSON column is never mutated in place), so
    the stored values are restored by reference."""
    saved = {r.id: (r.params, r.expressions, r.param_version) for r in features}
    try:
        return None, _apply_plugin_update(part, features, row)
    except (ValidationApiError, ConflictError) as exc:
        for r in features:
            params, expressions, version = saved[r.id]
            if r.params is not params:
                r.params = params
            if r.expressions is not expressions:
                r.expressions = expressions
            if r.param_version != version:
                r.param_version = version
        return exc, []


@router.post("/{part_id}/features/plugin-updates")
async def update_plugin_features(
    part_id: uuid.UUID,
    request: PluginUpdateRequest,
    owner_id: Principal,
    session: SessionDep,
) -> PluginUpdateResponse:
    """Update custom features to their newest releases (OPENING-UPDATE,
    PLUGIN-UPDATE-ALL): the named ones, or with ``feature_ids`` null every
    one with ``plugin_update`` ("Update all", as Onshape updates a Part
    Studio's custom features). Each is re-pinned with its inputs carried by
    its plugin's explicit map and re-expanded, in tree order, with its hosts
    and pickers. The whole update is ONE edit: one ``tree_version`` bump and
    one history step, so one Undo restores every feature as it was.

    Named features are all or nothing: one without an update, or a refusal
    of any, writes nothing. Update all omits and warns, never refuses on one
    feature (VISION, 2026-10-29): it leaves each ``separate`` update (one
    that re-lays what the feature built) for its own decision, skips a
    feature whose update is refused with every row it touched restored, and
    lists both in ``skipped_updates``; the rest update.

    The expansion runs off the event loop in the bounded expansion lane, and
    an update that would commit past the gateway's timeout is refused with
    nothing written, 503 ``documents_over_budget`` (PLUGIN-UPDATE-OFFLOOP):
    the client never sees a timeout for an update that happened."""
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    pre_op = await history.PART_HISTORY.baseline_state(session, part)
    features = await _ordered_features(session, part.id)
    plan = await off_loop(
        _plan_plugin_updates, part, features, request.feature_ids, deadline()
    )
    if plan.updated:
        for row, target_ids in plan.updated:
            await _rewrite_edges(session, part.id, row.id, target_ids)
        part.tree_version += 1
        await history.PART_HISTORY.record(session, part, pre_op)
        what = "Update all" if request.feature_ids is None else "The update"
        tree = await commit_with_tree(session, part, what, _UPDATE_FEWER)
    else:
        tree = await tree_response(session, part)
    _logger.info(
        "plugin_features_updated",
        part_id=str(part.id),
        feature_ids=[str(row.id) for row, _ in plan.updated],
        skipped=[str(s.feature_id) for s in plan.skipped or []],
        tree_version=part.tree_version,
    )
    return PluginUpdateResponse(**dict(tree), skipped_updates=plan.skipped or None)


@router.patch("/{part_id}/features/{feature_id}/suppress")
async def suppress_feature(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    request: FeatureSuppressRequest,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureMutationResponse:
    """Flip ONLY a feature's suppress flag (feature-tree.md §4.3a).

    A dedicated, minimal mutation: unlike :func:`update_feature` it never
    touches ``params`` (no re-validation, no dependency-edge rewrite) — it sets
    the envelope-level ``suppressed`` column and, like every tree write, bumps
    ``tree_version`` under the optimistic-concurrency guard (stale → 422) and
    records a history snapshot so the toggle is undoable. A suppressed feature
    is SKIPPED at rebuild (the evaluation-request marks it, geometry skips it),
    so this changes what an evaluation of the part means.
    """
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    pre_op = await history.PART_HISTORY.baseline_state(session, part)
    feature = await _get_feature(session, part, feature_id)

    feature.suppressed = request.suppressed
    # A suppressed door is not framed (it has no effect, as any suppressed
    # feature): its wall re-expands without it, and with it again on unsuppress.
    await _reframe_hosts(session, part, [stored_host_id(feature)])
    part.tree_version += 1
    await history.PART_HISTORY.record(session, part, pre_op)
    what = "Suppressing" if feature.suppressed else "Unsuppressing"
    response = await commit_with_feature(session, part, feature, f"{what} the feature")
    _logger.info(
        "feature_suppress_toggled",
        part_id=str(part.id),
        feature_id=str(feature.id),
        suppressed=feature.suppressed,
        tree_version=part.tree_version,
    )
    return response


async def feature_dependents(
    session: AsyncSession,
    owner_id: uuid.UUID,
    part: db.Part,
    feature_id: uuid.UUID,
) -> FeatureDependents:
    """Everything that breaks if *feature_id* is deleted — features + drawings.

    THE single answer to that question (CLAUDE.md DRY), used twice and
    deliberately not implemented twice:

    - :func:`dependents_of_feature` serves it as a GET, so the tree can name what
      breaks BEFORE the user commits to a delete (UI-REVIEW 2026-07-30 F3 — the
      delete used to fire with no warning and, when refused, said only "2 other
      document(s)");
    - :func:`delete_feature` builds its 409 ``details`` from the same call.

    One query means the warning a user reads and the refusal the server would
    issue cannot disagree — a pre-check with its own copy of the rule is a gate
    that can quietly stop matching what it gates.

    Intra-part references come from the materialized ``feature_dependencies``
    edges (design §2.3), in tree order because that is the order the user reads
    the tree in. Cross-document references come from the SHARED section-view
    detection (:func:`documents.parts.section_view_feature_refs`), the same one
    the undo/redo restore guard uses (audit P2 #16).
    """
    features = (
        (
            await session.execute(
                select(db.Feature)
                .join(
                    db.FeatureDependency,
                    db.FeatureDependency.feature_id == db.Feature.id,
                )
                .where(db.FeatureDependency.references_feature_id == feature_id)
                .order_by(db.Feature.order_index)
            )
        )
        .scalars()
        .all()
    )
    drawings = [
        FeatureDependent(id=drawing_id, name=drawing_name, kind="drawing")
        for drawing_id, drawing_name, ref_feature_id in await section_view_feature_refs(
            session, owner_id, part.id
        )
        if ref_feature_id == feature_id
    ]
    return FeatureDependents(
        dependents=[
            FeatureDependent(id=row.id, name=row.name, kind="feature")
            for row in features
        ]
        + drawings
    )


@router.get("/{part_id}/features/{feature_id}/dependents")
async def dependents_of_feature(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureDependents:
    """What would break if this feature were deleted (200; possibly empty).

    A read, so it is safe to ask on hover or on opening a confirmation. An EMPTY
    list is the honest common answer and means the delete will go through; it is
    never dressed up as a guarantee about anything else (another client could
    add a reference a millisecond later, which is why the delete still re-checks
    under the row lock and can still refuse).
    """
    part = await get_owned_part(session, owner_id, part_id)
    feature = await _get_feature(session, part, feature_id)
    return await feature_dependents(session, owner_id, part, feature.id)


@router.delete("/{part_id}/features/{feature_id}")
async def delete_feature(
    part_id: uuid.UUID,
    feature_id: uuid.UUID,
    expected_tree_version: Annotated[
        int,
        Query(ge=0, description="Optimistic-concurrency guard (see FeatureCreate)"),
    ],
    owner_id: Principal,
    session: SessionDep,
) -> FeatureTreeResponse:
    """Delete a feature; 409 listing dependents when it is still referenced.

    The friendly conflict comes from documents' pre-check on the materialized
    edges (design §2.3); the deferred target-side FK remains the DB backstop.
    Returns the renumbered tree (the client's new ``tree_version``).
    """
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, expected_tree_version)
    pre_op = await history.PART_HISTORY.baseline_state(session, part)
    feature = await _get_feature(session, part, feature_id)

    # The SAME query the pre-check GET answers with, so a confirmation that said
    # "nothing depends on this" and a refusal cannot come from two rules. The
    # payload is the shared DTO (py-kit) rather than a hand-shaped dict: the
    # delete DOCUMENTS it as its 409 response, so the tree reads
    # ``details.dependents`` as a generated type and can name the features
    # instead of printing "2 other document(s)" (UI-REVIEW F3).
    dependents = await feature_dependents(session, owner_id, part, feature_id)
    if dependents.dependents:
        raise ConflictError(
            f"Feature {feature.name!r} is referenced by "
            f"{len(dependents.dependents)} other document(s) "
            "(features and/or drawing views); delete or re-point them first.",
            code="feature_has_dependents",
            details=dependents.model_dump(mode="json"),
        )

    if part.rollback_feature_id == feature.id:
        part.rollback_feature_id = None  # bar resets to the tip (§3)
    deleted_index = feature.order_index
    host = stored_host_id(feature)
    await session.execute(
        delete(db.FeatureDependency).where(
            db.FeatureDependency.feature_id == feature.id
        )
    )
    await session.delete(feature)
    await session.flush()
    await _shift_indexes(session, part.id, deleted_index + 1, -1)
    await _reframe_hosts(session, part, [host])
    part.tree_version += 1
    await history.PART_HISTORY.record(session, part, pre_op)
    tree = await commit_with_tree(session, part, "Deleting the feature")
    _logger.info(
        "feature_deleted",
        part_id=str(part.id),
        feature_id=str(feature_id),
        tree_version=part.tree_version,
    )
    return tree


@router.put("/{part_id}/features/order")
async def reorder_features(
    part_id: uuid.UUID,
    request: FeatureReorderRequest,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureTreeResponse:
    """Apply a full permutation of the tree, re-checking backward-only refs
    (§2.2 rule 2) under the new order before renumbering."""
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    pre_op = await history.PART_HISTORY.baseline_state(session, part)

    features = await _ordered_features(session, part.id)
    current_ids = {feature.id for feature in features}
    if (
        len(request.order) != len(features)
        or len(set(request.order)) != len(request.order)
        or set(request.order) != current_ids
    ):
        raise ValidationApiError(
            "Reorder payload must be a permutation of ALL feature ids of this part.",
            code="order_not_permutation",
            details={"expected_count": len(features)},
        )
    final_index = {feature_id: i for i, feature_id in enumerate(request.order)}

    edges = (
        (
            await session.execute(
                select(db.FeatureDependency).where(
                    db.FeatureDependency.part_id == part.id
                )
            )
        )
        .scalars()
        .all()
    )
    for edge in edges:
        if final_index[edge.feature_id] <= final_index[edge.references_feature_id]:
            raise ValidationApiError(
                "Reorder would move a feature before one of its references "
                "(references must point strictly backward).",
                code="reference_not_earlier",
                details={
                    "feature_id": str(edge.feature_id),
                    "references_feature_id": str(edge.references_feature_id),
                },
            )

    # Two-phase renumber through a disjoint range (0..n-1 → n..2n-1 → final)
    # so no per-row state is ever duplicated under IMMEDIATE unique checking.
    offset = len(features)
    for feature in features:
        await session.execute(
            update(db.Feature)
            .where(db.Feature.id == feature.id)
            .values(order_index=final_index[feature.id] + offset)
        )
    for feature in features:
        await session.execute(
            update(db.Feature)
            .where(db.Feature.id == feature.id)
            .values(order_index=final_index[feature.id])
        )
    # A custom feature's expansion can depend on tree order (a wall frames
    # its doors in order): refused if that drops, or renumbers, a member a
    # later feature references (WALL-/ROOF-MEMBER-RENUMBER).
    await off_loop(reexpand_reordered, part, await _ordered_features(session, part.id))
    part.tree_version += 1
    await history.PART_HISTORY.record(session, part, pre_op)
    tree = await commit_with_tree(session, part, "Reordering the features")
    _logger.info(
        "features_reordered",
        part_id=str(part.id),
        tree_version=part.tree_version,
    )
    return tree


@router.put("/{part_id}/rollback")
async def move_rollback_bar(
    part_id: uuid.UUID,
    request: RollbackBarMove,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureTreeResponse:
    """Move the rollback bar (design §3). Nothing below the bar is deleted or
    mutated; features after it are only MARKED rolled back."""
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)

    if request.rollback_feature_id is not None:
        bar_feature = await session.get(db.Feature, request.rollback_feature_id)
        if bar_feature is None or bar_feature.part_id != part.id:
            raise ValidationApiError(
                "Rollback bar must point at a feature of this part.",
                code="reference_not_found",
                details={"feature_id": str(request.rollback_feature_id)},
            )
    part.rollback_feature_id = request.rollback_feature_id
    part.tree_version += 1  # changes what an evaluation means (§3)
    tree = await commit_with_tree(session, part, "Moving the rollback bar")
    _logger.info(
        "rollback_bar_moved",
        part_id=str(part.id),
        rollback_feature_id=str(request.rollback_feature_id),
        tree_version=part.tree_version,
    )
    return tree


async def reject_restore_feature_orphans(
    session: AsyncSession, owner_id: uuid.UUID, part: db.Part
) -> None:
    """Post-restore cross-document integrity pass (audit P2 #16).

    A restore re-enters the feature tree VERBATIM, so — like every direct write —
    it must uphold the cross-document dependency invariant that
    :func:`documents.features.delete_feature` enforces: a drawing section view
    whose cutting plane is a ``FeatureRef`` into this part must not be left
    pointing at a feature that no longer exists. An undo/redo can drop such a
    feature (the world legally moved on since the snapshot — the datum was added
    after the drawing was authored, so stepping back removes it), which would
    silently break the drawing's section view (a ``failed: true`` empty box on
    the print). Both paths route through the SAME detection
    (:func:`section_view_feature_refs`) so the protection is defined once (DRY).

    Runs over the restored-but-uncommitted tree. On violation: roll back —
    cursor, ring and ``tree_version`` all unmoved, the snapshot stays restorable
    once the drawing is re-pointed — and raise a single typed 409
    ``part_restore_conflict`` (the assembly restore guard's shape; one code, not
    the delete path's ``feature_has_dependents``, because this is a conflict
    between HISTORY and the current world, not a bad request) naming the missing
    feature and the dependent drawing view.
    """
    refs = await section_view_feature_refs(session, owner_id, part.id)
    if not refs:
        return
    present = {feature.id for feature in await _ordered_features(session, part.id)}
    for drawing_id, drawing_name, ref_feature_id in refs:
        if ref_feature_id not in present:
            await session.rollback()
            raise ConflictError(
                "Restoring this history step would remove a feature that drawing "
                f"{drawing_name!r} references as a section-view cutting plane; the "
                "section view would silently break. Re-point or remove that view "
                "first.",
                code="part_restore_conflict",
                details={
                    "reason": "section_view_feature_missing",
                    "drawing_id": str(drawing_id),
                    "drawing_name": drawing_name,
                    "feature_id": str(ref_feature_id),
                },
            )


async def _restore_history_step(
    part_id: uuid.UUID,
    request: UndoRedoRequest,
    owner_id: uuid.UUID,
    session: AsyncSession,
    direction: history.Direction,
) -> FeatureTreeResponse:
    """Shared undo/redo body (docs/design/undo-redo.md).

    Undo/redo ARE document edits: the same OCC guard as every other write
    (stale → 422), a ``tree_version`` bump, and the restored tree in the
    response so the client re-renders (and re-evaluates) authoritatively.

    Boundary shape — undo at the ring's floor / redo at its top is a CLEAN
    no-op per the design ("clean no-ops, not errors"): 200 with the CURRENT
    tree, ``tree_version`` untouched, nothing committed. The UI disables the
    controls via ``can_undo``/``can_redo`` on this same response, so a click
    racing a just-changed history state lands harmlessly here and resyncs.

    Cross-document integrity (a drawing section view left pointing at a
    now-removed feature) is re-checked post-restore —
    :func:`reject_restore_feature_orphans` (409 ``part_restore_conflict``) —
    so undo honours the SAME protection as a direct feature delete (audit #16).
    """
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    ensure_fresh(part, request.expected_tree_version)
    evaluated = part.last_eval_tree_version == part.tree_version
    before = await history.PART_HISTORY.serialize(session, part)
    if await history.PART_HISTORY.restore_adjacent(session, part, direction):
        await reject_restore_feature_orphans(session, owner_id, part)
        part.tree_version += 1
        after = await history.PART_HISTORY.serialize(session, part)
        if evaluated and history.same_geometry(before, after):
            # Only how the part is shown changed: an evaluate that was current
            # still is, as it is when the edit is made (parts.update_part).
            part.last_eval_tree_version = part.tree_version
        what = "Undo" if direction == "undo" else "Redo"
        tree = await commit_with_tree(session, part, what)
        _logger.info(
            "history_restored",
            part_id=str(part.id),
            direction=direction,
            history_cursor=part.history_cursor,
            tree_version=part.tree_version,
        )
        return tree
    return await tree_response(session, part)


@router.post("/{part_id}/undo")
async def undo(
    part_id: uuid.UUID,
    request: UndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureTreeResponse:
    """Restore the previous history snapshot VERBATIM (ids preserved).

    Clean no-op at the baseline; stale ``expected_tree_version`` → 422.
    """
    return await _restore_history_step(part_id, request, owner_id, session, "undo")


@router.post("/{part_id}/redo")
async def redo(
    part_id: uuid.UUID,
    request: UndoRedoRequest,
    owner_id: Principal,
    session: SessionDep,
) -> FeatureTreeResponse:
    """Restore the next history snapshot VERBATIM (ids preserved).

    Clean no-op at the top of the ring; stale ``expected_tree_version`` → 422.
    """
    return await _restore_history_step(part_id, request, owner_id, session, "redo")
