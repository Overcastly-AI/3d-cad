/**
 * The faces selected with no command open: one clicked in the 3D view, or what
 * an earlier command picked and saved (`features/preselect`). A selection
 * nobody can see is a trap, because the next command starts from it, so they
 * stay lit; a feature that made faces, or a body, lights instead of them.
 *
 * WHAT IS LIT IS WHAT A TOOL GETS. The store outlives a rebuild, so nothing but
 * `selection` below may seed a command: it holds only what is lit on the body
 * on screen. A face that body no longer has is let go of.
 */
import { useCallback, useEffect, useMemo } from "react";

import type { EdgeSignature, OverlayFace } from "../../api/parts";
import { edgeSignatureKey } from "../../features/edge";
import { faceSignatureKey, isPickableFace } from "../../features/face";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import {
  type ClickedFace,
  type LostFace,
  preselectedEdges,
  preselectedFaces,
  type PreselectedFace,
  usePreselectStore,
} from "../../features/preselect";
import type { BodyHit } from "../../viewport/bodyProbe";
import { faceEdgeIndices } from "../../viewport/faceEdges";
import { faceCount } from "../../viewport/glbGeometry";
import { usePartViewStore } from "../../viewport/partView";
import { type DrawnBody, useDrawnOverlay } from "./bodyOverlay";

const NO_FACES: readonly OverlayFace[] = [];

/** What the next command starts from. */
export interface LitSelection {
  /** The lit flat faces, in pick order (newest last). */
  readonly faces: readonly PreselectedFace[];
  /** Edges picked in an earlier command. */
  readonly edges: readonly EdgeSignature[];
  /** What Fillet and Chamfer open with: those, or else the edges around the
   * clicked face, as in Fusion. */
  readonly blendEdges: readonly EdgeSignature[];
  /** A click with no flat face to give: it is curved, or still being read, or
   * its body is being replaced. */
  readonly awaited: ClickedFace | null;
  /** The part, not the user, let go of the face that was selected. */
  readonly lost: LostFace | null;
}

/**
 * Whether the body can be said to have lost these faces for good. A resized face
 * looks as new as another one does, so it takes both: nothing on the body faces
 * that way, and the feature that made the face has none left.
 */
function isGone(
  faces: readonly PreselectedFace[],
  madeBy: string | null,
  overlay: { faces: readonly OverlayFace[] } | null,
): boolean {
  if (overlay === null || madeBy === null) return false;
  return !overlay.faces.some(
    (face) =>
      face.feature_id == null ||
      face.feature_id === madeBy ||
      (isPickableFace(face) &&
        faces.some(({ signature: { normal } }) => {
          const { x, y, z } = face.signature.normal;
          return x * normal.x + y * normal.y + z * normal.z > 1 - 1e-6;
        })),
  );
}

