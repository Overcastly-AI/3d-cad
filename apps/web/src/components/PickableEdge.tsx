/**
 * The projected edges of a drawing view: drawn ink, and the hit regions that let
 * a dimensionable edge be picked. Every dimensionable edge is a labelled button
 * (keyboard and assistive tech reach each one); a POINTER is resolved by the
 * view to the nearest curve instead (`drawing/edgePick.ts`).
 */
import { useState } from "react";

import { drawing } from "@loft/design";

import type {
  ComposedEdge,
  EdgeSignature,
  ProjectedViewEdge,
  ViewProjection,
} from "../api/drawings";
import type { PickGeometry } from "../drawing/authoring";
import { edgeSignatureKey } from "../drawing/dimensions";
import { VIEW_LABEL, type Point2D, type SvgEdge } from "../drawing/layout";

/** A pick on a dimensionable projected edge — the seed of an authored dimension. */
export interface EdgePickEvent {
  projection: ViewProjection;
  viewId: string;
  /** The MODEL edge the dimension will name (design §3.3). */
  sourceEdge: EdgeSignature;
  /** The projected primitive — gates the valid dimension types. */
  primitive: ProjectedViewEdge["primitive"];
  /** See `EdgePickInfo`: what the round edge is, which gates the menu. */
  holeRim?: boolean | null;
  roundWall?: boolean;
  /** Pointer position (viewport px) so the author menu opens by the edge. */
  clientX: number;
  clientY: number;
  /** Where this edge sits on the COMPOSED sheet (mm) — the PLACE stage measures
   * the authored `offset_mm` / `text_pos` against these coordinates. */
  geometry: PickGeometry;
}

/** A stable key for a projected edge — `projection:signature`. */
export function edgeKey(
  projection: ViewProjection,
  sig: EdgeSignature,
): string {
  return `${projection}:${edgeSignatureKey(sig)}`;
}

/** Stroke props by outline role (sheet-metal.md §6): a `bend` fold line draws as
 * a distinct dashed-blue stroke — the sheet-metal signature, orthogonal to
 * `visible` — while a `body` edge keeps the solid (visible) / dashed (hidden)
 * object-line styling every drawing view uses. */
function strokeFor(visible: boolean, edgeRole: SvgEdge["edgeRole"]) {
  if (edgeRole === "bend") {
    return {
      stroke: drawing.bend,
      strokeWidth: drawing.bendWeightMm,
      strokeDasharray: `${drawing.bendDashMm} ${drawing.bendGapMm}`,
    };
  }
  return visible
    ? { stroke: drawing.edgeVisible, strokeWidth: drawing.visibleWeightMm }
    : {
        stroke: drawing.edgeHidden,
        strokeWidth: drawing.hiddenWeightMm,
        strokeDasharray: `${drawing.hiddenDashMm} ${drawing.hiddenGapMm}`,
      };
}

/**
 * The pick provenance carried alongside a composed primitive so the sheet can
 * make a dimensionable edge interactive: it comes from the ALIGNED evaluate
 * `ProjectedViewEdge` (same canonical order), never re-derived from geometry.
 */
function pickInfo(
  evalEdge: ProjectedViewEdge | undefined,
  kind: ComposedEdge["kind"],
) {
  const fallback: ProjectedViewEdge["primitive"] =
    kind === "circle" ? "circle" : kind === "line" ? "line" : "polyline";
  return {
    dimensionable: evalEdge?.dimensionable ?? false,
    sourceEdge: evalEdge?.source_edge ?? null,
    edgePrimitive: evalEdge?.primitive ?? fallback,
    holeRim: evalEdge?.hole_rim ?? null,
    roundWall: evalEdge?.round_wall ?? false,
  };
}

/**
 * A composed placed edge (final SVG space) fused with its aligned evaluate
 * provenance → the `SvgEdge` the interactive layer draws + hit-tests. The
 * geometry is drawn VERBATIM; only the pick metadata comes from `evalEdge`.
 */
