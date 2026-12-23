/**
 * THE SCENE HALF OF PICKMARK-OCCLUDE-1 — walk each edge's own polyline until a
 * point the BAND answers with is found, and publish that as the mark's seat.
 *
 * The decision is in `edgeMarkAnchor.ts`, which is pure. What is here is WHEN
 * it runs: a hit-test per mark per frame is the obvious way to write this and
 * the obvious way to lose 60 fps on a part with 21 edges, so the pass waits
 * until the camera is still and never runs inside a rendered frame.
 *
 * ## The oracle is the BAND ITSELF, not a cheaper stand-in
 *
 * The first draft asked a weaker question — "is this point in front of the
 * drawn surface?" — using its own detached probe mesh. It is a reasonable
 * approximation and it made the census WORSE: 8/21 agreeing became 9/21 while
 * the wrong-edge count went 5 -> 10, because a point can clear the surface test
 * and still lose the band to a nearer edge crossing the same 24 px corridor.
 * Two hit-tests that disagree is the whole defect; a fix that adds a THIRD is
 * not a fix. So the caller supplies `addressable`, which runs
 * `resolveBandIntersections` over a real raycast of the real band and the real
 * pick surface — the same function, the same objects and the same bias the
 * pointer will use a moment later. Whatever it answers, the mark cannot be
 * wrong about.
 *
 * ## What keeps it cheap
 *
 *  · **The mid-span first.** The convention is tried before anything else, so
 *    an edge whose mid-span is fine costs ONE hit-test and does not move.
 *  · **A camera gate.** The answer can only change when the camera moves or the
 *    offer changes, so a still frame costs nothing at all.
 *  · **No allocation in the loop** — the scratch below is held across frames.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Vector3 } from "three";
import type { Camera } from "three";

import type { Vec3 } from "../api/measure";
import { occtToScene, polylineAt } from "../measure/geometry";
import {
  ANCHOR_END_INSET,
  ANCHOR_SAMPLE_BUDGET,
  chooseAnchor,
  type EdgeAnchor,
} from "./edgeMarkAnchor";
import { SeatPoseStamp } from "./seatPoseStamp";

/**
 * A SEAT UNDER A GAUGE IS NOT A SEAT (board item #76).
 *
 * The band answers whether the WebGL hit-test reaches a point; it knows
 * nothing about DOM chrome stacked above the canvas. The one piece of chrome
 * that lands on marks is a gauge: its grip and hit sleeve are live pointer
 * targets stacked ABOVE the edge marks, and a fillet/chamfer gauge seats at
 * its picked edge's mid-span — exactly where that edge's own mark sits.
 * Measured on the audit's housing: pick `edge-pick-0`, and the sleeve lands on
 * `edge-pick-0` itself, so a real click on the mark hits the gauge and the pick
 * cannot be undone except by clearing EVERY pick. The mark was drawn, visible,
 * and not a control — a dead end.
 *
 * So the question a seat has to answer is the pointer's whole question: does
 * the band answer this edge here, AND is no gauge sitting on the mark's 24 px
 * box? A seat that fails the second walks along its OWN edge exactly as a
 * buried one does, so the mark is still drawn on its subject — it just stands
 * on the part of it the gauge is not covering.
 *
 * Scoped to `[data-gauge]` deliberately, not "any element on top": other pick
 * marks are on top of the canvas too, and a probe that treated every DOM node
 * as an occluder would make marks flee each other and the band. A gauge is a
 * handful of nodes (a grip plus a few sleeve bands), so reading them is
 * bounded; with none mounted this costs one empty `querySelectorAll`.
 */
const MAX_KEEP_OUTS = 16;
/** Half of `PickNode`'s 24 px target — the box a seat must keep clear. */
const MARK_HALF_PX = 12;
/**
 * Keep-outs are quantised before they re-owe the seats, so a gauge settling by
 * a sub-pixel does not restart the pass. Coarser than that and a mark could be
 * left a few pixels under a sleeve that moved.
 */
