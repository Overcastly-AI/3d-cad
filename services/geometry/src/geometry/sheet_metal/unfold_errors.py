"""The typed refusals of the sheet-metal unfold."""

from geometry.sheet_metal.resolve import SheetMetalUnfoldError


class UnfoldStarError(SheetMetalUnfoldError):
    """The body is outside the supported sheet-metal unfold scope
    (docs/design/sheet-metal.md §4.3). The unfold handles a depth-1 bend STAR (N
    edge flanges folded directly off ONE fixed base — L-bracket / U-channel 1D
    strip, or a tray / pan 2D plus off a rectangular base) AND a depth-≥2 bend TREE
    (a flange folded off ANOTHER flange — a box corner / return / parallel Z-chain)
    that develops without self-overlap. Still raised here (genuinely unsupported): a
    non-rectangular or angled base, a bend axis not aligned to the base rectangle,
    a bend set that is not a single tree rooted at one base flange (disconnected /
    cyclic), or a NON-axis-aligned intermediate flange in a depth-≥2 tree (the
    shipped emitter lays out axis-aligned rectangles only; the general 2D placement
    is a documented follow-on, §4.3). A depth-≥2 development that self-OVERLAPS is
    the sibling :class:`UnfoldOverlapError` (a shape needing corner relief, §7)."""


class UnfoldOverlapError(SheetMetalUnfoldError):
    """The developed flat pattern SELF-OVERLAPS — two flange regions collide in 2D
    (docs/design/sheet-metal.md §4.3 / §7). This is the load-bearing correctness
    gate for the depth-≥2 tree unfold: a full multi-sided box whose corners
    geometrically require RELIEF (§7, deferred) develops into overlapping material
    that cannot be cut as a single flat blank. Rather than emit a silently-wrong /
    overlapping pattern, the unfold refuses with this typed error (the honest-
    degradation contract, §5). Corner relief itself stays out of v1 scope; this
    feature UNFOLDS a chain and REJECTS (typed) the cases that need relief."""


class UnfoldFoldBackError(SheetMetalUnfoldError):
    """The developed flat pattern would NOT fold back to the current body — a
    feature AFTER the folds (an ordinary cut, WF-1 founder dogfooding 2026-07-22)
    trimmed, split, or removed a bend, and the development (which resolves against
    the clean fold reference, §4.4.4) no longer matches the live part. This is the
    runtime form of the goldens' fold-back invariant (§9 / §4.4.4: live cylindrical
    bend-face widths == developed fold widths), applied on every unfold so a
    cut-after-fold can never ship a silently full-width blank (§5 "never a
    silently-wrong blank"). Trimmed-fold development is the documented layer-2
    follow-on (BACKLOG WF-1); until it lands the unfold refuses, typed."""