export function toSvgEdge(
  composed: ComposedEdge,
  evalEdge: ProjectedViewEdge | undefined,
): SvgEdge {
  const info = pickInfo(evalEdge, composed.kind);
  const edgeRole = composed.edge_role;
  if (composed.kind === "line") {
    return {
      kind: "line",
      x1: composed.x1,
      y1: composed.y1,
      x2: composed.x2,
      y2: composed.y2,
      visible: composed.visible,
      edgeRole,
      ...info,
    };
  }
  if (composed.kind === "circle") {
    return {
      kind: "circle",
      cx: composed.cx,
      cy: composed.cy,
      r: composed.r,
      visible: composed.visible,
      edgeRole,
      ...info,
    };
  }
  return {
    kind: "polyline",
    points: composed.points.map((p) => ({ x: p.x_mm, y: p.y_mm })),
    visible: composed.visible,
    edgeRole,
    ...info,
  };
}

/** Render one SVG primitive for `edge` with the given stroke props. */
function edgePrimitive(
  edge: SvgEdge,
  props: Record<string, unknown>,
  key?: string,
) {
  if (edge.kind === "line") {
    return (
      <line
        key={key}
        x1={edge.x1}
        y1={edge.y1}
        x2={edge.x2}
        y2={edge.y2}
        {...props}
      />
    );
  }
  if (edge.kind === "circle") {
    return <circle key={key} cx={edge.cx} cy={edge.cy} r={edge.r} {...props} />;
  }
  return (
    <polyline
      key={key}
      points={edge.points.map((p) => `${p.x},${p.y}`).join(" ")}
      {...props}
    />
  );
}

function EdgeShape({
  edge,
  hover,
  focus,
  selected,
  bendIndex = -1,
}: {
  edge: SvgEdge;
  hover: boolean;
  focus: boolean;
  selected: boolean;
  /** 0-based index of this fold line among the view's `bend` edges — the
   * POSITIONAL key to its bend-table row (sheet-metal.md §6); -1 for a body edge. */
  bendIndex?: number;
}) {
  // Keyboard focus MUST read differently from mouse hover (WCAG 2.4.7): hover
  // recolors the edge blueprint-blue; focus adds a deep-blue RING under it (a
  // distinct shape, not a colour-only cue) and brightens the core.
  const coreColor = selected
    ? drawing.pickSelected
    : focus || hover
      ? drawing.pickHover
      : null;
  const stroke = coreColor
    ? { stroke: coreColor, strokeWidth: 0.8 }
    : strokeFor(edge.visible, edge.edgeRole);
  const common = {
    ...stroke,
    fill: "none" as const,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    // DRAWN INK NEVER TAKES A PICK (frontend-QA 2026-08-27, P3-D). An SVG
    // stroke is `visiblePainted` by default, so every outline painted after a
    // neighbour's transparent hit band sat ON TOP of it — and a view's own
    // polyline outline sat on top of its own 40 mm edge target, exactly at the
    // midpoint a user aims for. Measured on the FRONT view before this line:
    // 9 of 18 points along the edge resolved to the pick target, the central
    // run resolved to `polyline` inside `drawing-view`, and a real
    // `page.mouse.click` at the midpoint did nothing at all. The specs did not
    // see it because they picked with `click({ force: true })`.
    pointerEvents: "none" as const,
    "data-edge": edge.kind,
    "data-edge-role": edge.edgeRole,
    ...(bendIndex >= 0 ? { "data-bend-index": String(bendIndex) } : {}),
    "data-visible": edge.visible ? "true" : "false",
    "data-dimensionable": edge.dimensionable ? "true" : "false",
    "data-focused": focus ? "true" : "false",
  };
  return (
    <>
      {focus
        ? edgePrimitive(
            edge,
            {
              stroke: drawing.pickSelected,
              strokeWidth: drawing.pickFocusRingMm,
              fill: "none",
              strokeLinecap: "round",
              strokeLinejoin: "round",
              opacity: 0.5,
              pointerEvents: "none",
              "data-testid": "drawing-edge-focus-ring",
            },
            "ring",
          )
        : null}
      {edgePrimitive(edge, common, "core")}
    </>
  );
}

