/**
 * The section-line tool's overlay (benchmark 2026-12 item 9): while the Section
 * tool is armed on a laid-out sheet, it takes the clicks that draw a cutting
 * line on a front / top / right view, previews the line across the view, and
 * hands the finished line back as a wire `SectionCutLine`.
 *
 * It sits OVER the sheet (the sheet stays the SVG the export serializes) and
 * maps client pixels to sheet mm through the sheet's own screen CTM, so the
 * preview lands exactly where the composer will draw the line.
 */
import { useMemo, useState, type RefObject } from "react";

import { drawing } from "@loft/design";

import type {
  ComposedView,
  DrawingViewResult,
  EdgeSignature,
  SectionCutLine,
} from "../api/drawings";
import type { Point2D } from "../drawing/layout";
import {
  acrossView,
  centreAt,
  parentAt,
  sheetToModel,
  squareTo,
  viewFrame,
  viewRect,
  type SectionParent,
} from "../drawing/sectionLine";

interface FirstPick {
  view: ComposedView;
  at: Point2D;
  through: EdgeSignature | null;
}

const drawnAs = ({ anchor, edges }: ComposedView) =>
  JSON.stringify([anchor, edges]);

function stillDrawn(view: ComposedView, views: readonly ComposedView[]) {
  const now = views.find((v) => v.projection === view.projection);
  return now === view || (now !== undefined && drawnAs(now) === drawnAs(view));
}

function toSheet(svg: SVGSVGElement, clientX: number, clientY: number) {
  const ctm = svg.getScreenCTM();
  if (ctm === null) return null;
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const p = pt.matrixTransform(ctm.inverse());
  return { x: p.x, y: p.y };
}

function toClient(svg: SVGSVGElement, p: Point2D, box: DOMRect) {
  const ctm = svg.getScreenCTM();
  if (ctm === null) return null;
  const pt = svg.createSVGPoint();
  pt.x = p.x;
  pt.y = p.y;
  const c = pt.matrixTransform(ctm);
  return { x: c.x - box.left, y: c.y - box.top };
}

export function SectionLineTool({
  svgRef,
  views,
  resultByProjection,
  onDraw,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  views: readonly ComposedView[];
  resultByProjection: ReadonlyMap<string, DrawingViewResult>;
  /** The finished line, in the parent's model frame. */
  onDraw: (line: SectionCutLine) => void;
}) {
  const [picked, setFirst] = useState<FirstPick | null>(null);
  // A new sheet that draws the view elsewhere takes the first point back; one that
  // leaves it where it was does not.
  const first = useMemo(
    () => (picked !== null && stillDrawn(picked.view, views) ? picked : null),
    [picked, views],
  );
  const [pointer, setPointer] = useState<Point2D | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);

  const sheetPoint = (event: React.PointerEvent<HTMLDivElement>) => {
    const svg = svgRef.current;
    if (svg === null) return null;
    setBox(event.currentTarget.getBoundingClientRect());
    return toSheet(svg, event.clientX, event.clientY);
  };

  const onClick = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const at = sheetPoint(event);
    if (at === null) return;
    if (first === null) {
      const view = parentAt(views, at);
      if (view === null) return;
      const edges = resultByProjection.get(view.projection)?.edges ?? [];
      const snap = centreAt(view, edges, at);
      setFirst({
        view,
        at: snap?.at ?? at,
        through: snap?.rim ?? null,
      });
      return;
    }
    const result = resultByProjection.get(first.view.projection);
    const frame = result ? viewFrame(first.view, result.edges ?? []) : null;
    const rect = viewRect(first.view);
    const b = squareTo(first.at, at);
    if (!result || frame === null || rect === null) return;
    if (Math.hypot(b.x - first.at.x, b.y - first.at.y) < 1) return;
    const line = acrossView(first.at, b, rect);
    const scale = result.scale.numerator / result.scale.denominator;
    onDraw({
      parent: first.view.projection as SectionParent,
      a: sheetToModel(frame, scale, line.a),
      b: sheetToModel(frame, scale, line.b),
      through: first.through,
    });
    setFirst(null);
  };

  // The live preview: a centre-snapped start, then the squared line across the view.
  let preview: { a: Point2D; b: Point2D } | null = null;
  if (first !== null && pointer !== null) {
    const rect = viewRect(first.view);
    const b = squareTo(first.at, pointer);
    if (rect !== null && Math.hypot(b.x - first.at.x, b.y - first.at.y) >= 1) {
      preview = acrossView(first.at, b, rect);
    }
  }
  const svg = svgRef.current;
  const pa = svg && box && preview ? toClient(svg, preview.a, box) : null;
  const pb = svg && box && preview ? toClient(svg, preview.b, box) : null;
  const ps = svg && box && first ? toClient(svg, first.at, box) : null;

  return (
    <div
      data-testid="section-line-tool"
      data-menu-surface
      data-stage={first === null ? "start" : "end"}
      className="absolute inset-0 z-overlay cursor-crosshair"
      onPointerMove={(event) => setPointer(sheetPoint(event))}
      onPointerDown={onClick}
    >
      <svg className="pointer-events-none absolute inset-0 h-full w-full">
        {ps ? (
          <circle
            cx={ps.x}
            cy={ps.y}
            r={4}
            fill="none"
            stroke={drawing.pickHover}
            strokeWidth={1.5}
          />
        ) : null}
        {pa && pb ? (
          <line
            data-testid="section-line-preview"
            x1={pa.x}
            y1={pa.y}
            x2={pb.x}
            y2={pb.y}
            stroke={drawing.pickHover}
            strokeWidth={1.5}
            strokeDasharray="12 3 2 3"
          />
        ) : null}
      </svg>
    </div>
  );
}
