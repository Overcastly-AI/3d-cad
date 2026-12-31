"""Sheet-metal unfold (SPIKE 0) — the pillar-gating flat-pattern tractability proof.

The ONLY place OCP/build123d is imported for sheet metal (service-boundary rule,
CLAUDE.md). Public surface: :func:`unfold_l_bracket` (folded body →
:class:`FlatPattern`) + :func:`bend_allowance` (the §1 closed form). See
docs/design/sheet-metal.md §2/§5/§6/§9 and :mod:`geometry.sheet_metal.unfold`.
"""

from geometry.sheet_metal.base_flange import SheetMetalDefaults
from geometry.sheet_metal.corner_relief import (
    CornerReliefError,
    apply_corner_relief,
    corner_relief_tools,
    cut_relief_tools,
)
from geometry.sheet_metal.cutouts import (
    DevelopedRegion,
    UnfoldCutoutError,
    develop_cutouts,
)
from geometry.sheet_metal.edge_flange import (
    EdgeFlangeEdgeError,
    EdgeFlangeError,
    EdgeFlangeResult,
    build_edge_flange,
)
from geometry.sheet_metal.flat_pattern import (
    BendLine,
    FlatCutEdge2D,
    FlatEdge2D,
    FlatPattern,
)
from geometry.sheet_metal.resolve import (
    BendFlankingFacesError,
    FlangeFaceRecord,
    NoBendFoundError,
    ResolvedBend,
    ResolvedBendFaces,
    ResolvedFlange,
    SheetMetalUnfoldError,
    cylindrical_face_signature,
    resolve_bend_faces,
    resolve_bends,
    resolve_cylindrical_face,
)
from geometry.sheet_metal.unfold import (
    BendProvenance,
    CornerRelief,
    UnfoldScopeError,
    bend_allowance,
    unfold_l_bracket,
    unfold_sheet_metal,
)
from geometry.sheet_metal.unfold_errors import (
    UnfoldFoldBackError,
    UnfoldOverlapError,
    UnfoldStarError,
)

__all__ = [
    "BendFlankingFacesError",
    "BendLine",
    "BendProvenance",
    "CornerRelief",
    "CornerReliefError",
    "DevelopedRegion",
    "EdgeFlangeEdgeError",
    "EdgeFlangeError",
    "EdgeFlangeResult",
    "FlangeFaceRecord",
    "FlatCutEdge2D",
    "FlatEdge2D",
    "FlatPattern",
    "NoBendFoundError",
    "ResolvedBend",
    "ResolvedBendFaces",
    "ResolvedFlange",
    "SheetMetalDefaults",
    "SheetMetalUnfoldError",
    "UnfoldCutoutError",
    "UnfoldFoldBackError",
    "UnfoldOverlapError",
    "UnfoldScopeError",
    "UnfoldStarError",
    "apply_corner_relief",
    "bend_allowance",
    "build_edge_flange",
    "corner_relief_tools",
    "cut_relief_tools",
    "cylindrical_face_signature",
    "develop_cutouts",
    "resolve_bend_faces",
    "resolve_bends",
    "resolve_cylindrical_face",
    "unfold_l_bracket",
    "unfold_sheet_metal",
]
