"""The checks that a blank folds back to the LIVE part, or is refused.

The unfold lays flanges out from the clean fold reference. These two compare the
result with the body the part actually is: its bend widths and its volume.
"""

# pyright: reportUnknownMemberType=false, reportUnknownVariableType=false
# pyright: reportUnknownArgumentType=false, reportMissingTypeStubs=false
import math

from loft_wire.features import CylindricalFaceSignature

from geometry.kernel.types import BodyShape
from geometry.sheet_metal.cutouts import UnfoldCutoutError
from geometry.sheet_metal.flat_pattern import FlatPattern
from geometry.sheet_metal.resolve import bend_radii_match, live_bend_face_widths
from geometry.sheet_metal.unfold_errors import UnfoldFoldBackError

#: Fold-back width tolerance (mm) — documented, NOT ad-hoc (§9). Live bend-face
#: widths and developed fold widths are the SAME measurement class (vertex extents
#: along the bend axis; the relieved paths subtract exact closed-form notch sizes),
#: so residuals across the whole golden set measure <= 5.3e-10 mm (the hemmed-wall
#: golden's tolerance_rationale, 2026-07-22). 1e-6 mm matches the subshape linear
#: tolerance class (``_CENTROID_TOL_MM``) — ample FP headroom, yet 4+ orders below
#: any real trim (a cut moves a fold width by >= a kerf, never nanometres).
_FOLD_BACK_WIDTH_TOL_MM = 1e-6


def check_live_fold_back(
    live_body: BodyShape, bends: list[CylindricalFaceSignature], pattern: FlatPattern
) -> None:
    """Cross-check the developed pattern against the LIVE body (WF-1, §4.4.4/§9).

    The runtime form of the goldens' fold-back invariant: grouped by bend radius,
    the sorted live cylindrical bend-face widths (each DISTINCT bend face measured
    ONCE across all bends, :func:`live_bend_face_widths` — centroid ignored so a
    TRIMMED bend is still found and measured, deduped by TopoDS identity so two
    COAXIAL equal-radius folds on collinear segments of one edge do not double-count
    into an N^2 false reject, WF-1 code-review 2026-07-22) must equal the sorted
    developed fold widths (``BendLine.width_mm``). Any count or width disagreement
    means a feature after the folds (an ordinary cut) altered a bend the development
    knows nothing about — a full-width blank for a trimmed fold, the WF-1 silent
    wrongness — so the unfold refuses, typed (:class:`UnfoldFoldBackError`), naming
    the fold and both widths. Grouping mirrors the offline golden assertions exactly
    (compare the hemmed-wall / four-corner-pan suites), so no in-scope development —
    depth-1 stars (incl. coaxial multi-flange partial stars), non-parallel trays,
    bend trees, hems, relieved + hemmed trays (whose notched developed widths equal
    the live notched faces BY DESIGN) — can trip it.
    """
    # Seed a radius group per authored bend FIRST, so a fold whose live face was cut
    # away entirely still has a group to mismatch against (the count arm).
    radii: list[float] = []
    live_widths: dict[int, list[float]] = {}

    def _group_index(r: float) -> int:
        for i, r0 in enumerate(radii):
            if bend_radii_match(r0, r):
                return i
        radii.append(r)
        live_widths[len(radii) - 1] = []
        return len(radii) - 1

    for signature in bends:
        _group_index(signature.radius_mm)
    # Live faces: each DISTINCT bend face measured ONCE across all bends (deduped by
    # identity), then bucketed into its seeded radius group. Every returned face's
    # radius matches some authored signature radius (the selection requires it), so
    # no live face creates a new group — the group set stays exactly the authored
    # radii, and a coaxial multi-flange star yields N widths, never N^2.
    for radius, width in live_bend_face_widths(live_body, bends):
        live_widths[_group_index(radius)].append(width)
    developed: dict[int, list[tuple[float, str]]] = {i: [] for i in range(len(radii))}
    for bl in pattern.bends:
        gi = next(
            (i for i, r0 in enumerate(radii) if bend_radii_match(r0, bl.radius_mm)),
            None,
        )
        if gi is None:  # unreachable: every BendLine radius comes from a provenance
            raise UnfoldFoldBackError(
                f"The flat pattern cannot be made: a bend of {bl.radius_mm:g} mm "
                "radius matches no flange of this part. Check for a feature that "
                "changed the bend."
            )
        developed[gi].append((bl.width_mm, bl.bend_id))
    for gi, radius in enumerate(radii):
        live = sorted(live_widths[gi])
        dev = sorted(developed[gi])
        if len(live) != len(dev):
            raise UnfoldFoldBackError(
                "The flat pattern cannot be made: a cut or another feature removed "
                f"or split a {radius:g} mm bend after it was folded. Give the "
                "flange its final width instead of cutting it."
            )
        for (dev_w, _bend_id), live_w in zip(dev, live, strict=True):
            if abs(dev_w - live_w) > _FOLD_BACK_WIDTH_TOL_MM:
                raise UnfoldFoldBackError(
                    "The flat pattern cannot be made: a cut or another feature "
                    f"trimmed a {radius:g} mm bend from {dev_w:.6g} mm to "
                    f"{live_w:.6g} mm wide after it was folded. Give the flange its "
                    "final width instead of cutting it."
                )