const KEEP_OUT_QUANTUM_PX = 4;
/**
 * ANIMATION frames to wait, after the seats React COMMITTED match the ones
 * this pass published, before the stamp may say `settled`.
 *
 * `settled` is a claim about the SCREEN — specs read mark boxes the moment it
 * appears — and a published seat reaches the screen through three more hops:
 * this hook's commit, the owning overlay's commit (the measure overlay copies
 * the seats through an effect), and the pick-mark layer's projection frame.
 * Measured without this (board #76, `edge-highlight.spec.ts`): the stamp read
 * `settled` while the measure mark for edge 18 was still drawn at its mid-span
 * fallback, 93 px from the seat the pass had already published; the next hover
 * frame moved it. Waiting for the commit is exact; the frames after it cover
 * the two hops this hook cannot observe, and cost ~50 ms once per settle. They
 * are not RENDERED frames for the edge pass: the mark layer asks for the one
 * render a moved mark needs.
 */
export const SEAT_CONFIRM_FRAMES = 3;

/**
 * How long the edges must have held still on screen before the seats are
 * placed, in ms. Longer than a frame, so a moving camera never pays for seats
 * its next frame throws away; short enough to be done before a hand that has
 * stopped orbiting reaches a mark.
 */
export const SEAT_REST_MS = 50;

/**
 * How long one slice of the pass may hold the main thread, in ms: half a
 * 60 fps frame. A slice always finishes the edge it started, and the next one
 * is a new task, so input is answered in between.
 */
export const SEAT_SLICE_MS = 8;

/**
 * The gauge chrome a mark must keep clear of: every element a gauge tags
 * `data-gauge` (grip and hit sleeve) AND that gauge's value readout, which is a
 * live control of its own ("the readout IS the input") rendered in a separate
 * positioned wrapper that carries no `data-gauge`. Measured: pick
 * `shell-face-4` and `shell-thickness-readout` lands on its mark, so a click
 * there opened the value field instead of un-picking the face.
 *
 * The readout is found as `<id>-readout` for an `<id>` that a `data-gauge`
 * element actually names — NEVER by the bare `-readout` suffix. The suffix is
 * not gauge-specific: `measure-readout`, `selection-readout` and four more HUD
 * panels end in it, and matching them would steer marks out from under HUD
 * chrome in whichever overlays happen to share the screen with that panel —
 * the same edge seated in two places depending on the tool. A `data-gauge`
 * tag on the readout in `ParametricGauge.tsx` would let this collapse to one
 * selector.
 */
const GAUGE_TAG = "[data-gauge]";
const READOUT_SUFFIX = "-readout";

/**
 * The gauges currently on screen, as keep-out rectangles in client px — ONE
 * implementation for every seat pass (edge marks here, face marks in
 * `useSurfaceMarkBurial`), because two copies of "is this mark under a gauge"
 * that drift apart would put a mark under a gauge in one overlay only.
 *
 * Holds its rectangles in a preallocated buffer, so a frame that re-reads them
 * allocates nothing beyond the `NodeList` the query itself returns.
 */
export class GaugeKeepOuts {
  private readonly rects = new Float64Array(MAX_KEEP_OUTS * 4);
  private count = 0;
  private stamp = 0;
  private readonly probe = new Vector3();
  private queued = false;

