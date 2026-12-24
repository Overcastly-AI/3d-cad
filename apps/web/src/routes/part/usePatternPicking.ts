/**
 * The pattern editor's viewport picks (PATTERN-GRID): the circular axis picked
 * from a model edge or a cylindrical face, and the instances clicked to skip.
 *
 * The axis pick follows Fusion's Circular Pattern "Axis" selector: arming it
 * opens a single-select edge pick (a straight edge is the axis, a circular edge
 * its centre line) and lays a mark on every cylindrical face (a bore, a boss,
 * a shaft) whose axis it means. Origin axes are offered in the dialog itself.
 * Each answer is handed to the editor as a boxed write, the gauges' channel,
 * so the editor stays the one owner of its form.
 *
 * The overlay is the body the pattern is BUILT ON (the tip while creating, the
 * body before the pattern while editing), as every other pick reads it, so the
 * faces offered are the ones the kernel re-finds on rebuild.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchPartOverlay } from "../../api/measure";
import type { OverlayFace, Vec3 } from "../../api/parts";
import { useEdgePickStore } from "../../features/edgePickStore";
import { edgeSignatureKey } from "../../features/edge";
import {
  cylinderAxisPick,
  edgeAxisPick,
  type PickedAxis,
} from "../../features/patternGrid";
import { scopeRemoves } from "../../features/patternScope";
import type { GhostFaces } from "../../viewport/FeatureGhosts";
import type { PartDocument } from "./usePartDocument";
import type { PartBody } from "./usePartBody";
import type { PickOverlays } from "./usePickOverlays";
import type { EditorSeat } from "./useEditorSeat";

type PatternPickingParams = Pick<
  PartDocument,
  "partId" | "mode" | "tree" | "treeVersion"
> &
  Pick<PartBody, "editor" | "meshGlbId"> &
  Pick<PickOverlays, "pickAnchorFeatureId"> &
  Pick<EditorSeat, "scopedFeatureIds">;

/** A cylindrical face offered as an axis, with where to put its mark. */
export interface AxisFaceMark {
  face: OverlayFace;
  at: Vec3;
  diameterMm: number;
}

