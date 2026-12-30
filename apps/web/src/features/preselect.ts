/**
 * Pre-selection — what the cursor has already chosen, kept alive across the
 * command that consumes it (UI-W3).
 *
 * The founder's report: "placement face looks like a text box? Shouldn't it
 * know based on the face I select with the cursor?" It didn't. Every pick
 * session in this app was born and died inside one editor: you clicked a face,
 * the editor closed, the pick was gone, and the next command opened with an
 * empty reference and asked you to ARM a pick mode and click the same face
 * again. Fusion/Plasticity work the other way round — the selection is the
 * subject and the command applies to it — which is why they feel immediate.
 *
 * So a pick made ANYWHERE (the sketch-on-face picker, a datum slot, a hole's
 * placement face, the shell/draft face set, the fillet/chamfer edge set) is
 * remembered here, and every face/edge-consuming editor SEEDS from it on open.
 * Arming a pick is then what it should always have been: the way to CHANGE a
 * reference, not the only way to set one.
 *
 * Two rules keep it honest:
 *
 *  1. **A pre-selection belongs to the body it was taken from.** Every pick
 *     carries the body-affecting feature it was anchored to, and reads as EMPTY
 *     once that is no longer the tip of the body chain. Drill a hole and the
 *     face you picked it on may not exist any more; prefilling the next feature
 *     with a reference that cannot resolve would be worse than prefilling
 *     nothing. (Anchor, not tree version: adding a sketch or a datum bumps the
 *     version without touching the body, and a selection should survive that.)
 *     The anchor also survives a rebuild that moves the face, so a command never
 *     reads this store: it takes what `routes/part/useSelectedFaces` shows lit.
 *  2. **It is a suggestion, never a commitment.** Seeding fills a form field
 *     the user can still re-pick, and nothing is written until they submit.
 *  3. **A pick from a cancelled command is never a pre-selection**
 *     (SKETCH-PLANE-PICK). A pick made inside an open command is PROVISIONAL:
 *     no reader sees it, and it is dropped when the command ends without a
 *     save. Only the save settles it. Before this rule a face picked in a
 *     Shell that was then cancelled seated the next five New Sketches on an
 *     inner wall. Fusion clears the selection when a command is cancelled.
 *
 * Pure helpers live here (unit-tested without a DOM); the store is the bridge
 * between the in-canvas overlays and PartPage, exactly as the edge/face pick
 * stores are.
 */
import { create } from "zustand";

import type { EdgeSignature, PlanarFaceSignature } from "../api/parts";

/**
 * A pre-selected planar face: the full-precision stage-1 signature plus the
 * body-affecting feature whose body owns it (the `SubshapeRef` anchor). The
 * same pair the hole/datum editors already carry — one shape, not a third.
 */
export interface PreselectedFace {
  signature: PlanarFaceSignature;
  anchorId: string;
}

/**
 * A face clicked with no command open. A curved face has no signature, so the
 * click is kept as the face's number, which means something only in the mesh
 * it was clicked on.
 */
export interface ClickedFace {
  mesh: string;
  face: number;
}

/** What the pick data says about a clicked face, once it is here. */
export interface ClickedFaceFacts {
  /** The body-affecting feature it was picked on. */
  anchorId: string;
  /** Null for a curved face, which no command can take as a face yet. */
  signature: PlanarFaceSignature | null;
  /** The feature that made it, if the server says. */
  madeBy: string | null;
  edges: readonly EdgeSignature[];
}

/** The picks, as stored. Commands read `useSelectedFaces`, never this. */
export interface PreselectSelection {
  /** Faces picked in the viewport, in pick order (newest last). */
  faces: readonly PreselectedFace[];
  /** Edges picked in the viewport, in pick order (newest last). */
  edges: readonly EdgeSignature[];
  /** The body-affecting feature the edges were picked on, or null when none. */
  edgeAnchorId: string | null;
  /** The faces were picked in a command that has not been saved (rule 3). */
  facesProvisional: boolean;
  /** The edges were picked in a command that has not been saved (rule 3). */
  edgesProvisional: boolean;
  /** The face clicked with no command open. */
  clicked: ClickedFace | null;
  /** Its edges. Fillet and Chamfer take them; a command that takes single
   * edges (a flange, a pipe) does not, because no edge was picked. */
  clickedEdges: readonly EdgeSignature[];
  clickedAnchorId: string | null;
  clickedMadeBy: string | null;
  /** Why nothing is selected any more, when the part and not the user let go of
   * it. The next New sketch says so; anything else selected or opened forgets
   * it. */
  lost: LostFace | null;
}

