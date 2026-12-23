// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PreviewEdge } from "../api/edgePreview";
import {
  type BlendPreviewShown,
  failedPicks,
  useBlendPreviewStore,
} from "./blendPreviewStore";

const SHOWN: BlendPreviewShown = {
  partId: "a",
  glb: new ArrayBuffer(4),
  faces: new Map(),
};
const store = () => useBlendPreviewStore.getState();

beforeEach(() => {
  window.sessionStorage.clear();
  useBlendPreviewStore.setState({
    enabled: true,
    sizeMm: null,
    shown: null,
    updating: false,
    busy: false,
    failure: null,
    landing: null,
  });
});

describe("blendPreviewStore", () => {
  it("keeps the last good preview while a new one is pending", () => {
    store().show(SHOWN);
    store().setUpdating();
    expect(store().shown).toBe(SHOWN);
    expect(store().updating).toBe(true);
  });

  it("goes back to the plain body when the blend fails", () => {
    store().show(SHOWN);
    store().fail({ message: "too large", edges: [4] });
    expect(store().shown).toBeNull();
    expect(store().updating).toBe(false);
  });

  it("holds a saved preview until the rebuilt body is drawn", () => {
    store().show(SHOWN);
    store().land("a");
    store().clear(); // the dialog closed
    expect(store().shown).toBe(SHOWN);
    store().rebuilt();
    expect(store().landing).toBe("rebuilt");
    store().landed();
    expect(store().shown).toBeNull();
  });

  it("does not hold a preview of some other value than was saved", () => {
    store().show(SHOWN);
    store().setUpdating();
    store().land("a");
    store().clear();
    expect(store().shown).toBeNull();
  });

  it("does not hold another part's preview", () => {
    store().show(SHOWN);
    store().land("b");
    expect(store().landing).toBeNull();
  });

  it("remembers the Preview box for the session", async () => {
    store().setEnabled(false);
    vi.resetModules();
    const reloaded = await import("./blendPreviewStore");
    expect(reloaded.useBlendPreviewStore.getState().enabled).toBe(false);
  });
});

describe("failedPicks", () => {
  const edge = (
    index: number,
    pick: number | null,
    is_pick = true,
  ): PreviewEdge => ({
    index,
    polyline: [],
    chained: !is_pick,
    corner: "convex",
    length_mm: 1,
    pick,
    is_pick,
  });

  it("blames the pick a failing tangent edge was reached from, once", () => {
    const edges = [edge(3, 0), edge(5, 1), edge(6, 1, false)];
    const failure = { message: "", edges: [5, 6] };
    expect(failedPicks(failure, edges)).toEqual([1]);
  });

  it("names no pick for a rule's edges, or with no failure", () => {
    expect(failedPicks({ message: "", edges: [3] }, [edge(3, null)])).toEqual(
      [],
    );
    expect(failedPicks(null, [edge(3, 0)])).toEqual([]);
  });
});
