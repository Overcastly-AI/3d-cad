"""``POST /api/v1/{parts,assemblies,drawings}/{id}/duplicate`` — copy a document.

WHAT A DUPLICATE COPIES, stated per kind, because "duplicate" is exactly the
verb a user can be silently wrong about (a copy that quietly carries less than
the user thinks is the same defect class as a register showing a stale name):

- **A part** — the WHOLE feature tree at its current version: every feature in
  order, with its params, its suppressed flag, its dependency edges, and the
  travel stop, plus the header's display unit, material assignment and body
  renames. The
  feature *ids* are new, and every id reference INSIDE the copied params is
  rewritten to the new ids (:mod:`documents.id_remap`), so the copy is a
  self-contained tree and not one wired back into the original.
- **An assembly** — the instance list, the mates, patterns and mirrors, and the
  parts that BELONG to it (docs/design/one-file), each a part copy as above under
  its own name. Editing one leaves the original's alone, and a link between two of
  them (a sketch following a neighbor's edge) is between the two copies
  (:func:`_link_mapping`). NOT the linked parts and sub-assemblies: those are
  documents of their own, so both assemblies show the same ones and an edit to one
  still shows up in both. An own part whose component was deleted is kept for the
  original's undo only and is not copied.
- **A drawing** — its sheets, views, dimensions and annotations. NOT the
  referenced part/assembly, for the same reason as an instance: a view is a
  reference.

WHAT NO DUPLICATE COPIES, in every kind:

- **Undo history.** A copy's history starts empty (``history_cursor`` NULL). An
  undo stack is a record of what *this document's* editor did; inheriting the
  original's would let an undo on the copy restore states this document was
  never in.
- **The last-evaluate record** (parts). The copy has never been evaluated, so
  its ``eval_state`` reads ``never`` and the register says so. Carrying the
  verdict over would be a claim about a document nothing has ever built —
  defensible arithmetic ("the tree is identical"), but still a surface asserting
  something it does not know. Opening the copy evaluates it and the record fills
  in a second later.

Naming is :func:`loft_wire.workspace.copy_name` — "Bracket copy", then
"Bracket copy 2" — shared by all three so the rule is one rule. The route
RETURNS the created document, so the register renders the name the server
actually assigned rather than the one the client predicted.

Routes live here rather than in ``documents.parts`` / ``.assemblies`` /
``.drawings`` because the three implementations share the id-remap and the
naming rule, and splitting them across three modules would have duplicated both.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

from fastapi import APIRouter, status
from loft_wire.assemblies import (
    ASSEMBLY_NAME_MAX_LENGTH,
    AssemblyResponse,
    mate_instance_ids,
)
from loft_wire.assemblies import (
    Mate as MateParams,
)
from loft_wire.component_mirrors import ComponentMirror, mirror_reference_ids
from loft_wire.component_patterns import pattern_reference_ids
from loft_wire.drawings import DRAWING_NAME_MAX_LENGTH, DrawingResponse
from loft_wire.in_context import stored_links
from loft_wire.part_copies import PartFamily
from loft_wire.parts import PART_NAME_MAX_LENGTH, PartResponse
from loft_wire.workspace import copy_name
from py_kit import ConflictError, get_logger
from py_kit.db import SessionDep
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from documents.assembly_history import ordered_mirrors, ordered_patterns
from documents.db import (
    Annotation,
    Assembly,
    AssemblyMirror,
    AssemblyPattern,
    Dimension,
    Drawing,
    Instance,
    Mate,
    Part,
    Sheet,
    View,
)
from documents.db_document_settings import DOCUMENT_SETTINGS
from documents.id_remap import Elsewhere, remap_ids
from documents.occurrences import OccurrenceWalk, occurrence_remap
from documents.own_parts import own_parts
from documents.part_copies import copies_shown, params_onto_shown
from documents.part_copy import TreeCopy, read_tree, write_tree
from documents.parts import (
    Principal,
    get_owned_assembly,
    get_owned_drawing,
    get_owned_part,
)
from documents.pattern_rows import PATTERN_ADAPTER

_logger = get_logger("documents.duplicate")

#: A stored mate row's params, to read the instances it names.
_MATE_PARAMS: TypeAdapter[MateParams] = TypeAdapter(MateParams)

parts_router = APIRouter(prefix="/api/v1/parts", tags=["parts"])
assemblies_router = APIRouter(prefix="/api/v1/assemblies", tags=["assemblies"])
drawings_router = APIRouter(prefix="/api/v1/drawings", tags=["drawings"])


async def taken_names(
    session: AsyncSession,
    model: type[Part] | type[Assembly] | type[Drawing],
    owner_id: uuid.UUID,
    folder_id: uuid.UUID | None,
) -> set[str]:
    """Every name already used IN THE FOLDER the copy will land in.

    Folder-scoped since #WS2, because uniqueness is (documents/db.py). Scoping
    it to the owner instead would still produce a legal name, but a needlessly
    ugly one: duplicating "Bracket" in one folder would come back "Bracket copy
    2" because an unrelated folder happens to hold a "Bracket copy". A user who
    can see both names and neither collision would read that as a bug.

    Read inside the same transaction as the insert; the partial unique indexes
    are still the authority, so a concurrent duplicate surfaces as the usual 409
    rather than silently taking a name. A design's own parts take none.
    """
    query = select(model.name).where(
        model.owner_id == owner_id,
        model.folder_id.is_(None)
        if folder_id is None
        else model.folder_id == folder_id,
    )
    if model is Part or model is Assembly:
        query = query.where(model.design_id.is_(None))
    rows = await session.execute(query)
    return set(rows.scalars())


@parts_router.post("/{part_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_part(
    part_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> PartResponse:
    """Copy a part and its whole feature tree at its current version (201).

    See the module docstring for exactly what is and is not copied. The copy is
    a NEW document at ``tree_version`` 0 with no evaluate record — it is not a
    version, a branch or a link, and nothing about it stays tied to the source.
    """
    source = await get_owned_part(session, owner_id, part_id)
    taken = await taken_names(session, Part, owner_id, source.folder_id)
    copy = Part(
        id=uuid.uuid4(),
        owner_id=owner_id,
        # A copy is filed WHERE ITS SOURCE IS (#WS2): you duplicate a part to
        # compare two variants, and a copy that landed at the root would put the
        # two of them in different drawers of the same cabinet. The copy of a
        # design's own part is a part of its own, in the list: nothing in the
        # design places it.
        folder_id=source.folder_id,
        name=copy_name(source.name, taken, max_length=PART_NAME_MAX_LENGTH),
    )
    held = await read_tree(session, source)
    try:
        await write_tree(session, held, copy, held.mapping)
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            "A part with the copy's name already exists; rename it and try again.",
            code="part_name_taken",
        ) from None
    _logger.info(
        "part_duplicated",
        part_id=str(copy.id),
        source_part_id=str(source.id),
        features=len(held.features),
    )
    return PartResponse.model_validate(copy)


#: The components an in-context link names, by occurrence id.
_LINK_OCCURRENCES = ("host_occurrence_id", "occurrence_id")


def _link_mapping(
    links: Sequence[Mapping[str, Any]], mapping: Mapping[str, str], left: set[uuid.UUID]
) -> dict[str, str]:
    """New ids for what the *links* made in the copied design name and *mapping*
    does not: a component deleted since, and an own part *left* behind with it.

    Such a link is broken in the original ("the component is gone") and stays so
    in the copy, on its last values. It gets an id that names nothing, so that an
    undo in the original never makes the copy's link follow the original's part.
    """
    gone = {str(part_id) for part_id in left}
    out: dict[str, str] = {}
    for link in links:
        for key in _LINK_OCCURRENCES:
            if link[key] not in mapping:
                out.setdefault(link[key], str(uuid.uuid4()))
        if link["part_id"] in gone:
            out.setdefault(link["part_id"], str(uuid.uuid4()))
    return out


@assemblies_router.post("/{assembly_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_assembly(
    assembly_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> AssemblyResponse:
    """Copy an assembly with the parts that belong to it (201).

    Linked parts are NOT copied: both assemblies show the same ones afterwards,
    and editing one still shows up in both. See the module docstring. The source
    and its parts are locked while they are read, so the copy is of one moment.
    """
    source = await get_owned_assembly(session, owner_id, assembly_id, for_update=True)
    taken = await taken_names(session, Assembly, owner_id, source.folder_id)
    copy = Assembly(
        owner_id=owner_id,
        folder_id=source.folder_id,  # filed where its source is (see the part)
        name=copy_name(source.name, taken, max_length=ASSEMBLY_NAME_MAX_LENGTH),
        **{column: getattr(source, column) for column in DOCUMENT_SETTINGS},
    )
    session.add(copy)
    await session.flush()

    instances = (
        (
            await session.execute(
                select(Instance)
                .where(Instance.assembly_id == source.id)
                .order_by(Instance.order_index)
            )
        )
        .scalars()
        .all()
    )
    new_id = {instance.id: uuid.uuid4() for instance in instances}
    mapping = {str(old): str(new) for old, new in new_id.items()}
    placed = {instance.ref_document_id for instance in instances}
    held: list[TreeCopy] = []
    left: set[uuid.UUID] = set()
    for part in await own_parts(session, source.id, for_update=True):
        if part.id in placed:
            held.append(await read_tree(session, part))
        else:
            left.add(part.id)
    # A link may still name the part a component showed before it got its own copy.
    family = PartFamily(await copies_shown(session, source, placed))
    if family:
        shown = await OccurrenceWalk(session, owner_id).part_of(source.id)
        held = [
            replace(tree, params=params_onto_shown(tree, source.id, shown, family))
            for tree in held
        ]
    new_part = {tree.source.id: uuid.uuid4() for tree in held}
    copies: list[tuple[Instance, Instance]] = []
    for instance in instances:
        copies.append(
            (
                instance,
                Instance(
                    id=new_id[instance.id],
                    assembly_id=copy.id,
                    ref_document_id=new_part.get(
                        instance.ref_document_id, instance.ref_document_id
                    ),
                    ref_document_kind=instance.ref_document_kind,
                    ref_pinned_version=instance.ref_pinned_version,
                    name=instance.name,
                    grounded=instance.grounded,
                    placement=instance.placement,
                    order_index=instance.order_index,
                ),
            )
        )
    session.add_all(made for _, made in copies)
    mates = (
        (
            await session.execute(
                select(Mate)
                .where(Mate.assembly_id == source.id)
                .order_by(Mate.order_index)
            )
        )
        .scalars()
        .all()
    )
    # A joint to a part inside a sub-assembly names it by an occurrence id
    # derived from the sub-assembly instance's id, so it re-mints with it.
    # Only the ids the mates name are resolved, and only within the size bound
    # (the copy is a new root exactly as large as its source).
    patterns = await ordered_patterns(session, source.id)
    mirrors = await ordered_mirrors(session, source.id)
    named = (
        {
            instance_id
            for mate in mates
            for instance_id in mate_instance_ids(
                _MATE_PARAMS.validate_python(mate.params)
            )
        }
        | {
            instance_id
            for row in patterns
            for instance_id in pattern_reference_ids(
                PATTERN_ADAPTER.validate_python(row.params)
            )
        }
        | {
            instance_id
            for row in mirrors
            for instance_id in mirror_reference_ids(
                ComponentMirror.model_validate(row.params)
            )
        }
    )
    links = [
        link
        for tree in held
        for feature in tree.features
        for link in stored_links(tree.params.get(feature.id, feature.params))
        if link.get("assembly_id") == str(source.id)
    ]
    named |= {uuid.UUID(link[key]) for link in links for key in _LINK_OCCURRENCES}
    named |= {
        uuid.UUID(row.hold["face"]["instance_id"]) for row in instances if row.hold
    }
    nested: dict[str, str] = {}
    if not named.issubset(new_id.keys()):
        await OccurrenceWalk(session, source.owner_id).require_within_bounds(source.id)
        nested = await occurrence_remap(
            session, source.owner_id, list(instances), new_id, named - new_id.keys()
        )
        mapping |= nested
    mapping[str(source.id)] = str(copy.id)
    broken = _link_mapping(links, mapping, left)
    # A linked sub-assembly may show an own part too, and goes on showing the
    # original: what names that occurrence keeps the original's ids.
    elsewhere = Elsewhere(
        frozenset(nested),
        mapping
        | {old: new for old, new in broken.items() if uuid.UUID(old) not in left},
    )
    # The joints, patterns and mirrors name faces of the own parts, and those
    # name each other, so all of it is rewritten with one map: ids are unique
    # across documents, so none can stand for something else.
    for tree in held:
        mapping |= tree.mapping
    mapping |= {str(old): str(new) for old, new in new_part.items()}
    mapping |= broken
    for tree in held:
        await write_tree(
            session,
            tree,
            Part(
                id=new_part[tree.source.id],
                owner_id=owner_id,
                design_id=copy.id,
                name=tree.source.name,
            ),
            mapping,
            elsewhere,
        )
    for mate in mates:
        session.add(
            Mate(
                assembly_id=copy.id,
                order_index=mate.order_index,
                type=mate.type,
                params=remap_ids(mate.params, mapping, elsewhere=elsewhere),
            )
        )
    for was, made in copies:
        if was.hold is not None:
            inside = was.hold["face"]["instance_id"] in elsewhere.occurrences
            made.hold = remap_ids(was.hold, elsewhere.mapping if inside else mapping)
    # Component patterns name their seeds and references by the same ids.
    for row in patterns:
        session.add(
            AssemblyPattern(
                assembly_id=copy.id,
                order_index=row.order_index,
                type=row.type,
                params=remap_ids(row.params, mapping, elsewhere=elsewhere),
                driven_count=row.driven_count,
            )
        )
    # Component mirrors likewise (seeds, opposite hands, plane face).
    for row in mirrors:
        session.add(
            AssemblyMirror(
                assembly_id=copy.id,
                order_index=row.order_index,
                params=remap_ids(row.params, mapping, elsewhere=elsewhere),
            )
        )

    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            "An assembly with the copy's name already exists; rename it and try again.",
            code="assembly_name_taken",
        ) from None
    _logger.info(
        "assembly_duplicated",
        assembly_id=str(copy.id),
        source_assembly_id=str(source.id),
        instances=len(instances),
        mates=len(mates),
        own_parts=len(held),
    )
    return AssemblyResponse.model_validate(copy)


@drawings_router.post("/{drawing_id}/duplicate", status_code=status.HTTP_201_CREATED)
async def duplicate_drawing(
    drawing_id: uuid.UUID, owner_id: Principal, session: SessionDep
) -> DrawingResponse:
    """Copy a drawing's sheets, views, dimensions and annotations (201).

    The views keep pointing at the same part/assembly — a view is a reference,
    like an instance. See the module docstring.
    """
    source = await get_owned_drawing(session, owner_id, drawing_id)
    taken = await taken_names(session, Drawing, owner_id, source.folder_id)
    copy = Drawing(
        owner_id=owner_id,
        folder_id=source.folder_id,  # filed where its source is (see the part)
        name=copy_name(source.name, taken, max_length=DRAWING_NAME_MAX_LENGTH),
    )
    session.add(copy)
    await session.flush()

    sheets = (
        (
            await session.execute(
                select(Sheet)
                .where(Sheet.drawing_id == source.id)
                .order_by(Sheet.order_index)
            )
        )
        .scalars()
        .all()
    )
    sheet_ids = [sheet.id for sheet in sheets]
    views: Sequence[View] = (
        (
            await session.execute(
                select(View)
                .where(View.sheet_id.in_(sheet_ids))
                .order_by(View.order_index)
            )
        )
        .scalars()
        .all()
    )
    new_sheet_id = {sheet.id: uuid.uuid4() for sheet in sheets}
    new_view_id = {view.id: uuid.uuid4() for view in views}
    mapping = {str(old): str(new) for old, new in (new_sheet_id | new_view_id).items()}
    for sheet in sheets:
        session.add(
            Sheet(
                id=new_sheet_id[sheet.id],
                drawing_id=copy.id,
                name=sheet.name,
                size=sheet.size,
                orientation=sheet.orientation,
                projection=sheet.projection,
                title_block=sheet.title_block,
                parts_list_structure=sheet.parts_list_structure,
                revisions=sheet.revisions,
                general_tolerance=sheet.general_tolerance,
                dimension_unit=sheet.dimension_unit,
                scale_num=sheet.scale_num,
                scale_den=sheet.scale_den,
                order_index=sheet.order_index,
            )
        )
    for view in views:
        session.add(
            View(
                id=new_view_id[view.id],
                sheet_id=new_sheet_id[view.sheet_id],
                ref_document_id=view.ref_document_id,
                ref_document_kind=view.ref_document_kind,
                ref_pinned_version=view.ref_pinned_version,
                projection=view.projection,
                scale_num=view.scale_num,
                scale_den=view.scale_den,
                pos_x_mm=view.pos_x_mm,
                pos_y_mm=view.pos_y_mm,
                auto_place=view.auto_place,
                clear_title_block=view.clear_title_block,
                aligned=view.aligned,
                # A section plane may name a datum FEATURE of the referenced
                # part; that part is NOT copied, so those ids stay as they are —
                # `mapping` only holds this drawing's own sheet/view ids.
                section_params=remap_ids(view.section_params, mapping),
                order_index=view.order_index,
            )
        )
    dimensions = (
        (
            await session.execute(
                select(Dimension)
                .where(Dimension.sheet_id.in_(sheet_ids))
                .order_by(Dimension.order_index)
            )
        )
        .scalars()
        .all()
    )
    for dimension in dimensions:
        session.add(
            Dimension(
                sheet_id=new_sheet_id[dimension.sheet_id],
                view_id=new_view_id[dimension.view_id],
                order_index=dimension.order_index,
                type=dimension.type,
                params=remap_ids(dimension.params, mapping),
            )
        )
    annotations = (
        (
            await session.execute(
                select(Annotation)
                .where(Annotation.sheet_id.in_(sheet_ids))
                .order_by(Annotation.order_index)
            )
        )
        .scalars()
        .all()
    )
    for annotation in annotations:
        session.add(
            Annotation(
                sheet_id=new_sheet_id[annotation.sheet_id],
                order_index=annotation.order_index,
                type=annotation.type,
                params=remap_ids(annotation.params, mapping),
            )
        )

    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise ConflictError(
            "A drawing with the copy's name already exists; rename it and try again.",
            code="drawing_name_taken",
        ) from None
    _logger.info(
        "drawing_duplicated",
        drawing_id=str(copy.id),
        source_drawing_id=str(source.id),
        sheets=len(sheets),
        views=len(views),
    )
    return DrawingResponse.model_validate(copy)
