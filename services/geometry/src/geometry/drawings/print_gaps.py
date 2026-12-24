"""What a composed sheet cannot print: lost dimensions and failed views."""

from loft_wire.drawing_export import LeftOffPrint
from loft_wire.drawings import ComposedDimensionError, ComposedSheet


def print_gaps(sheet: ComposedSheet) -> list[LeftOffPrint]:
    """Everything on *sheet* the serializers leave off, in sheet order."""
    gaps: list[LeftOffPrint] = []
    for view in sheet.views:
        if view.failed:
            why = view.error.message if view.error is not None else "No geometry."
            gaps.append(LeftOffPrint(kind="view", view=view.label, message=why))
            continue
        gaps.extend(
            LeftOffPrint(
                kind="dimension",
                view=view.label,
                dimension_id=str(dim.dimension_id) if dim.dimension_id else None,
                message=dim.message,
            )
            for dim in view.dimensions
            if isinstance(dim, ComposedDimensionError)
        )
    return gaps


def gaps_sentence(gaps: list[LeftOffPrint]) -> str:
    """``2 dimensions and 1 view cannot be drawn ...`` for the refusal."""
    counts = {
        noun: sum(1 for g in gaps if g.kind == noun) for noun in ("dimension", "view")
    }
    named = " and ".join(
        f"{n} {noun}{'' if n == 1 else 's'}" for noun, n in counts.items() if n
    )
    return (
        f"{named} on this sheet cannot be drawn and would be left off the export. "
        "Fix or delete them, or export without them."
    )
