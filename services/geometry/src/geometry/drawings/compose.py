"""Server-side drawing composition + SVG serialization (drawing-export.md §4.2).

Approach C's load-bearing module: the geometry service OWNS drafting PLACEMENT.
:func:`place_sheet` takes the reused :func:`evaluate_drawing_views` output (projected
geometry + measured values) plus a :class:`SheetLayout` and PLACES everything on the
sheet — view anchoring from projected bounds, extension/dimension lines, arrowheads,
angular arc sweep, text position/angle, and the sibling-collision offset flip —
producing a :class:`ComposedSheet` of placed primitives in sheet-mm (final SVG space,
y-flip applied). :func:`serialize_svg` renders that model to a deterministic,
byte-stable SVG. PDF/DXF serializers (DE-2/DE-3) render the SAME model.

**This is a faithful port of the shipped frontend placement** — every function,
constant, and tolerance below mirrors ``apps/web/src/drawing/layout.ts`` and
``apps/web/src/drawing/dimensions.ts`` VERBATIM, so the server-composed artifact and
the on-screen sheet share ONE placement source (the ``start_is_end_a`` unification
applied to placement). Port parity is gated by ``tests/test_drawings_compose.py``
(the TS ``dimensions.test.ts`` / ``layout.test.ts`` expected values as the Python
oracle) so a drifted constant fails here, not at the DE-1c client cutover.

Determinism (RESEARCH §9): composition is a pure function; the same evaluated
geometry + layout yield byte-identical SVG, in-process and across an interpreter
restart. Coordinates are emitted through a fixed-decimal formatter (the STEP /
canonical-edge byte-determinism posture).

The module is split by concern (SPLIT-COMPOSE): :mod:`.layout` (sheet constants,
view anchoring, layout issues), :mod:`.views` (projected view edges, section hatch),
:mod:`.dimensioning` (dimension placement), :mod:`.sheet_style` (tokens shared by
the emitters) and one emitter per format (:mod:`.svg`, :mod:`.pdf`, :mod:`.dxf`).
This module keeps :func:`place_sheet` and re-exports the public names, so
``from geometry.drawings.compose import ...`` keeps working.
"""

# The drawings modules were split out of one file (SPLIT-COMPOSE) and share their
# underscore helpers and tokens: underscore here means private to the drawings
# package, not to one module.
# pyright: reportPrivateUsage=false

from __future__ import annotations

from collections.abc import Sequence

from loft_wire.drawing_house import ComposedMaterialsTable, YardOrder
from loft_wire.drawing_release import ComposedSheetBlock
from loft_wire.drawing_tolerance import DecimalPlaceTolerance
from loft_wire.drawings import (
    DEFAULT_VIEW_SCALE,
    Annotation,
    BendTableRow,
    ComposedBendTable,
    ComposedCentreMark,
    ComposedDimension,
    ComposedMeasuredDimension,
    ComposedNote,
    ComposedPoint,
    ComposedSheet,
    ComposedThreadSchedule,
    ComposedTitleBlock,
    ComposedView,
    DrawingDimensionInput,
    DrawingKind,
    DrawingViewResult,
    EvaluateDrawingViewsResult,
    MeasuredDimension,
    SheetLayout,
    ThreadCalloutRow,
    ViewProjection,
)
from loft_wire.units import LengthUnit

