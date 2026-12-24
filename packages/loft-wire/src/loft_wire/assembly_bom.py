"""An assembly's bill of materials on the wire (split out of
:mod:`loft_wire.assemblies`, FILE-SIZE-RATCHET; re-exported there unchanged)."""

import uuid
from typing import Literal

from pydantic import BaseModel, Field

from loft_wire.feature_envelope import drop_schema_default as _drop_schema_default

#: The document kinds an instance may reference (design §1.2): a part, or a
#: sub-assembly (rigid nesting, §1.4). ``sub-assembly`` is deliberately kept
#: distinct so the acyclicity walk (documents-side) knows which references to
#: recurse into.
RefDocumentKind = Literal["part", "assembly"]


def _is_empty(value: object) -> bool:
    return value == []


def _is_false(value: object) -> bool:
    return value is False


class BomLine(BaseModel):
    """One line of an assembly's bill of materials.

    A BOM line GROUPS instances by the document they reference: ``quantity`` is
    the count of instances sharing this ``ref_document_id`` (within the line's
    parent for an indented line, across every level for a parts-only line),
    ``name`` is the referenced document's CURRENT name, and
    ``ref_document_kind`` is ``part`` or ``assembly``. In the top-level list a
    sub-assembly is one ``kind: "assembly"`` line; the indented and parts-only
    lists open it up (SolidWorks' three BOM types).

    A referenced document that was DELETED while still instanced surfaces
    honestly, not silently: the line stays (its instances still exist and still
    count), with ``name`` null and ``missing`` true, so a client can flag the
    dangling reference rather than the read 500-ing or the quantity vanishing.
    """

    ref_document_id: uuid.UUID = Field(
        description="The referenced part / sub-assembly document (the group key)"
    )
    ref_document_kind: RefDocumentKind = Field(
        description="'part' or 'assembly' (a rigid sub-assembly)"
    )
    name: str | None = Field(
        description="The referenced document's CURRENT name, or null when it has "
        "been deleted while still instanced (see `missing`)"
    )
    missing: bool = Field(
        default=False,
        description="True when the referenced document no longer exists (deleted "
        "while still instanced) — the line and its quantity are still reported so "
        "the dangling reference is visible, never silently dropped",
    )
    quantity: int = Field(
        ge=1,
        description="Count of instances referencing this document: direct "
        "instances on a top-level line, instances inside the parent on an "
        "indented line, every placed occurrence on a parts-only line",
    )
    opposite_hand: bool = Field(
        default=False,
        exclude_if=_is_false,
        json_schema_extra=_drop_schema_default,
        description="True on the line of a part's OPPOSITE-HAND versions "
        "(placed by component mirrors): a separate item from the part itself, "
        "named after it. Omitted when false.",
    )


class IndentedBomLine(BomLine):
    """One row of the INDENTED bill of materials (SolidWorks' indented BOM).

    Rows come depth first: a sub-assembly row is followed by the rows of its own
    contents, one level deeper. ``quantity`` counts within the parent
    (a wheel has 1 rim); ``total_quantity`` counts across the whole assembly
    (a bike with 2 wheels has 2 rims), which is the number to order.
    """

    item: str = Field(
        description="Outline item number: '2' at the top level, '2.1' for the "
        "first line inside item 2"
    )
    level: int = Field(ge=0, description="Nesting depth; 0 = a top-level line")
    total_quantity: int = Field(
        ge=1,
        description="How many of this line the whole assembly holds: quantity "
        "multiplied by every parent line's quantity",
    )


class AssemblyBomResponse(BaseModel):
    """An assembly's bill of materials, in SolidWorks' three views.

    A pure documents-side READ MODEL — no writes, no migration — resolving each
    document's current name from the ``parts`` / ``assemblies`` tables:

    - ``lines`` (TOP LEVEL): one :class:`BomLine` per document the assembly
      instances directly, a sub-assembly as a single line;
      ``total_instances`` sums them.
    - ``indented``: the top-level lines with each sub-assembly's contents
      listed under it, to any depth.
    - ``parts_only``: every PART at every level, each counted once per placed
      occurrence; ``total_parts`` sums them (what a shop builds).

    Each list is deterministically ordered (resolved name, then
    ``ref_document_id``; missing documents last), so reads are stable. An empty
    assembly is ``{lines: [], indented: [], parts_only: [], total_instances: 0,
    total_parts: 0}``.
    """

    assembly_id: uuid.UUID
    lines: list[BomLine] = Field(
        description="Top level: one line per directly-referenced document, "
        "deterministically ordered"
    )
    total_instances: int = Field(
        ge=0, description="Sum of all top-level line quantities (direct instances)"
    )
    indented: list[IndentedBomLine] = Field(
        description="Top-level lines with every sub-assembly opened beneath "
        "itself, depth first"
    )
    parts_only: list[BomLine] = Field(
        description="Every part at every level, one line per part document, "
        "quantity = placed occurrences"
    )
    total_parts: int = Field(
        ge=0, description="Sum of the parts-only quantities (every placed part)"
    )
    unresolved_patterns: list[uuid.UUID] = Field(
        default_factory=list["uuid.UUID"],
        exclude_if=_is_empty,
        json_schema_extra=_drop_schema_default,
        description="Hole-driven patterns whose count could not be resolved "
        "(their driving part did not evaluate): only their seeds are counted. "
        "Omitted while empty.",
    )