  /**
   * Re-read the gauges AFTER the current frame, and call `onChange` if they
   * moved. Call it from a frame callback, every frame.
   *
   * WHY AFTER, by construction rather than by measurement: a gauge's grip is
   * positioned by drei `Html` in ITS own frame callback, and nothing orders
   * that callback relative to this pass. Read at the top of the pass, the
   * grip's transform may be a frame old — and on the gauge's LAST frame, with
   * `frameloop="demand"`, no later frame would come to correct it. A microtask
   * queued here runs once every callback of this frame has returned, so it
   * reads the transforms the frame actually wrote; if they changed, `onChange`
   * re-owes the seats and asks for the frame that re-seats them.
   *
   * Said plainly so nobody over-trusts it: the case that first looked like this
   * race (`fillet-radius-handle` on a live "settled" mark) was NOT it — the
   * diagnostics showed the keep-out reading the grip correctly and the seat
   * already recomputed; the seat was simply never PUBLISHED (see the working
   * array's reset in `useEdgeMarkAnchors`). This ordering is the version that
   * cannot read a stale grip, not a fix for a measured one.
   */
  refreshAfterFrame(onChange: () => void): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (this.refresh()) onChange();
    });
  }

  /**
   * Re-read every `[data-gauge]` element that has area, and report whether the
   * set CHANGED (quantised to `KEEP_OUT_QUANTUM_PX`). A gauge mounting does not
   * move the camera, so a seat pass that only re-owes on camera motion would
   * never revisit the mark the gauge has just covered — callers re-owe on
   * `true`.
   */
  refresh(): boolean {
    const nodes = document.querySelectorAll<HTMLElement>(GAUGE_TAG);
    this.count = 0;
    let stamp = nodes.length;
    let lastGauge: string | null = null;
    for (let n = 0; n < nodes.length && this.count < MAX_KEEP_OUTS; n += 1) {
      const node = nodes[n] as HTMLElement;
      stamp = this.keepOut(node, stamp);
      // Grip and sleeve of one gauge are adjacent in document order, so the
      // readout is looked up once per gauge rather than once per element.
      const gauge = node.getAttribute("data-gauge");
      if (gauge === null || gauge === "" || gauge === lastGauge) continue;
      lastGauge = gauge;
      const readout = document.querySelector<HTMLElement>(
        `[data-testid="${CSS.escape(gauge + READOUT_SUFFIX)}"]`,
      );
      if (readout !== null && this.count < MAX_KEEP_OUTS) {
        stamp = this.keepOut(readout, stamp);
      }
    }
    if (stamp === this.stamp) return false;
    this.stamp = stamp;
    return true;
  }

  /** Record one element's box as a keep-out; returns the updated stamp. */
  private keepOut(node: HTMLElement, stamp: number): number {
    const r = node.getBoundingClientRect();
    // `display:none` sleeve bands and unmeasured grips have no area and are
    // no pointer target; they must not push a seat anywhere.
    if (r.width <= 0 || r.height <= 0) return stamp;
    const at = this.count * 4;
    this.rects[at] = r.left;
    this.rects[at + 1] = r.top;
    this.rects[at + 2] = r.right;
    this.rects[at + 3] = r.bottom;
    this.count += 1;
    let next = (stamp * 31 + Math.round(r.left / KEEP_OUT_QUANTUM_PX)) | 0;
    next = (next * 31 + Math.round(r.top / KEEP_OUT_QUANTUM_PX)) | 0;
    next = (next * 31 + Math.round(r.right / KEEP_OUT_QUANTUM_PX)) | 0;
    return (next * 31 + Math.round(r.bottom / KEEP_OUT_QUANTUM_PX)) | 0;
  }

  /** Is the 24 px mark box centred on this scene point clear of every gauge? */
  clear(
    point: readonly [number, number, number],
    camera: Camera,
    canvas: HTMLElement,
  ): boolean {
    if (this.count === 0) return true;
    const box = canvas.getBoundingClientRect();
    this.probe.set(point[0], point[1], point[2]).project(camera);
    // Behind the camera: not on screen at all, so no gauge can cover it.
    if (this.probe.z > 1) return true;
    const x = box.left + ((this.probe.x + 1) / 2) * box.width;
    const y = box.top + ((1 - this.probe.y) / 2) * box.height;
    for (let k = 0; k < this.count; k += 1) {
      if (
        x + MARK_HALF_PX > (this.rects[k * 4] as number) &&
        x - MARK_HALF_PX < (this.rects[k * 4 + 2] as number) &&
        y + MARK_HALF_PX > (this.rects[k * 4 + 1] as number) &&
        y - MARK_HALF_PX < (this.rects[k * 4 + 3] as number)
      ) {
        return false;
      }
    }
    return true;
  }
}

/**
 * Two live marks closer than this overlap: a `PickNode` is a Ø24 disc, so two
 * centres 24 px apart just touch. Below it the one drawn later covers part of
 * the other, and a click on the covered mark's visible part picks the wrong
 * edge (EDGE-MARK-OVERLAP).
 */