from geometry.drawings.dim_label import MM_FORMAT, NumberFormat
from geometry.drawings.dimension_leaders import ink_segments
from geometry.drawings.dimensioning import (
    DIMENSION_NOT_PLACEABLE,
    anchored_signature,
    build_dimension_annotation,
    dimension_edge_signature,
    dimension_error_caption,
    edge_signature_key,
    find_matching_edge,
    format_dimension_label,
    stack_dimension_errors,
)
from geometry.drawings.dimensioning import (
    _annotation_text_rect as dimension_text_rect,
)
from geometry.drawings.dxf import (
    DXF_ENCODING,
    DXF_UNITS,
    FlatPatternExportError,
    serialize_dxf,
    serialize_flat_pattern_dxf,
)
from geometry.drawings.house import MATERIALS_VIEW, house_view_kind
from geometry.drawings.house_compose import (
    architectural,
    band_below,
    build_auto_dimensions,
    house_anchors,
    is_house_sheet,
    materials_table,
    printed_length_unit,
    relabel_dimension,
)
from geometry.drawings.layout import (
    _BEND_TABLE_HEADER_H,
    _BEND_TABLE_ROW_H,
    _BEND_TABLE_W,
    _SHORT_BLOCK,
    _THREAD_TABLE_HEADER_H,
    _THREAD_TABLE_ROW_H,
    _THREAD_TABLE_W,
    _TITLE_BLOCK_H,
    _TITLE_BLOCK_W,
    _VIEW_LABEL_DY,
    _VIEW_LABEL_MM,
    FLAT_PATTERN_PROJECTION,
    MIN_VIEW_CLEARANCE_MM,
    SECTION_PROJECTION,
    SHEET_MARGIN_MM,
    STANDARD_VIEWS,
    VIEW_GUTTER_MM,
    VIEW_LABEL,
    SheetOverflow,
    SvgRect,
    ToSvg,
    Vec2,
    ViewBounds,
    ViewKey,
    _sub,
    arc_extent_points,
    bounds_aware_layout,
    format_scale,
    measure_layout_issues,
    measure_sheet_issues,
    measure_sheet_overflow,
    parse_scale_label,
    pinned_position_center,
    pinned_view_offset,
    resolve_view_anchors,
    sheet_dimensions,
    sheet_issues,
    standard_layout,
    view_bounds,
    view_caption_half_width,
    view_content_svg_rect,
    view_ink_rect,
    view_key,
    view_transform,
)
from geometry.drawings.pdf import (
    serialize_pdf,
)
from geometry.drawings.release_blocks import (
    revision_table,
    title_block,
    wants_full_block,
)
from geometry.drawings.section_compose import (
    SectionSheet,
    beside_placed_front,
    hold_aligned,
    lines_at_parent_scale,
    table_rects,
)
from geometry.drawings.section_line import compose_section_line
from geometry.drawings.section_place import Paper
from geometry.drawings.sheet_check import annotation_issues
from geometry.drawings.sheet_style import (
    TitleBlockFieldRow,
    _fit,
)
from geometry.drawings.sheet_text import plain_model
from geometry.drawings.svg import (
    serialize_svg,
)
from geometry.drawings.views import (
    build_centre_marks,
    build_section_hatch,
    sample_arc,
    view_to_svg_edges,
)

__all__ = [
    "DIMENSION_NOT_PLACEABLE",
    "DXF_ENCODING",
    "DXF_UNITS",
    "FLAT_PATTERN_PROJECTION",
    "MIN_VIEW_CLEARANCE_MM",
    "SECTION_PROJECTION",
    "SHEET_MARGIN_MM",
    "STANDARD_VIEWS",
    "VIEW_GUTTER_MM",
    "VIEW_LABEL",
    "FlatPatternExportError",
    "SheetOverflow",
    "SvgRect",
    "TitleBlockFieldRow",
    "ToSvg",
    "Vec2",
    "ViewBounds",
    "anchored_signature",
    "arc_extent_points",
    "bounds_aware_layout",
    "build_centre_marks",
    "build_dimension_annotation",
    "build_section_hatch",
    "dimension_edge_signature",
    "dimension_error_caption",
    "edge_signature_key",
    "find_matching_edge",
    "format_dimension_label",
    "format_scale",
    "measure_layout_issues",
    "measure_sheet_issues",
    "measure_sheet_overflow",
    "parse_scale_label",
    "pinned_position_center",
    "pinned_view_offset",
    "place_sheet",
    "resolve_view_anchors",
    "sample_arc",
    "serialize_dxf",
    "serialize_flat_pattern_dxf",
    "serialize_pdf",
    "serialize_svg",
    "sheet_dimensions",
    "standard_layout",
    "view_bounds",
    "view_caption_half_width",
    "view_content_svg_rect",
    "view_ink_rect",
    "view_to_svg_edges",
    "view_transform",
]


# ---------------------------------------------------------------------------------
# place_sheet — the composition entry point (mirrors DrawingSheet.tsx placement).
# ---------------------------------------------------------------------------------
#: Clear paper (mm) between the lowest dimension under a view and its caption.
_CAPTION_GAP_MM = 1.5


