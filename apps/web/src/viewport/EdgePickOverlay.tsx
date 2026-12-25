/**
 * The edge-pick overlay inside the WebGL viewport — the "Pick edges" step of
 * the Fillet / Chamfer / edge-flange / hem editors. The EDGE ITSELF is the
 * hit-test: an invisible screen-space band follows every polyline
 * (`EdgeBandLayer`, SEL-4), so a click anywhere along an edge picks it. Every
 * edge also carries a DOM-in-canvas `PickNode` diamond (drei `Html`) at its
 * true mid-span, which is now the keyboard focus target, the screen-reader name
 * and the touch tap target rather than the way you aim. Clicking toggles that
 * edge into the picked set; the fillet/chamfer then rounds ONLY those edges.
 * Edges of a SWITCHED-OFF body are not offered at all (`hiddenPicks.ts`) —
 * neither corridor, nor mark, nor highlight.
 *
 * The highlight draws (selected = brass, hover = brass-hover) reuse the shared
 * `measure` tokens and the shared `HighlightLines` layer — one selection
 * palette, one highlight primitive across both overlays (CLAUDE.md DRY rule).
 * `HighlightLines` and not `Segments`: an edge highlight is coincident with the
 * body's own surface, and a plain GL line at that depth is discarded outright
 * (SEL-8 — the hover state was firing all along and drawing nothing).
 *
 * Selection is
 * keyed by full-precision `EdgeSignature`, never the transient overlay index,
 * so a refetch never mismarks a pick. Presentational only: the parent store
 * owns the picked set + hover.
 */
import { PickNode } from "@loft/design";
import { measure } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Vector3 } from "three";
import type { Group, Matrix4, Plane } from "three";

import { offeredEdges, type Vec3 } from "../api/measure";
import { useCommandActionStore } from "../features/commandActions";
import { edgeSignatureKey } from "../features/edge";
import { useEdgePickStore } from "../features/edgePickStore";
import { PROJECT_IN_CONTEXT_CURVE_HINT } from "../sketch/projectEdge";
import {
  occtToScene,
  polylineMidpoint,
  polylineSegments,
} from "../measure/geometry";
import { BuriedMark } from "./BuriedMark";
import { ANNOTATION_LAYER } from "./instruments";
import { EdgeBandLayer } from "./EdgeBandLayer";
import { faceEdgeIndices, loopAtEdge, outerLoop } from "./faceEdges";
import { FaceTrace } from "./faceTrace";
import { faceCount } from "./glbGeometry";
import { edgeChipLabel } from "../features/edgeChipLabel";
import { usePartViewStore } from "./partView";
import type { EdgeBandInput } from "./edgeBand";
import { resolveMarkPick, type ScreenEdgeMark } from "./edgeMarkResolve";
import { useHiddenPicks } from "./hiddenPicks";
import { PickMark } from "./PickMark";
import { isRemoved, useSectionClip } from "./sectionView";
import { concatPositions, HighlightLines } from "./overlaySegments";
import { useViewportPickStamp } from "./pickStamp";
import type { StackEntry } from "./edgeBandProbe";
import { useSelectOtherStore, type SelectOtherEntry } from "./selectOther";
import { useFilterOn, useSelectionFilterScope } from "./selectionFilter";
import type { EdgeMarkAnchor } from "./useEdgeMarkAnchors";

/** Edge marks sit just under the HUD strips (same band as measurement edges). */
const EDGE_Z_RANGE: [number, number] = [17, 0];

/** Scratch for projecting marks and edges in the pointer handlers. */
const projectScratch = new Vector3();

/**
 * Whether the section view removed every point of an edge. The clip plane is
 * in world space, so the edge is carried there by its layer's own matrix.
 */
const cutScratch = new Vector3();
function edgeCutAway(
  clip: Plane,
  polyline: readonly Vec3[],
  world: Matrix4 | null,
): boolean {
  if (polyline.length === 0) return false;
  return polyline.every((v) => {
    cutScratch.set(...occtToScene(v));
    if (world !== null) cutScratch.applyMatrix4(world);
    return isRemoved(clip, cutScratch);
  });
}

