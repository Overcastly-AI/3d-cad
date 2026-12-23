/**
 * The fillet/chamfer edge preview (FILLET-RULES): the editor publishes the
 * selector it would submit, PartPage fetches which edges that takes
 * (`useEdgePreview`), and the viewport draws them (`EdgePreviewLayer`) before
 * Apply, as Fusion 360 and SolidWorks light a rule's edges. The editor reads
 * the count and any warning back from here.
 */
import { create } from "zustand";

import type { EdgePreviewResult } from "../api/edgePreview";
import type { EdgeSelector } from "../api/partTypes";

export interface EdgePreviewRequest {
  edges: EdgeSelector;
  chamfer: boolean;
}

export interface EdgePreviewState {
  /** What the open editor would submit, or null (nothing to preview). */
  request: EdgePreviewRequest | null;
  /** The answer for `request`, or null while it loads / when there is none. */
  result: EdgePreviewResult | null;
  /** A failed fetch, in words. */
  error: string | null;
  setRequest: (request: EdgePreviewRequest | null) => void;
  setResult: (result: EdgePreviewResult | null) => void;
  setError: (error: string | null) => void;
}

export const useEdgePreviewStore = create<EdgePreviewState>((set, get) => ({
  request: null,
  result: null,
  error: null,
  setRequest: (request) => {
    const before = get().request;
    if (JSON.stringify(before) === JSON.stringify(request)) return;
    set({ request, result: null, error: null });
  },
  setResult: (result) => set({ result, error: null }),
  setError: (error) => set({ error, result: null }),
}));

/** A short count line for the dialog: "8 edges", "1 edge + 7 by tangency". */
export function previewCountLine(result: EdgePreviewResult): string {
  const named = result.edges.filter((edge) => !edge.chained).length;
  const chained = result.edges.length - named;
  const noun = named === 1 ? "edge" : "edges";
  return chained === 0
    ? `${named} ${noun}`
    : `${named} ${noun} + ${chained} by tangent chain`;
}