def _compose_view(
    projection: ViewProjection,
    anchor: Vec2,
    sheet_w: float,
    sheet_h: float,
    result: DrawingViewResult | None,
    view_dims: list[tuple[DrawingDimensionInput, MeasuredDimension]],
    obstacles: Sequence[SvgRect],
    pinned_at: Vec2 | None = None,
    length_unit: LengthUnit | None = None,
    fmt: NumberFormat = MM_FORMAT,
    issued: bool = False,
) -> ComposedView:
    """Place one view (edges + dimensions + caption) — mirrors SheetView.tsx.

    ``anchor`` is the true-bounds centre the geometry is drawn about. Every view
    REPORTS its anchor in the stored-position frame instead: the sheet point of
    :func:`pinned_position_center`, which is ``anchor`` minus
    :func:`pinned_view_offset`. The web writes a drag, and "place here", as that
    reported anchor plus the move, and :func:`resolve_view_anchors` adds the offset
    back, so a view lands where it was dropped whether it was auto-placed or pinned
    (``pinned_at``, the stored position, is reported verbatim). The same point is the
    ``view_center`` dimensions choose their side from, because the web measures an
    authored ``offset_mm`` against the reported anchor; that is also what every view
    used before ARC-BOUNDS-INFLATE-1, so no dimension flips.
    """
    anchor_svg_x = anchor.x
    anchor_svg_y = sheet_h - anchor.y
    edges = result.edges if result is not None else []
    failed = result is None or result.error is not None
    bounds = view_bounds(edges)
    svg_edges = view_to_svg_edges(edges, anchor, sheet_h)
    below_mm = (bounds.center.y - bounds.min.y) if bounds else 0.0
    label_y = anchor_svg_y + below_mm + _VIEW_LABEL_DY
    reported = (
        _sub(anchor, pinned_view_offset(result)) if pinned_at is None else pinned_at
    )

    dims: list[ComposedDimension] = []
    marks: list[ComposedCentreMark] = []
    if not failed:
        to_svg = view_transform(edges, anchor, sheet_h)
        # Automatic centre marks on every circle seen end-on (QA-DRAWING-CENTRE-MARKS).
        marks = build_centre_marks(edges, to_svg)
        view_center = pinned_position_center(edges)
        sheet = Vec2(sheet_w, sheet_h)
        # EVERY authored dimension of this view lands on the sheet — as its drafting
        # annotation when it can be placed, otherwise as a stamped error marker with
        # words (QA-4). There is deliberately no "skip" branch here: a dimension the
        # composer drops is invisible on the paper AND in the exported bytes, so a
        # print that has lost one looks complete.
        # The view's own lines and every dimension already placed are obstacles
        # too, so a value never lands on the part or on another value
        # (DRAWINGS-DRAFTER).
        ink = ink_segments(edges, to_svg)
        taken = list(obstacles)
        for inp, measured in view_dims:
            # ``issued``: an imperial house sheet from before inches and tolerances,
            # whose values were seated by their millimetres.
            as_was = issued and inp.dimension.tolerance is None
            dim = build_dimension_annotation(
                inp.dimension,
                measured,
                edges,
                view_center,
                to_svg,
                taken,
                sheet,
                inp.id,
                ink,
                fmt._replace(unit="mm") if as_was else fmt,
            )
            # An imperial document prints feet-inch (QA-DRAWING-DECIMALS).
            dim = relabel_dimension(
                dim, measured, length_unit, inp.dimension, issued=as_was
            )
            dims.append(dim)
            if isinstance(dim, ComposedMeasuredDimension):
                # Its value is an obstacle, its lines are ink: the next dimension
                # may cross a witness line (drafters do) but never a value.
                taken.append(dimension_text_rect(dim))
                ink += [(Vec2(ln.x1, ln.y1), Vec2(ln.x2, ln.y2)) for ln in dim.lines]
        # The caption steps under a dimension printed where it would sit
        # (DRAWINGS-DRAFTER): a value placed below the part pushes "FRONT" down
        # rather than being printed through it. Only a VALUE the caption meets
        # moves it (a witness line may cross a caption): a value dragged far
        # below (onto another view) does not drag the caption, and with it this
        # view's frame, across that view.
        caption_half = view_caption_half_width(VIEW_LABEL[projection].upper())
        boxes = sorted(
            (
                dimension_text_rect(d)
                for d in dims
                if isinstance(d, ComposedMeasuredDimension)
            ),
            key=lambda b: b.min_y,
        )
        for box in boxes:
            if (
                box.min_y < label_y + _CAPTION_GAP_MM
                and box.max_y > label_y - _VIEW_LABEL_MM - _CAPTION_GAP_MM
                and box.min_x < anchor_svg_x + caption_half
                and box.max_x > anchor_svg_x - caption_half
            ):
                label_y = box.max_y + _VIEW_LABEL_MM + _CAPTION_GAP_MM
        # Lost / unplaceable dimensions fall back to the view centre; stack them so
        # their captions never print over one another (QA-DRAWING-DIMS-DURABLE).
        dims = stack_dimension_errors(dims)
        # A house view's automatic strings (HOUSE-DRAWINGS); none on other views.
        if result is not None and result.auto_dimensions and bounds is not None:
            dims += build_auto_dimensions(
                result.auto_dimensions, bounds, to_svg, length_unit
            )
            label_y += band_below(result)

    return ComposedView(
        projection=projection,
        failed=failed,
        # Carry the TYPED per-view reason through composition (FINDINGS #15) — a
        # failed view prints WHY it is empty, not a bare "VIEW FAILED". None when the
        # result is absent entirely (no typed reason to carry).
        error=result.error if result is not None else None,
        anchor=ComposedPoint(x_mm=reported.x, y_mm=sheet_h - reported.y),
        label=VIEW_LABEL[projection].upper(),
        label_pos=ComposedPoint(x_mm=anchor_svg_x, y_mm=label_y),
        edges=svg_edges,
        dimensions=dims,
        centre_marks=marks,
    )


