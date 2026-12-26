/**
 * Shell face-pick state (zustand) — the bridge between the ShellEditor (a
 * title-block strip in the HUD) and the in-canvas `ShellFaceOverlay`, which are
 * sibling subtrees that cannot pass props directly (the edge-pick store's
 * problem, for faces). The editor owns the thickness; THIS store owns the shared
 * selection: the pickable overlay, the picked-OPEN face signatures, and hover.
 * PartPage owns the network effect (fetch the overlay) and pushes it here.
 *
 * The picked set is keyed by full-precision `PlanarFaceSignature` (see
 * `./face`), not by transient overlay index, so it survives an overlay refetch
 * and seeds cleanly from a persisted `{kind:"faces"}` selector when editing.
 * Unlike the edge picker, an EMPTY set is a valid selection (a sealed hollow).
 */
import { create } from "zustand";

import type { OverlayResult } from "../api/measure";
import type { PlanarFaceSignature } from "../api/parts";
import { isPickableFace, toggleFace } from "./face";
import type { ClickedFace } from "./preselect";

export interface FacePickState {
  /** A shell editor is open — the overlay is shown + hittable. */
  active: boolean;
  /** Pickable geometry of the current body, or null until it loads. */
  overlay: OverlayResult | null;
  /** Overlay-fetch failure message (422 envelope), or null. */
  overlayError: string | null;
  /** The faces to leave OPEN, by full-precision signature (order = pick order). */
  picked: PlanarFaceSignature[];
  /**
   * A face clicked just before the command opened, whose pick data was not
   * here yet. It joins the set when the overlay arrives; until then an empty
   * set is not the user's answer.
   */
  awaited: ClickedFace | null;
  /** Overlay face index under the pointer / focus, or null. */
  hoverFace: number | null;

  /** Open a session, seeding it (edit → persisted refs; create → the selection). */
  open: (
    picked: readonly PlanarFaceSignature[],
    awaited?: ClickedFace | null,
  ) => void;
  /** Close the session and drop the overlay + picks. */
  close: () => void;
  setOverlay: (
    overlay: (OverlayResult & { meshId?: string | null }) | null,
  ) => void;
  setOverlayError: (message: string | null) => void;
  /** Toggle one face's signature in/out of the open set. */
  toggle: (signature: PlanarFaceSignature) => void;
  /** Drop every pick (back to a sealed hollow). */
  clearPicks: () => void;
  setHoverFace: (index: number | null) => void;
}

export const useFacePickStore = create<FacePickState>((set) => ({
  active: false,
  overlay: null,
  overlayError: null,
  picked: [],
  awaited: null,
  hoverFace: null,

  open: (picked, awaited = null) =>
    set({
      active: true,
      picked: [...picked],
      awaited,
      overlay: null,
      overlayError: null,
      hoverFace: null,
    }),
  close: () =>
    set({
      active: false,
      overlay: null,
      overlayError: null,
      picked: [],
      awaited: null,
      hoverFace: null,
    }),
  setOverlay: (overlay) =>
    set(({ awaited, picked }) => {
      if (overlay === null || awaited === null) {
        return { overlay, overlayError: null };
      }
      const face =
        overlay.meshId === awaited.mesh
          ? overlay.faces.find((one) => one.index === awaited.face)
          : undefined;
      return {
        overlay,
        overlayError: null,
        awaited: null,
        picked:
          face !== undefined && isPickableFace(face)
            ? [...picked, face.signature]
            : picked,
      };
    }),
  setOverlayError: (overlayError) =>
    set(
      overlayError === null
        ? { overlayError }
        : { overlayError, awaited: null },
    ),
  toggle: (signature) =>
    set((state) => ({ picked: toggleFace(state.picked, signature) })),
  clearPicks: () => set({ picked: [] }),
  setHoverFace: (hoverFace) => set({ hoverFace }),
}));
