/**
 * What a right-click on the sheet is about. Views, notes and cells are read off
 * the page by the id each carries; dimensions, whose values can sit on top of
 * one another, by which value is nearest.
 */
import { printedText } from "./noteText";
import { drawing } from "@loft/design";

import type {
  AnnotationResponse,
  ComposedNote,
  ComposedSheet,
} from "../api/drawings";
import type { Point2D } from "./layout";
import { valueStampBox } from "./textBreak";

export type SheetTarget =
  | { about: "dimension"; id: string }
  | { about: "view"; id: string }
  | { about: "note"; id: string }
  | { about: "cell"; key: string }
  | { about: "materials" }
  | { about: "sheet" };

/** Two values this close to the pointer (mm on paper) are at the same place. */
const TIE_MM = 0.05;

/**
 * The dimension whose value is under this point of the paper, or null. The
 * nearest wins, and of two in one place the one on top, which is also the one
 * a left press picks up. The reach is the grab's own.
 */
export function dimensionUnder(
  at: Point2D,
  sheet: ComposedSheet,
): string | null {
  const reach = drawing.pickHitMm / 2;
  let nearest = Infinity;
  const found: { id: string; distance: number }[] = [];
  for (const view of sheet.views ?? []) {
    for (const dim of view.dimensions ?? []) {
      if (dim.kind !== "measured" || !dim.dimension_id) continue;
      const { text } = dim;
      const { w, h } = valueStampBox(text);
      const turn = (-text.angle * Math.PI) / 180;
      const [dx, dy] = [at.x - text.x, at.y - text.y];
      const along = Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn));
      const across = Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn));
      const [outX, outY] = [along - w / 2, across - h / 2];
      if (outX > reach || outY > reach) continue;
      const distance = Math.hypot(Math.max(outX, 0), Math.max(outY, 0));
      found.push({ id: dim.dimension_id, distance });
      nearest = Math.min(nearest, distance);
    }
  }
  // Drawn last, so on top.
  return (
    found.filter((dim) => dim.distance <= nearest + TIE_MM).at(-1)?.id ?? null
  );
}

/**
 * The stored note each printed one is, or null for one the sheet adds itself.
 * A printed note carries no id, but stands exactly where the stored one does. Its
 * text only tells notes in one place apart, for it is cleaned before it is printed.
 */
export function noteIds(
  printed: readonly ComposedNote[],
  stored: readonly AnnotationResponse[],
): (string | null)[] {
  const left = [...stored];
  return printed.map((note) => {
    const here = left.filter(
      ({ annotation: { position } }) =>
        position.x_mm === note.x && position.y_mm === note.y,
    );
    const found =
      here.find(
        ({ annotation }) => printedText(annotation.text) === note.text,
      ) ?? here[0];
    if (found === undefined) return null;
    left.splice(left.indexOf(found), 1);
    return found.id;
  });
}

/** An element inside `root` whose box holds this point. It takes no pointer. */
function inkAt(
  root: Element,
  selector: string,
  x: number,
  y: number,
): HTMLElement | SVGElement | null {
  const hits = [...root.querySelectorAll<SVGElement>(selector)].filter((el) => {
    const box = el.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  });
  // The last one drawn is on top.
  return hits.at(-1) ?? null;
}

/** What an element of the sheet stands for: a focused grab, grip or cell. */
export function targetOfElement(element: Element | null): SheetTarget | null {
  const data = (selector: string) =>
    element?.closest<HTMLElement | SVGElement>(selector)?.dataset;
  const cell = data("[data-cell]")?.["cell"];
  if (cell !== undefined) return { about: "cell", key: cell };
  const dimension = data("[data-dimension-id]")?.["dimensionId"];
  if (dimension !== undefined) return { about: "dimension", id: dimension };
  const note = data("[data-note-id]")?.["noteId"];
  if (note !== undefined) return { about: "note", id: note };
  const view = data("[data-view-id]")?.["viewId"];
  return view === undefined ? null : { about: "view", id: view };
}

/** What is under a client point: ink on top first, then the view beneath it. */
export function targetAt(
  svg: SVGSVGElement,
  client: Point2D,
  paper: Point2D,
  sheet: ComposedSheet,
): SheetTarget {
  const { x, y } = client;
  const note = inkAt(svg, "[data-note-id]", x, y)?.dataset["noteId"];
  if (note !== undefined) return { about: "note", id: note };
  const under = document.elementsFromPoint(x, y);
  const cell = under
    .map((element) => targetOfElement(element))
    .find((target) => target?.about === "cell");
  if (cell != null) return cell;
  const dimension = dimensionUnder(paper, sheet);
  if (dimension !== null) return { about: "dimension", id: dimension };
  if (inkAt(svg, '[data-testid="drawing-materials-table"]', x, y) !== null) {
    return { about: "materials" };
  }
  for (const element of under) {
    const target = targetOfElement(element);
    if (target?.about === "view") return target;
  }
  return { about: "sheet" };
}