def own_scale_caption(
    label: str, result: DrawingViewResult | None, sheet_scale: str
) -> str:
    """The caption with the view's scale beside it when it is not the sheet's (ISO
    5455: "TOP (1:2)")."""
    if result is None or result.view == MATERIALS_VIEW:
        return label
    own = format_scale(result.scale)
    return label if own == sheet_scale else f"{label} ({own})"


#: Char budget for the truncated free-text fields (author/date/notes) — sized to the
#: left-cell value column (x+18 → split_x) at `_TB_FIELD_VAL_MM`. Mirrors the `title`
#: truncation posture (a too-long value is elided with "…" rather than overflowing the
#: adjacent cell — the same honest fit the drawing title has always used).
_TB_FIELD_CHARS = 26


def _tb_field(value: str | None) -> str | None:
    """Normalise an optional free-text title-block field for stamping.

    ``TitleBlockField`` is whitespace-trimmed but MAY be empty ("empty allowed → treated
    as unset by the caller", schemas/drawings.py) — so a blank field is coerced to
    ``None`` (stamps nothing), and a set field is truncated to fit its cell. Keeps the
    empty/absent case byte-identical to a title block with no free-text at all.
    """
    if value is None or not value.strip():
        return None
    return _fit(value.strip(), _TB_FIELD_CHARS)


def _title_block(
    layout: SheetLayout, dims: Vec2, scale_label: str, kind: DrawingKind
) -> ComposedTitleBlock:
    """Place the bottom-right title block — mirrors TitleBlock.tsx.

    The always-on ``title``/``scale``/``size`` are stamped as before; the OPTIONAL
    :class:`TitleBlock` free-text (``author``/``date``/``notes``) is normalised through
    :func:`_tb_field` — a blank/absent field becomes ``None`` and is stamped by NO
    serializer, so a sheet with no free-text composes byte-identically (the additive
    posture; the WB-64 title-block-drop fix, AUDIT-ENGINEERING D1).
    """
    w = _TITLE_BLOCK_W
    h = _TITLE_BLOCK_H
    x = dims.x - SHEET_MARGIN_MM - w
    y = dims.y - SHEET_MARGIN_MM - h
    split_x = x + w * 0.6
    mid_y = y + h * 0.5
    display_title = _fit(layout.title, 22)
    tb = layout.title_block
    return ComposedTitleBlock(
        x=x,
        y=y,
        width=w,
        height=h,
        split_x=split_x,
        mid_y=mid_y,
        title=display_title,
        scale=scale_label,
        size=layout.size.replace("_", " "),
        kind=kind,
        author=_tb_field(tb.author) if tb is not None else None,
        date=_tb_field(tb.date) if tb is not None else None,
        notes=_tb_field(tb.notes) if tb is not None else None,
    )


def short_block_area(
    short: ComposedTitleBlock, full: ComposedSheetBlock | None
) -> list[ComposedSheetBlock]:
    """The short title block as an area no view may run into, when it is the one
    drawn."""
    if full is not None:
        return []
    return [
        ComposedSheetBlock(
            kind="title_block",
            x=short.x,
            y=short.y,
            width=short.width,
            height=short.height,
            lines=[],
            texts=[],
            cells=[],
        )
    ]


def _bend_table_block(
    rows: Sequence[BendTableRow], margin: float
) -> ComposedBendTable | None:
    """The placed bend-table annotation block for a flat-pattern sheet (§7).

    A header row + one row per bend, anchored at the top-left margin corner (the
    mirror of the bottom-right title block) — a quiet corner clear of the centred
    blank. Rows are passed through verbatim in the unfold's deterministic fold-position
    order, so a row correlates POSITIONALLY to its ``edge_role="bend"`` fold stroke
    (§6). Returns None when there are no bends (nothing to annotate).
    """
    if not rows:
        return None
    height = _BEND_TABLE_HEADER_H + len(rows) * _BEND_TABLE_ROW_H
    return ComposedBendTable(
        x=margin,
        y=margin,
        width=_BEND_TABLE_W,
        height=height,
        rows=list(rows),
    )