export const MARK_CLEARANCE_PX = 2 * MARK_HALF_PX;

/** How much farther a seat must stay from a corner than from a mark. */
const CORNER_ROOM_PENALTY_PX = MARK_HALF_PX / 2;

/**
 * Extra passes one camera pose may spend letting crowded seats settle around
 * each other. A mark yields only to marks that outrank it, so pass k fixes
 * rank level k and a chain of k mutually crowded marks settles in k passes;
 * four covers a thin wall's pairs and a corner's triples with room to spare,
 * and the cap is what guarantees the stamp reaches `settled` regardless.
 */
const MAX_CROWD_PASSES = 4;

/**
 * WHERE THE OTHER MARKS ARE, so a seat can keep clear of them
 * (EDGE-MARK-OVERLAP).
 *
 * The seats' screen positions and each edge's RANK, held in preallocated
 * arrays for the same reason `GaugeKeepOuts` holds its rectangles: the test
 * runs per candidate seat, inside the frame budget.
 *
 * ## Who yields
 *
 * The mark whose edge is nearer the camera keeps its seat, and the farther
 * one walks along its own edge. That is what a user expects of two
 * overlapping things (the one in front is the one on top), and a strict order
 * is also what makes the passes converge: a mark never moves for one it
 * outranks, so the nearest mark's seat is final after one pass, the next
 * after two, and so on. Equal distances fall back to the overlay order.
 */
export class MarkCrowd {
  private x = new Float64Array(0);
  private y = new Float64Array(0);
  private rank = new Float64Array(0);
  private live = new Uint8Array(0);
  private readonly probe = new Vector3();
  private readonly eye = new Vector3();
  /** Every offered edge's ends (corners), projected — see `room`. */
  private cornerX = new Float64Array(0);
  private cornerY = new Float64Array(0);
  /** Did any `clear` answer "no" since the last `reset`? */
  crowded = false;

  /**
   * Re-rank every edge by its mid-span's distance from the camera and
   * re-project every current seat. Call once per camera pose.
   */
  reset(
    mids: readonly EdgeMarkAnchor[],
    seats: readonly EdgeMarkAnchor[],
    camera: Camera,
    width: number,
    height: number,
    corners: readonly (readonly [number, number, number])[] = [],
  ): void {
    if (this.cornerX.length !== corners.length) {
      this.cornerX = new Float64Array(corners.length);
      this.cornerY = new Float64Array(corners.length);
    }
    corners.forEach((corner, k) => {
      this.project(corner, camera, width, height);
      // Behind the camera: off screen, so it costs no seat any room.
      this.cornerX[k] = this.probe.z > 1 ? Infinity : this.probe.x;
      this.cornerY[k] = this.probe.z > 1 ? Infinity : this.probe.y;
    });
    const n = seats.length;
    if (this.x.length !== n) {
      this.x = new Float64Array(n);
      this.y = new Float64Array(n);
      this.rank = new Float64Array(n);
      this.live = new Uint8Array(n);
    }
    camera.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    for (let i = 0; i < n; i += 1) {
      const mid = (mids[i] as EdgeMarkAnchor).position;
      this.probe.set(mid[0], mid[1], mid[2]);
      this.rank[i] = this.probe.distanceTo(this.eye);
      const seat = seats[i] as EdgeMarkAnchor;
      this.place(i, seat.position, seat.buried, camera, width, height);
    }
    this.crowded = false;
  }

  /** Record where edge `i`'s mark now sits. A buried mark takes no pointer. */
  place(
    i: number,
    point: readonly [number, number, number],
    buried: boolean,
    camera: Camera,
    width: number,
    height: number,
  ): void {
    if (i >= this.x.length) return;
    this.project(point, camera, width, height);
    this.x[i] = this.probe.x;
    this.y[i] = this.probe.y;
    // Behind the camera: not on screen, so it crowds nothing.
    this.live[i] = buried || this.probe.z > 1 ? 0 : 1;
  }