/**
 * What became of a selected face: it is known to be gone; the body has no such
 * face now, so it changed; or the part changed before the face could be read.
 */
export type LostFace = "gone" | "changed" | "unread";

/** How a pick was made: inside a still-open command, or as a settled one. */
export interface RememberOptions {
  /** Picked inside an open command: unseen until that command saves. */
  provisional?: boolean;
}

export interface PreselectState extends PreselectSelection {
  /** Remember a face pick set (replaces — a pick session owns the selection). */
  rememberFaces: (
    faces: readonly PreselectedFace[],
    options?: RememberOptions,
  ) => void;
  /** Remember an edge pick set on one body anchor (replaces). */
  rememberEdges: (
    edges: readonly EdgeSignature[],
    anchorId: string | null,
    options?: RememberOptions,
  ) => void;
  /** Select a clicked face and nothing else. */
  clickFace: (clicked: ClickedFace) => void;
  /** The pick data of that click has arrived. */
  describeClicked: (clicked: ClickedFace, facts: ClickedFaceFacts) => void;
  /** The open command SAVED: its picks become a real pre-selection. */
  settle: () => void;
  /** The open command ended without a save: forget what it picked. */
  dropProvisional: () => void;
  /** The part let go of the selection. */
  lose: (why: LostFace) => void;
  /** Drop everything. */
  clear: () => void;
}

const EMPTY: PreselectSelection = {
  faces: [],
  edges: [],
  edgeAnchorId: null,
  facesProvisional: false,
  edgesProvisional: false,
  clicked: null,
  clickedEdges: [],
  clickedAnchorId: null,
  clickedMadeBy: null,
  lost: null,
};

export const usePreselectStore = create<PreselectState>((set, get) => ({
  ...EMPTY,
  rememberFaces: (faces, options = {}) =>
    set({
      lost: null,
      faces: [...faces],
      facesProvisional: options.provisional === true,
      clicked: null,
      clickedEdges: [],
      clickedAnchorId: null,
      clickedMadeBy: null,
    }),
  rememberEdges: (edges, anchorId, options = {}) =>
    set({
      lost: null,
      edges: [...edges],
      edgeAnchorId: anchorId,
      edgesProvisional: options.provisional === true,
    }),
  clickFace: (clicked) => set({ ...EMPTY, clicked }),
  describeClicked: (clicked, { anchorId, signature, madeBy, edges }) => {
    if (get().clicked !== clicked) return;
    set({
      faces: signature === null ? [] : [{ signature, anchorId }],
      facesProvisional: false,
      clickedEdges: edges,
      clickedAnchorId: anchorId,
      clickedMadeBy: madeBy,
    });
  },
  settle: () => set({ facesProvisional: false, edgesProvisional: false }),
  dropProvisional: () => {
    const state = get();
    if (state.lost !== null) set({ lost: null });
    if (state.facesProvisional) set({ faces: [], facesProvisional: false });
    if (state.edgesProvisional) {
      set({ edges: [], edgeAnchorId: null, edgesProvisional: false });
    }
  },
  lose: (lost) => set({ ...EMPTY, lost }),
  clear: () => set({ ...EMPTY }),
}));

/** What the face readers look at; an absent flag reads as settled. */
type FaceReading = Pick<PreselectSelection, "faces"> &
  Partial<Pick<PreselectSelection, "facesProvisional">>;

/** What the edge reader looks at; an absent flag reads as settled. */
type EdgeReading = Pick<PreselectSelection, "edges" | "edgeAnchorId"> &
  Partial<Pick<PreselectSelection, "edgesProvisional">>;

/**
 * The remembered faces that may still be on the body: those picked on the one
 * that is still the tip of the chain (rule 1 above). The body on screen has the
 * last word (`routes/part/useSelectedFaces`), and a command asks that.
 */
export function preselectedFaces(
  state: FaceReading,
  bodyFeatureId: string | null,
): readonly PreselectedFace[] {
  if (bodyFeatureId === null || state.facesProvisional === true) return [];
  return state.faces.filter((face) => face.anchorId === bodyFeatureId);
}

/** The edges picked on the body that is still the tip of the chain. */
export function preselectedEdges(
  state: EdgeReading,
  bodyFeatureId: string | null,
): readonly EdgeSignature[] {
  if (state.edgesProvisional === true) return [];
  if (bodyFeatureId === null || state.edgeAnchorId !== bodyFeatureId) return [];
  return state.edges;
}