/**
 * One transparent band of pick width swept along the segment `a`→`b`.
 *
 * A stroked `<line>` would be the obvious way to write this and it is the wrong
 * one: Chrome's `getBoundingClientRect` on an SVG `<line>` reports the GEOMETRY
 * box and ignores the stroke, so a horizontal 40 mm edge measured **118.1 x
 * 0.0 px** — a control of zero area. The pointer still hit it (hit-testing does
 * honour the stroke), so the app "worked", but every consumer that reasons
 * about BOUNDS saw nothing there: assistive technology, any touch-target audit,
 * and Playwright, whose actionability check calls a zero-area element invisible
 * and refuses to click it. That is why the drawing specs had all acquired
 * `click({ force: true })` — the force flag was papering over a real geometric
 * defect in the control (frontend-QA 2026-08-27, P3-D).
 *
 * A rotated `<rect>` carries the SAME band (`pickHitMm` wide, centred on the
 * line, so no pick moves) with real area, so the box a machine measures and the
 * band a finger hits are finally the same thing.
 */
function HitBand({ a, b }: { a: Point2D; b: Point2D }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  const half = drawing.pickHitMm / 2;
  return (
    <rect
      x={a.x}
      y={a.y - half}
      width={len}
      height={drawing.pickHitMm}
      transform={`rotate(${(Math.atan2(dy, dx) * 180) / Math.PI} ${a.x} ${a.y})`}
      fill="transparent"
    />
  );
}

/** A transparent hit region along one drawn curve, as wide as the pick reach.
 * It only brings the pointer event in: which edge is meant is decided by
 * distance (`nearestEdge`), so an overlap of two regions is not a contest. */
function HitShape({ edge }: { edge: SvgEdge }) {
  if (edge.kind === "line") {
    return (
      <HitBand a={{ x: edge.x1, y: edge.y1 }} b={{ x: edge.x2, y: edge.y2 }} />
    );
  }
  if (edge.kind === "circle") {
    // A RING, never the disc: a filled disc covers every circle inside it, so
    // the bore of a boss could not be picked (DRAW-CONCENTRIC-PICK).
    return (
      <circle
        cx={edge.cx}
        cy={edge.cy}
        r={edge.r}
        fill="none"
        stroke="transparent"
        strokeWidth={drawing.pickHitMm}
        pointerEvents="stroke"
      />
    );
  }
  // One band per segment: a polyline's own stroke has the same zero-area box.
  return (
    <>
      {edge.points.slice(1).map((p, i) => (
        <HitBand key={i} a={edge.points[i]!} b={p} />
      ))}
    </>
  );
}

/**
 * The composed sheet-mm geometry a pick carries into the PLACE stage. Read
 * straight off the drawn primitive, so the placement is measured against the
 * pixels the user is pointing at rather than a re-derivation of them.
 */
function composedGeometry(edge: SvgEdge, viewAnchor: Point2D): PickGeometry {
  return {
    line:
      edge.kind === "line"
        ? { a: { x: edge.x1, y: edge.y1 }, b: { x: edge.x2, y: edge.y2 } }
        : null,
    circle:
      edge.kind === "circle"
        ? { center: { x: edge.cx, y: edge.cy }, radius: edge.r }
        : null,
    viewAnchor,
  };
}

/** The pick a pointer at `at` makes on `edge`, or null when it has no model edge
 * (or no stored view) to name. */
export function edgePickEvent(
  edge: SvgEdge,
  projection: ViewProjection,
  viewId: string | null,
  viewAnchor: Point2D,
  at: { clientX: number; clientY: number },
): EdgePickEvent | null {
  if (edge.sourceEdge === null || viewId === null) return null;
  return {
    projection,
    viewId,
    sourceEdge: edge.sourceEdge,
    primitive: edge.edgePrimitive,
    holeRim: edge.holeRim,
    roundWall: edge.roundWall,
    clientX: at.clientX,
    clientY: at.clientY,
    geometry: composedGeometry(edge, viewAnchor),
  };
}

