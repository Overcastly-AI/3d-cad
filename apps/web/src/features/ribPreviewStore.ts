/**
 * The live rib preview (RIB-WEB): the editor publishes the params it would
 * submit, `useRibPreview` asks the kernel for that rib, and the viewport draws
 * it. The last rib stays drawn until the next answer lands, so typing does not
 * blink; `settled` says whether `result` answers the current request.
 */
import { create } from "zustand";

import type { RibParams } from "../api/partTypes";
import type { RibPreviewResult } from "../api/ribPreview";

export interface RibPreviewState {
  /** What the open editor would submit, or null (nothing to preview). */
  request: RibParams | null;
  result: RibPreviewResult | null;
  settled: boolean;
  /** A preview that could not be fetched, in words. */
  failure: string | null;
  setRequest: (request: RibParams | null) => void;
  /** Publish the answer for `request`; one for an older request is dropped. */
  setResult: (request: RibParams, result: RibPreviewResult) => void;
  setFailure: (request: RibParams, failure: string) => void;
  /** The tree changed under the request: it has to be answered again. */
  unsettle: () => void;
  /**
   * The part is being left: drop its rib, and ask afresh if one is still open.
   * The new `request` object tells the editor its held Enter is over.
   */
  leave: () => void;
}

export const useRibPreviewStore = create<RibPreviewState>((set, get) => ({
  request: null,
  result: null,
  settled: false,
  failure: null,
  setRequest: (request) => {
    const before = get().request;
    if (JSON.stringify(before) === JSON.stringify(request)) return;
    set({
      request,
      settled: false,
      failure: null,
      ...(request === null ? { result: null } : {}),
    });
  },
  setResult: (request, result) => {
    if (get().request !== request) return;
    set({ result, settled: true, failure: null });
  },
  setFailure: (request, failure) => {
    if (get().request !== request) return;
    set({ result: null, settled: true, failure });
  },
  unsettle: () => {
    if (get().settled) set({ settled: false, failure: null });
  },
  leave: () => {
    const { request } = get();
    set({
      request: request === null ? null : { ...request },
      result: null,
      settled: false,
      failure: null,
    });
  },
}));
