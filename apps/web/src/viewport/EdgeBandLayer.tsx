/**
 * THE EDGE HIT-TEST — an invisible screen-space corridor around every pickable
 * edge, so a fillet, a chamfer, a measurement or a mate axis addresses the edge
 * the modeller can see instead of a 24 px diamond parked at its mid-span
 * (SEL-4, spec A2).
 *
 * The maths and the two decisions worth testing live in `edgeBand.ts`; this is
 * the scene plumbing around them, shared by every edge pick so there is one
 * implementation rather than four.
 *
 * ## Why `LineSegments2` and not a hand-rolled projection
 *
 * Its raycast is ALREADY screen-space when `material.worldUnits === false`: a
 * hit needs the pointer within `material.linewidth / 2` pixels of the segment,
 * and each intersection carries `faceIndex` = the segment index, which is the
 * segment→edge lookup for free. Rolling our own would mean projecting every
 * polyline every frame in JS, on the main thread, to answer one pick.
 *
 * Two consequences of using it are load-bearing and easy to get wrong:
 *
 *  * The band stays DRAWN, writing nothing (`colorWrite={false}` +
 *    `depthWrite={false}`; drei's `Line` forwards material props here, as
 *    `ModelMesh` relies on for `toneMapped`/`depthWrite`/`polygonOffset*`).
 *    Not because the raycaster would skip it otherwise: read in
 *    `three@0.185.1`, `Raycaster` tests `layers` only and never `visible`,
 *    which is why `PickSurface` skips its draw with `material.visible = false`
 *    (PERF-REAL-1). The band's own raycast is screen-space and reads
 *    `material.resolution`, returning nothing while that is zero. drei sets it
 *    from the canvas size, and the line's `onBeforeRender` refreshes it from
 *    the renderer viewport, and only a DRAWN line gets `onBeforeRender`.
 *    Whether drei's value alone would be enough has not been measured, so the
 *    band keeps the draw.
 *
 *  * r3f dedupes to ONE hit per OBJECT, the nearest in DEPTH, so its
 *    `event.intersections` cannot say which edge is nearest the CURSOR. On a
 *    thin wall that handed the pick to the wrong rim (EDGE-MARK-OVERLAP), so
 *    the layer does not read r3f's list at all: r3f's hit only says "the
 *    pointer is near the band", and {@link EdgeBandLayer}'s `resolveAt` casts
 *    its own ray through the pointer, keeps EVERY segment hit with its screen
 *    gap, and asks `resolveBandIntersections` for the nearest to the cursor
 *    that is PROVABLY visible (a second ray through that edge's own pixel;
 *    see `edgeBandProbe.ts`). Otherwise the edge in front keeps the pick, so
 *    an edge hidden behind a thin wall can never beat the visible one.
 *
 * ## Why a `PickSurface` rides along
 *
 * An edge on the FAR side of the solid must not win over the material in front
 * of it. The surface is mounted as a second raycast target purely so the
 * resolver can compare depths; the decision itself is
 * `resolveBandIntersections`', and the hover, the click and the mark-seat
 * oracle all reach it through the one `resolveAt`, so whichever handler fires
 * first they compute the same answer and the result cannot depend on hit
 * order.
 *
 * A hit on that surface is DRAWN material by construction: `PickSurface` mounts
 * it with the `pickRaycast.ts` filter, which drops a hidden body's triangles
 * inside `Mesh.raycast` before r3f ever dedupes the list. So this layer needs no
 * opinion about visibility at all — it used to carry a `surfaceOccludes`
 * predicate, and that predicate could only ever REFUSE the nearest hit, never
 * see past it (SEL-6). One filter, one place, and both handlers inherit it.
 */
import { Line } from "@react-three/drei";
import { useStore, useThree, type ThreeEvent } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Vector3 } from "three";
import type { BufferGeometry, Mesh } from "three";
import type { LineSegments2 } from "three-stdlib";

