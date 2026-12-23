/**
 * THE SHADED BLEND PREVIEW (benchmark 2026-12, top-15 item 2): while Fillet or
 * Chamfer is open the viewport shows the body as the server really builds it,
 * as Fusion 360 and SolidWorks do, so a pick on the wrong edge is seen before
 * it is saved. The dialog publishes the size here, `useBlendPreview` asks the
 * server for the edge preview's selector at that size, and
 * `viewport/PreviewableBody` draws the answer. Picks never see it: they keep
 * resolving against the body before the feature.
 */
import { create } from "zustand";

import type { BlendPreviewResult } from "../api/blendPreview";
import type { BlendCorner, PreviewEdge } from "../api/edgePreview";

/** A built preview: the part's mesh with the blend in, and what it made. */
export interface BlendPreviewShown {
  /** The part it was built from: no other document may draw it. */
  partId: string;
  glb: ArrayBuffer;
  /** Face ordinal in `glb` -> the corner that face blends. */
  faces: ReadonlyMap<number, BlendCorner>;
}

export interface BlendPreviewFailure {
  message: string;
  /** The size that was asked for, mm, and whether it is what fails. */
  sizeMm?: number;
  sizeFit?: BlendPreviewResult["size_fit"];
  /** Each of `edges` builds alone; only together do they fail. */
  together?: boolean;
  /** `PreviewEdge.index` of each edge that fails; empty when not known. */
  edges: readonly number[];
}

export interface BlendPreviewState {
  /** The dialog's Preview box. Remembered for the session. */
  enabled: boolean;
  /** The size the open dialog carries, mm; null with no dialog or no number. */
  sizeMm: number | null;
  /** The last good preview, or null (the body before the feature is drawn). */
  shown: BlendPreviewShown | null;
  /** A newer preview has been asked for and has not answered. */
  updating: boolean;
  /** ... because the server is busy: it is being asked again. */
  busy: boolean;
  failure: BlendPreviewFailure | null;
  /**
   * The command was SAVED from this preview: hold it on screen until the part
   * itself has rebuilt (`saved`) and its own mesh is drawn (`rebuilt`), so
   * Create does not flash the body back to square.
   */
  landing: "saved" | "rebuilt" | null;
  setEnabled: (enabled: boolean) => void;
  setSize: (sizeMm: number | null) => void;
  setUpdating: () => void;
  setBusy: () => void;
  show: (shown: BlendPreviewShown) => void;
  fail: (failure: BlendPreviewFailure) => void;
  /** Nothing to preview: back to the plain body (unless a save is landing). */
  clear: () => void;
  /** `partId` saved what it previews. */
  land: (partId: string) => void;
  rebuilt: () => void;
  landed: () => void;
}

const STORAGE_KEY = "loft.blendPreview";

/** On unless this session turned it off. Storage can throw (blocked, full). */
function storedEnabled(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function storeEnabled(enabled: boolean): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // The store still remembers it until the tab reloads.
  }
}

const NOTHING = {
  shown: null,
  updating: false,
  busy: false,
  failure: null,
} as const;

export const useBlendPreviewStore = create<BlendPreviewState>((set, get) => ({
  enabled: storedEnabled(),
  sizeMm: null,
  landing: null,
  ...NOTHING,
  setEnabled: (enabled) => {
    storeEnabled(enabled);
    set({ enabled });
  },
  setSize: (sizeMm) => {
    if (get().sizeMm !== sizeMm) set({ sizeMm });
  },
  setUpdating: () => {
    const { updating, busy, landing } = get();
    if (!updating || busy || landing !== null)
      set({ updating: true, busy: false, landing: null });
  },
  setBusy: () => set({ busy: true }),
  show: (shown) => set({ ...NOTHING, shown }),
  // The body before the feature is what a failed blend leaves, so it is what
  // shows; a last good preview would be a picture of a different radius.
  fail: (failure) => set({ ...NOTHING, failure }),
  clear: () => {
    if (get().landing === null) set(NOTHING);
  },
  land: (partId) => {
    const { shown, updating } = get();
    // Only a picture of what was saved may stand in for it.
    if (shown?.partId === partId && !updating) set({ landing: "saved" });
  },
  rebuilt: () => {
    if (get().landing === "saved") set({ landing: "rebuilt" });
  },
  landed: () => {
    if (get().landing !== null) set({ ...NOTHING, landing: null });
  },
}));

/**
 * Which rows of the picked list a failure is about: positions in the pick
 * list, from the edges that failed. An edge a tangent chain reached blames
 * the pick it was reached from.
 */
export function failedPicks(
  failure: BlendPreviewFailure | null,
  edges: readonly PreviewEdge[],
): number[] {
  if (failure === null) return [];
  const failed = new Set(failure.edges);
  const picks = new Set<number>();
  for (const edge of edges) {
    if (failed.has(edge.index) && typeof edge.pick === "number") {
      picks.add(edge.pick);
    }
  }
  return [...picks].sort((a, b) => a - b);
}
