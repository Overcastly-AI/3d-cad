/**
 * Changing a sheet after it is laid out, without React: the edits that set its size
 * and scale, and each view's own scale and alignment. Every one is a `SheetUpdate`,
 * so one gesture is one request.
 */
import type { components } from "@loft/ts-client/gateway";

import type {
  ComposedSheet,
  ComposedView,
  DimensionResponse,
  SheetResponse,
  ViewResponse,
} from "../api/drawings";
import { SCALE_OPTIONS, STANDARD_VIEWS, sheetSizeLabel } from "./layout";
import type { SheetEdit } from "./release";
import { viewKey } from "./views";

type Schemas = components["schemas"];
export type Scale = Schemas["ViewScale"];
export type SheetFit = Schemas["SheetFitResult"];
export type SheetFitOption = Schemas["SheetFitOption"];
export type ViewEdit = NonNullable<SheetEdit["views"]>[number];
type DimensionText = NonNullable<SheetEdit["dimension_texts"]>[number];

export const scaleText = (scale: Scale): string =>
  `${scale.numerator}:${scale.denominator}`;

/** The scale a "1:2" names; null when it is not one. */
export function parseScale(value: string): Scale | null {
  const found = /^(\d+):(\d+)$/.exec(value);
  if (found === null) return null;
  const [numerator, denominator] = [Number(found[1]), Number(found[2])];
  return numerator > 0 && denominator > 0 ? { numerator, denominator } : null;
}

/** The sheet's scale: its own, or the first view's on a sheet older than that. */
export function sheetScale(
  sheet: SheetResponse | null,
  views: readonly ViewResponse[],
): Scale {
  return sheet?.scale ?? views[0]?.scale ?? { numerator: 1, denominator: 1 };
}

/** The standard scales, with the one in use where it is not standard (1:48). */
export function scaleChoices(
  current: Scale,
): { value: string; label: string }[] {
  const standard = SCALE_OPTIONS.map(({ value, label }) => ({ value, label }));
  const own = scaleText(current);
  return standard.some((o) => o.value === own)
    ? standard
    : [{ value: own, label: own }, ...standard];
}

/** Each view drawn at another scale than the sheet's, by its place in the list. */
export function viewScales(
  views: readonly ViewResponse[],
  sheet: Scale,
): Record<string, Scale> {
  const out: Record<string, Scale> = {};
  views.forEach((view, index) => {
    if (scaleText(view.scale) !== scaleText(sheet)) {
      out[String(index)] = view.scale;
    }
  });
  return out;
}

/**
 * The texts stored as a fixed point of the paper, as distances from what they
 * measure, so they follow it from here on. Sent with the first edit that moves or
 * re-scales anything.
 */
export function attachedTexts(
  dimensions: readonly DimensionResponse[],
  composed: readonly ComposedView[],
): DimensionText[] {
  const placed = new Map(
    composed.flatMap((view) =>
      (view.dimensions ?? []).flatMap((dim) =>
        dim.kind === "measured" && dim.dimension_id
          ? [[dim.dimension_id, dim] as const]
          : [],
      ),
    ),
  );
  return dimensions.flatMap(({ id, dimension }) => {
    const { text_pos: at, text_offset: offset } = dimension.placement ?? {};
    const from = placed.get(id)?.text_anchor;
    if (!at || offset || !from) return [];
    return [
      {
        dimension_id: id,
        text_offset: { x_mm: at.x_mm - from.x_mm, y_mm: at.y_mm - from.y_mm },
      },
    ];
  });
}

/**
 * Put one view where it was dropped. The automatic views beside it are kept where
 * they are drawn, or the arrangement would be worked out again without the moved one
 * and every other view would jump.
 */
export function placeEdits(
  viewId: string,
  position: { x_mm: number; y_mm: number },
  views: readonly ViewResponse[],
  composed: ComposedSheet,
): ViewEdit[] {
  const drawn = new Map(
    (composed.views ?? [])
      .filter((view) => !view.failed)
      .map((view) => [viewKey(view.projection, view.view_id), view.anchor]),
  );
  const stays = views.flatMap((view): ViewEdit[] => {
    const at = drawn.get(viewKey(view.projection, view.id));
    const arranged =
      view.projection === "section" || STANDARD_VIEWS.includes(view.projection);
    if (view.id === viewId || !view.auto_place || !arranged || !at) return [];
    return [
      {
        view_id: view.id,
        auto_place: false,
        position: { x_mm: at.x_mm, y_mm: composed.height_mm - at.y_mm },
      },
    ];
  });
  return [{ view_id: viewId, auto_place: false, position }, ...stays];
}

/** Return a view to its automatic place. The others are laid out round the front
 * view, so it takes the views in line with it along. */
export function resetEdits(
  viewId: string,
  views: readonly ViewResponse[],
): ViewEdit[] {
  const front = views.some((v) => v.id === viewId && v.projection === "front");
  return views
    .filter(
      (view) =>
        view.id === viewId ||
        (front && !view.auto_place && STANDARD_VIEWS.includes(view.projection)),
    )
    .map((view) => ({ view_id: view.id, auto_place: true }));
}

/** Take an offered fit; Lay out's own arrangement when it needs one. */
export function fitEdit(
  option: SheetFitOption,
  views: readonly ViewResponse[],
): SheetEdit {
  return {
    size: option.size,
    scale: option.scale,
    ...(option.relayout
      ? {
          views: views.map((view) => ({
            view_id: view.id,
            auto_place: true,
            aligned: true,
          })),
        }
      : {}),
  };
}

export type FitChoice = { option: SheetFitOption; label: string };

/** What a fit offers beyond the sheet as it is: a size, a scale. */
export function fitChoices(
  fit: SheetFit,
  sheet: SheetResponse,
  scale: Scale,
): FitChoice[] {
  const same = (option: SheetFitOption) =>
    option.size === sheet.size &&
    scaleText(option.scale) === scaleText(scale) &&
    !option.relayout;
  const now = sheet.size + scaleText(scale);
  const out: FitChoice[] = [];
  const add = (option: SheetFitOption | null, words: string) => {
    if (option === null || same(option)) return;
    const rearranged =
      option.relayout && option.size + scaleText(option.scale) !== now
        ? ", views rearranged"
        : "";
    out.push({ option, label: `${words}${rearranged}` });
  };
  if (fit.by_size !== null) {
    add(
      fit.by_size,
      fit.by_size.size === sheet.size
        ? "Rearrange the views"
        : `Use ${sheetSizeLabel(fit.by_size.size)}`,
    );
  }
  if (fit.by_scale !== null) {
    const kept = scaleText(fit.by_scale.scale) === scaleText(scale);
    // The same offer as the size's: the sheet it has, at the scale it has.
    if (!kept) add(fit.by_scale, `Use ${scaleText(fit.by_scale.scale)}`);
  }
  return out;
}

/** Whether a view can be held in line with another one on its sheet. */
export function canAlign(
  view: ViewResponse,
  views: readonly ViewResponse[],
): boolean {
  const has = (projection: string) =>
    views.some((other) => other.projection === projection);
  if (view.projection === "top" || view.projection === "right") {
    return has("front");
  }
  const line = view.section_params?.cut_line;
  return view.projection === "section" && line != null && has(line.parent);
}