import {
  bandRadius,
  buildEdgeBand,
  edgeOcclusionBias,
  type EdgeBandInput,
  EDGE_BAND_WIDTH_PX,
} from "./edgeBand";
import {
  bandAnswerAt,
  resolveBandAt,
  stackAt,
  surfaceAt,
  type StackEntry,
} from "./edgeBandProbe";
import { edgesInBox } from "./boxEdges";
import { useBoxSelectStore, type PartBoxTarget } from "./boxSelect";
import { occtToScene } from "../measure/geometry";
import { useSectionClip } from "./sectionView";
import { faceOrdinalOfTriangle } from "./glbGeometry";
import { pickAimsOf, type AimBand } from "./pickAim";
import { PickSurface, usePickSurfaceTarget } from "./pickSurface";
import { wasDrag } from "./pressGesture";
import { useEdgeMarkAnchors, type EdgeMarkAnchor } from "./useEdgeMarkAnchors";

/**
 * Scratch for the mark-seat oracle, held across frames so the recompute
 * allocates nothing. `Vector3.project` writes in place.
 */
const probeWorld = new Vector3();
const probeProjected = new Vector3();

export interface EdgeBandLayerProps {
  /** The pickable edges, each with the index a hit should report. */
  edges: readonly EdgeBandInput[];
  /**
   * Edges may be addressed (default). False when the selection filter has
   * edges off: the pointer then addresses only faces, and the mark seats are
   * still computed (the band stays the occlusion oracle).
   */
  edgesLive?: boolean;
  /**
   * Explicit raycast surface for the occlusion test. Omit in the part
   * workspace and the mesh `ModelMesh` publishes is used.
   */
  geometry?: BufferGeometry | null;
  /** The edge the pointer is addressing, or null. Fires on every move. */
  onHover: (index: number | null) => void;
  /** A click that resolved to an edge. */
  onPick?: (index: number) => void;
  /**
   * WHERE EACH EDGE'S PICK MARK BELONGS (PICKMARK-OCCLUDE-1), in the same order
   * as `edges`. Published from here rather than computed by the overlay because
   * the answer is the BAND's — one hit-test decides both where a mark sits and
   * what a click on the geometry resolves to, so the two cannot disagree.
   */
  onAnchors?: (anchors: readonly EdgeMarkAnchor[]) => void;
  /**
   * The FACE the pointer is over when no edge is (EDGE-LOOP-SELECT), or null.
   * Absent: faces are only the band's occluder, as before.
   */
  onFaceHover?: (ordinal: number | null) => void;
  /** A click on a face, clear of every edge's band. */
  onFacePick?: (ordinal: number) => void;
  /** Which faces `onFacePick` can use; every face when left out. */
  acceptsFace?: (ordinal: number) => boolean;
  /**
   * Several bodies carry a layer at once (an assembly): the nearest one takes
   * the pointer, so what is behind it neither lights nor picks.
   */
  exclusive?: boolean;
  /**
   * A double-click that resolved to an edge, with the face under the pointer
   * (null when the pointer is off the surface) — Fusion's loop gesture.
   */
  onEdgeDoublePick?: (index: number, faceOrdinal: number | null) => void;
  /** A double-click on a face, clear of every edge's band. */
  onFaceDoublePick?: (ordinal: number) => void;
  /**
   * SELECT OTHER: everything under the cursor, nearest first, on an Alt-click
   * (SolidWorks) or a click-and-hold (Fusion 360). `at` is the pointer in
   * client px. Absent: neither gesture is claimed.
   */
  onStack?: (stack: StackEntry[], at: { x: number; y: number }) => void;
  /**
   * BOX SELECT: the edges a window (left to right: wholly inside) or crossing
   * (right to left: touched) box takes, visible ones only. Absent: no box.
   */
  onBox?: (indices: number[]) => void;
}

/** How long a still press must be held to open Select Other (Fusion's hold). */
export const HOLD_MS = 450;
/** How far a held press may wander and still be a hold, in CSS px. */
const HOLD_SLOP_PX = 5;

