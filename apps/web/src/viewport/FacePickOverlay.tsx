/**
 * The face-pick overlay inside the WebGL viewport — the "Pick a face" step of
 * the sketch plane picker. The DRAWN SURFACE is the hit-test (`PickSurface`,
 * SEL-1 A2): a raycast resolves the struck triangle back to its B-rep face
 * ordinal, so clicking anywhere on the face picks the face. Every PLANAR face
 * also carries a DOM-in-canvas `PickNode` (drei `Html`) at its area centroid,
 * which is now the keyboard focus target, the screen-reader name and the touch
 * tap target rather than the way you aim. Non-planar faces carry no signature
 * and are NOT pickable in v1 — they are omitted, never a dead target. So are
 * the faces of a SWITCHED-OFF body (`hiddenPicks.ts`).
 *
 * "Omitted, never a dead target" was true PER FACE and false for the overlay as
 * a whole (PICK-2). When the tip feature builds no body the parent's overlay
 * query is disabled, `faces` arrives null, and this renders NOTHING — no
 * `PickSurface`, no `PickNode` — so the entire viewport became the dead target
 * the per-face rule forbids, and said nothing about it. That case is now
 * refused BEFORE a pick is armed (`./pickTargets`), which is what makes the
 * guarantee hold for the surface and not only for its parts: a mode that could
 * only ever offer zero faces is not entered.
 *
 * The pick reads as TOPOLOGY, not a blanket of floating squares (UI audit
 * #19a): the face under the cursor (hovered) — or the one currently armed —
 * also gets a translucent brass patch laid ON its plane (`FacePatch`), so the
 * highlight is the real surface, cursor-driven. Every color/opacity comes from
 * `@loft/design` tokens.
 *
 * A clicked face echoes its stage-1 `signature` into an `on_face` datum (the
 * parent owns that write + the sketch seating); this layer is presentational.
 */
import { PickNode } from "@loft/design";
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mesh } from "three";

import type { OverlayFace, PlanarFaceSignature } from "../api/parts";
import { faceLabel, isPickableFace } from "../features/face";
import { occtToScene } from "../measure/geometry";
import { BuriedMark } from "./BuriedMark";
import { ANNOTATION_LAYER } from "./instruments";
import { FacePatch } from "./facePatch";
import { useHiddenPicks } from "./hiddenPicks";
import { PickMark } from "./PickMark";
import { PickSurface, usePickSurfaceTarget } from "./pickSurface";
import { PLANE_PICK_BODY_ID } from "./sheetYield";
import { useViewportPickStamp } from "./pickStamp";
import {
  useSurfaceMarkBurial,
  type SurfaceMarkSubject,
} from "./useSurfaceMarkBurial";

export interface FacePickOverlayProps {
  /** The evaluated body's faces (from `OverlayResult.faces`), or null. */
  faces: readonly OverlayFace[] | null;
  /** Author an `on_face` datum from the picked face and seat the sketch. */
  onPick: (face: OverlayFace & { signature: PlanarFaceSignature }) => void;
  /** The `body.faces()` index currently being authored (brass-fill busy cue). */
  pendingIndex: number | null;
  /**
   * Mount the centroid marks (default). Off for the sketch plane-pick step
   * before "Pick a face" is armed (SKETCH-PLANE-PICK): the drawn surface still
   * takes a click on a face, but nothing is ARMED, so no marks are mounted and
   * the view cube stays a control (`armedPicks.ts` counts the marks).
   */
  marks?: boolean;
}

