/**
 * LINE-CHAIN: the Line tool chains, as Fusion's and SolidWorks' do. Pure
 * helpers, no store, no three.js; the store's `placeAt` and
 * `commitDrawDimensions` call them.
 *
 * Each click ends one segment and starts the next at that end, so the hub's
 * 12-segment section is 13 clicks rather than 24. The joint is a coincident,
 * and it is authored by the ONE snap inference (`inferredCoincidents`): the
 * segment just drawn hands its `end` on as the next segment's snap anchor, so
 * the next segment's start is bound to it exactly as a click snapped onto that
 * end would be. Clicking the chain's first point closes the loop (the click
 * snaps onto that start, and the same inference joins it) and ends the chain
 * with the tool still armed. Escape ends an open chain the same way, through
 * the existing cancel-placement rung; a second Escape drops the tool.
 *
 * A DRAG-drawn line does not chain (SolidWorks' click-drag mode draws one
 * line): the press-drag-release gesture is a single segment, so the next drag
 * starts a fresh line rather than being joined to the last one.
 */
import type { SketchConstraint } from "./constraints";
import { X_AXIS_REFERENCE, type AngleReference } from "./drawDimensions";
import type { Point2D } from "./plane";
import type { SnapAnchor } from "./snap";
import type { PlacementResult, SketchEntity, SketchTool } from "./tools";

/** Same tolerance as the placement's own degenerate test: the same point. */
const SAME_POINT_MM = 1e-9;

const samePoint = (a: Point2D, b: Point2D): boolean =>
  Math.hypot(a.x - b.x, a.y - b.y) < SAME_POINT_MM;

/** The placement sequence after a click, and the chain it belongs to. */
export interface ChainStep {
  pending: Point2D[];
  snapAnchors: SnapAnchor[];
  /** The first point of the live line chain; null when none is open. */
  chainStart: Point2D | null;
  /**
   * The segments this chain has placed, oldest first. Ids and not places: a
   * solve may move every point of the chain while it is still open.
   */
  chainIds: readonly string[];
}

/** The anchor that joins the next chained segment's start to `line`'s end. */
const jointAnchor = (line: SketchEntity): SnapAnchor[] =>
  line.kind === "line"
    ? [{ at: line.end, ref: { entity: line.id, point: "end" } }]
    : [];

/**
 * Where the sequence goes after `placePoint` answered `result` for a click.
 * `anchors` are the snaps spent so far INCLUDING this click's; `chain` is false
 * for the release of a drag, which draws one segment and stops.
 */
export function chainStep(
  tool: SketchTool,
  before: readonly Point2D[],
  result: PlacementResult,
  anchors: SnapAnchor[],
  chainStart: Point2D | null,
  chain = true,
  chainIds: readonly string[] = [],
): ChainStep {
  const line = result.entities[0];
  if (line === undefined) {
    // Mid-sequence: a line's first click opens a chain at that point.
    const opened = tool === "line" && before.length === 0;
    return {
      pending: result.pending,
      snapAnchors: anchors,
      chainStart: opened ? (result.pending[0] ?? null) : chainStart,
      chainIds: opened ? [] : chainIds,
    };
  }
  if (tool !== "line" || line.kind !== "line" || !chain) {
    return {
      pending: result.pending,
      snapAnchors: [],
      chainStart: null,
      chainIds: [],
    };
  }
  if (chainStart !== null && samePoint(line.end, chainStart)) {
    // The loop is closed: the chain ends, the tool stays armed.
    return { pending: [], snapAnchors: [], chainStart: null, chainIds: [] };
  }
  return {
    pending: [line.end],
    snapAnchors: jointAnchor(line),
    chainStart,
    chainIds: [...chainIds, line.id],
  };
}

/**
 * A typed length moved the just-drawn segment's end (FB-16 size cells). An
 * open chain continues from where that end is NOW, so the next segment still
 * starts on it and its joint still binds. Null when no chain hangs off it.
 */
export function chainAfterResize(
  tool: SketchTool,
  pending: readonly Point2D[],
  draft: { ids: readonly string[]; to: Point2D },
  entities: readonly SketchEntity[],
): Pick<ChainStep, "pending" | "snapAnchors"> | null {
  const [from] = pending;
  const { ids, to } = draft;
  if (tool !== "line" || pending.length !== 1 || ids.length !== 1) return null;
  if (from === undefined || !samePoint(from, to)) return null;
  const line = entities.find((entity) => entity.id === ids[0]);
  if (line === undefined || line.kind !== "line") return null;
  return { pending: [line.end], snapAnchors: jointAnchor(line) };
}