/** A located accessible name for a pickable edge (from its OCCT mid-span). */
function edgeLabel(index: number, kind: string, midpoint: Vec3): string {
  const round = (n: number) => Math.round(n * 10) / 10;
  return `Edge ${index + 1}, ${kind}, centered at ${round(midpoint.x)}, ${round(midpoint.y)}, ${round(midpoint.z)} millimeters`;
}

export function EdgePickOverlay() {
  const overlay = useEdgePickStore((s) => s.overlay);
  const picked = useEdgePickStore((s) => s.picked);
  const hoverEdge = useEdgePickStore((s) => s.hoverEdge);
  const pick = useEdgePickStore((s) => s.pick);
  const purpose = useEdgePickStore((s) => s.purpose);
  const setHoverEdge = useEdgePickStore((s) => s.setHoverEdge);
  const hoverFace = useEdgePickStore((s) => s.hoverFace);
  const setHoverFace = useEdgePickStore((s) => s.setHoverFace);
  const singleSelect = useEdgePickStore((s) => s.singleSelect);
  const toggleMany = useEdgePickStore((s) => s.toggleMany);
  const addMany = useEdgePickStore((s) => s.addMany);
  const pickGeometry = usePartViewStore((s) => s.pickGeometry);
  const requestSubmit = useCommandActionStore((s) => s.requestSubmit);
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const canvas = useThree((s) => s.gl.domElement);
  const [group, setGroup] = useState<Group | null>(null);
  const hiddenPicks = useHiddenPicks();
  const sectionClip = useSectionClip();
  /**
   * WHERE EACH DIAMOND SITS (PICKMARK-OCCLUDE-1) — published by the band,
   * because the band is what decides whether a point of an edge is reachable.
   * The mid-span is used until the first answer arrives.
   */
  const [anchors, setAnchors] = useState<readonly EdgeMarkAnchor[]>([]);

  /** QA hook: which edge the armed pick is addressing (SEL-4 / A2). */
  useViewportPickStamp("edgePickHover", hoverEdge);

  /**
   * FACES AND LOOPS (EDGE-LOOP-SELECT) — a click on a face takes all its edges
   * and a double-click on an edge takes its loop, as Fusion's fillet does. Only
   * for an edge SET (fillet, chamfer), and only while the mesh on screen is the
   * body the edges came from: its face count must match the overlay's, or an
   * ordinal would name some other face.
   */
  const facesOffered =
    (purpose === "edges" || purpose === "project") &&
    !singleSelect &&
    overlay !== null &&
    pickGeometry !== null &&
    faceCount(pickGeometry) === overlay.faces.length;
  /**
   * THE SELECTION FILTER (benchmark 2026-12, top-15 item 1). This pick takes
   * edges, and faces (for their edges) where faces are on offer; the bar and
   * X / E narrow it. Edges off: a click near an edge takes the face under it.
   */
  useSelectionFilterScope(
    overlay === null ? null : facesOffered ? ["faces", "edges"] : ["edges"],
    purpose !== "project",
  );
  const edgesOn = useFilterOn("edges");
  const facesOn = useFilterOn("faces");
  const facesLive = facesOffered && facesOn;
  const faceHover = facesLive ? hoverFace : null;
  useViewportPickStamp("edgePickFaceHover", faceHover);

  const pickedKeys = useMemo(
    () => new Set(picked.map(edgeSignatureKey)),
    [picked],
  );

  /**
   * The edges ON OFFER — every edge of a DRAWN body (`offeredEdges`: no
   * cylinder seams), each keeping its overlay
   * index (that index is the pick's identity, so filtering may thin the list
   * but must never renumber it). A switched-off body's edges leave the offer
   * entirely: SEL-6's first half stopped a hidden body eating the pick behind
   * it, and this is its mirror — an edge you cannot see must not be hoverable
   * through the band's 24 px corridor, nor paint a brass highlight over the
   * empty space where its body used to be.
   *
   * The same holds for an edge the SECTION VIEW cut away whole (every point
   * on the removed side): it is not drawn, so it is not offered. An edge the
   * plane crosses stays on offer, and the band probe refuses the pointer on
   * its removed part (`edgeBandProbe.ts`).
   */
  const offered = useMemo(() => {
    if (overlay === null) return [];
    group?.updateWorldMatrix(true, false);
    const world = group?.matrixWorld ?? null;
    return offeredEdges(overlay.edges).flatMap(({ edge, index }) =>
      hiddenPicks.isHiddenEdge(edge.polyline) ||
      (sectionClip !== null && edgeCutAway(sectionClip, edge.polyline, world))
        ? []
        : [{ edge, index }],
    );
  }, [overlay, hiddenPicks, sectionClip, group]);

  const offeredIndices = useMemo(
    () => new Set(offered.map(({ index }) => index)),
    [offered],
  );

  /** The offered edges of face `ordinal`, by overlay index. */
  const edgesOfFace = useCallback(
    (ordinal: number): number[] =>
      overlay === null || pickGeometry === null
        ? []
        : faceEdgeIndices(pickGeometry, ordinal, overlay.edges).filter((i) =>
            offeredIndices.has(i),
          ),
    [overlay, pickGeometry, offeredIndices],
  );

  const hoverFaceEdges = useMemo(
    () => (faceHover === null ? [] : edgesOfFace(faceHover)),
    [faceHover, edgesOfFace],
  );
  const hoverFaceSet = useMemo(
    () => (faceHover === null ? null : new Set([faceHover])),
    [faceHover],
  );

  const projectInner = useEdgePickStore((s) => s.projectInner);
  const pickFace = useCallback(
    (ordinal: number) => {
      if (overlay === null) return;
      // Project with inner loops off takes the face's outer loop only.
      const outerOnly =
        purpose === "project" && !projectInner && pickGeometry !== null;
      toggleMany(
        (outerOnly
          ? outerLoop(pickGeometry, overlay.edges, ordinal).filter((i) =>
              offeredIndices.has(i),
            )
          : edgesOfFace(ordinal)
        ).flatMap((i) => {
          const edge = overlay.edges[i];
          return edge === undefined ? [] : [edge.signature];
        }),
      );
    },
    [
      overlay,
      edgesOfFace,
      toggleMany,
      purpose,
      projectInner,
      pickGeometry,
      offeredIndices,
    ],
  );

  const pickLoop = useCallback(
    (index: number, faceOrdinal: number | null) => {
      if (overlay === null || pickGeometry === null) return;
      addMany(
        loopAtEdge(pickGeometry, overlay.edges, index, faceOrdinal).flatMap(
          (i) => {
            const edge = overlay.edges[i];
            return edge === undefined || !offeredIndices.has(i)
              ? []
              : [edge.signature];
          },
        ),
      );
    },
    [overlay, pickGeometry, offeredIndices, addMany],
  );

  /**
   * A double-click on a FACE: its two clicks toggled the face's edges in and
   * back out, so the double-click lands the face's OUTER loop (its rim, not
   * the rims of holes in it).
   */
  const pickOuterLoop = useCallback(
    (ordinal: number) => {
      if (overlay === null || pickGeometry === null) return;
      addMany(
        outerLoop(pickGeometry, overlay.edges, ordinal).flatMap((i) => {
          const edge = overlay.edges[i];
          return edge === undefined || !offeredIndices.has(i)
            ? []
            : [edge.signature];
        }),
      );
    },
    [overlay, pickGeometry, offeredIndices, addMany],
  );

  // frameloop="demand": redraw when the offer / pick / hover set changes —
  // switching a body off changes what is drawn here, not just what is pickable.
  useEffect(() => {
    invalidate();
  }, [offered, picked, hoverEdge, faceHover, invalidate]);

  /** Every offered edge is bandable — the picked set is a choice, not a filter. */
  const bandEdges = useMemo<EdgeBandInput[]>(
    () =>
      offered.map(({ edge, index }) => ({
        index,
        polyline: edge.polyline,
      })),
    [offered],
  );

  /**
   * WHICH EDGE A POINTER ON A MARK MEANS (EDGE-MARK-OVERLAP). The disc that
   * received the event is only whichever one the browser stacked on top; the
   * answer is the edge nearest the pointer among every live mark under it
   * (`edgeMarkResolve.ts`). A keyboard click has no pointer, so it is the
   * focused mark's own edge, and so is a lone mark with no neighbour.
   */
  const resolveMark = useCallback(
    (own: number, clientX: number, clientY: number): number => {
      const box = canvas.getBoundingClientRect();
      const px = clientX - box.left;
      const py = clientY - box.top;
      const world = group?.matrixWorld ?? null;
      const toScreen = (p: readonly [number, number, number]) => {
        projectScratch.set(p[0], p[1], p[2]);
        if (world !== null) projectScratch.applyMatrix4(world);
        projectScratch.project(camera);
        return {
          x: ((projectScratch.x + 1) / 2) * box.width,
          y: ((1 - projectScratch.y) / 2) * box.height,
          front: projectScratch.z <= 1,
        };
      };
      const marks: ScreenEdgeMark[] = [];
      const polylines = new Map<number, readonly Vec3[]>();
      offered.forEach(({ edge, index }, slot) => {
        const anchor = anchors[slot];
        if (anchor?.buried === true && index !== own) return;
        const at = toScreen(
          anchor?.position ?? occtToScene(polylineMidpoint(edge.polyline)),
        );
        if (!at.front) return;
        marks.push({ index, x: at.x, y: at.y });
        polylines.set(index, edge.polyline);
      });
      return resolveMarkPick(px, py, own, marks, (index) => {
        const polyline = polylines.get(index);
        if (polyline === undefined) return null;
        const path: number[] = [];
        for (const v of polyline) {
          const at = toScreen(occtToScene(v));
          if (at.front) path.push(at.x, at.y);
        }
        return path;
      });
    },
    [canvas, camera, offered, anchors, group],
  );

  const clickMark = useCallback(
    (own: number, event: ReactMouseEvent) => {
      // `detail === 0`: Space/Enter on a focused button, not a pointer.
      const index =
        event.detail === 0
          ? own
          : resolveMark(own, event.clientX, event.clientY);
      const edge = overlay?.edges[index];
      if (edge !== undefined) pick(edge);
    },
    [overlay, resolveMark, pick],
  );

  const hoverMark = useCallback(
    (own: number, event: ReactPointerEvent) => {
      setHoverEdge(resolveMark(own, event.clientX, event.clientY));
    },
    [resolveMark, setHoverEdge],
  );

  const pickBandEdge = useCallback(
    (index: number) => {
      const edge = overlay?.edges[index];
      if (edge !== undefined) pick(edge);
    },
    [overlay, pick],
  );

  // Highlights follow the OFFER, not the store: hiding a body does not unpick
  // its edges (the pick survives showing it again), but their brass must not
  // keep drawing where the body no longer is.
  const selectedPositions = useMemo(
    () =>
      concatPositions(
        offered
          .filter(({ edge }) =>
            pickedKeys.has(edgeSignatureKey(edge.signature)),
          )
          .map(({ edge }) => polylineSegments(edge.polyline)),
      ),
    [offered, pickedKeys],
  );

  /**
   * The hover draw: the edge under the pointer, or every edge of the face
   * under it (what a click there would take). Drawn OVER the picked brass, so
   * hovering a picked edge (or its chip in the dialog) says which one a click
   * would remove.
   */
  const hoveredPositions = useMemo(() => {
    const indices =
      hoverEdge !== null
        ? [hoverEdge]
        : faceHover !== null
          ? hoverFaceEdges
          : [];
    return concatPositions(
      offered
        .filter(({ index }) => indices.includes(index))
        .map(({ edge }) => polylineSegments(edge.polyline)),
    );
  }, [offered, hoverEdge, faceHover, hoverFaceEdges]);

  /**
   * SELECT OTHER (benchmark 2026-12, enclosure note 11): Alt-click or a
   * click-and-hold lists every edge and face under the cursor, nearest first.
   * A row pre-highlights exactly what a click on it takes (an edge; a face's
   * edges), so a rib root under a lip edge 1 px away is named before it is
   * taken rather than discovered as a fillet running round the lip.
   */
  const showStack = useSelectOtherStore((s) => s.show);
  const openStack = useCallback(
    (stack: StackEntry[], at: { x: number; y: number }) => {
      if (overlay === null) return;
      const host = canvas.closest<HTMLElement>('[data-testid="viewport"]');
      const box = (host ?? canvas).getBoundingClientRect();
      const round = (n: number) => Math.round(n * 10) / 10;
      const entries: SelectOtherEntry[] = stack.flatMap(
        (entry): SelectOtherEntry[] => {
          if (entry.kind === "edge") {
            if (!edgesOn) return [];
            const edge = overlay.edges[entry.index];
            if (edge === undefined || !offeredIndices.has(entry.index))
              return [];
            const mid = polylineMidpoint(edge.polyline);
            const name = `Edge ${entry.index + 1}`;
            const what = edgeChipLabel(edge.signature, "mm");
            return [
              {
                key: `e${entry.index}`,
                label: `${name} · ${what}`,
                detail: `${round(mid.x)}, ${round(mid.y)}, ${round(mid.z)}`,
                ariaLabel: `${edgeLabel(entry.index, edge.kind, mid)}${pickedKeys.has(edgeSignatureKey(edge.signature)) ? ", picked" : ""}`,
                data: { "data-edge": entry.index },
                aim: (on) => setHoverEdge(on ? entry.index : null),
                commit: () => {
                  setHoverEdge(null);
                  pick(edge);
                },
              },
            ];
          }
          if (!facesLive) return [];
          const face = overlay.faces[entry.ordinal];
          const edges = edgesOfFace(entry.ordinal).length;
          return [
            {
              key: `f${entry.ordinal}`,
              label: `Face ${entry.ordinal + 1} · ${edges} edge${edges === 1 ? "" : "s"}`,
              detail: face?.planar === true ? "plane" : "curved",
              ariaLabel: `Face ${entry.ordinal + 1}, all ${edges} of its edges`,
              data: { "data-face": entry.ordinal },
              aim: (on) => {
                setHoverEdge(null);
                setHoverFace(on ? entry.ordinal : null);
              },
              commit: () => {
                setHoverFace(null);
                pickFace(entry.ordinal);
              },
            },
          ];
        },
      );
      showStack({ x: at.x - box.left, y: at.y - box.top }, entries);
    },
    [
      overlay,
      canvas,
      offeredIndices,
      pickedKeys,
      facesLive,
      edgesOn,
      edgesOfFace,
      setHoverEdge,
      setHoverFace,
      pick,
      pickFace,
      showStack,
    ],
  );
  /**
   * BOX SELECT (benchmark 2026-12, item 15): a window or crossing box from
   * empty space ADDS the visible edges it takes, as a box does inside a
   * SolidWorks or Fusion command's selection box. An edge set only, with the
   * edges filter on.
   */
  const takeBox = useCallback(
    (indices: number[]) => {
      if (overlay === null) return;
      addMany(
        indices.flatMap((i) => {
          const edge = overlay.edges[i];
          return edge === undefined || !offeredIndices.has(i)
            ? []
            : [edge.signature];
        }),
      );
    },
    [overlay, offeredIndices, addMany],
  );
  const boxLive = purpose === "edges" && !singleSelect && edgesOn;

  // The list names this overlay's edges; it must not outlive the overlay.
  useEffect(() => () => useSelectOtherStore.getState().close(), [overlay]);

  if (overlay === null) return null;

  return (
    <group ref={setGroup} userData={ANNOTATION_LAYER}>
      {/* The hit-test: a 24 px screen-space corridor along every edge. */}
      <EdgeBandLayer
        edges={bandEdges}
        edgesLive={edgesOn}
        onHover={setHoverEdge}
        onPick={pickBandEdge}
        onAnchors={setAnchors}
        onFaceHover={facesLive ? setHoverFace : undefined}
        onFacePick={facesLive ? pickFace : undefined}
        onEdgeDoublePick={facesLive ? pickLoop : undefined}
        onFaceDoublePick={facesLive ? pickOuterLoop : undefined}
        onStack={openStack}
        onBox={boxLive ? takeBox : undefined}
      />
      {/* The face a click would take, washed on its own triangles. */}
      {faceHover !== null ? (
        <FaceTrace geometry={pickGeometry} faceOrdinals={hoverFaceSet} fill />
      ) : null}

      {/* Highlights (hover over selection), brass token — one palette. */}
      <HighlightLines
        positions={selectedPositions}
        color={measure.edgeSelected}
        widthPx={measure.edgeWidthPx}
        xrayOpacity={measure.edgeXrayOpacity}
        renderOrder={2}
      />
      <HighlightLines
        positions={hoveredPositions}
        color={measure.edgeHover}
        widthPx={measure.edgeWidthPx}
        xrayOpacity={measure.edgeXrayOpacity}
        renderOrder={3}
      />

      {/* Pickable edges — a diamond mark at the point of each edge the band
          answers with (PICKMARK-OCCLUDE-1). The accessible NAME still carries
          the true mid-span, because the name describes the EDGE and not where
          its mark happens to be reachable from this camera. */}
      {(edgesOn ? offered : []).map(({ edge, index }, slot) => {
        const midpoint = polylineMidpoint(edge.polyline);
        const anchor = anchors[slot];
        const hidden = anchor?.buried === true;
        // Another component's curve cannot be projected yet: the mark says so
        // rather than offering a click that only earns a refusal.
        const refused =
          purpose === "project" &&
          edge.signature.curve === "other" &&
          "inContext" in edge;
        return (
          <PickMark
            key={`e${index}`}
            position={anchor?.position ?? occtToScene(midpoint)}
            zIndexRange={EDGE_Z_RANGE}
          >
            {/* The hidden-line ghost. A buried edge used to draw NOTHING, so
                "behind the part" and "not there" were the same picture — which
                is how a modeller filleted three of four corners and shipped an
                asymmetric housing. */}
            {hidden ? <BuriedMark shape="edge" /> : null}
            <PickNode
              shape="edge"
              // A7's recession: the edge band is this pick's primary hit-test
              // now, so the mark is the keyboard/touch fallback and may rest
              // quiet.
              recede
              occluded={hidden}
              selected={pickedKeys.has(edgeSignatureKey(edge.signature))}
              data-testid={`edge-pick-${index}`}
              data-buried={hidden ? "true" : "false"}
              aria-label={edgeLabel(index, edge.kind, midpoint)}
              disabled={refused || undefined}
              title={refused ? PROJECT_IN_CONTEXT_CURVE_HINT : undefined}
              onClick={(event) => clickMark(index, event)}
              // Fusion's loop gesture works on the mark as on the edge.
              onDoubleClick={
                facesLive
                  ? (event: ReactMouseEvent) =>
                      pickLoop(
                        resolveMark(index, event.clientX, event.clientY),
                        null,
                      )
                  : undefined
              }
              // Enter is the command's Create key even with focus on the last
              // edge picked; Space toggles (PICK-ENTER-UNPICKS).
              onEnterKey={requestSubmit}
              onPointerOver={(event) => hoverMark(index, event)}
              onPointerMove={(event) => hoverMark(index, event)}
              onPointerOut={() => setHoverEdge(null)}
              onFocus={() => setHoverEdge(index)}
              onBlur={() => setHoverEdge(null)}
            />
          </PickMark>
        );
      })}
    </group>
  );
}