export function FacePickOverlay({
  faces,
  onPick,
  pendingIndex,
  marks = true,
}: FacePickOverlayProps) {
  const invalidate = useThree((s) => s.invalidate);
  const [hovered, setHovered] = useState<number | null>(null);
  const hiddenPicks = useHiddenPicks();

  /**
   * The faces ON OFFER. A switched-off body's faces leave the offer with it:
   * `PickSurface` already refuses to raycast them (SEL-6), but the centroid
   * `PickNode` is a DOM button that never asked the scene, so without this it
   * still seated a sketch on a face nobody can see — and the hover patch
   * painted brass over the empty space where the body was.
   */
  const offered = useMemo(
    () =>
      faces === null
        ? []
        : faces.filter(
            (face): face is OverlayFace & { signature: PlanarFaceSignature } =>
              isPickableFace(face) && !hiddenPicks.isHiddenFace(face.index),
          ),
    [faces, hiddenPicks],
  );

  // frameloop="demand": redraw when the pickable set / pending / hover changes.
  useEffect(() => {
    invalidate();
  }, [offered, pendingIndex, hovered, invalidate]);

  // Drop a stale hover when the OFFER changes out from under it — a refetch,
  // or the body under the cursor being switched off.
  useEffect(() => {
    setHovered(null);
  }, [offered]);

  /** QA hook: which face the armed pick is currently addressing (SEL-1 / A2). */
  useViewportPickStamp("facePickHover", hovered);

  /**
   * WHETHER EACH MARK CAN BE REACHED WHERE IT STANDS (board item #76). See
   * `useSurfaceMarkBurial` — a centroid is a point in SPACE, so a box's bottom
   * face plants its mark inside the visible front wall and took that pixel from
   * the face the modeller can actually see.
   */
  const surfaceRef = useRef<Mesh | null>(null);
  const { ordinalAt } = usePickSurfaceTarget();
  const subjects = useMemo<SurfaceMarkSubject[]>(
    () =>
      (marks ? offered : []).map((face) => ({
        ordinal: face.index,
        point: face.signature.centroid,
        normal: face.signature.normal,
        areaMm2: face.signature.area_mm2,
      })),
    [offered, marks],
  );
  const seats = useSurfaceMarkBurial(subjects, surfaceRef, ordinalAt);

  /**
   * A hit on a face that is not ON OFFER — non-planar (it carries no signature,
   * so there is nothing to seat a datum on), or owned by a switched-off body —
   * resolves to null and is IGNORED rather than snapped to a neighbouring
   * pickable face. A pick that quietly acts on geometry the user did not
   * address is worse than one that does nothing, and "nothing" here is honest:
   * the overlay draws no patch there either, so the screen already said this
   * face is not on offer.
   */
  const pickableAt = useCallback(
    (
      ordinal: number | null,
    ): (OverlayFace & { signature: PlanarFaceSignature }) | null => {
      if (ordinal === null) return null;
      return offered.find((candidate) => candidate.index === ordinal) ?? null;
    },
    [offered],
  );

  const onSurfaceMove = useCallback(
    (ordinal: number | null) => {
      const face = pickableAt(ordinal);
      setHovered((current) => {
        const next = face?.index ?? null;
        return current === next ? current : next;
      });
    },
    [pickableAt],
  );

  const onSurfaceClick = useCallback(
    (ordinal: number | null, event: { stopPropagation: () => void }) => {
      const face = pickableAt(ordinal);
      if (face === null) return;
      event.stopPropagation();
      onPick(face);
    },
    [pickableAt, onPick],
  );

  if (faces === null) return null;

  return (
    <group userData={ANNOTATION_LAYER}>
      <PickSurface
        // Named so the sketch plane-pick's origin sheets can yield to it
        // (`sheetYield.ts`): a face seen through a sheet takes the click.
        pickId={PLANE_PICK_BODY_ID}
        meshRef={surfaceRef}
        accepts={(ordinal) => pickableAt(ordinal) !== null}
        onMove={onSurfaceMove}
        onOut={() => setHovered(null)}
        onClick={onSurfaceClick}
      />
      {offered.map((face, slot) => {
        // A mark whose face is behind the material yields the pixel to the face
        // in FRONT, and is drawn as a hidden-line ghost (`BuriedMark`).
        const seat = seats[slot];
        const hidden = seat?.buried === true;
        return (
          <group key={`f${face.index}`}>
            {pendingIndex === face.index || hovered === face.index ? (
              <FacePatch
                signature={face.signature}
                ordinal={face.index}
                selected={pendingIndex === face.index}
              />
            ) : null}
            {marks ? (
              <PickMark
                // The seat the surface pass found ON this face and clear of any
                // gauge — the centroid unless that was hidden or covered.
                position={
                  seat?.position ?? occtToScene(face.signature.centroid)
                }
                zIndexRange={[30, 10]}
              >
                {/* The hidden-line ghost: a buried face is BEHIND the part, not
                  absent, and the difference is what the audit's modeller could
                  not see. */}
                {hidden ? <BuriedMark shape="face" /> : null}
                <PickNode
                  shape="face"
                  // A7's recession: the drawn surface is this pick's primary
                  // hit-test, so the mark here is the keyboard/touch fallback and
                  // may rest quiet.
                  recede
                  occluded={hidden}
                  selected={pendingIndex === face.index}
                  data-testid={`plane-pick-face-${face.index}`}
                  data-buried={hidden ? "true" : "false"}
                  aria-label={faceLabel(face.index, face.signature)}
                  onClick={() => onPick(face)}
                  onPointerOver={() => setHovered(face.index)}
                  onPointerOut={() =>
                    setHovered((h) => (h === face.index ? null : h))
                  }
                  onFocus={() => setHovered(face.index)}
                  onBlur={() =>
                    setHovered((h) => (h === face.index ? null : h))
                  }
                />
              </PickMark>
            ) : null}
          </group>
        );
      })}
    </group>
  );
}
