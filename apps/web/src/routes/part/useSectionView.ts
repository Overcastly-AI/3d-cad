/**
 * The part workspace's SECTION VIEW session (benchmark 2026-12, item 11):
 * loads the user's remembered section of this part, resolves its plane
 * against the part's datums for the viewport, sweeps the offset across the
 * body, and arms the face pick that seats the plane on a planar face.
 *
 * A view state (see `viewport/sectionView.ts`): nothing here writes the part.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchPartOverlay } from "../../api/measure";
import type { OverlayFace, PlanarFaceSignature } from "../../api/parts";
import type { ShapeProperties } from "../../api/tessellate";
import { useSessionStore } from "../../auth/session";
import {
  type DatumPlaneOption,
  occtToSceneTuple,
  type Vec3Tuple,
} from "../../sketch/plane";
import {
  resolveSectionPlane,
  sectionKey,
  type SectionSource,
  useSectionStore,
} from "../../viewport/sectionView";

interface SectionViewParams {
  partId: string;
  treeVersion: number | undefined;
  meshGlbId: string | null;
  hasBody: boolean;
  datums: readonly DatumPlaneOption[];
  bodyProperties: ShapeProperties | null;
}

export function useSectionView({
  partId,
  treeVersion,
  meshGlbId,
  hasBody,
  datums,
  bodyProperties,
}: SectionViewParams) {
  const userId = useSessionStore((state) => state.user?.id ?? "anonymous");
  const active = useSectionStore((s) => s.active);
  const source = useSectionStore((s) => s.source);
  const offsetMm = useSectionStore((s) => s.offsetMm);
  const flip = useSectionStore((s) => s.flip);

  // One user's section of THIS part; leaving the part turns it off for every
  // other view (the store is shared with any viewport that draws a body).
  useEffect(() => {
    useSectionStore.getState().setSubject(sectionKey(userId, partId));
    return () => useSectionStore.getState().setSubject(null);
  }, [userId, partId]);

  const settings = useMemo(
    () => ({ source, offsetMm, flip }),
    [source, offsetMm, flip],
  );
  const plane = useMemo(
    () => resolveSectionPlane(settings, datums),
    [settings, datums],
  );
  useEffect(() => {
    useSectionStore.getState().setResolved(plane);
  }, [plane]);

  // The offsets where the UNOFFSET plane enters and leaves the body's box:
  // the slider's ends, so dragging it sweeps the cut through the part.
  const sweepMm = useMemo<readonly [number, number] | null>(() => {
    const box = bodyProperties?.bounding_box;
    const base = resolveSectionPlane(
      { source, offsetMm: 0, flip: false },
      datums,
    );
    if (box === undefined || base === null) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const p = occtToSceneTuple([x, y, z]);
          const d =
            (p[0] - base.point[0]) * base.normal[0] +
            (p[1] - base.point[1]) * base.normal[1] +
            (p[2] - base.point[2]) * base.normal[2];
          lo = Math.min(lo, d);
          hi = Math.max(hi, d);
        }
      }
    }
    return Number.isFinite(lo) && Number.isFinite(hi) ? [lo, hi] : null;
  }, [bodyProperties, source, datums]);

  // The face pick: the planar faces of the drawn body, from the same overlay
  // request every pick shares (one cache entry, faces match the mesh).
  const [pickingFace, setPickingFace] = useState(false);
  const facesQuery = useQuery({
    queryKey: ["overlay", partId, treeVersion, meshGlbId],
    queryFn: () => fetchPartOverlay(partId),
    enabled: active && pickingFace && meshGlbId !== null,
    staleTime: Infinity,
    retry: false,
  });
  const pickableFaces =
    active && pickingFace ? (facesQuery.data?.faces ?? null) : null;
  useEffect(() => {
    if (!active) setPickingFace(false);
  }, [active]);
  const facePickRefusal = hasBody
    ? null
    : "Create a body first: a section is cut through a body.";
  const togglePickFace = useCallback(() => {
    if (facePickRefusal !== null) return;
    setPickingFace((value) => !value);
  }, [facePickRefusal]);
  const pickFace = useCallback(
    (face: OverlayFace & { signature: PlanarFaceSignature }) => {
      const { centroid, normal } = face.signature;
      const vec = (v: { x: number; y: number; z: number }): Vec3Tuple => [
        v.x,
        v.y,
        v.z,
      ];
      useSectionStore.getState().setSource({
        kind: "face",
        centroid: vec(centroid),
        normal: vec(normal),
        label: `Face ${face.index + 1}`,
      } satisfies SectionSource);
      setPickingFace(false);
    },
    [],
  );

  const toggle = useCallback(() => useSectionStore.getState().toggle(), []);
  return {
    active,
    source,
    offsetMm,
    flip,
    sweepMm,
    unresolved: active && plane === null,
    pickingFace,
    pickableFaces,
    facePickRefusal,
    togglePickFace,
    pickFace,
    toggle,
    close: () => useSectionStore.getState().setActive(false),
    setSource: (next: SectionSource) =>
      useSectionStore.getState().setSource(next),
    setOffset: (mm: number) => useSectionStore.getState().setOffset(mm),
    setFlip: (value: boolean) => useSectionStore.getState().setFlip(value),
  };
}

export type SectionView = ReturnType<typeof useSectionView>;
