"""A section's place on the sheet and its cutting line on the parent view.

Used for the sections that know about alignment (``SheetViewPlacement.aligned`` is
set); a section stored before that composes in ``place_sheet`` exactly as it did. The
searches themselves are in :mod:`geometry.drawings.section_place`.
"""

# The drawings modules share their underscore helpers (SPLIT-COMPOSE).
# pyright: reportPrivateUsage=false

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol

from loft_wire.drawing_setup import note_reach
from loft_wire.drawings import (
    ComposedNote,
    ComposedSectionLine,
    ComposedView,
    DrawingViewResult,
    SheetLayout,
    SheetViewPlacement,
)

from geometry.drawings.alignment import alignment_of, held
from geometry.drawings.layout import (
    _VIEW_CAPTION_BAND_MM,
    _VIEW_LABEL_MM,
    SECTION_PROJECTION,
    VIEW_GUTTER_MM,
    SvgRect,
    Vec2,
    ViewKey,
    _free_slot_anchor,
    _view_half,
    _yup_rect,
    view_bounds,
    view_caption_half_width,
    view_content_svg_rect,
    view_key,
    view_transform,
)
from geometry.drawings.section_line import (
    _ARROW_SHAFT,
    _LETTER_GAP,
    _THICK_END,
    at_parent_scale,
    compose_section_line,
)
from geometry.drawings.section_place import (
    Ink,
    Paper,
    annotation_ink,
    letter_box,
    mark_ends,
    place_section,
)

#: White space between a caption and the mark it steps under (sheet mm).
_CAPTION_STEP_MM = 1.5


def lines_at_parent_scale(results: dict[ViewKey, DrawingViewResult]) -> None:
    """Bring each cutting line from its section's scale to its parent's."""
    for key, result in results.items():
        line = result.section_line
        parent = None if line is None else results.get(line.parent)
        if line is None or parent is None or parent.scale == result.scale:
            continue
        ratio = (parent.scale.numerator * result.scale.denominator) / (
            parent.scale.denominator * result.scale.numerator
        )
        results[key] = result.model_copy(
            update={"section_line": at_parent_scale(line, ratio)}
        )


def hold_aligned(
    layout: SheetLayout,
    results: Mapping[ViewKey, DrawingViewResult],
    anchors: dict[ViewKey, Vec2],
) -> None:
    """Bring every aligned standard view, and every aligned section placed by hand,
    in line with its parent. An automatic section is placed as it is composed."""
    for vp in layout.views:
        if vp.projection == SECTION_PROJECTION and vp.auto_place:
            continue
        key = view_key(vp.projection, vp.view_id)
        if key in anchors:
            anchors[key] = held(anchors[key], alignment_of(vp, results, anchors))


def beside_placed_front(
    layout: SheetLayout,
    results: Mapping[ViewKey, DrawingViewResult],
    anchors: dict[ViewKey, Vec2],
    dims: Vec2,
    title_block: Vec2,
    revision_table: Vec2 | None,
) -> None:
    """Seat an automatic view beside a front view that was placed by hand: top and
    right one gutter off it, the isometric in free space. The automatic arrangement
    does not know where that front view is."""
    front = next((vp for vp in layout.views if vp.projection == "front"), None)
    if front is None or front.auto_place or front.aligned is None:
        return
    at, half = anchors["front"], _view_half(results.get("front"))
    sign = 1.0 if layout.projection == "third_angle" else -1.0
    waiting = [
        vp.projection
        for vp in layout.views
        if vp.auto_place and vp.projection in ("top", "right", "iso")
    ]
    for projection in waiting:
        own = _view_half(results.get(projection))
        if projection == "top":
            step = sign * (half.y + VIEW_GUTTER_MM + own.y)
            anchors[projection] = Vec2(at.x, at.y + step)
        elif projection == "right":
            step = sign * (half.x + VIEW_GUTTER_MM + own.x)
            anchors[projection] = Vec2(at.x + step, at.y)
    if "iso" in waiting:
        others = [
            _yup_rect(anchor, _view_half(results.get(key)))
            for key, anchor in anchors.items()
            if key != "iso"
        ]
        anchors["iso"] = _free_slot_anchor(
            _view_half(results.get("iso")),
            others,
            dims,
            title_block,
            revision_table,
            scan=True,
        )


