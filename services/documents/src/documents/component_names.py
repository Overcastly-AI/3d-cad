"""Names of components: "<part> <n>", and an own part named after its component.

To the user a part of a design and its component are one thing (Fusion shows one
name for both), but the tree reads the component's name and the parts list reads
the part's. So while one component shows an own part, renaming either renames the
other, in the same transaction. A part shown by several components keeps its
name when one of them is renamed, as a linked part does.

No kernel import (CLAUDE.md boundaries).
"""

import re
import uuid
from collections.abc import Iterable, Mapping, Sequence

from loft_wire.assemblies import INSTANCE_NAME_MAX_LENGTH
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db
from documents.assembly_history import ASSEMBLY_HISTORY, ordered_instances
from documents.own_parts import own_parts

#: "Bracket <2>": what the component is of, and its number. At most nine digits,
#: so no name can push the next number past the length bound.
_NUMBERED = re.compile(r"^(?P<base>.+?) <(?P<n>[1-9][0-9]{0,8})>$", re.DOTALL)


def copy_instance_name(
    source: str, taken: Iterable[str], max_length: int = INSTANCE_NAME_MAX_LENGTH
) -> str:
    """The Fusion-style name for a copy of an instance called *source*.

    The base is *source* without its ``<n>`` suffix; the number is one past
    the highest ``<n>`` any instance of the assembly already has for that base
    (an unnumbered instance named exactly the base counts as ``<1>``). The
    base is shortened if the result would pass *max_length*, and the number
    keeps climbing until the name is free.
    """
    base = base_name(source)
    names = set(taken)
    highest = 0
    for name in names:
        if name == base:
            highest = max(highest, 1)
            continue
        numbered = _NUMBERED.match(name)
        if numbered is not None and numbered.group("base") == base:
            highest = max(highest, int(numbered.group("n")))
    number = highest + 1
    while True:
        suffix = f" <{number}>"
        candidate = base[: max_length - len(suffix)].rstrip() + suffix
        if candidate not in names:
            return candidate
        number += 1


def base_name(name: str) -> str:
    """*name* without its ``<n>``: the part's name in a component's."""
    match = _NUMBERED.match(name)
    return match.group("base") if match else name


def _rename_part(part: db.Part, name: str) -> None:
    """A header edit, as the part's own PATCH makes it: the version moves, and a
    verdict that was current stays so (a name cannot change what is built)."""
    if part.name == name:
        return
    evaluated = part.last_eval_tree_version == part.tree_version
    part.name = name
    part.tree_version += 1
    if evaluated:
        part.last_eval_tree_version = part.tree_version


async def parts_follow(
    session: AsyncSession, assembly_id: uuid.UUID, before: Mapping[uuid.UUID, str]
) -> None:
    """Name own parts after the components whose name is no longer *before*'s.

    For a rename and for the undo or redo of one. The caller holds the assembly.
    """
    instances = await ordered_instances(session, assembly_id)
    names: dict[uuid.UUID, list[db.Instance]] = {}
    for instance in instances:
        names.setdefault(instance.ref_document_id, []).append(instance)
    renamed = {
        part_id: base_name(only[0].name)
        for part_id, only in names.items()
        if len(only) == 1 and before.get(only[0].id, only[0].name) != only[0].name
    }
    if not renamed:
        return
    for part in await own_parts(session, assembly_id, for_update=True):
        if part.id in renamed:
            _rename_part(part, renamed[part.id])


async def design_to_rename_in(
    session: AsyncSession, owner_id: uuid.UUID, part_id: uuid.UUID
) -> db.Assembly | None:
    """The design whose component a rename of this part renames too, locked.

    Taken before the part's own lock (the order in :mod:`documents.own_parts`).
    """
    return (
        await session.execute(
            select(db.Assembly)
            .join(db.Part, db.Part.design_id == db.Assembly.id)
            .where(db.Part.id == part_id, db.Assembly.owner_id == owner_id)
            .with_for_update(of=db.Assembly, key_share=True)
        )
    ).scalar_one_or_none()


def name_component(
    instances: Sequence[db.Instance], part_id: uuid.UUID, name: str
) -> bool:
    """Name the one component that shows this part *name*, keeping a number; whether
    it has another name now. Several components of a part keep theirs."""
    shown = [row for row in instances if row.ref_document_id == part_id]
    if len(shown) != 1 or base_name(shown[0].name) == name:
        return False
    shown[0].name = copy_instance_name(
        name, (row.name for row in instances if row is not shown[0])
    )
    return True


async def component_follows(
    session: AsyncSession, design: db.Assembly, part_id: uuid.UUID, name: str
) -> None:
    """Name the one component that shows this own part *name*, keeping a number.

    One undo step of the design, which takes the part's name back with it.
    """
    instances = await ordered_instances(session, design.id)
    pre_op = await ASSEMBLY_HISTORY.baseline_state(session, design)
    if not name_component(instances, part_id, name):
        return
    design.doc_version += 1
    await ASSEMBLY_HISTORY.record(session, design, pre_op)
