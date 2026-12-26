/** A placed dimension's grab: what a pointer or a key picks up to move it. */
import { useState, type PointerEvent as ReactPointerEvent } from "react";

import { drawing } from "@loft/design";

import type {
  ComposedDimension,
  ComposedMeasuredDimension,
  ViewProjection,
} from "../api/drawings";
import { clientPointToSvg } from "../drawing/edgePick";
import { VIEW_LABEL, type Point2D } from "../drawing/layout";
import { isSecondFinger } from "../drawing/sheetTouch";
import { valueStampBox } from "../drawing/textBreak";

/**
 * The id of the dimension grab under a viewport point, or null.
 *
 * The grab layer is painted ahead of every view so that GEOMETRY always wins a
 * contest with annotation chrome (frontend-QA P2-B). That ordering also puts it
 * behind each view's drag PLATE, and a view's frame is padded out into the
 * gutter — which is exactly where a draughtsman puts dimensions. SVG has no
 * z-index to express the three tiers the sheet actually needs (plate < grab <
 * geometry), so the plate asks the DOM what is really beneath it.
 */
export function grabUnderPointer(
  clientX: number,
  clientY: number,
): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const grab = el.closest('[data-testid="dimension-grab"]');
    if (grab !== null) return grab.getAttribute("data-dimension-id");
  }
  return null;
}

/** A placed dimension picked up to be moved — it re-enters the PLACE stage. */
export interface DimensionGrabEvent {
  dimensionId: string;
  viewId: string;
  projection: ViewProjection;
  /** The composed annotation, which is what the placement is recovered FROM. */
  dim: ComposedMeasuredDimension;
  /** The view's composed centre (mm) — the placement's outward reference. */
  viewAnchor: Point2D;
  /** Where the press landed (sheet mm); absent for a keyboard or panel grab. */
  press?: Point2D;
}

/** A press on the sheet in sheet mm, or undefined off an `<svg>`. */
export function pressPoint(
  event: ReactPointerEvent<SVGElement>,
): Point2D | undefined {
  const svg = event.currentTarget.ownerSVGElement;
  return svg ? clientPointToSvg(svg, event.clientX, event.clientY) : undefined;
}

/**
 * The ONE part of a placed dimension a pointer can touch: its value stamp,
 * which is what a draughtsman reaches for in every tool that has ever let you
 * move a dimension. Press it (or focus it and press Enter) and the dimension
 * re-enters the PLACE stage it was born in — same ghost, same readout, same
 * arrow keys, same typed field, same Escape.
 *
 * It is a target of real geometry rather than the text's own paint, and it
 * lives in ONE layer painted ahead of every view (see `DrawingSheet`), so an
 * edge pick always wins where the two overlap — in any view, not just its own.
 * That ordering is what lets the rest of the annotation be
 * `pointer-events: none` without a dimension becoming untouchable, and being
 * able to move a dimension out of a view's way is the cure P2-B was missing.
 */
export function DimensionGrab({
  dim,
  projection,
  viewId,
  viewAnchor,
  hoveredFromPlate,
  lit,
  onGrab,
}: {
  dim: ComposedDimension;
  projection: ViewProjection;
  viewId: string;
  viewAnchor: Point2D;
  /** The pointer is over this grab but a view's drag plate is on top of it, so
   * the plate reports the hover on its behalf. Without this the affordance
   * would be invisible exactly where dimensions usually sit — the gutter — and
   * a control nobody can see is a control nobody uses. */
  hoveredFromPlate: boolean;
  /** An open right-click menu is about it. */
  lit: boolean;
  onGrab: (event: DimensionGrabEvent) => void;
}) {
  const [selfHover, setSelfHover] = useState(false);
  const hover = selfHover || hoveredFromPlate || lit;
  const [focus, setFocus] = useState(false);
  // An errored dimension recovers in the panel, not by a drag; one with no id
  // (an automatic house string, HOUSE-DRAWINGS) has no row, so it stays ink.
  const id = dim.dimension_id;
  if (dim.kind === "error" || id === null || id === undefined) return null;
  const { w, h } = valueStampBox(dim.text);
  const pad = drawing.pickHitMm / 2;
  const fire = (press?: Point2D) =>
    onGrab({
      dimensionId: id,
      viewId,
      projection,
      dim,
      viewAnchor,
      ...(press !== undefined ? { press } : {}),
    });
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Move the ${dim.text.value} ${dim.dimension_type} dimension in the ${VIEW_LABEL[projection]} view`}
      data-testid="dimension-grab"
      data-dimension-id={id}
      data-view={projection}
      style={{ cursor: "grab", outline: "none" }}
      transform={`rotate(${dim.text.angle} ${dim.text.x} ${dim.text.y})`}
      onMouseEnter={() => setSelfHover(true)}
      onMouseLeave={() => setSelfHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      // POINTER DOWN, not click: a press-drag is what a user tries first, and
      // starting the stage on the press means the ghost is already following
      // the pointer by the time they have moved a millimetre. A press with no
      // drag simply leaves the ghost up, and the next click drops it — the
      // same two-step the authoring flow already teaches.
      onPointerDown={(event) => {
        // The right button opens the menu; only the left one picks it up.
        if (event.button !== 0 || isSecondFinger(event)) return;
        event.preventDefault();
        fire(pressPoint(event));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          fire();
        }
      }}
    >
      {/* A visible seat only while engaged — a placed sheet must not sprout a
          box around every number the moment it is drawn. */}
      {hover || focus ? (
        <rect
          data-testid="dimension-grab-seat"
          x={dim.text.x - w / 2 - pad}
          y={dim.text.y - h / 2 - pad}
          width={w + pad * 2}
          height={h + pad * 2}
          fill="none"
          stroke={drawing.pickSelected}
          strokeWidth={focus ? drawing.pickFocusRingMm / 2 : 0.3}
          opacity={focus ? 0.55 : 0.8}
        />
      ) : null}
      <rect
        x={dim.text.x - w / 2 - pad}
        y={dim.text.y - h / 2 - pad}
        width={w + pad * 2}
        height={h + pad * 2}
        fill="transparent"
      />
    </g>
  );
}