/** One projected edge — solid/dashed, and interactive when dimensionable.
 * Hover/focus of a dimensionable straight edge REVEALS its endpoint handles
 * (via `onReveal`, keyed on the edge) — the Fusion/Plasticity proximity idiom,
 * so the sheet stays uncluttered until the vertex snap is actually wanted. */
export function PickableEdge({
  edge,
  projection,
  viewId,
  viewAnchor,
  selected,
  hover,
  bendIndex = -1,
  onReveal,
  onPoint,
  onPickAt,
  onPickEdge,
}: {
  edge: SvgEdge;
  projection: ViewProjection;
  viewId: string | null;
  /** This view's composed centre (sheet mm) — carried on the pick for placement. */
  viewAnchor: Point2D;
  selected: boolean;
  /** The pointer means THIS edge: decided by the view, which sees them all. */
  hover: boolean;
  /** Positional bend-table key for a fold line (-1 for a body edge). */
  bendIndex?: number;
  /** Report this edge as the reveal target on focus. */
  onReveal?: (key: string | null) => void;
  /** The pointer is over this edge's hit region (null when it leaves). */
  onPoint: (at: { clientX: number; clientY: number } | null) => void;
  /** A click landed on this edge's hit region: the view picks the nearest edge.
   * Returns false when it could not tell, and this edge takes the pick. */
  onPickAt: (clientX: number, clientY: number) => boolean;
  onPickEdge?: (event: EdgePickEvent) => void;
}) {
  const [focus, setFocus] = useState(false);
  const interactive =
    edge.dimensionable &&
    edge.sourceEdge !== null &&
    viewId !== null &&
    onPickEdge !== undefined;

  if (!interactive)
    return (
      <EdgeShape
        edge={edge}
        hover={false}
        focus={false}
        selected={selected}
        bendIndex={bendIndex}
      />
    );

  const revealKey =
    edge.sourceEdge !== null ? edgeKey(projection, edge.sourceEdge) : null;
  const fire = (clientX: number, clientY: number) => {
    const event = edgePickEvent(edge, projection, viewId, viewAnchor, {
      clientX,
      clientY,
    });
    if (event !== null) onPickEdge?.(event);
  };

  return (
    <g>
      <EdgeShape
        edge={edge}
        hover={hover}
        focus={focus}
        selected={selected}
        bendIndex={bendIndex}
      />
      <g
        role="button"
        tabIndex={0}
        aria-label={`Dimension this ${edge.edgePrimitive} edge in the ${VIEW_LABEL[projection]} view`}
        data-testid="drawing-pick-edge"
        data-view={projection}
        data-primitive={edge.edgePrimitive}
        data-selected={selected ? "true" : "false"}
        data-focused={focus ? "true" : "false"}
        // A custom SVG focus ring (in `EdgeShape`) is the visible focus
        // affordance, so the default box outline on this hit-group is suppressed.
        style={{ cursor: "pointer", outline: "none" }}
        onMouseMove={(event) => onPoint(event)}
        onMouseLeave={() => onPoint(null)}
        onFocus={() => {
          setFocus(true);
          // Focus latches the reveal (no clear on blur) so a keyboard user can
          // tab onward and still reach the now-revealed endpoint handles.
          onReveal?.(revealKey);
        }}
        onBlur={() => setFocus(false)}
        onClick={(event) => {
          // A click with no pointer behind it (assistive tech, `el.click()`)
          // names the edge it was aimed at; there is no position to measure.
          if (event.detail !== 0 && onPickAt(event.clientX, event.clientY)) {
            return;
          }
          fire(event.clientX, event.clientY);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            fire(rect.left + rect.width / 2, rect.top + rect.height / 2);
          }
        }}
      >
        <HitShape edge={edge} />
      </g>
    </g>
  );
}
