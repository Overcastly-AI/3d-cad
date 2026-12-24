/**
 * Picking the faces an appearance goes on (APPEARANCE-PER-FACE): any face of
 * the drawn body, flat or not, by clicking it; a second click lets it go. The
 * picked faces are outlined, not washed, so the colour being tried is seen as
 * it will look.
 *
 * Every flat face also has a mark at its centre, which is the
 * keyboard and screen-reader way in, as in every other face pick.
 */
import { PickNode } from "@loft/design";
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mesh } from "three";

import type { OverlayFace } from "../api/parts";
import { faceLabel } from "../features/face";
import { occtToScene } from "../measure/geometry";
import { BuriedMark } from "./BuriedMark";
import { FaceTrace } from "./faceTrace";
import { useHiddenPicks } from "./hiddenPicks";
import { ANNOTATION_LAYER } from "./instruments";
import { usePartViewStore } from "./partView";
import { PickMark } from "./PickMark";
import { useViewportPickStamp } from "./pickStamp";
import { PickSurface, usePickSurfaceTarget } from "./pickSurface";
import {
  type SurfaceMarkSubject,
  useSurfaceMarkBurial,
} from "./useSurfaceMarkBurial";

export interface AppearanceFaceOverlayProps {
  /** The body's faces, for their marks; null until they are read. */
  faces: readonly OverlayFace[] | null;
  picked: readonly number[];
  onToggle: (face: number) => void;
}

type FlatFace = OverlayFace & {
  signature: NonNullable<OverlayFace["signature"]>;
};

export function AppearanceFaceOverlay({
  faces,
  picked,
  onToggle,
}: AppearanceFaceOverlayProps) {
  const invalidate = useThree((state) => state.invalidate);
  const geometry = usePartViewStore((state) => state.pickGeometry);
  const hiddenPicks = useHiddenPicks();
  const [hovered, setHovered] = useState<number | null>(null);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const hoveredSet = useMemo(
    () =>
      hovered === null || pickedSet.has(hovered) ? null : new Set([hovered]),
    [hovered, pickedSet],
  );
  useEffect(() => {
    invalidate();
  }, [pickedSet, hoveredSet, faces, invalidate]);
  useViewportPickStamp("appearanceFaceHover", hovered);

  const accepts = useCallback(
    (ordinal: number | null): ordinal is number =>
      ordinal !== null && !hiddenPicks.isHiddenFace(ordinal),
    [hiddenPicks],
  );
  const offered = useMemo(
    () =>
      (faces ?? []).filter(
        (face): face is FlatFace =>
          face.signature != null && !hiddenPicks.isHiddenFace(face.index),
      ),
    [faces, hiddenPicks],
  );
  const surfaceRef = useRef<Mesh | null>(null);
  const { ordinalAt } = usePickSurfaceTarget();
  const subjects = useMemo<SurfaceMarkSubject[]>(
    () =>
      offered.map((face) => ({
        ordinal: face.index,
        point: face.signature.centroid,
        normal: face.signature.normal,
        areaMm2: face.signature.area_mm2,
      })),
    [offered],
  );
  const seats = useSurfaceMarkBurial(subjects, surfaceRef, ordinalAt);

  return (
    <group userData={ANNOTATION_LAYER}>
      <PickSurface
        meshRef={surfaceRef}
        accepts={accepts}
        onMove={(ordinal) => setHovered(accepts(ordinal) ? ordinal : null)}
        onOut={() => setHovered(null)}
        onClick={(ordinal, event) => {
          if (!accepts(ordinal)) return;
          event.stopPropagation();
          onToggle(ordinal);
        }}
      />
      <FaceTrace geometry={geometry} faceOrdinals={pickedSet} selected />
      <FaceTrace geometry={geometry} faceOrdinals={hoveredSet} />
      {offered.map((face, slot) => {
        const seat = seats[slot];
        const buried = seat?.buried === true;
        return (
          <PickMark
            key={face.index}
            position={seat?.position ?? occtToScene(face.signature.centroid)}
            zIndexRange={[30, 10]}
          >
            {buried ? <BuriedMark shape="face" /> : null}
            <PickNode
              shape="face"
              recede
              occluded={buried}
              selected={pickedSet.has(face.index)}
              data-testid={`appearance-face-${face.index}`}
              data-buried={buried ? "true" : "false"}
              aria-label={faceLabel(face.index, face.signature)}
              onClick={() => onToggle(face.index)}
              onPointerOver={() => setHovered(face.index)}
              onPointerOut={() => setHovered(null)}
              onFocus={() => setHovered(face.index)}
              onBlur={() => setHovered(null)}
            />
          </PickMark>
        );
      })}
    </group>
  );
}