export function usePatternPicking({
  partId,
  mode,
  tree,
  treeVersion,
  editor,
  meshGlbId,
  pickAnchorFeatureId,
  scopedFeatureIds,
}: PatternPickingParams) {
  const open = mode === "off" && editor?.kind === "pattern";
  const editingId =
    open && editor.mode === "edit" ? (editor.featureId ?? null) : null;
  const overlayQuery = useQuery({
    queryKey:
      editingId === null
        ? ["overlay", partId, treeVersion, meshGlbId]
        : ["overlay-before", partId, treeVersion, editingId],
    queryFn: () => fetchPartOverlay(partId, editingId ?? undefined),
    enabled: open && tree.data !== undefined && meshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const faces = useMemo(
    () => (open ? (overlayQuery.data?.faces ?? null) : null),
    [open, overlayQuery.data],
  );

  /**
   * Where the subject sits, for the instance markers: the mean centroid of the
   * scoped features' faces, or null to fall back to the body's box centre.
   */
  const seedCentre = useMemo<Vec3 | null>(() => {
    if (faces === null || scopedFeatureIds === null) return null;
    if (scopedFeatureIds.length === 0) return null;
    const owners = new Set(scopedFeatureIds);
    const points: Vec3[] = [];
    for (const face of faces) {
      if (face.feature_id === null || face.feature_id === undefined) continue;
      if (!owners.has(face.feature_id)) continue;
      const c = face.signature?.centroid ?? face.cylinder?.centroid ?? null;
      if (c !== null) points.push(c);
    }
    if (points.length === 0) return null;
    const sum = points.reduce(
      (a, p) => ({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z }),
      { x: 0, y: 0, z: 0 },
    );
    const n = points.length;
    return { x: sum.x / n, y: sum.y / n, z: sum.z / n };
  }, [faces, scopedFeatureIds]);

  /**
   * The scoped features' faces on the DRAWN body, split into what they add and
   * what they remove, for the ghosts (PATTERN-GHOST); null for a whole-body
   * pattern, whose ghost is the body. While editing, `faces` above is the body
   * before the pattern, so the drawn body's own overlay is read instead.
   */
  const drawnOverlay = useQuery({
    queryKey: ["overlay", partId, treeVersion, meshGlbId],
    queryFn: () => fetchPartOverlay(partId),
    enabled: open && scopedFeatureIds !== null && meshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const drawnFaces = drawnOverlay.data?.faces;
  const features = tree.data?.features;
  const ghostFaces = useMemo<
    (GhostFaces & { faceCount: number }) | null
  >(() => {
    if (!open || scopedFeatureIds === null || scopedFeatureIds.length === 0)
      return null;
    const added = new Set<number>();
    const removed = new Set<number>();
    for (const face of drawnFaces ?? []) {
      const owner = face.feature_id;
      if (owner == null || !scopedFeatureIds.includes(owner)) continue;
      (scopeRemoves(owner, features ?? []) ? removed : added).add(face.index);
    }
    return { added, removed, faceCount: drawnFaces?.length ?? 0 };
  }, [open, scopedFeatureIds, drawnFaces, features]);

  const [axisArmed, setAxisArmed] = useState(false);
  const [axisPicked, setAxisPicked] = useState<{ pick: PickedAxis } | null>(
    null,
  );
  const [axisPickError, setAxisPickError] = useState<string | null>(null);
  const [skipToggle, setSkipToggle] = useState<{ i: number; j: number } | null>(
    null,
  );

  const disarm = useCallback(() => {
    setAxisArmed(false);
    const store = useEdgePickStore.getState();
    if (store.active) store.close();
  }, []);

  const toggleAxisPick = useCallback(() => {
    setAxisPickError(null);
    if (axisArmed) {
      disarm();
      return;
    }
    if (pickAnchorFeatureId === null) {
      setAxisPickError("Add a body before picking an axis on it.");
      return;
    }
    useEdgePickStore.getState().open([], true, { singleSelect: true });
    setAxisArmed(true);
  }, [axisArmed, disarm, pickAnchorFeatureId]);

  // The first edge clicked answers the pick; a spline or an arc's own curve
  // has no single axis and is refused in words, as Fusion refuses it.
  const edgePicks = useEdgePickStore((s) => s.picked);
  const edgeOverlay = useEdgePickStore((s) => s.overlay);
  useEffect(() => {
    if (!axisArmed) return;
    const [signature] = edgePicks;
    if (signature === undefined || pickAnchorFeatureId === null) return;
    const key = edgeSignatureKey(signature);
    const polyline =
      edgeOverlay?.edges.find((e) => edgeSignatureKey(e.signature) === key)
        ?.polyline ?? [];
    disarm();
    const pick = edgeAxisPick(signature, pickAnchorFeatureId, polyline);
    if (pick === null) {
      setAxisPickError(
        "Pick a straight or circular edge, or a cylindrical face.",
      );
      return;
    }
    setAxisPicked({ pick });
  }, [axisArmed, edgePicks, edgeOverlay, pickAnchorFeatureId, disarm]);

  const pickAxisFace = useCallback(
    (face: OverlayFace) => {
      if (face.cylinder === null || face.cylinder === undefined) return;
      if (pickAnchorFeatureId === null) return;
      disarm();
      setAxisPickError(null);
      setAxisPicked({
        pick: cylinderAxisPick(face.cylinder, pickAnchorFeatureId),
      });
    },
    [disarm, pickAnchorFeatureId],
  );

  /** Every cylindrical face, marked at its centroid while the axis pick is armed. */
  const axisFaces = useMemo<AxisFaceMark[]>(() => {
    if (!axisArmed || faces === null) return [];
    return faces.flatMap((face) =>
      face.cylinder === null || face.cylinder === undefined
        ? []
        : [
            {
              face,
              at: face.cylinder.centroid,
              diameterMm: face.cylinder.radius_mm * 2,
            },
          ],
    );
  }, [axisArmed, faces]);

  const toggleSkip = useCallback((i: number, j: number) => {
    setSkipToggle({ i, j });
  }, []);

  // A closed or retargeted editor leaves nothing armed and nothing pending.
  useEffect(() => {
    if (!open) {
      setAxisArmed(false);
      setAxisPicked(null);
      setAxisPickError(null);
      setSkipToggle(null);
    }
  }, [open]);

  return {
    seedCentre,
    ghostFaces,
    axisArmed,
    toggleAxisPick,
    axisPicked,
    axisPickError,
    axisFaces,
    pickAxisFace,
    skipToggle,
    toggleSkip,
  };
}

export type PatternPicking = ReturnType<typeof usePatternPicking>;