def _thread_schedule_block(
    rows: Sequence[ThreadCalloutRow], dims: Vec2
) -> ComposedThreadSchedule | None:
    """The placed thread-schedule block for a part with tapped holes (BACKLOG #50).

    Anchored bottom-LEFT inside the border and grown upward from the bottom margin,
    so the block sits in the one corner neither the title block (bottom-right) nor a
    flat-pattern bend table (top-left) uses. Returns None when there is nothing to
    call out, and an untapped sheet then composes byte-identically to its
    pre-thread golden (the additive posture the notes / bend table take).
    """
    if not rows:
        return None
    height = _THREAD_TABLE_HEADER_H + len(rows) * _THREAD_TABLE_ROW_H
    return ComposedThreadSchedule(
        x=SHEET_MARGIN_MM,
        y=dims.y - SHEET_MARGIN_MM - height,
        width=_THREAD_TABLE_W,
        height=height,
        rows=list(rows),
    )


def _place_notes(annotations: Sequence[Annotation]) -> list[ComposedNote]:
    """Place each free-text note annotation onto the sheet (design §2.2 v1).

    A note's authored ``position`` is already in FINAL sheet-SVG space (mm, y-down,
    top-left origin — the same space the title block and view labels use), so it maps
    to a :class:`ComposedNote` verbatim: no view transform, no y-flip (the serializers
    apply the per-format axis convention, exactly as they do for the title block). The
    request order is preserved, so the emitted primitives are deterministic; an empty
    ``annotations`` yields ``[]`` and the sheet composes byte-identically to its
    pre-notes golden. ``NoteText`` is validated non-empty (min_length=1) upstream, so a
    blank note never reaches here; a note anchored off the sheet is placed verbatim
    (the viewer clips it), the same honest posture as a title-block text run.
    """
    return [
        ComposedNote(x=a.position.x_mm, y=a.position.y_mm, text=a.text)
        for a in annotations
    ]


def _incomplete_note(evaluation: EvaluateDrawingViewsResult) -> list[ComposedNote]:
    """The line a drawing of an incomplete part prints (RESEARCH §38), in the
    margin above the border, where nothing else is ever placed."""
    error = evaluation.part_incomplete
    if error is None:
        return []
    said = error.message.partition(" The first problem:")[0]
    return [
        ComposedNote(
            x=SHEET_MARGIN_MM, y=SHEET_MARGIN_MM - 3.0, text=f"NOT COMPLETE: {said}"
        )
    ]


