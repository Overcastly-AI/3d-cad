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

describe("a view dragged while the sheet's last change is saving", () => {
  const TWO = [
    { id: "v-top", projection: "top", auto_place: true },
    { id: "v-front", projection: "front", auto_place: true },
  ] as unknown as ViewResponse[];
  /** The sheet drawn again, with the top view `dx` mm along. */
  const paper = (dx: number, height = 210) =>
    ({
      ...COMPOSED,
      height_mm: height,
      views: (COMPOSED.views ?? []).map((view) =>
        view.projection === "top"
          ? { ...view, anchor: { x_mm: 100 + dx, y_mm: 100 } }
          : { ...view },
      ),
    }) as ComposedSheet;

  beforeAll(() => {
    // jsdom has neither pointer capture nor a pointer event of its own.
    Object.assign(SVGElement.prototype, {
      setPointerCapture: () => undefined,
      releasePointerCapture: () => undefined,
    });
    document.elementsFromPoint = () => [];
  });

  function bench() {
    const calls: string[] = [];
    const onPlaceView = vi.fn(() => void calls.push("placed"));
    const onDropWait = () => {
      calls.push("waits");
      return () => void calls.push("over");
    };
    const sheet = (composed: ComposedSheet, busy: boolean, views = TWO) => (
      <DrawingSheet
        composed={composed}
        views={views}
        resultByProjection={EVALUATED}
        onPlaceView={onPlaceView}
        onDropWait={onDropWait}
        placementBusy={busy}
      />
    );
    const { container, rerender } = render(sheet(COMPOSED, true));
    const view = (name: string) =>
      container.querySelector(
        `[data-testid="drawing-view"][data-view=${name}]`,
      );
    const plate = (name: string) =>
      view(name)!.querySelector('[data-testid="drawing-view-drag"]')!;
    return {
      calls,
      onPlaceView,
      show: (composed: ComposedSheet, busy: boolean, views = TWO) =>
        rerender(sheet(composed, busy, views)),
      press: (name: string) =>
        fireEvent(plate(name), pointer("pointerdown", 100, 100)),
      dropAt: (name: string, x: number, y: number) => {
        fireEvent(plate(name), pointer("pointermove", x, y));
        fireEvent(plate(name), pointer("pointerup", x, y));
      },
      moved: (name: string) => view(name)!.getAttribute("transform"),
    };
  }
  const pointer = (type: string, clientX: number, clientY: number) =>
    new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY });

  it("stays where it was dropped and is saved once the change has landed", () => {
    const at = bench();
    at.press("top");
    at.dropAt("top", 120, 90);
    expect(at.onPlaceView).not.toHaveBeenCalled();
    expect(at.moved("top")).toBe("translate(20 -10)");

    at.show(paper(0), false);
    expect(at.onPlaceView).toHaveBeenCalledOnce();
    expect(at.onPlaceView).toHaveBeenCalledWith(
      "v-top",
      { x_mm: 120, y_mm: 120 },
      true,
    );
    // Whoever waits for the drop goes on only once its save is under way.
    expect(at.calls).toEqual(["waits", "placed", "over"]);
    expect(at.moved("top")).toBe("translate(20 -10)");
    at.show(paper(20), false);
    expect(at.moved("top")).toBeNull();
    expect(at.onPlaceView).toHaveBeenCalledOnce();
  });

  it.each([
    ["the view moved", paper(7)],
    ["the paper's height changed", paper(0, 297)],
  ])("goes back, unsaved, when %s", (_, landed) => {
    const at = bench();
    at.press("top");
    at.dropAt("top", 120, 90);
    at.show(landed, false);
    expect(at.calls).toEqual(["waits", "over"]);
    expect(at.moved("top")).toBeNull();
    expect(at.onPlaceView).not.toHaveBeenCalled();

    // The next drag is an ordinary one.
    at.press("top");
    at.dropAt("top", 110, 100);
    expect(at.onPlaceView).toHaveBeenCalledOnce();
  });

  it("goes back when the view moved under the hand", () => {
    const at = bench();
    at.press("top");
    at.show(paper(7), false);
    at.dropAt("top", 120, 90);
    expect(at.moved("top")).toBeNull();
    expect(at.onPlaceView).not.toHaveBeenCalled();
  });

  it("is saved at once when the change landed during the drag", () => {
    const at = bench();
    at.press("top");
    at.show(paper(0), false);
    at.dropAt("top", 120, 90);
    expect(at.onPlaceView).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "the sheet is switched",
      COMPOSED,
      TWO.map((view) => ({ ...view, id: `${view.id}-2` })),
    ],
    [
      "the view is deleted",
      {
        ...COMPOSED,
        views: COMPOSED.views?.filter((v) => v.projection !== "top"),
      } as ComposedSheet,
      TWO.filter((view) => view.projection !== "top"),
    ],
  ])("keeps nobody waiting when %s", (_, landed, views) => {
    const at = bench();
    at.press("top");
    at.dropAt("top", 120, 90);
    // Still saving: an export waits for the drop no longer.
    at.show(landed, true, views);
    expect(at.calls).toEqual(["waits", "over"]);

    // The view comes back (the sheet is opened again, or an undo) without it.
    at.show(paper(0), true);
    expect(at.moved("top")).toBeNull();
    at.show(paper(0), false);
    expect(at.calls).toEqual(["waits", "over"]);
    at.press("front");
    at.dropAt("front", 130, 100);
    expect(at.calls).toEqual(["waits", "over", "placed"]);
  });

  it("takes no second drag while a drop waits", () => {
    const at = bench();
    at.press("top");
    at.dropAt("top", 120, 90);
    at.press("front");
    at.dropAt("front", 130, 100);
    expect(at.moved("front")).toBeNull();
    at.press("top");
    at.dropAt("top", 101, 100);
    at.show(paper(0), false);
    expect(at.onPlaceView).toHaveBeenCalledOnce();
    expect(at.onPlaceView).toHaveBeenCalledWith(
      "v-top",
      { x_mm: 120, y_mm: 120 },
      true,
    );
  });
});