  /** Is a mark for edge `i` at this point clear of every live mark that outranks it? */
  clear(
    i: number,
    point: readonly [number, number, number],
    camera: Camera,
    width: number,
    height: number,
  ): boolean {
    if (i >= this.x.length) return true;
    this.project(point, camera, width, height);
    const px = this.probe.x;
    const py = this.probe.y;
    const own = this.rank[i] as number;
    for (let j = 0; j < this.x.length; j += 1) {
      if (j === i || this.live[j] === 0) continue;
      const other = this.rank[j] as number;
      if (other > own || (other === own && j > i)) continue;
      const dx = (this.x[j] as number) - px;
      const dy = (this.y[j] as number) - py;
      if (dx * dx + dy * dy < MARK_CLEARANCE_PX * MARK_CLEARANCE_PX) {
        this.crowded = true;
        return false;
      }
    }
    return true;
  }

  /**
   * How much room a mark for edge `i` has at `point`, in px: the distance to
   * the nearest live mark that outranks it, and to the nearest CORNER of any
   * offered edge (where vertex marks sit in measure, and where corridors
   * meet). The crowded fallback maximises this when no seat is wholly clear.
   */
  room(
    i: number,
    point: readonly [number, number, number],
    camera: Camera,
    width: number,
    height: number,
  ): number {
    this.project(point, camera, width, height);
    const px = this.probe.x;
    const py = this.probe.y;
    let best = Infinity;
    for (let k = 0; k < this.cornerX.length; k += 1) {
      // A corner carries a vertex mark (measure) stacked ABOVE edge marks,
      // so it costs a whole mark radius more room than another edge mark:
      // a seat must be 12 px clear of it before it scores any room at all.
      const d =
        Math.hypot(
          (this.cornerX[k] as number) - px,
          (this.cornerY[k] as number) - py,
        ) - CORNER_ROOM_PENALTY_PX;
      if (d < best) best = d;
    }
    if (i >= this.x.length) return best;
    const own = this.rank[i] as number;
    for (let j = 0; j < this.x.length; j += 1) {
      if (j === i || this.live[j] === 0) continue;
      const other = this.rank[j] as number;
      if (other > own || (other === own && j > i)) continue;
      best = Math.min(
        best,
        Math.hypot((this.x[j] as number) - px, (this.y[j] as number) - py),
      );
    }
    return best;
  }

  /**
   * Is a mark at `point` a whole mark-width from both of its edge's ENDS?
   *
   * An end is a corner, and a corner is where a vertex mark sits (measure) and
   * where every neighbouring edge's corridor meets this one. A mark at its
   * mid-span never asks this, so nothing changes for an uncrowded edge; a mark
   * that walks off a crowded mid-span must not walk onto a vertex instead.
   */
  clearOfEnds(
    point: readonly [number, number, number],
    start: readonly [number, number, number],
    end: readonly [number, number, number],
    camera: Camera,
    width: number,
    height: number,
  ): boolean {
    this.project(point, camera, width, height);
    const px = this.probe.x;
    const py = this.probe.y;
    const limit = MARK_CLEARANCE_PX * MARK_CLEARANCE_PX;
    for (const corner of [start, end]) {
      this.project(corner, camera, width, height);
      const dx = this.probe.x - px;
      const dy = this.probe.y - py;
      if (dx * dx + dy * dy < limit) return false;
    }
    return true;
  }

  /** Scene point -> CSS px in `probe.x`/`probe.y`, NDC depth in `probe.z`. */
  private project(
    point: readonly [number, number, number],
    camera: Camera,
    width: number,
    height: number,
  ): void {
    this.probe.set(point[0], point[1], point[2]).project(camera);
    this.probe.x = ((this.probe.x + 1) / 2) * width;
    this.probe.y = ((1 - this.probe.y) / 2) * height;
  }
}

/** One edge's mark placement, as the overlays consume it. */
export interface EdgeMarkAnchor {
  /** Scene-space point to draw the diamond at. */
  position: [number, number, number];
  /** No sampled point of this edge is addressable from the current camera. */
  buried: boolean;
}

/** The polylines to place marks on, in the overlays' own order. */
export interface EdgeMarkInput {
  /** The ordinal the band reports for this edge. */
  index: number;
  /** The edge's tessellated polyline, in OCCT world mm. */
  polyline: readonly Vec3[];
}