def place_sheet(
    evaluation: EvaluateDrawingViewsResult,
    dimensions: Sequence[DrawingDimensionInput],
    layout: SheetLayout,
    annotations: Sequence[Annotation] = (),
    threads: Sequence[ThreadCalloutRow] = (),
    kind: DrawingKind = "part",
    materials: YardOrder | None = None,
) -> ComposedSheet:
    """Place the evaluated drawing on the sheet (drawing-export.md §4.2).

    ``kind`` names what the sheet drafts in its title block ("PART DRAWING" or
    "ASSEMBLY DRAWING").

    Ports ``DrawingSheet.tsx``'s placement pipeline: bounds-aware view anchoring,
    per-view edge y-flip, and per-dimension drafting placement (with the sibling-
    collision offset flip). ``dimensions`` are the request's authored dimension
    inputs (params + view); they are paired positionally with
    ``evaluation.dimensions`` (measured values, same request order) so a dimension
    is placed with its params AND its model-true value. Pure + deterministic.

    ``annotations`` are the request's authored sheet notes (design §2.2 v1): each is
    placed verbatim at its sheet-mm anchor (:func:`_place_notes`) — no geometry needed,
    so they are independent of the evaluated views. Defaulting to ``()`` keeps a
    note-free compose byte-identical to its pre-notes golden.

    ``threads`` are the part's DERIVED tapped-hole callouts
    (:func:`~geometry.drawings.thread_schedule.thread_schedule_rows`), placed as the
    bottom-left schedule block (BACKLOG #50). Like the notes they need no geometry,
    and ``()`` composes byte-identically to a sheet without them.

    NB the two-argument ``place_sheet(evaluation, layout)`` of the design sketch is
    widened: the measured-result envelope carries no dimension PARAMS (so the authored
    dimension inputs are threaded through explicitly) and no sheet annotations (so the
    authored notes are threaded through explicitly).
    """
    # The user's words, once for the screen and every export.
    layout = plain_model(layout)
    annotations = [plain_model(a) for a in annotations]
    dims = sheet_dimensions(layout.size, layout.orientation)
    sheet_w, sheet_h = dims.x, dims.y

    result_by_proj: dict[ViewKey, DrawingViewResult] = {
        view_key(v.view, v.view_id): v for v in evaluation.views
    }
    lines_at_parent_scale(result_by_proj)
    # The scale the geometry was drawn at (see the return below).
    drawn_scale = layout.scale or (
        evaluation.views[0].scale
        if evaluation.views
        else (layout.views[0].scale if layout.views else DEFAULT_VIEW_SCALE)
    )
    scale_label = format_scale(drawn_scale)
    dims_by_view: dict[
        ViewKey, list[tuple[DrawingDimensionInput, MeasuredDimension]]
    ] = {}
    # Pair each authored input with its measured result. `evaluate_drawing_views`
    # emits results 1:1 in request order, so `strict=True` (equal length) plus the
    # id-equality guard catches a caller that passes a `dimensions` list that does
    # not correspond to the `evaluation` — a placement can never silently attach to
    # the wrong dimension. (Transient/library dims may omit the id; those pair
    # positionally, which is correct by construction.)
    for inp, mres in zip(dimensions, evaluation.dimensions, strict=True):
        if inp.id is not None and mres.id is not None and inp.id != mres.id:
            raise ValueError(
                "place_sheet: dimension inputs do not correspond to the evaluation "
                f"(input id {inp.id} != measured id {mres.id})"
            )
        key = view_key(inp.view, inp.view_id)
        dims_by_view.setdefault(key, []).append((inp, mres.measured))
    # A releasable sheet's title block and revision table (release_blocks): placed
    # first, because the views keep clear of their real size.
    full = (
        title_block(
            layout,
            dims,
            scale_label,
            evaluation.material,
            evaluation.mass_g,
            printed_length_unit(layout, result_by_proj, dims_by_view),
        )
        if wants_full_block(layout)
        else None
    )
    revisions = revision_table(layout.revisions, dims)
    blocks = [b for b in (full, revisions) if b is not None]
    fmt = NumberFormat(
        layout.dimension_unit or "mm",
        isinstance(layout.general_tolerance, DecimalPlaceTolerance),
    )

    # Resolve every placed view's anchor once (FINDINGS #6): the standard quartet
    # bounds-aware as before, additive section/flat_pattern views into a NON-OVERLAPPING
    # free slot (never the old dead-centre collision), and any auto_place=False view
    # honored at its authored position.
    # The house views (HOUSE-DRAWINGS) take their own arrangement: the plan alone,
    # the elevations as a grid. A sheet without them composes as it always did.
    preplaced = (
        house_anchors(layout, result_by_proj, dims) if is_house_sheet(layout) else None
    )
    block_size = _SHORT_BLOCK if full is None else Vec2(full.width, full.height)
    revisions_size = (
        None if revisions is None else Vec2(revisions.width, revisions.height)
    )
    anchors = resolve_view_anchors(
        layout, result_by_proj, dims, preplaced, block_size, revisions_size
    )
    beside_placed_front(
        layout, result_by_proj, anchors, dims, block_size, revisions_size
    )
    hold_aligned(layout, result_by_proj, anchors)
    # A view held in line reports where it is drawn, not the stored position.
    pinned_at: dict[ViewKey, Vec2] = {
        view_key(vp.projection, vp.view_id): Vec2(vp.position.x_mm, vp.position.y_mm)
        for vp in layout.views
        if not vp.auto_place and not vp.aligned
    }

    svg_rect_by_proj: dict[ViewProjection, SvgRect] = {}
    for proj in STANDARD_VIEWS:
        r = result_by_proj.get(proj)
        if r is None or r.error is not None or proj not in anchors:
            continue
        rect = view_content_svg_rect(r.edges, anchors[proj], sheet_h)
        if rect is not None:
            svg_rect_by_proj[proj] = rect

    layout_projs = {vp.projection for vp in layout.views}
    placed: list[ViewProjection] = [p for p in STANDARD_VIEWS if p in layout_projs]

    composed_views: list[ComposedView] = []
    for proj in placed:
        obstacles = [rect for p, rect in svg_rect_by_proj.items() if p != proj]
        composed_views.append(
            _compose_view(
                proj,
                anchors[proj],
                sheet_w,
                sheet_h,
                result_by_proj.get(proj),
                dims_by_view.get(proj, []),
                obstacles,
                pinned_at.get(proj),
                fmt=fmt,
            )
        )

    # Flat-pattern branch (sheet-metal.md §7) — ADDITIVE to the standard-4 layout
    # above. A flat-pattern sheet holds a single flat blank (already 2D, no HLR): it is
    # placed at its RESOLVED anchor (`resolve_view_anchors`) — the historical sheet
    # centre for a flat-pattern-only sheet (byte-identical), a NON-OVERLAPPING free slot
    # when it shares a sheet with standard views (FINDINGS #6) — via the SAME extent-
    # driven `_compose_view`/`view_to_svg_edges`/`view_bounds` machinery every standard
    # view uses (the edge machinery is generic over ProjectedViewEdge — never a fork),
    # and its bend table rides along as a quiet-corner annotation block. Standard sheets
    # (no flat_pattern in the layout) skip this entirely and compose byte-identically.
    bend_table_block: ComposedBendTable | None = None
    for vp in layout.views:
        if vp.projection != FLAT_PATTERN_PROJECTION:
            continue
        flat_result = result_by_proj.get(FLAT_PATTERN_PROJECTION)
        composed_views.append(
            _compose_view(
                FLAT_PATTERN_PROJECTION,
                anchors[FLAT_PATTERN_PROJECTION],
                sheet_w,
                sheet_h,
                flat_result,
                dims_by_view.get(FLAT_PATTERN_PROJECTION, []),
                [],
                pinned_at.get(FLAT_PATTERN_PROJECTION),
            )
        )
        if flat_result is not None and flat_result.error is None:
            bend_table_block = _bend_table_block(
                flat_result.bend_table, SHEET_MARGIN_MM
            )

    # Section branch (drawings-section.md §5) — ADDITIVE to the standard-4 layout,
    # exactly like flat_pattern: a section view is a single view placed at its RESOLVED
    # anchor (`resolve_view_anchors`) — the historical sheet centre for a section-only
    # sheet (byte-identical), a NON-OVERLAPPING free slot when it shares a sheet with
    # standard quartet (FINDINGS #6 — previously it collided dead-centre with TOP/ISO) —
    # through the SAME `_compose_view` machinery, and its crosshatch rides along,
    # generated from the projected cross-section faces and clipped in the SAME `to_svg`
    # frame so it lands on the drawn cut face. Standard sheets (no `section` in the
    # layout) skip this and compose byte-identically.
    short_block = _title_block(layout, dims, scale_label, kind)
    notes = _place_notes(annotations)
    schedule = _thread_schedule_block(threads, dims)
    section_sheet = SectionSheet(
        layout,
        result_by_proj,
        anchors,
        composed_views,
        Paper(
            sheet_w,
            sheet_h,
            table_rects(
                [full or short_block, revisions, schedule, bend_table_block],
                notes,
            ),
        ),
    )
    for vp in layout.views:
        if vp.projection != SECTION_PROJECTION:
            continue
        section_key = view_key(SECTION_PROJECTION, vp.view_id)
        section_result = result_by_proj.get(section_key)
        letter = section_result.section_label if section_result is not None else None
        line = section_result.section_line if section_result is not None else None
        parent = (
            None
            if line is None
            else next((v for v in composed_views if v.projection == line.parent), None)
        )
        if vp.aligned is not None:
            if section_result is not None and parent is not None and not parent.failed:
                marks = section_sheet.cutting_line(section_result, parent)
                if marks is not None:
                    parent.section_lines.append(marks)
            section_sheet.place(
                vp,
                section_result,
                own_scale_caption(
                    f"SECTION {letter}-{letter}", section_result, scale_label
                ),
            )
        section_center = anchors[section_key]
        section_view = _compose_view(
            SECTION_PROJECTION,
            section_center,
            sheet_w,
            sheet_h,
            section_result,
            dims_by_view.get(section_key, []),
            list(svg_rect_by_proj.values()),
            pinned_at.get(section_key),
            fmt=fmt,
        )
        section_view.view_id = vp.view_id
        if section_result is not None and section_result.error is None:
            to_svg = view_transform(section_result.edges, section_center, sheet_h)
            section_view.hatch = build_section_hatch(
                section_result.section_faces, to_svg
            )
        if letter is not None:
            # SECTION B-B under the view: each section its own letter, datum or
            # cut-line (DRAWINGS-DRAFTER).
            section_view.label = f"SECTION {letter}-{letter}"
        if line is not None and vp.aligned is None:
            # The cutting line with its arrows and letters on the parent view when
            # the parent is on this sheet (DRAWINGS-DRAFTER, benchmark item 9).
            parent_result = result_by_proj.get(line.parent)
            if parent is not None and parent_result is not None and not parent.failed:
                parent.section_lines.append(
                    compose_section_line(
                        line,
                        view_transform(
                            parent_result.edges, anchors[line.parent], sheet_h
                        ),
                        view_bounds(parent_result.edges),
                    )
                )
        composed_views.append(section_view)

    # House branch (HOUSE-DRAWINGS): the plan (its cut hatched like a section's)
    # and the elevations through the SAME `_compose_view`, their automatic strings
    # and an imperial document's feet-inch with them; a `materials` view places the
    # yard order as the sheet's materials list.
    table: ComposedMaterialsTable | None = None
    for vp in layout.views:
        kind_of = house_view_kind(vp.projection)
        if kind_of is None:
            continue
        if kind_of == "materials":
            if materials is None:
                continue
            table = materials_table(materials, dims)
            composed_views.append(
                ComposedView(
                    projection=MATERIALS_VIEW,
                    failed=False,
                    anchor=ComposedPoint(
                        x_mm=table.x + table.width / 2, y_mm=table.y + table.height / 2
                    ),
                    label=VIEW_LABEL[MATERIALS_VIEW].upper(),
                    label_pos=ComposedPoint(
                        x_mm=table.blocks[0].x + table.blocks[0].width / 2,
                        y_mm=table.y - 2.4,
                    ),
                )
            )
            continue
        house_result = result_by_proj.get(vp.projection)
        house_view = _compose_view(
            vp.projection,
            anchors[vp.projection],
            sheet_w,
            sheet_h,
            house_result,
            dims_by_view.get(vp.projection, []),
            [],
            pinned_at.get(vp.projection),
            layout.length_unit,
            # A toleranced size of an imperial house reads in decimal inches: no
            # feet-inch fraction can carry it.
            fmt._replace(unit="in") if architectural(layout.length_unit) else fmt,
            issued=vp.aligned is None and architectural(layout.length_unit),
        )
        if (
            house_result is not None
            and house_result.error is None
            and house_result.section_faces
        ):
            to_svg = view_transform(house_result.edges, anchors[vp.projection], sheet_h)
            house_view.hatch = build_section_hatch(house_result.section_faces, to_svg)
        composed_views.append(house_view)

    # A view's own scale and what it is held in line with, for the caption and the drag.
    placement_of = {view_key(vp.projection, vp.view_id): vp for vp in layout.views}
    for view in composed_views:
        key = view_key(view.projection, view.view_id)
        result = result_by_proj.get(key)
        own = own_scale_caption(view.label, result, scale_label)
        if own != view.label and result is not None:
            view.label, view.scale_label = own, format_scale(result.scale)
        view.aligned_axis = section_sheet.aligned_axis(placement_of[key])

    # Verify the PLACED sheet (audit N2). Composition derives clear anchors, but it does
    # not choose every placement (a hand-positioned view, a part too big for its sheet),
    # so the result is measured: every placed view with drawn geometry, in composed
    # order, giving deterministic pairs and a deterministic banner.
    ink_rects: list[tuple[ViewKey, SvgRect]] = []
    names: dict[ViewKey, str] = {}
    for view in composed_views:
        key = view_key(view.projection, view.view_id)
        result = result_by_proj.get(key)
        if view.failed or result is None or key not in anchors:
            continue
        ink = view_ink_rect(result.edges, anchors[key], sheet_h, view.label)
        if ink is not None:
            ink_rects.append((key, ink))
            if view.view_id is not None:
                names[key] = view.label

    keep_off = [*blocks, *short_block_area(short_block, full)]
    issues = sheet_issues(ink_rects, dims, keep_off, names)
    issues += annotation_issues(composed_views, notes, dims, keep_off, len(issues))

    # The sheet's scale label is the sheet's own scale, and every view whose geometry
    # WAS DRAWN AT another one (`DrawingViewResult.scale`, echoed from the evaluate
    # request) says so in its caption, so no view is mislabelled. A sheet without a
    # scale of its own prints the first view's. Load-bearing beyond the caption:
    # `serialize_dxf` DIVIDES the view's label (else the sheet's) back out of a flat
    # pattern's model space (AUDIT-PRODUCT F-1), so a label that disagreed with the
    # geometry would ship a wrong-size cut path.
    return ComposedSheet(
        width_mm=sheet_w,
        height_mm=sheet_h,
        margin_mm=SHEET_MARGIN_MM,
        title=layout.title,
        scale_label=scale_label,
        views=composed_views,
        title_block=short_block,
        bend_table=bend_table_block,
        notes=[*notes, *_incomplete_note(evaluation)],
        layout_issues=issues,
        thread_schedule=schedule,
        materials_table=table,
        blocks=blocks,
    )
