"""The documents half of the ``.loft`` file (docs/FILE-FORMAT.md).

Two routes, and the gateway is their only caller:

* ``GET /api/v1/parts/{id}/loft-tree`` — the part as a :class:`LoftTree`: every
  feature in tree order with its params UPCAST to the current ``param_version``
  (so an exported file never carries a version this build cannot also write),
  the display unit, the material assignment and the travel stop. No
  ``order_index``, no dependency edges, no timestamps, no undo history.
* ``POST /api/v1/parts/import-loft`` — create a NEW part from a tree the gateway
  has already unzipped and verified (:func:`loft_wire.loft_file.read_loft`).

What an import guarantees:

* **The same validation as** ``POST /features``. Every feature goes through
  :class:`~loft_wire.features.FeatureCreate`, the import-with-prior-body rule
  and :func:`~documents.features.validate_references` (same part, strictly
  earlier, type-compatible), in tree order. A file cannot store a tree the
  feature routes would have refused.
* **Versions.** An older ``param_version`` is upcast through the registry; a
  NEWER one, or a feature type this build does not know, is a 422 that names the
  feature — never a guess.
* **Edges are derived again** from the params, exactly as a feature write
  derives them; the file does not carry them and could not be trusted to.
* **Ids.** The file's part and feature ids are kept, so a part that travels
  install -> file -> install keeps the ids its drawings and scripts know. If ANY
  of them already exists here (the same file imported twice, or a part that
  never left), ALL of them are re-minted through
  :func:`~documents.id_remap.remap_ids` — a partial remap would leave a tree
  wired to somebody else's features — and the part remembers the old ones
  (``naming_ids``), which the digests inside its picks' names are made of.
* **Name.** A taken name becomes "<name> copy" (:func:`copy_name`), the
  duplicate rule, so importing the same file twice gives a copy.
* **One transaction.** The part, its features and their edges commit together
  or not at all. The new part has no undo history and no evaluate record;
  documents never imports the kernel, so the gateway rebuilds it.
"""

import uuid
from collections.abc import Sequence
from typing import Any, NoReturn, cast

from fastapi import APIRouter, status
from loft_wire.face_appearances import FaceAppearance, remap_face_appearances
from loft_wire.features import (
    AUTHORED_FEATURES,
    FeatureCreate,
    JsonObject,
    UnknownFeatureVersionError,
)
from loft_wire.loft_file import (
    LoftImportRequest,
    LoftTree,
    LoftTreeFeature,
    LoftVersion,
    canonical_json,
    encode_tree,
    sha256_hex,
)
from loft_wire.materials import MaterialAssignment
from loft_wire.parts import PART_NAME_MAX_LENGTH, PartResponse
from loft_wire.signatures import STORED_REFERENCES
from loft_wire.units import LengthUnit, MassUnit
from loft_wire.versions import MAX_PART_VERSIONS_TOTAL_BYTES
from loft_wire.workspace import copy_name
from py_kit import ConflictError, ValidationApiError, get_logger
from py_kit.db import SessionDep
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.custom_features import (
    check_stored_custom,
    check_tree_size,
    expanded_size,
    refresh_expansions,
)
from documents.db_document_settings import size_display_of, stored_places
from documents.duplicate import taken_names
from documents.earlier import stored_members
from documents.expansion import off_loop
from documents.features import (
    check_readable,
    part_appearances,
    part_body_names,
    part_face_appearances,
    part_materials,
    reject_import_with_prior_body,
    validate_references,
)
from documents.id_remap import (
    entry_ids,
    member_id_mapping,
    naming_ids_of_copy,
    portable_overrides,
    remap_ids,
    remap_materials,
)
from documents.parameters import resolved_rows, stored_parameters
from documents.parts import Principal, get_owned_part

_logger = get_logger("documents.loft_file")

router = APIRouter(prefix="/api/v1/parts", tags=["parts"])


# --- export -----------------------------------------------------------------------