/**
 * Does the band, right now, answer `edgeIndex` at this scene-space point?
 * Supplied by `EdgeBandLayer`, which owns both raycast targets.
 */
export type AddressableAt = (
  point: readonly [number, number, number],
  edgeIndex: number,
) => boolean;

function samePlacement(
  a: readonly EdgeMarkAnchor[],
  b: readonly EdgeMarkAnchor[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] as EdgeMarkAnchor;
    const y = b[i] as EdgeMarkAnchor;
    if (x.buried !== y.buried) return false;
    if (
      x.position[0] !== y.position[0] ||
      x.position[1] !== y.position[1] ||
      x.position[2] !== y.position[2]
    ) {
      return false;
    }
  }
  return true;
}

/** The conventional seat: the edge's arc-length mid-point, not buried. */
function midSpanPlacement(edges: readonly EdgeMarkInput[]): EdgeMarkAnchor[] {
  return edges.map((edge) => ({
    position: occtToScene(polylineAt(edge.polyline, 0.5)),
    buried: false,
  }));
}

/**
 * Where each edge's diamond belongs, recomputed when the camera or the offer
 * moves. With no oracle (`addressable` absent) every mark keeps its mid-span
 * and nothing is ever buried — the behaviour that predates this module.
 *
 * ## The pass runs at rest, BETWEEN rendered frames
 *
 * It used to run inside the frame callback, 24 hit-tests at a time, asking for
 * another frame while it owed any. Placing a seat needs the camera and the
 * geometry, not a drawing, so on the reference coupling every settle drew ~150
 * identical frames, and an orbit paid for seats the next frame discarded. Now
 * a rendered frame only checks whether the edges have moved on screen; once
 * they have held still for `SEAT_REST_MS` the pass runs in tasks of
 * `SEAT_SLICE_MS`, publishes ONCE, and draws nothing itself. While the camera
 * moves the marks ride their edges at their last seats.
 */
