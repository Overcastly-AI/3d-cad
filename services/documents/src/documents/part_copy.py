"""A part's tree, copied under new ids: one part, or all of a design's at once.

Reading comes first and mints every new id (:func:`read_tree`), writing second
(:func:`write_tree`), because parts copied together may name each other: a
sketch that follows a neighbor's edge names that part, its faces and the
components of the design. Each part's params are therefore rewritten with the ids
of ALL the parts copied in the same go (:mod:`documents.id_remap`). What a copy
does and does not carry is stated in :mod:`documents.duplicate`.
"""

import uuid
from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any

from loft_wire.face_appearances import remap_face_appearances
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.db_document_settings import DOCUMENT_SETTINGS
from documents.features import check_readable
from documents.id_remap import (
    Elsewhere,
    entry_ids,
    member_id_mapping,
    naming_ids_of_copy,
    portable_overrides,
    remap_ids,
    remap_materials,
)


@dataclass(frozen=True)
class TreeCopy:
    """A part as read for copying, and the new ids of what is in its tree."""

    source: db.Part
    features: Sequence[db.Feature]
    edges: Sequence[db.FeatureDependency]
    new_id: Mapping[uuid.UUID, uuid.UUID]
    #: Old id -> new id: every feature, and every member a plugin generated.
    mapping: Mapping[str, str]
    #: Params to write instead of a feature's stored ones, by feature id.
    params: Mapping[uuid.UUID, Any] = field(default_factory=dict[uuid.UUID, Any])


async def read_tree(session: AsyncSession, source: db.Part) -> TreeCopy:
    """*source*'s tree, with a new id minted for everything in it."""
    features = (
        (
            await session.execute(
                select(db.Feature)
                .where(db.Feature.part_id == source.id)
                .order_by(db.Feature.order_index)
            )
        )
        .scalars()
        .all()
    )
    edges = (
        (
            await session.execute(
                select(db.FeatureDependency).where(
                    db.FeatureDependency.part_id == source.id
                )
            )
        )
        .scalars()
        .all()
    )
    new_id = {feature.id: uuid.uuid4() for feature in features}
    mapping = {str(old): str(new) for old, new in new_id.items()}
    # A custom feature's members are named after it: they follow its id.
    mapping |= member_id_mapping(
        [(feature.id, feature.type, feature.params) for feature in features], mapping
    )
    return TreeCopy(source, features, edges, new_id, mapping)


async def write_tree(
    session: AsyncSession,
    held: TreeCopy,
    copy: db.Part,
    mapping: Mapping[str, str],
    elsewhere: Elsewhere | None = None,
) -> None:
    """Fill *copy*, a new part with its id, owner, name and place set, with the
    tree and header of *held*. *mapping* is ``held.mapping``, with whatever else
    is copied in the same go. Not committed here."""
    source = held.source
    for column in DOCUMENT_SETTINGS:
        setattr(copy, column, getattr(source, column))
    # Parameter rows are flat and hold no feature ids: they copy as they are.
    copy.parameters = [dict(row) for row in source.parameters]
    entries = entry_ids(
        [(feature.id, feature.type, feature.params) for feature in held.features]
    )
    copy.naming_ids = naming_ids_of_copy(source.naming_ids, mapping, entries) or None
    # Per-body overrides are keyed by the id of the feature that CREATED the body
    # (`bodies[].base_feature_id`), so they must follow the new ids or the copy
    # silently falls back to the default material (and the wrong mass).
    stored = portable_overrides(source, entries)
    copy.materials = remap_materials(stored.materials, mapping)
    # Body renames are keyed the same way (BODY-NAMES), and so are appearances.
    copy.body_names = remap_ids(stored.body_names, mapping)
    copy.appearances = remap_ids(stored.appearances, mapping)
    copy.face_appearances = remap_face_appearances(
        stored.face_appearances, dict(mapping)
    )
    check_readable(copy)
    session.add(copy)
    await session.flush()  # the part row must exist before its features
    session.add_all(
        db.Feature(
            id=held.new_id[feature.id],
            part_id=copy.id,
            order_index=feature.order_index,
            name=feature.name,
            type=feature.type,
            param_version=feature.param_version,
            params=remap_ids(
                held.params.get(feature.id, feature.params),
                mapping,
                elsewhere=elsewhere,
            ),
            suppressed=feature.suppressed,
            # Pointers into params name fields, never feature ids.
            expressions=deepcopy(feature.expressions),
        )
        for feature in held.features
    )
    await session.flush()
    # Copy the materialized edges rather than re-deriving them: the source
    # tree's edges are already the validated truth (documents.features
    # rewrites them on every write), so re-parsing would be a second
    # implementation of the extraction that could disagree with the first.
    session.add_all(
        db.FeatureDependency(
            part_id=copy.id,
            feature_id=held.new_id[edge.feature_id],
            references_feature_id=held.new_id[edge.references_feature_id],
        )
        for edge in held.edges
    )
    if source.rollback_feature_id is not None:
        # The travel stop is part of where you were, so it travels with the copy.
        copy.rollback_feature_id = held.new_id[source.rollback_feature_id]
    await session.flush()
