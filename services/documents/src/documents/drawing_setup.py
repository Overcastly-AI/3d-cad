"""Changing a sheet after it is laid out: its size, its scale, and where its views sit.

:mod:`documents.drawings` owns the routes; this is what they do to the rows. One rule
holds throughout: nothing here touches what a dimension measures, only where things
are drawn.
"""

import uuid
from collections.abc import Sequence

from loft_wire.drawing_setup import (
    DimensionTextEdit,
    SheetOrientation,
    SheetSize,
    ViewEdit,
    ViewScale,
    moved_with_paper,
    note_reach,
    point_on_new_paper,
    sheet_size_mm,
)
from loft_wire.drawings import (
    Annotation,
    DimensionPlacement,
    SheetPoint,
    SheetUpdate,
)
from py_kit import NotFoundError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from documents import db

#: Views the user reads in feet-inch or as a table, never as decimal inches.
_HOUSE_VIEWS = ("plan", "elevation_", "materials")


def is_setup_edit(request: SheetUpdate) -> bool:
    """Whether a sheet update changes how the sheet is laid out."""
    return any(
        value is not None
        for value in (
            request.size,
            request.orientation,
            request.projection,
            request.scale,
            request.views,
            request.dimension_texts,
        )
    )


def adopt_setup(sheet: db.Sheet, views: Sequence[db.View]) -> None:
    """Give a sheet stored before 0035 the scale and alignment it is drawn with, the
    first time its layout is edited. Moves nothing: a view placed by hand, or beside a
    front view that was, stays free, and so does every older section."""
    if sheet.scale_num is None and views:
        sheet.scale_num, sheet.scale_den = views[0].scale_num, views[0].scale_den
    front_auto = all(v.auto_place for v in views if v.projection == "front")
    for view in views:
        if view.aligned is None:
            view.aligned = (
                view.projection != "section" and view.auto_place and front_auto
            )


def set_scale(view: db.View, scale: ViewScale) -> None:
    view.scale_num, view.scale_den = scale.numerator, scale.denominator


def _rescale(sheet: db.Sheet, views: Sequence[db.View], scale: ViewScale) -> None:
    """The sheet's new scale, for it and every view drawn at the old one."""
    old = (sheet.scale_num, sheet.scale_den)
    for view in views:
        if (view.scale_num, view.scale_den) == old:
            set_scale(view, scale)
    sheet.scale_num, sheet.scale_den = scale.numerator, scale.denominator


def _resize(
    sheet: db.Sheet,
    views: Sequence[db.View],
    dimensions: Sequence[db.Dimension],
    annotations: Sequence[db.Annotation],
    size: SheetSize,
    orientation: SheetOrientation,
) -> None:
    """New paper under the same arrangement: views placed by hand, notes, and texts
    stored as a point of the sheet keep their place about its middle, and stop at the
    border. A note or text held there goes back when the sheet grows."""
    was = sheet_size_mm(sheet.size, sheet.orientation)  # type: ignore[arg-type]
    now = sheet_size_mm(size, orientation)
    sheet.size, sheet.orientation = size, orientation
    for view in views:
        if not view.auto_place:
            at = SheetPoint(x_mm=view.pos_x_mm, y_mm=view.pos_y_mm)
            at = point_on_new_paper(at, was, now)
            view.pos_x_mm, view.pos_y_mm = at.x_mm, at.y_mm
    for dimension in dimensions:
        placement = _placement(dimension)
        point = placement.text_pos
        if point is not None:
            at, home = moved_with_paper(point, placement.text_home, was, now)
            update = {"text_pos": at, "text_home": home}
            _place_text(dimension, placement.model_copy(update=update))
    for row in annotations:
        note = Annotation.model_validate(row.params)
        at, home = moved_with_paper(
            note.position, note.home, was, now, note_reach(note.text)
        )
        note = note.model_copy(update={"position": at, "home": home})
        row.params = note.model_dump(mode="json")


def _placement(dimension: db.Dimension) -> DimensionPlacement:
    return DimensionPlacement.model_validate(dimension.params.get("placement") or {})


def _place_text(dimension: db.Dimension, placement: DimensionPlacement) -> None:
    # A new dict: the JSON column is not mutation-tracked in place.
    stored = placement.model_dump(mode="json")
    dimension.params = {**dimension.params, "placement": stored}


def _edit_views(views: Sequence[db.View], edits: Sequence[ViewEdit]) -> None:
    by_id = {view.id: view for view in views}
    for edit in edits:
        view = by_id.get(edit.view_id)
        if view is None:
            raise NotFoundError("View not found.", code="view_not_found")
        if edit.position is not None:
            view.pos_x_mm, view.pos_y_mm = edit.position.x_mm, edit.position.y_mm
        if edit.auto_place is not None:
            view.auto_place = edit.auto_place
        if edit.aligned is not None:
            view.aligned = edit.aligned
        if edit.scale is not None:
            set_scale(view, edit.scale)


def _attach_texts(
    dimensions: Sequence[db.Dimension], edits: Sequence[DimensionTextEdit]
) -> None:
    by_id = {dimension.id: dimension for dimension in dimensions}
    for edit in edits:
        dimension = by_id.get(edit.dimension_id)
        if dimension is None:
            raise NotFoundError("Dimension not found.", code="dimension_not_found")
        update = {
            "text_pos": None,
            "text_home": None,
            "text_offset": edit.text_offset,
        }
        _place_text(dimension, _placement(dimension).model_copy(update=update))


def apply_setup(
    sheet: db.Sheet,
    views: Sequence[db.View],
    dimensions: Sequence[db.Dimension],
    annotations: Sequence[db.Annotation],
    request: SheetUpdate,
) -> None:
    """Everything a sheet update says about its layout, as one edit."""
    adopt_setup(sheet, views)
    if request.size is not None or request.orientation is not None:
        _resize(
            sheet,
            views,
            dimensions,
            annotations,
            request.size or sheet.size,  # type: ignore[arg-type]
            request.orientation or sheet.orientation,  # type: ignore[arg-type]
        )
    if request.projection is not None:
        sheet.projection = request.projection
    if request.scale is not None:
        _rescale(sheet, views, request.scale)
    _edit_views(views, request.views or [])
    _attach_texts(dimensions, request.dimension_texts or [])


async def default_unit(
    session: AsyncSession, document_id: uuid.UUID, kind: str, projection: str
) -> str | None:
    """The unit a sheet that never had a view starts in: inches for a part or assembly
    modelled in inches or feet. A house sheet keeps its feet-inch."""
    if projection.startswith(_HOUSE_VIEWS):
        return None
    column, key = (
        (db.Assembly.length_unit, db.Assembly.id)
        if kind == "assembly"
        else (db.Part.length_unit, db.Part.id)
    )
    unit = await session.scalar(select(column).where(key == document_id))
    return "in" if unit in ("in", "ft") else None