export function useEdgeMarkAnchors(
  edges: readonly EdgeMarkInput[],
  addressable?: AddressableAt,
): EdgeMarkAnchor[] {
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const getState = useThree((s) => s.get);

  const ordinals = useMemo(() => edges.map((edge) => edge.index), [edges]);
  const fallback = useMemo(() => midSpanPlacement(edges), [edges]);
  const corners = useMemo(
    () =>
      edges.flatMap((edge) => [
        occtToScene(polylineAt(edge.polyline, 0)),
        occtToScene(polylineAt(edge.polyline, 1)),
      ]),
    [edges],
  );

  const [anchors, setAnchors] = useState<EdgeMarkAnchor[]>(fallback);
  /** Where the edges sit on screen — see `seatPoseStamp.ts`. */
  const poseStamp = useMemo(() => new SeatPoseStamp(), []);
  /** The points `poseStamp` projects: every edge's two ends and mid-span. */
  const probes = useMemo(
    () => [...corners, ...fallback.map((anchor) => anchor.position)],
    [corners, fallback],
  );
  const published = useRef<EdgeMarkAnchor[]>(fallback);
  /** Edges still owed a refresh for the current camera. */
  const owed = useRef(0);
  /** The gauges on screen — see `GaugeKeepOuts`. */
  const keepOuts = useMemo(() => new GaugeKeepOuts(), []);
  const working = useRef<EdgeMarkAnchor[]>(fallback);
  /** The input `working` was built for — see the reset in the frame. */
  const workingFor = useRef<readonly unknown[] | null>(null);
  /** The seats React last COMMITTED — see `SEAT_CONFIRM_FRAMES`. */
  const committed = useRef<readonly EdgeMarkAnchor[]>(fallback);
  /** The other marks' seats and ranks — see `MarkCrowd`. */
  const crowd = useMemo(() => new MarkCrowd(), []);
  /** Re-passes spent on the current pose — see `MAX_CROWD_PASSES`. */
  const crowdPasses = useRef(0);
  /** Did any seat change during the pass now running? */
  const movedInPass = useRef(false);
  useLayoutEffect(() => {
    committed.current = anchors;
  }, [anchors]);

  /**
   * `data-edge-mark-seats` on the viewport — `pending` while the rotating
   * budget still owes an edge an answer, `settled` once every mark has been
   * placed against the CURRENT camera.
   *
   * The same QA-stamp posture as `useViewportPickStamp`, and load-bearing for
   * the same reason: the placement is settled asynchronously over several
   * frames, so a spec that censused the seats after a fixed number of frames
   * would be measuring a half-drained pass. Written imperatively rather than
   * through React because it changes on frames where nothing else does.
   */
  const stampSeats = (state: "pending" | "settled") => {
    if (addressable === undefined) return;
    const node = canvas.closest<HTMLElement>('[data-testid="viewport"]');
    if (node !== null && node.dataset["edgeMarkSeats"] !== state) {
      node.dataset["edgeMarkSeats"] = state;
    }
  };

  useEffect(() => {
    if (addressable === undefined) return;
    const node = canvas.closest<HTMLElement>('[data-testid="viewport"]');
    return () => {
      if (node !== null) delete node.dataset["edgeMarkSeats"];
    };
  }, [canvas, addressable]);

  /** The oracle the current seats were judged by. */
  const judgedBy = useRef<AddressableAt | undefined>(undefined);
  /** The pending slice (timer) or confirm step (animation frame). */
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirming = useRef<number | null>(null);

  const halt = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    if (confirming.current !== null) cancelAnimationFrame(confirming.current);
    timer.current = null;
    confirming.current = null;
  };

  /**
   * Owe every edge a fresh answer if the offer, the oracle, the gauges or the
   * edges' place on screen has changed since the last look. Returns whether
   * anything is newly owed.
   */
  const lookForMovement = (): boolean => {
    // The offer changed shape: start over rather than reading a stale
    // previous-anchor list against different polylines.
    // THE WORKING ARRAY MUST NEVER BE THE PUBLISHED ONE (board item #76).
    //
    // `working` and `published` were both initialised with the SAME `fallback`
    // array — which is also the initial React state. So the pass wrote new seats
    // INTO the published array in place, `samePlacement(published, working)`
    // compared that array with itself, came back true, and the setter was never
    // called. The overlay showed the new seats only when it happened to
    // re-render for some unrelated reason — which is exactly the measured
    // symptom: seven edge marks drawn live at their mid-span while the pass had
    // already buried them, flipping to buried the instant the pointer moved and
    // a hover re-rendered the overlay. The mark vanished from under the user's
    // pointer, and a real click on it fell through to the body. Also reset when
    // the INPUT changes identity, not only its length: a refetched offer with
    // the same count is different polylines, and its seats are owed afresh.
    if (workingFor.current !== edges) {
      workingFor.current = edges;
      working.current = fallback.slice();
      poseStamp.invalidate();
    }
    // A new oracle (a section switched on, a new band) may answer differently
    // from the same camera.
    if (judgedBy.current !== addressable) {
      judgedBy.current = addressable;
      poseStamp.invalidate();
    }
    // QUANTISED ON SCREEN, in half-pixel cells of the edges' projected ends
    // and mid-spans: `seatPoseStamp.ts` says why that is the bound.
    const { width, height } = getState().size;
    if (!poseStamp.update(probes, camera, width, height)) return false;
    owed.current = edges.length;
    crowd.reset(fallback, working.current, camera, width, height, corners);
    crowdPasses.current = 0;
    movedInPass.current = false;
    return true;
  };

  /** Place edge `i`'s mark against the current camera. */
  const seatEdge = (i: number, oracle: AddressableAt) => {
    const { width, height } = getState().size;
    const polyline = (edges[i] as EdgeMarkInput).polyline;
    const ordinal = ordinals[i] as number;
    const start = occtToScene(polylineAt(polyline, 0));
    const end = occtToScene(polylineAt(polyline, 1));
    const anchor: EdgeAnchor = chooseAnchor(
      (fraction) => {
        const point = occtToScene(polylineAt(polyline, fraction));
        // The cheap screen test first: a seat under a gauge is refused
        // before it costs a raycast.
        return keepOuts.clear(point, camera, canvas) && oracle(point, ordinal);
      },
      ANCHOR_SAMPLE_BUDGET,
      ANCHOR_END_INSET,
      (fraction) => {
        const point = occtToScene(polylineAt(polyline, fraction));
        return (
          crowd.clear(i, point, camera, width, height) &&
          (fraction === 0.5 ||
            crowd.clearOfEnds(point, start, end, camera, width, height))
        );
      },
      (fraction) =>
        crowd.room(
          i,
          occtToScene(polylineAt(polyline, fraction)),
          camera,
          width,
          height,
        ),
    );
    const seat: EdgeMarkAnchor = {
      position: occtToScene(polylineAt(polyline, anchor.at)),
      buried: anchor.buried,
    };
    const before = working.current[i];
    if (before === undefined || !samePlacement([before], [seat])) {
      movedInPass.current = true;
    }
    working.current[i] = seat;
    crowd.place(i, seat.position, seat.buried, camera, width, height);
  };

  /** Say `settled` once the published seats are what is ON SCREEN. */
  const confirm = (frames: number) => {
    confirming.current = requestAnimationFrame(() => {
      confirming.current = null;
      const seen = committed.current === published.current ? frames + 1 : 0;
      if (seen < SEAT_CONFIRM_FRAMES) confirm(seen);
      else stampSeats("settled");
    });
  };

  /** One slice of the pass; it books the next one while any edge is owed. */
  const slice = () => {
    timer.current = null;
    if (addressable === undefined) {
      owed.current = 0;
      if (!samePlacement(published.current, fallback)) {
        published.current = fallback;
        setAnchors(fallback);
      }
      return;
    }
    // The offer or the oracle may have changed since this slice was booked.
    lookForMovement();
    const deadline = performance.now() + SEAT_SLICE_MS;
    while (owed.current > 0) {
      seatEdge(edges.length - owed.current, addressable);
      owed.current -= 1;
      // A mark that moved may have been the one a lower-ranked mark stepped
      // around, or stepped INTO: when the pass was crowded at all, run it again
      // so every mark is judged against its betters' final seats.
      if (
        owed.current === 0 &&
        movedInPass.current &&
        crowd.crowded &&
        crowdPasses.current < MAX_CROWD_PASSES
      ) {
        crowdPasses.current += 1;
        movedInPass.current = false;
        crowd.crowded = false;
        owed.current = edges.length;
      }
      if (owed.current > 0 && performance.now() >= deadline) {
        book(0);
        return;
      }
    }
    if (!samePlacement(published.current, working.current)) {
      // The mark layer asks for the one render this needs.
      published.current = working.current.slice();
      setAnchors(published.current);
      confirm(0);
    } else if (committed.current === published.current) {
      // Nothing moved, so what is on screen is already right.
      stampSeats("settled");
    } else {
      confirm(0);
    }
  };

  /** After a rendered frame: has anything the seats depend on moved? */
  const look = () => {
    // A gauge arrived, left or moved: every seat is owed a fresh answer.
    if (addressable !== undefined && keepOuts.refresh()) poseStamp.invalidate();
    if (lookForMovement()) book(SEAT_REST_MS);
  };

  // Through a ref: work booked before a re-render must run with the offer and
  // the oracle of the render that is current when it fires.
  const latest = useRef({ look, slice });
  useLayoutEffect(() => {
    latest.current = { look, slice };
  });
  const book = (delayMs: number) => {
    halt();
    stampSeats("pending");
    timer.current = setTimeout(() => latest.current.slice(), delayMs);
  };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      halt();
      // What was booked is gone with the timer: owe it again if we remount.
      poseStamp.invalidate();
    };
  }, [poseStamp]);

  // AFTER the frame, not in it: the camera rig and the gauges write their
  // positions in frame callbacks of their own, which may run later than this
  // one, and a camera's matrices are current only once the frame is drawn. A
  // microtask runs when all of that has returned, so even a view that snaps in
  // a single frame is seen.
  useFrame(() => {
    queueMicrotask(() => {
      if (mounted.current) latest.current.look();
    });
  });

  return anchors.length === edges.length ? anchors : fallback;
}