@router.get("/{part_id}/loft-tree")
async def get_loft_tree(
    part_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> LoftTree:
    """The part's tree as ``tree.json`` holds it (uniform 404 for foreign parts)."""
    # (A comment, not docstring text: the docstring is the OpenAPI description.)
    # The part row is read FOR UPDATE: every tree write takes that lock, so the
    # features read next are the ones the row's travel stop was written against —
    # one consistent snapshot, never a rollback bar naming a deleted feature.
    part = await get_owned_part(session, owner_id, part_id, for_update=True)
    return await build_loft_tree(session, part)


async def build_loft_tree(session: AsyncSession, part: db.Part) -> LoftTree:
    """The part's current tree as ``tree.json`` holds it (and a version stores
    it). The caller holds the part row lock."""
    rows = (
        await session.execute(
            select(db.Feature)
            .where(db.Feature.part_id == part.id)
            .order_by(db.Feature.order_index)
        )
    ).scalars()
    rows = list(rows)
    features: list[LoftTreeFeature] = []
    # A custom feature carries the expansion THIS server builds, so the file
    # rebuilds on a server without its plugin (RESEARCH §23).
    refreshed = await off_loop(refresh_expansions, part, rows)
    for row, params in zip(rows, refreshed, strict=True):
        envelope = AUTHORED_FEATURES.load(
            row.type, row.param_version, params, suppressed=row.suppressed
        )
        features.append(
            LoftTreeFeature(
                id=row.id,
                name=row.name,
                type=row.type,
                param_version=envelope.version,
                suppressed=row.suppressed,
                params=envelope.model_dump(mode="json")["params"],
                expressions=row.expressions,
            )
        )
    entries = _entries(features)
    # An entry for a member that is away goes by its first id, as in a duplicate.
    stored = db.Part(**portable_overrides(part, entries)._asdict())
    return LoftTree(
        name=part.name,
        length_unit=cast(LengthUnit, part.length_unit),
        mass_unit=cast(MassUnit, part.mass_unit),
        decimal_places="auto" if part.decimal_places is None else part.decimal_places,
        **size_display_of(part),
        materials=part_materials(stored),
        rollback_feature_id=part.rollback_feature_id,
        features=features,
        parameters=stored_parameters(part),
        body_names=part_body_names(stored),
        appearances=part_appearances(stored),
        face_appearances=part_face_appearances(stored),
        naming_ids={
            uuid.UUID(entry): uuid.UUID(first)
            for entry, first in (part.naming_ids or {}).items()
            if entry in entries
        },
    )


def _entries(features: Sequence[LoftTreeFeature]) -> set[str]:
    return entry_ids((f.id, f.type, f.params) for f in features)


def _naming_ids(tree: LoftTree) -> dict[str, str]:
    """The file's ``naming_ids`` for the entries its tree holds."""
    entries = _entries(tree.features)
    return {
        str(entry): str(first)
        for entry, first in tree.naming_ids.items()
        if str(entry) in entries
    }


# --- import -----------------------------------------------------------------------


def _refuse(
    feature: LoftTreeFeature, message: str, code: str, **details: Any
) -> NoReturn:
    raise ValidationApiError(
        f"Feature {feature.name!r} ({feature.type}): {message}",
        code=code,
        details={
            "feature_id": str(feature.id),
            "feature_name": feature.name,
            "feature_type": feature.type,
            **details,
        },
    )


def _current_params(feature: LoftTreeFeature) -> tuple[int, JsonObject]:
    """The feature's params at the CURRENT version, or a 422 naming it."""
    try:
        current = AUTHORED_FEATURES.current_version(feature.type)
    except UnknownFeatureVersionError:
        _refuse(
            feature,
            "this Loft does not know this feature type. Upgrade Loft to open the file.",
            "loft_feature_unknown_type",
        )
    if feature.param_version > current:
        _refuse(
            feature,
            f"saved with params v{feature.param_version}, newer than this "
            f"Loft's v{current}. Upgrade Loft to open the file.",
            "loft_feature_too_new",
            param_version=feature.param_version,
            supported_version=current,
        )
    try:
        params = AUTHORED_FEATURES.upcast_params(
            feature.type, feature.param_version, feature.params
        )
    except UnknownFeatureVersionError:
        _refuse(
            feature,
            f"params v{feature.param_version} cannot be read by this Loft.",
            "loft_feature_invalid",
        )
    return current, params


def _feature_create(
    feature: LoftTreeFeature, version: int, params: JsonObject
) -> FeatureCreate:
    """The SAME request model ``POST /features`` validates, or a 422 naming it.

    Its picked edges and faces are taken as the file has them: one damaged
    reference fails its own feature at rebuild, not the whole file."""
    try:
        return FeatureCreate.model_validate(
            {
                "name": feature.name,
                "feature": {
                    "type": feature.type,
                    "version": version,
                    "params": params,
                    "suppressed": feature.suppressed,
                    "expressions": feature.expressions,
                },
                "expected_tree_version": 0,
            },
            context=STORED_REFERENCES,
        )
    except ValidationError as exc:
        _refuse(
            feature,
            "its params are invalid.",
            "loft_feature_invalid",
            errors=[
                {"loc": [str(p) for p in error["loc"]], "msg": error["msg"]}
                for error in exc.errors()[:20]
            ],
        )


async def _any_id_exists(
    session: AsyncSession, part_id: uuid.UUID, feature_ids: list[uuid.UUID]
) -> bool:
    """Does this install already hold the part id or any of the feature ids?

    Across EVERY owner, deliberately: ids are primary keys, so an id another
    user holds collides exactly like one this user holds.
    """
    if await session.get(db.Part, part_id) is not None:
        return True
    if not feature_ids:
        return False
    found = await session.execute(
        select(db.Feature.id).where(db.Feature.id.in_(feature_ids)).limit(1)
    )
    return found.first() is not None


def validated_rows(
    tree: LoftTree,
    current: list[tuple[int, JsonObject]],
    *,
    part_id: uuid.UUID,
    mapping: dict[str, str],
) -> tuple[list[db.Feature], list[tuple[uuid.UUID, list[uuid.UUID]]]]:
    """The tree as feature rows plus the edges each derives, or a 422 naming the
    feature: the ``POST /features`` rules, feature by feature, in tree order,
    against the rows built so far. *current* is each feature's params at the
    current version (:func:`check_tree`); *mapping* re-mints ids (empty keeps
    them). Nothing is written: an import and a version restore both validate
    the WHOLE tree before they touch a row.
    """
    rows: list[db.Feature] = []
    by_id: dict[uuid.UUID, db.Feature] = {}
    edges: list[tuple[uuid.UUID, list[uuid.UUID]]] = []
    for position, (feature, (version, params)) in enumerate(
        zip(tree.features, current, strict=True)
    ):
        create = _feature_create(
            feature, version, cast(JsonObject, remap_ids(params, mapping))
        )
        try:
            row_id = uuid.UUID(mapping.get(str(feature.id), str(feature.id)))
            reject_import_with_prior_body(create.feature, position, rows)
            targets = validate_references(create.feature, position, by_id)
            check_stored_custom(row_id, create.feature, rows)
        except ValidationApiError as exc:
            _refuse(feature, exc.message, exc.code, reason=exc.details)
        row = db.Feature(
            id=row_id,
            part_id=part_id,
            order_index=position,
            name=create.name,
            type=create.feature.type,
            param_version=create.feature.version,
            params=create.feature.params.model_dump(mode="json"),
            suppressed=create.feature.suppressed,
            expressions=create.feature.expressions,
        )
        rows.append(row)
        by_id[row.id] = row
        edges.append((row.id, targets))
    # Counted after expansion: stored members are what geometry receives, and
    # a tree past the evaluation bound would never evaluate again.
    check_tree_size(expanded_size(rows), "The .loft tree")
    return rows, edges


class _MemberId(BaseModel):
    """What the id remap reads of a stored member, before the full check."""

    id: uuid.UUID
    role: str
    index: int
    name: str | None = None


def _check_members(feature: LoftTreeFeature) -> None:
    """Refuse a custom feature whose stored members do not even name themselves:
    their ids are read before its params are validated in full."""
    if feature.type != "custom":
        return
    try:
        for member in stored_members(feature.params):
            _MemberId.model_validate(member)
    except ValidationError:
        _refuse(feature, "its generated members are invalid.", "loft_feature_invalid")


def check_tree(tree: LoftTree) -> list[tuple[int, JsonObject]]:
    """The tree-level checks, then every feature's params at the current version.

    Duplicate feature ids, two features named alike and a travel stop naming a
    feature the tree does not hold are refused; so is a feature this build cannot
    read (too new, unknown type).
    """
    file_ids = [feature.id for feature in tree.features]
    if len(set(file_ids)) != len(file_ids):
        raise ValidationApiError(
            "The .loft tree lists a feature id twice.",
            code="loft_feature_id_duplicate",
        )
    if tree.rollback_feature_id is not None and tree.rollback_feature_id not in (
        set(file_ids)
    ):
        raise ValidationApiError(
            "The .loft tree's rollback bar names a feature it does not hold.",
            code="loft_rollback_invalid",
        )
    current = [_current_params(feature) for feature in tree.features]
    for feature in tree.features:
        _check_members(feature)
    entries, first = _entries(tree.features), _naming_ids(tree)
    if len({first.get(entry, entry) for entry in entries}) != len(entries):
        # Two features whose faces would share names.
        raise ValidationApiError(
            "The .loft tree's naming_ids give two features one id.",
            code="loft_naming_ids_invalid",
        )
    return current


def remap_tree(tree: LoftTree, mapping: dict[str, str]) -> LoftTree:
    """*tree* with its ids re-minted: features, params (topo names included),
    per-body materials and names, and the travel stop. No mapping, no change."""
    if not mapping:
        return tree

    def new(old: uuid.UUID) -> uuid.UUID:
        return uuid.UUID(mapping.get(str(old), str(old)))

    return tree.model_copy(
        update={
            "features": [
                feature.model_copy(
                    update={
                        "id": new(feature.id),
                        "params": remap_ids(feature.params, mapping),
                    }
                )
                for feature in tree.features
            ],
            "materials": (
                None
                if tree.materials is None
                else MaterialAssignment.model_validate(
                    remap_materials(tree.materials.model_dump(mode="json"), mapping)
                )
            ),
            "rollback_feature_id": (
                None
                if tree.rollback_feature_id is None
                else new(tree.rollback_feature_id)
            ),
            "body_names": [
                body.model_copy(update={"base_feature_id": new(body.base_feature_id)})
                for body in tree.body_names
            ],
            "appearances": [
                body.model_copy(update={"base_feature_id": new(body.base_feature_id)})
                for body in tree.appearances
            ],
            "face_appearances": [
                FaceAppearance.model_validate(entry)
                for entry in remap_face_appearances(
                    [face.model_dump(mode="json") for face in tree.face_appearances],
                    mapping,
                )
                or []
            ],
            "naming_ids": {
                uuid.UUID(entry): uuid.UUID(first)
                for entry, first in naming_ids_of_copy(
                    _naming_ids(tree), mapping, _entries(tree.features)
                ).items()
            },
        }
    )


def _check_versions(request: LoftImportRequest) -> None:
    """Every version must be one this install could restore, and together they
    must fit the per-part cap: a 422 naming the version otherwise."""
    seqs = [version.seq for version in request.versions]
    if len(set(seqs)) != len(seqs):
        raise ValidationApiError(
            "The .loft lists a version number twice.", code="loft_versions_invalid"
        )
    total = 0
    for version in request.versions:
        try:
            current = check_tree(version.tree)
            validated_rows(version.tree, current, part_id=uuid.uuid4(), mapping={})
        except ValidationApiError as exc:
            raise ValidationApiError(
                f"Version {version.seq} ({version.name!r}): {exc.message}",
                code=exc.code,
                details={**exc.details, "version_seq": version.seq},
            ) from exc
        try:
            resolved_rows(list(version.tree.parameters))
        except ValidationApiError as exc:
            raise ValidationApiError(
                f"Version {version.seq} ({version.name!r}): {exc.message}",
                code=exc.code,
                details={**exc.details, "version_seq": version.seq},
            ) from exc
        total += tree_size(version.tree)
    if total > MAX_PART_VERSIONS_TOTAL_BYTES:
        raise ValidationApiError(
            "The .loft's versions are larger than one part may hold.",
            code="part_version_limit",
            details={"max_bytes": MAX_PART_VERSIONS_TOTAL_BYTES, "size": total},
        )


def _imported_version(version: LoftVersion, mapping: dict[str, str]) -> LoftVersion:
    return version.model_copy(update={"tree": remap_tree(version.tree, mapping)})


def tree_size(tree: LoftTree) -> int:
    """A stored version's size: its canonical JSON with STEP text inline."""
    return len(canonical_json(tree.model_dump(mode="json")))


def version_row(part_id: uuid.UUID, version: LoftVersion) -> db.PartVersion:
    """The stored row of *version*; its sha256 over the canonical ``.loft`` bytes."""
    tree_bytes, _ = encode_tree(version.tree)
    stored = version.tree.model_dump(mode="json")
    LoftTree.model_validate(stored)  # every list of versions reads it so
    return db.PartVersion(
        part_id=part_id,
        seq=version.seq,
        name=version.name,
        message=version.message,
        author=version.author,
        tree=stored,
        tree_sha256=sha256_hex(tree_bytes),
        size_bytes=tree_size(version.tree),
        feature_count=len(version.tree.features),
        created_at=version.created_at,
    )


@router.post("/import-loft", status_code=status.HTTP_201_CREATED)
async def import_loft(
    request: LoftImportRequest, owner_id: Principal, session: SessionDep
) -> PartResponse:
    """Create a part from a verified ``.loft`` tree, in one transaction (201)."""
    tree = request.tree
    file_ids = [feature.id for feature in tree.features]
    # Versions first: a too-new feature is refused before anything else is done.
    current = check_tree(tree)
    _check_versions(request)

    # Every feature id the file holds, in the current tree AND in any version:
    # a version restored later re-creates its features with these ids, so they
    # must be as free here as the current tree's.
    all_ids = list(
        dict.fromkeys(
            [
                *file_ids,
                *(f.id for version in request.versions for f in version.tree.features),
            ]
        )
    )
    mapping: dict[str, str] = {}
    if await _any_id_exists(session, request.document_id, all_ids):
        mapping = {
            str(old): str(uuid.uuid4()) for old in [request.document_id, *all_ids]
        }
        # A custom feature's members are named after it: they follow its id.
        mapping |= member_id_mapping(
            (
                (feature.id, feature.type, feature.params)
                for each in (tree, *(version.tree for version in request.versions))
                for feature in each.features
            ),
            mapping,
        )
    new_id = {old: uuid.UUID(mapping.get(str(old), str(old))) for old in file_ids}
    part_id = uuid.UUID(mapping.get(str(request.document_id), str(request.document_id)))

    taken = await taken_names(session, db.Part, owner_id, None)
    name = (
        tree.name
        if tree.name not in taken
        else copy_name(tree.name, taken, max_length=PART_NAME_MAX_LENGTH)
    )
    materials = (
        None
        if tree.materials is None
        else MaterialAssignment.model_validate(
            remap_materials(tree.materials.model_dump(mode="json"), mapping)
        ).model_dump(mode="json")
    )
    # Validate the WHOLE tree before writing anything (the POST /features
    # rules, feature by feature); the versions were validated above.
    rows, edges = validated_rows(tree, current, part_id=part_id, mapping=mapping)
    parameters = resolved_rows(list(tree.parameters))
    versions = [_imported_version(version, mapping) for version in request.versions]
    # The versions' too: restoring one brings its features back with these ids.
    naming_ids = {
        str(entry): str(first)
        for each in (*(version.tree for version in versions), remap_tree(tree, mapping))
        for entry, first in _naming_ids(each).items()
    }

    part = db.Part(
        id=part_id,
        owner_id=owner_id,
        name=name,
        folder_id=None,
        length_unit=tree.length_unit,
        mass_unit=tree.mass_unit,
        decimal_places=stored_places(tree.decimal_places),
        **size_display_of(tree),
        materials=materials,
        body_names=remap_ids(
            [body.model_dump(mode="json") for body in tree.body_names], mapping
        )
        or None,
        appearances=remap_ids(
            [body.model_dump(mode="json") for body in tree.appearances], mapping
        )
        or None,
        face_appearances=remap_face_appearances(
            [face.model_dump(mode="json") for face in tree.face_appearances], mapping
        ),
        naming_ids=naming_ids or None,
        parameters=parameters,
        tree_version=1,
    )
    check_readable(part)
    # Built, and so checked, before anything is stored.
    version_rows = [version_row(part.id, version) for version in versions]
    try:
        session.add(part)
        await session.flush()  # the part row before its FK-dependent features
        session.add_all(rows)
        await session.flush()  # feature rows before their FK-dependent edges
        for feature_id, targets in edges:
            for target_id in sorted(set(targets)):
                session.add(
                    db.FeatureDependency(
                        part_id=part.id,
                        feature_id=feature_id,
                        references_feature_id=target_id,
                    )
                )
        if tree.rollback_feature_id is not None:
            part.rollback_feature_id = new_id[tree.rollback_feature_id]
        session.add_all(version_rows)
        await session.commit()
    except IntegrityError:
        # A name or an id taken by a concurrent write since the checks above.
        await session.rollback()
        raise ConflictError(
            f"A part named {name!r} or with this file's ids was created at the "
            "same moment; import the file again.",
            code="part_name_taken",
        ) from None
    _logger.info(
        "part_imported_from_loft",
        part_id=str(part.id),
        owner_id=str(owner_id),
        features=len(rows),
        versions=len(versions),
        reminted=bool(mapping),
    )
    return PartResponse.model_validate(part)
