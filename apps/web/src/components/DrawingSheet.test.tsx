/**
 * The sheet's own gates: a pointer picks the nearest curve whatever is painted
 * last (DRAW-CONCENTRIC-PICK), and an export of the on-screen sheet carries no
 * word of the app's about a dimension it could not draw (DRAW-ERROR-PRINTS).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type {
  ComposedSheet,
  DrawingViewResult,
  ViewProjection,
  ViewResponse,
} from "../api/drawings";
import { serializeSheetSvg } from "../drawing/exportSvg";
import { DrawingSheet, type EdgePickEvent } from "./DrawingSheet";

/** A boss (Ø30) painted AFTER its bore (Ø14): the disc that used to cover it. */
const RADII = [7, 15];

const COMPOSED = {
  width_mm: 297,
  height_mm: 210,
  margin_mm: 10,
  title: "Bracket",
  scale_label: "1:1",
  notes: [],
  title_block: {
    x: 180,
    y: 160,
    width: 100,
    height: 40,
    split_x: 240,
    mid_y: 180,
    kind: "part",
    title: "Bracket",
    scale: "1:1",
    size: "A4",
  },
  views: [
    {
      projection: "top",
      failed: false,
      error: null,
      label: "TOP",
      anchor: { x_mm: 100, y_mm: 100 },
      label_pos: { x_mm: 100, y_mm: 130 },
      edges: RADII.map((r) => ({
        kind: "circle",
        cx: 100,
        cy: 100,
        r,
        visible: true,
        edge_role: "body",
      })),
      centre_marks: [],
      section_lines: [],
      dimensions: [
        {
          kind: "error",
          dimension_id: "d1",
          dimension_type: "diameter",
          code: "subshape_unresolved",
          message: "DIAMETER DIM: REFERENCE LOST - RE-PICK THE EDGE",
          at: { x_mm: 100, y_mm: 100 },
          text: { x_mm: 104, y_mm: 101 },
        },
      ],
    },
    {
      projection: "front",
      failed: true,
      error: { code: "hlr_failed", message: "The view could not be projected" },
      label: "FRONT",
      anchor: { x_mm: 40, y_mm: 40 },
      label_pos: { x_mm: 40, y_mm: 60 },
      edges: [],
      dimensions: [],
    },
  ],
} as unknown as ComposedSheet;

const EVALUATED = new Map<ViewProjection, DrawingViewResult>([
  [
    "top",
    {
      edges: RADII.map((r) => ({
        primitive: "circle",
        dimensionable: true,
        source_edge: {
          subshape_type: "edge",
          curve: "circle",
          end_a: { x: r, y: 0, z: 0 },
          end_b: { x: r, y: 0, z: 0 },
          midpoint: { x: -r, y: 0, z: 0 },
          length_mm: 2 * Math.PI * r,
        },
      })),
    } as unknown as DrawingViewResult,
  ],
]);

const VIEWS = [
  { id: "v-top", projection: "top", auto_place: true },
] as unknown as ViewResponse[];

function renderSheet(onPickEdge?: (event: EdgePickEvent) => void) {
  render(
    <DrawingSheet
      composed={COMPOSED}
      views={VIEWS}
      resultByProjection={EVALUATED}
      onPickEdge={onPickEdge}
    />,
  );
  return screen.getByTestId("drawing-sheet") as unknown as SVGSVGElement;
}

describe("DrawingSheet", () => {
  beforeAll(() => {
    // jsdom has no SVG geometry: one client pixel is one sheet millimetre.
    Object.assign(SVGElement.prototype, {
      getScreenCTM: () => ({ inverse: () => ({}) }),
      createSVGPoint: () => ({
        x: 0,
        y: 0,
        matrixTransform(this: { x: number; y: number }) {
          return { x: this.x, y: this.y };
        },
      }),
    });
  });

  it("picks the bore inside a boss, though the boss is painted over it", () => {
    const onPickEdge = vi.fn<(event: EdgePickEvent) => void>();
    renderSheet(onPickEdge);
    const boss = screen.getAllByTestId("drawing-pick-edge")[1]!;
    const radiusAt = (clientX: number) => {
      fireEvent.click(boss, { clientX, clientY: 100, detail: 1 });
      return onPickEdge.mock.lastCall?.[0].geometry.circle?.radius;
    };
    // The event arrives on the BOSS's button both times; the pointer decides.
    expect(radiusAt(107.3)).toBe(7);
    expect(radiusAt(114.6)).toBe(15);
  });

  it("gives a click with no pointer to the edge it was aimed at", () => {
    const onPickEdge = vi.fn<(event: EdgePickEvent) => void>();
    renderSheet(onPickEdge);
    fireEvent.click(screen.getAllByTestId("drawing-pick-edge")[1]!, {
      clientX: 107,
      clientY: 100,
      detail: 0,
    });
    expect(onPickEdge.mock.lastCall?.[0].geometry.circle?.radius).toBe(15);
  });

  it("flags a lost dimension and a failed view on screen, and exports neither", () => {
    const svg = renderSheet();
    expect(screen.getByTestId("drawing-dimension-error")).toHaveTextContent(
      "REFERENCE LOST",
    );
    expect(screen.getByTestId("drawing-view-error")).toBeInTheDocument();

    const file = serializeSheetSvg(svg);
    expect(file).toContain("TOP");
    for (const words of ["REFERENCE LOST", "FAILED", "FRONT", "projected"]) {
      expect(file).not.toContain(words);
    }
  });
});