@dataclass
class SectionSheet:
    """The sheet as placed so far, which the next section has to fit into."""

    layout: SheetLayout
    results: Mapping[ViewKey, DrawingViewResult]
    anchors: dict[ViewKey, Vec2]
    #: Every view composed so far; ``place_sheet`` keeps adding to it.
    composed: list[ComposedView]
    paper: Paper
    #: Automatic sections not placed yet: their anchors are not real.
    waiting: set[ViewKey] = field(init=False)

    def __post_init__(self) -> None:
        self.waiting = {
            view_key(vp.projection, vp.view_id)
            for vp in self.layout.views
            if vp.projection == SECTION_PROJECTION
            and vp.auto_place
            and vp.aligned is not None
        }

    def _rects(self, but: ViewKey) -> list[SvgRect]:
        """Every other view's box, caption included."""
        out: list[SvgRect] = []
        for key, anchor in self.anchors.items():
            result = self.results.get(key)
            if key == but or key in self.waiting or result is None:
                continue
            rect = view_content_svg_rect(result.edges, anchor, self.paper.height)
            if rect is not None:
                out.append(rect._replace(max_y=rect.max_y + _VIEW_CAPTION_BAND_MM))
        return out

    def _ink(self) -> Ink:
        ink = annotation_ink(self.composed)
        for view in self.composed:
            half = view_caption_half_width(view.label)
            x, y = view.label_pos.x_mm, view.label_pos.y_mm
            ink.boxes.append(
                SvgRect(x - half, y - _VIEW_LABEL_MM, x + half, y + _VIEW_LABEL_MM / 2)
            )
        return ink

    def cutting_line(
        self, result: DrawingViewResult, parent: ComposedView
    ) -> ComposedSectionLine | None:
        """The section's line on its parent, its marks clear of the outline and of
        everything drawn around it."""
        line = result.section_line
        parent_result = self.results.get(parent.projection)
        if line is None or parent_result is None:
            return None
        bounds = view_bounds(parent_result.edges)
        to_svg = view_transform(
            parent_result.edges, self.anchors[parent.projection], self.paper.height
        )
        if bounds is None:
            return compose_section_line(line, to_svg)
        if abs(line.bx - line.ax) >= abs(line.by - line.ay):
            lo, hi = Vec2(bounds.min.x, line.ay), Vec2(bounds.max.x, line.ay)
            forward = line.bx >= line.ax
        else:
            lo, hi = Vec2(line.ax, bounds.min.y), Vec2(line.ax, bounds.max.y)
            forward = line.by >= line.ay
        a, b = (lo, hi) if forward else (hi, lo)
        ends = mark_ends(
            to_svg(a),
            to_svg(b),
            Vec2(line.sight_x, -line.sight_y),
            thick=_THICK_END,
            arrow=_ARROW_SHAFT,
            letter=_LETTER_GAP,
            views=self._rects(parent.projection),
            # Its own caption steps aside instead (below).
            ink=annotation_ink(self.composed),
            paper=self.paper,
        )
        marks = compose_section_line(line, to_svg, bounds, ends)
        _step_caption(parent, marks)
        return marks

    def place(
        self, vp: SheetViewPlacement, result: DrawingViewResult | None, label: str
    ) -> None:
        """Give an automatic section its anchor."""
        key = view_key(vp.projection, vp.view_id)
        if key not in self.waiting:
            return
        self.waiting.discard(key)
        line = None if result is None else result.section_line
        alignment = alignment_of(vp, self.results, self.anchors)
        if line is None or alignment is None:
            return  # a datum section, or no parent here: the free slot it has
        parent = view_content_svg_rect(
            self.results[line.parent].edges,
            self.anchors[line.parent],
            self.paper.height,
        )
        if parent is None:
            return
        self.anchors[key], _ = place_section(
            _view_half(result),
            line,
            alignment,
            parent,
            self._rects(key),
            self._ink(),
            self.paper,
            self.layout.projection,
            view_caption_half_width(label),
        )

    def aligned_axis(self, vp: SheetViewPlacement) -> Literal["x", "y"] | None:
        """The axis a placed view is really held on: an automatic section that found
        no room in line is not."""
        key = view_key(vp.projection, vp.view_id)
        alignment = alignment_of(vp, self.results, self.anchors)
        if alignment is None or key not in self.anchors:
            return None
        at = self.anchors[key]
        off = (at.x if alignment.axis == "x" else at.y) - alignment.at
        return alignment.axis if abs(off) < 1e-6 else None


def _step_caption(view: ComposedView, marks: ComposedSectionLine) -> None:
    """Move the view's caption under a mark that is drawn where it sits."""
    half = view_caption_half_width(view.label)
    x, y = view.label_pos.x_mm, view.label_pos.y_mm
    boxes = [letter_box(Vec2(p.x, p.y)) for p in marks.letters]
    boxes += [
        SvgRect(min(s.x1, s.x2), min(s.y1, s.y2), max(s.x1, s.x2), max(s.y1, s.y2))
        for s in [*marks.thick, *marks.shafts]
    ]
    for box in sorted(boxes, key=lambda b: b.min_y):
        if (
            box.min_x < x + half
            and box.max_x > x - half
            and box.min_y < y + _CAPTION_STEP_MM
            and box.max_y > y - _VIEW_LABEL_MM - _CAPTION_STEP_MM
        ):
            y = box.max_y + _VIEW_LABEL_MM + _CAPTION_STEP_MM
    view.label_pos.y_mm = y


class _Table(Protocol):
    x: float
    y: float
    width: float
    height: float


def table_rects(
    tables: Sequence[_Table | None], notes: Sequence[ComposedNote]
) -> list[SvgRect]:
    """The sheet's tables and notes, as boxes nothing may be placed on."""
    out = [
        SvgRect(t.x, t.y, t.x + t.width, t.y + t.height)
        for t in tables
        if t is not None
    ]
    return out + [note_rect(note) for note in notes]


def note_rect(note: ComposedNote) -> SvgRect:
    """The box a note's text takes on the sheet."""
    left, up, right, down = note_reach(note.text)
    return SvgRect(note.x - left, note.y - up, note.x + right, note.y + down)
