"""Which seams a drawing still draws: the ones a saved dimension measures.

No view draws a line down a seam (:mod:`geometry.kernel.seams`). Before
SEAM-EDGES some did (along the bends of a welded tube frame), and a dimension
could be placed on that line. Taking the line away would leave the dimension
nothing to stand on, so a sheet that measures one keeps it; no new dimension
can be placed on a seam that is not drawn.
"""

from collections.abc import Callable, Iterable

from build123d import Edge
from loft_wire.drawings import DrawingDimensionInput
from loft_wire.signatures import edge_signatures_in

from geometry.drawings.anchor import durable_match, translated_circle
from geometry.kernel.edges import edge_signature_dto, edge_signatures_match


def measured_by(
    dimensions: Iterable[DrawingDimensionInput],
) -> Callable[[Edge], bool]:
    """Whether one of *dimensions* measures a given seam. A seam has one face,
    so it never had a name: a reference to it is found by its geometry alone,
    with the matches :mod:`geometry.drawings.anchor` resolves it by."""
    targets = [
        signature
        for item in dimensions
        for signature in edge_signatures_in(item.dimension)
    ]

    def measured(seam: Edge) -> bool:
        if not targets:
            return False
        own = edge_signature_dto(seam)
        return any(
            edge_signatures_match(own, target)
            or durable_match(own, target)
            or (
                own.curve == target.curve == "circle"
                and translated_circle(own, seam, target)
            )
            for target in targets
        )

    return measured