export function useSelectedFaces({
  drawnBody,
  onScreen,
  bodyFeatureId,
  idle,
  featureLit,
  editorOpen,
  setSelectedFeatureId,
}: {
  drawnBody: DrawnBody;
  /** The mesh on screen is `drawnBody`'s, so its face numbers mean something. */
  onScreen: boolean;
  bodyFeatureId: string | null;
  /** No sketch and no measurement. */
  idle: boolean;
  /** The selected feature's faces are lit, in place of these. */
  featureLit: boolean;
  editorOpen: boolean;
  setSelectedFeatureId: (id: string | null) => void;
}) {
  const held = usePreselectStore();
  const { clicked } = held;
  const { meshId, beforeId } = drawnBody;
  const hidden = usePartViewStore((state) => state.pickHiddenFaces);
  const shown = idle && !featureLit;
  const live = useMemo(
    () =>
      clicked === null ? preselectedFaces(held, bodyFeatureId) : held.faces,
    [held, clicked, bodyFeatureId],
  );
  const liveEdges = useMemo(
    () => preselectedEdges(held, bodyFeatureId),
    [held, bodyFeatureId],
  );
  const clickedFace =
    shown &&
    !editorOpen &&
    onScreen &&
    clicked?.mesh === meshId &&
    !hidden.has(clicked.face)
      ? clicked
      : null;
  const active =
    shown && (live.length > 0 || liveEdges.length > 0 || clickedFace !== null);
  const { overlay } = useDrawnOverlay(drawnBody, active);

  const faces = useMemo<readonly OverlayFace[]>(() => {
    if (!active || overlay === null) return NO_FACES;
    if (clickedFace !== null) {
      return overlay.faces.filter((face) => face.index === clickedFace.face);
    }
    const keys = new Set(live.map((face) => faceSignatureKey(face.signature)));
    return overlay.faces.filter(
      (face) =>
        isPickableFace(face) &&
        keys.has(faceSignatureKey(face.signature)) &&
        !hidden.has(face.index),
    );
  }, [active, overlay, clickedFace, live, hidden]);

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

  const selection = useMemo<LitSelection>(() => {
    const lit = new Set(
      faces.flatMap((face) =>
        isPickableFace(face) ? [faceSignatureKey(face.signature)] : [],
      ),
    );
    const flat =
      bodyFeatureId === null
        ? []
        : live
            .filter(
              (face) =>
                clickedFace !== null ||
                lit.has(faceSignatureKey(face.signature)),
            )
            .map(({ signature }) => ({ signature, anchorId: bodyFeatureId }));
    const known = new Set(
      liveEdges.length === 0
        ? []
        : overlay?.edges.flatMap((edge) =>
            edge.seam ? [] : [edgeSignatureKey(edge.signature)],
          ),
    );
    const edges = shown
      ? liveEdges.filter((edge) => known.has(edgeSignatureKey(edge)))
      : [];
    return {
      faces: flat,
      edges,
      blendEdges:
        edges.length > 0 || clickedFace === null ? edges : held.clickedEdges,
      awaited: shown && flat.length === 0 ? clicked : null,
      lost:
        shown &&
        clicked !== null &&
        clicked.mesh !== meshId &&
        flat.length === 0
          ? "unread"
          : held.lost,
    };
  }, [
    faces,
    live,
    liveEdges,
    overlay,
    shown,
    clicked,
    clickedFace,
    held.clickedEdges,
    held.lost,
    meshId,
    bodyFeatureId,
  ]);

  // Another body is on screen, or one was hidden: find the face again, or let
  // go of it. A round face, and one not read in time, cannot be found again.
  const lost =
    shown &&
    !editorOpen &&
    onScreen &&
    beforeId === null &&
    clickedFace === null &&
    (clicked !== null || live.length > 0) &&
    (live.length === 0 || overlay !== null);
  useEffect(() => {
    if (!lost) return;
    const [again] = faces;
    if (again === undefined) {
      const store = usePreselectStore.getState();
      const keys = new Set(live.map((one) => faceSignatureKey(one.signature)));
      const there = overlay?.faces.some(
        (face) =>
          isPickableFace(face) && keys.has(faceSignatureKey(face.signature)),
      );
      // Its body was hidden, or it was round and no sketch could lie on it.
      const known = clicked === null || store.clickedAnchorId !== null;
      if (there || clicked?.mesh === meshId || (known && live.length === 0))
        store.clear();
      else if (!known) store.lose("unread");
      else
        store.lose(
          isGone(live, store.clickedMadeBy, overlay) ? "gone" : "changed",
        );
    } else if (clicked !== null && meshId !== null)
      usePreselectStore
        .getState()
        .clickFace({ mesh: meshId, face: again.index });
  }, [lost, faces, live, overlay, clicked, meshId]);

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
      madeBy: face.feature_id ?? null,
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
    /** Something is remembered, even if the body on screen is still to say
     * whether it has it. */
    held:
      clicked !== null ||
      held.lost !== null ||
      live.length > 0 ||
      liveEdges.length > 0,
    selection,
    click,
    clear,
  };
}
