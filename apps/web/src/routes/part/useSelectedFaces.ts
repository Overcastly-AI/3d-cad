/**
 * The faces selected with no command open: one clicked in the 3D view, or what
 * an earlier command picked and saved (`features/preselect`). A selection
 * nobody can see is a trap, because the next command starts from it, so they
 * stay lit; a selected feature or body lights instead of them.
 */
import { useCallback, useEffect, useMemo } from "react";

import type { OverlayFace } from "../../api/parts";
import { faceSignatureKey, isPickableFace } from "../../features/face";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { preselectedFaces, usePreselectStore } from "../../features/preselect";
import type { BodyHit } from "../../viewport/bodyProbe";
import { faceEdgeIndices } from "../../viewport/faceEdges";
import { faceCount } from "../../viewport/glbGeometry";
import { usePartViewStore } from "../../viewport/partView";
import { type DrawnBody, useDrawnOverlay } from "./bodyOverlay";

const NO_FACES: readonly OverlayFace[] = [];

export function useSelectedFaces({
  drawnBody,
  onScreen,
  bodyFeatureId,
  idle,
  editorOpen,
  setSelectedFeatureId,
}: {
  drawnBody: DrawnBody;
  /** The mesh on screen is `drawnBody`'s, so its face numbers mean something. */
  onScreen: boolean;
  bodyFeatureId: string | null;
  /** No sketch, no measurement, and no feature selected. */
  idle: boolean;
  editorOpen: boolean;
  setSelectedFeatureId: (id: string | null) => void;
}) {
  const remembered = usePreselectStore((s) => s.faces);
  const facesProvisional = usePreselectStore((s) => s.facesProvisional);
  const clicked = usePreselectStore((s) => s.clicked);
  const { meshId } = drawnBody;
  const live = useMemo(
    () =>
      preselectedFaces({ faces: remembered, facesProvisional }, bodyFeatureId),
    [remembered, facesProvisional, bodyFeatureId],
  );
  const clickedFace =
    idle && !editorOpen && onScreen && clicked?.mesh === meshId
      ? clicked
      : null;
  const active = idle && (live.length > 0 || clickedFace !== null);
  const { overlay } = useDrawnOverlay(drawnBody, active);

  const faces = useMemo<readonly OverlayFace[]>(() => {
    if (!active || overlay === null) return NO_FACES;
    if (clickedFace !== null) {
      return overlay.faces.filter((face) => face.index === clickedFace.face);
    }
    const keys = new Set(live.map((face) => faceSignatureKey(face.signature)));
    return overlay.faces.filter(
      (face) =>
        isPickableFace(face) && keys.has(faceSignatureKey(face.signature)),
    );
  }, [active, overlay, clickedFace, live]);

  const indices = useMemo<number[] | null>(() => {
    // The mesh knows its faces before the pick data arrives.
    if (clickedFace !== null) return [clickedFace.face];
    return faces.length > 0 ? faces.map((face) => face.index) : null;
  }, [clickedFace, faces]);

  /** The face the keyboard's menu is about: the last one selected. */
  const last = useMemo<OverlayFace | null>(() => {
    if (clickedFace !== null) return faces[0] ?? null;
    const signature = live.at(-1)?.signature;
    if (signature === undefined) return null;
    const key = faceSignatureKey(signature);
    return (
      faces.find(
        (face) =>
          isPickableFace(face) && faceSignatureKey(face.signature) === key,
      ) ?? null
    );
  }, [clickedFace, live, faces]);

  // Tell the next command what was clicked, once that is known.
  const geometry = usePartViewStore((state) => state.pickGeometry);
  useEffect(() => {
    if (clickedFace === null || overlay === null || bodyFeatureId === null)
      return;
    const face = overlay.faces.find((one) => one.index === clickedFace.face);
    if (face === undefined) return;
    const { edges } = overlay;
    const around =
      geometry !== null && faceCount(geometry) === overlay.faces.length
        ? faceEdgeIndices(geometry, face.index, edges)
        : [];
    usePreselectStore.getState().describeClicked(clickedFace, {
      anchorId: bodyFeatureId,
      signature: isPickableFace(face) ? face.signature : null,
      edges: around.flatMap((index) => {
        const edge = edges[index];
        return edge === undefined || edge.seam ? [] : [edge.signature];
      }),
    });
  }, [clickedFace, overlay, bodyFeatureId, geometry]);

  const clear = useCallback(() => {
    usePartBrowserStore.getState().pickBody(null);
    usePreselectStore.getState().clear();
    setSelectedFeatureId(null);
  }, [setSelectedFeatureId]);

  /** A click in the 3D view, on the body or (null) beside it. */
  const click = useCallback(
    (hit: BodyHit | null) => {
      if (hit === null) return clear();
      // A section's cut face is no face of the part; nor is anything known of
      // a mesh that is about to be replaced.
      if (hit.face === null || !onScreen || meshId === null) return;
      clear();
      usePreselectStore.getState().clickFace({ mesh: meshId, face: hit.face });
    },
    [clear, onScreen, meshId],
  );

  return {
    faces,
    indices,
    last,
    /** One was clicked, whether or not its details are here yet. */
    clicked: clickedFace !== null,
    click,
    clear,
  };
}