export function EdgeBandLayer({
  edges,
  edgesLive = true,
  geometry,
  onHover,
  onPick,
  onAnchors,
  onFaceHover,
  onFacePick,
  acceptsFace,
  exclusive = false,
  onEdgeDoublePick,
  onFaceDoublePick,
  onStack,
  onBox,
}: EdgeBandLayerProps) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const band = useMemo(() => buildEdgeBand(edges), [edges]);
  const bias = useMemo(
    () => edgeOcclusionBias(bandRadius(band.points)),
    [band],
  );
  const lineRef = useRef<LineSegments2 | null>(null);
  const surfaceRef = useRef<Mesh | null>(null);
  const canvas = useThree((s) => s.gl.domElement);
  /** The same surface, raycast for EVERY face the ray pierces (Select Other). */
  const column = usePickSurfaceTarget(geometry, undefined, true);
  // SECTION VIEW: the probe refuses every hit the section removed, so an edge
  // the user cannot see can neither highlight nor be picked.
  const clip = useSectionClip();

  /**
   * THE ONE HIT-TEST: which edge a pointer at this NDC point addresses.
   *
   * Casts its own ray rather than reading r3f's `event.intersections`, because
   * r3f keeps one hit per object and the band is one object, so its list holds
   * only the edge nearest in DEPTH (see `resolveBandIntersections`). Here every
   * segment within the corridor is kept, each measured by how far it passes
   * from the cursor on screen, and the resolver takes the nearest visible one.
   * The hover, the click and the mark-seat oracle all come through here, so
   * the edge that highlights is the edge a click commits and the edge a mark
   * is seated on. The raycasts themselves live in `edgeBandProbe.ts`, where
   * they are unit-tested against real three.js objects.
   */
  const resolveAt = useCallback(
    (ndcX: number, ndcY: number): number | null => {
      const line = lineRef.current;
      if (line === null) return null;
      return resolveBandAt(ndcX, ndcY, {
        camera,
        width: size.width,
        height: size.height,
        band: line,
        surface: surfaceRef.current,
        edgeOfSegment: band.edgeOfSegment,
        bias,
        clip,
      });
    },
    [camera, size, band, bias, clip],
  );

  /**
   * THE MARK-SEAT ORACLE. Fire the pointer's own question at a scene point
   * through `resolveAt` — the very function the pointer handlers call — and ask
   * whether the answer is this edge.
   */
  // Marks over an edge give the click to the edge (`pickAim.ts`).
  const store = useStore();
  useEffect(() => {
    if (!edgesLive || onPick === undefined) return;
    const { bands } = pickAimsOf(store);
    const answer: AimBand = (ndcX, ndcY) => {
      const line = lineRef.current;
      if (line === null) return null;
      const hit = bandAnswerAt(ndcX, ndcY, {
        camera,
        width: size.width,
        height: size.height,
        band: line,
        surface: surfaceRef.current,
        edgeOfSegment: band.edgeOfSegment,
        bias,
        clip,
      });
      return hit === null ? null : hit.px;
    };
    bands.add(answer);
    return () => void bands.delete(answer);
  }, [store, edgesLive, onPick, camera, size, band, bias, clip]);

  const addressable = useCallback(
    (point: readonly [number, number, number], edgeIndex: number): boolean => {
      if (lineRef.current === null) return true;
      probeWorld.set(point[0] ?? 0, point[1] ?? 0, point[2] ?? 0);
      probeProjected.copy(probeWorld).project(camera);
      return resolveAt(probeProjected.x, probeProjected.y) === edgeIndex;
    },
    [camera, resolveAt],
  );

  /**
   * SELECT OTHER'S TWO GESTURES, on the DOM rather than through r3f: an
   * Alt-click must not ALSO pick what is on top (r3f would run the band's
   * click), and a hold must swallow the click its release produces. A window
   * capture listener runs before r3f's, so it can claim either click outright.
   */
  useEffect(() => {
    if (onStack === undefined) return;
    const open = (clientX: number, clientY: number) => {
      const line = lineRef.current;
      if (line === null) return;
      const box = canvas.getBoundingClientRect();
      const ndcX = ((clientX - box.left) / box.width) * 2 - 1;
      const ndcY = -((clientY - box.top) / box.height) * 2 + 1;
      const surface = surfaceRef.current;
      const stack = stackAt(
        ndcX,
        ndcY,
        {
          camera,
          width: size.width,
          height: size.height,
          band: line,
          surface,
          edgeOfSegment: band.edgeOfSegment,
          bias,
          clip,
        },
        surface === null
          ? null
          : (raycaster, out) => column.raycast.call(surface, raycaster, out),
      );
      onStack(stack, { x: clientX, y: clientY });
    };
    let hold: ReturnType<typeof setTimeout> | null = null;
    let swallowClick = false;
    /** The last press, and whether it has wandered: a drag is not a click. */
    let press = { x: 0, y: 0, travelled: false };
    const cancelHold = () => {
      if (hold !== null) clearTimeout(hold);
      hold = null;
    };
    // A mark over the model is part of it here: Alt+click lists what is under
    // the cursor whether or not a mark happens to sit there.
    const onModel = (target: EventTarget | null) =>
      target === canvas ||
      (target instanceof Element &&
        target.closest("[data-pick-slot]") !== null);
    const onDown = (event: PointerEvent) => {
      if (!onModel(event.target)) return;
      cancelHold();
      swallowClick = false;
      press = { x: event.clientX, y: event.clientY, travelled: false };
      if (event.button !== 0 || event.altKey || event.pointerType === "touch")
        return;
      const { clientX, clientY } = event;
      hold = setTimeout(() => {
        hold = null;
        swallowClick = true;
        open(clientX, clientY);
      }, HOLD_MS);
    };
    const onMove = (event: PointerEvent) => {
      if (
        press.travelled ||
        Math.hypot(event.clientX - press.x, event.clientY - press.y) <=
          HOLD_SLOP_PX
      )
        return;
      press.travelled = true;
      cancelHold();
    };
    const onClick = (event: MouseEvent) => {
      if (swallowClick) {
        swallowClick = false;
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      if (!event.altKey || !onModel(event.target) || event.button !== 0) return;
      // An Alt-DRAG is a drag (Alt-orbit), wherever it ends.
      if (press.travelled) return;
      event.stopPropagation();
      event.preventDefault();
      open(event.clientX, event.clientY);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cancelHold);
    window.addEventListener("click", onClick, true);
    return () => {
      cancelHold();
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cancelHold);
      window.removeEventListener("click", onClick, true);
    };
  }, [onStack, canvas, camera, size, band, bias, column, clip]);

  /**
   * BOX SELECT, registered with the viewport's left-drag while this pick is
   * armed. An edge is taken when its projected polyline passes the box rule
   * and at least one of its points the box covers is visible (Fusion's and
   * SolidWorks' default: a box takes what you can see, not what is behind).
   */
  useEffect(() => {
    if (onBox === undefined) return;
    const target: PartBoxTarget = {
      startsBox: (press) => {
        if (press.target !== canvas) return false;
        const box = canvas.getBoundingClientRect();
        const ndcX = ((press.clientX - box.left) / box.width) * 2 - 1;
        const ndcY = -((press.clientY - box.top) / box.height) * 2 + 1;
        return (
          resolveAt(ndcX, ndcY) === null &&
          !surfaceAt(ndcX, ndcY, camera, surfaceRef.current, clip)
        );
      },
      select: (drag, mode) => {
        const world = lineRef.current?.matrixWorld ?? null;
        const inWorld = edges.map(({ index, polyline }) => ({
          index,
          points: polyline.map((v) => {
            const point = new Vector3(...occtToScene(v));
            return world === null ? point : point.applyMatrix4(world);
          }),
        }));
        onBox(
          edgesInBox(inWorld, drag, mode, {
            camera,
            canvas: canvas.getBoundingClientRect(),
            surface: surfaceRef.current,
            clip,
          }),
        );
      },
    };
    useBoxSelectStore.getState().setPart(target);
    return () => {
      if (useBoxSelectStore.getState().part === target)
        useBoxSelectStore.getState().setPart(null);
    };
  }, [onBox, canvas, camera, edges, resolveAt, clip]);

  const anchors = useEdgeMarkAnchors(
    edges,
    onAnchors === undefined ? undefined : addressable,
  );

  useEffect(() => {
    onAnchors?.(anchors);
  }, [anchors, onAnchors]);

  /** What the POINTER addresses: the hit-test, unless edges are filtered out. */
  const pointerAt = useCallback(
    (ndcX: number, ndcY: number): number | null =>
      edgesLive ? resolveAt(ndcX, ndcY) : null,
    [edgesLive, resolveAt],
  );

  const takesFace = useCallback(
    (ordinal: number | null) =>
      ordinal !== null && acceptsFace?.(ordinal) !== false,
    [acceptsFace],
  );

  const handleMove = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      const index = pointerAt(event.pointer.x, event.pointer.y);
      // Stop BEFORE reporting: stopping leaves everything farther at once, and
      // those "left" reports must not land on top of this one.
      if (exclusive && index !== null) event.stopPropagation();
      onHover(index);
      if (index !== null) onFaceHover?.(null);
    },
    [pointerAt, exclusive, onHover, onFaceHover],
  );

  const handleSurfaceMove = useCallback(
    (ordinal: number | null, event: ThreeEvent<PointerEvent>) => {
      const index = pointerAt(event.pointer.x, event.pointer.y);
      if (exclusive) event.stopPropagation();
      onHover(index);
      onFaceHover?.(index === null ? ordinal : null);
    },
    [pointerAt, exclusive, onHover, onFaceHover],
  );

  const handleOut = useCallback(() => {
    onHover(null);
    onFaceHover?.(null);
  }, [onHover, onFaceHover]);

  const handleClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      if (wasDrag(event.nativeEvent)) return;
      const index = pointerAt(event.pointer.x, event.pointer.y);
      if (index === null) return;
      event.stopPropagation();
      onPick?.(index);
    },
    [pointerAt, onPick],
  );

  /** A click on the surface: an edge when one's band is there, else the face. */
  const handleSurfaceClick = useCallback(
    (ordinal: number | null, event: ThreeEvent<MouseEvent>) => {
      const index = pointerAt(event.pointer.x, event.pointer.y);
      if (index !== null) {
        event.stopPropagation();
        onPick?.(index);
        return;
      }
      if (ordinal === null || onFacePick === undefined) return;
      event.stopPropagation();
      onFacePick(ordinal);
    },
    [pointerAt, onPick, onFacePick],
  );

  /** The face the double-click's ray struck on the pick surface, if any. */
  const surfaceOrdinalOf = useCallback(
    (event: ThreeEvent<MouseEvent>): number | null => {
      const surface = surfaceRef.current;
      if (surface === null) return null;
      const hit = event.intersections.find((i) => i.object === surface);
      if (hit?.faceIndex === undefined || hit.faceIndex === null) return null;
      return faceOrdinalOfTriangle(surface.geometry, hit.faceIndex);
    },
    [],
  );

  const handleDoubleClick = useCallback(
    (event: ThreeEvent<MouseEvent>) => {
      if (wasDrag(event.nativeEvent)) return;
      const index = pointerAt(event.pointer.x, event.pointer.y);
      const ordinal = surfaceOrdinalOf(event);
      if (index !== null) {
        if (onEdgeDoublePick === undefined) return;
        event.stopPropagation();
        onEdgeDoublePick(index, ordinal);
        return;
      }
      if (ordinal === null || onFaceDoublePick === undefined) return;
      event.stopPropagation();
      onFaceDoublePick(ordinal);
    },
    [pointerAt, onEdgeDoublePick, onFaceDoublePick, surfaceOrdinalOf],
  );

  return (
    <group>
      <PickSurface
        geometry={geometry}
        meshRef={surfaceRef}
        accepts={onFacePick === undefined ? undefined : takesFace}
        onMove={handleSurfaceMove}
        onOut={handleOut}
        onClick={onFacePick === undefined ? undefined : handleSurfaceClick}
        onDoubleClick={
          onEdgeDoublePick === undefined && onFaceDoublePick === undefined
            ? undefined
            : (_ordinal, event) => handleDoubleClick(event)
        }
      />
      {band.points.length > 0 ? (
        <Line
          ref={lineRef}
          points={band.points}
          segments
          lineWidth={EDGE_BAND_WIDTH_PX}
          colorWrite={false}
          depthWrite={false}
          toneMapped={false}
          renderOrder={-1}
          onPointerMove={handleMove}
          onPointerOut={() => onHover(null)}
          onClick={handleClick}
          onDoubleClick={
            onEdgeDoublePick === undefined ? undefined : handleDoubleClick
          }
        />
      ) : null}
    </group>
  );
}