#: Part volume the blank may leave unexplained, relative to the whole part. Both sides
#: are closed forms of planes and coaxial cylinders; see the measured residuals in
#: ``test_sheet_metal_lost_cuts``. A 1 mm notch in a 1 mm sheet is far above it.
_LOST_MATERIAL_REL_TOL = 1e-8


def _outline_area(pattern: FlatPattern) -> float:
    """The area inside the blank's outer outline (one closed loop of lines)."""
    segs = [((e.x1, e.y1), (e.x2, e.y2)) for e in pattern.outline if e.role == "body"]
    start, tail = segs.pop(0)
    twice = start[0] * tail[1] - tail[0] * start[1]
    while segs:
        # The outlines are exact shared corners up to float noise, so nearest is next.
        index, flip = min(
            ((i, flip) for i in range(len(segs)) for flip in (0, 1)),
            key=lambda c: math.dist(tail, segs[c[0]][c[1]]),
        )
        head = segs.pop(index)[1 - flip]
        twice += tail[0] * head[1] - head[0] * tail[1]
        tail = head
    return abs(twice) / 2.0


def sheet_metal_solid(
    body: BodyShape, bends: list[CylindricalFaceSignature]
) -> BodyShape:
    """The solid of a multi-body part that carries the bends (the only one, if one)."""
    solids = list(body.solids())
    if len(solids) < 2:
        return body
    return max(solids, key=lambda s: len(live_bend_face_widths(s, bends)))


def check_no_material_lost(
    body: BodyShape, pattern: FlatPattern, loop_area_mm2: float
) -> None:
    """The blank must fold back to ALL of the part's material, or be refused.

    The layouts place each flange from its length and width, and the cutouts come from
    closed loops inside one flat face. A cut that opens the outline (a slot in a rim, a
    corner cut off) or crosses a bend line is neither, and used to be left out without
    a word. The volume is an exact witness: blank area times thickness, plus, per bend,
    the difference between the neutral line (K) and the middle of the sheet (0.5).
    """
    t = pattern.thickness_mm
    folded = t * (_outline_area(pattern) - loop_area_mm2) + sum(
        b.width_mm * t * t * math.radians(b.angle_deg) * (0.5 - b.k_factor)
        for b in pattern.bends
    )
    lost = folded - float(body.volume)
    if abs(lost) <= _LOST_MATERIAL_REL_TOL * folded:
        return
    if lost < 0.0:
        raise UnfoldCutoutError(
            "The flat pattern cannot be made: the part has more material than its "
            "flanges fold up from. Remove what was added to the sheet, or export the "
            "folded body."
        )
    raise UnfoldCutoutError(
        "The flat pattern cannot be made: a notch, a cut-off corner or a cut across a "
        "bend cannot be laid flat yet. Keep cuts inside one flat face, or export the "
        "folded body."
    )