/**
 * What the next segment's ANGLE cell is measured from (SKETCH-LINE-ANGLE), as
 * Fusion's Line does: a segment that CONTINUES an open chain measures from the
 * segment before it, at the joint (the interior angle `AngleConstraint` reads
 * there); any other line measures from the sketch X axis. The previous segment
 * is the one whose end the chain's joint anchor names (`jointAnchor`), so the
 * corner the angle is read at is the coincident that anchor authors.
 */
export function chainAngleReference(
  tool: SketchTool,
  pending: readonly Point2D[],
  chainStart: Point2D | null,
  anchors: readonly SnapAnchor[],
  entities: readonly SketchEntity[],
): AngleReference {
  const [from] = pending;
  if (tool !== "line" || pending.length !== 1 || from === undefined) {
    return X_AXIS_REFERENCE;
  }
  // The chain's first segment starts AT the chain start: nothing before it.
  if (chainStart === null || samePoint(from, chainStart)) {
    return X_AXIS_REFERENCE;
  }
  for (const anchor of anchors) {
    if (anchor.ref.point !== "end" || !samePoint(anchor.at, from)) continue;
    const previous = entities.find((e) => e.id === anchor.ref.entity);
    if (previous?.kind !== "line") continue;
    return {
      entity: previous.id,
      direction: {
        x: previous.start.x - previous.end.x,
        y: previous.start.y - previous.end.y,
      },
    };
  }
  return X_AXIS_REFERENCE;
}

/**
 * TYPED-RECT-OVERCONSTRAINED: the dimensions a typed CLOSING side would add
 * on top of the coincident that closes the loop, removed.
 *
 * Typing the last side of a profile back onto its first corner joins it there
 * with a coincident (TYPED-POLYLINE-UNJOINED). When every other side of the
 * chain already carries a length and a direction, that coincident fixes the
 * closing side completely, so its own typed length is a second statement of
 * the same fact: four sides of 20 at 90 deg solved, but read OVER-CONSTRAINED.
 * Fusion and SolidWorks leave the closing side undimensioned. Its direction
 * goes too: a relative angle always, and a Horizontal / Vertical when another
 * side already fixes the chain's rotation.
 *
 * A chain with a side that is NOT fully typed keeps the closing side's numbers,
 * since they are then the only statement of that side.
 */
export function withoutRedundantClosing(
  entities: readonly SketchEntity[],
  constraints: readonly SketchConstraint[],
  closingId: string,
): SketchConstraint[] {
  const closing = entities.find((e) => e.id === closingId);
  if (closing === undefined || closing.kind !== "line") return [...constraints];
  // Walk back from the closing side's start, joint by joint, to its end.
  const joinedTo = (id: string, point: "start" | "end") =>
    constraints.flatMap((c) => {
      if (c.kind !== "coincident" || c.b_sharp != null) return [];
      if (c.a.entity === id && c.a.point === point) return [c.b];
      if (c.b.entity === id && c.b.point === point) return [c.a];
      return [];
    });
  const chain: string[] = [];
  let at = closingId;
  for (let guard = 0; guard <= entities.length; guard += 1) {
    const previous = joinedTo(at, "start").find((ref) => ref.point === "end");
    if (previous === undefined) return [...constraints];
    if (previous.entity === closingId) break;
    if (chain.includes(previous.entity)) return [...constraints];
    chain.push(previous.entity);
    at = previous.entity;
  }
  if (chain.length < 2) return [...constraints];
  const has = (id: string, kinds: readonly string[]) =>
    constraints.some(
      (c) =>
        kinds.includes(c.kind) &&
        (("entity" in c && c.entity === id) ||
          (c.kind === "angle" && (c.a === id || c.b === id))),
    );
  const determined = chain.every(
    (id) =>
      has(id, ["distance"]) && has(id, ["horizontal", "vertical", "angle"]),
  );
  if (!determined) return [...constraints];
  const rotationFixed = chain.some((id) => has(id, ["horizontal", "vertical"]));
  return constraints.filter((c) => {
    if (c.kind === "distance") return c.entity !== closingId;
    if (c.kind === "angle") return c.a !== closingId && c.b !== closingId;
    if (c.kind === "horizontal" || c.kind === "vertical") {
      return !(rotationFixed && c.entity === closingId);
    }
    return true;
  });
}
