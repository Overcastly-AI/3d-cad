/**
 * PartBrowser: what each row says, its menu, its keys, and moving a feature.
 * The rows are read by their accessible names, as a screen reader reads them.
 */
import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureTreeResponse,
} from "../../api/parts";
import { makeBuild } from "../../test/partBuildFixture";
import { computeBodies } from "../../features/bodies";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { randomTree, seeded } from "../../test/randomTree";
import { usePartViewStore } from "../../viewport/partView";
import { PartBrowser, type PartBrowserProps } from "./PartBrowser";

function sketch(id: string, name: string): FeatureResponse {
  return {
    id,
    name,
    part_id: "p1",
    order_index: 0,
    created_at: "2026-07-25T00:00:00Z",
    updated_at: "2026-07-25T00:00:00Z",
    rolled_back: false,
    feature: {
      type: "sketch",
      version: 1,
      params: {
        plane: { kind: "datum_plane", plane: "XY" },
        entities: [],
        constraints: [],
      },
    },
  };
}

function extrude(id: string, name: string): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 1,
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: "f1" },
        distance_mm: 10,
        operation: "add",
        direction: "normal",
        merge: true,
      },
    },
  };
}

function revolve(id: string, name: string): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 1,
    feature: {
      type: "revolve",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: "f1" },
        axis: { kind: "sketch_line", entity: "e1" },
        angle_deg: 360,
        direction: "normal",
        operation: "add",
        merge: true,
      },
    },
  };
}

function hole(id: string, name: string): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 1,
    feature: {
      type: "hole",
      version: 1,
      params: {
        face: {
          kind: "subshape",
          feature_id: "f2",
          subshape_type: "face",
          selector: {
            selector_version: 1,
            signature: {
              subshape_type: "face",
              surface: "plane",
              area_mm2: 100,
              centroid: { x: 5, y: 5, z: 10 },
              normal: { x: 0, y: 0, z: 1 },
            },
          },
        },
        position: { x: 5, y: 5, z: 10 },
        diameter_mm: 8,
        depth: { kind: "through_all" },
      },
    },
  };
}

/**
 * The SAME hole, tapped. A tapped hole's solid is byte-identical to its bore
 * (the thread is a cosmetic callout), so the tree row is the ONLY place the
 * designation can appear — that is what the badge assertions below defend.
 */
function tappedHole(id: string, name: string): FeatureResponse {
  const base = hole(id, name);
  const feature = base.feature;
  if (feature.type !== "hole") throw new Error("expected a hole feature");
  return {
    ...base,
    feature: {
      ...feature,
      params: {
        ...feature.params,
        diameter_mm: 8.5,
        thread: {
          standard: "iso_metric",
          nominal_diameter_mm: 10,
          pitch_mm: 1.5,
        },
      },
    },
  };
}

/**
 * An ALL-EDGES fillet — the predicate selector, which references nothing at
 * all. That is what makes it the honest subject of the reorder cases: it can
 * legally sit anywhere after a body exists, so a move that fails is the drop
 * rule speaking, not the fixture.
 */
function fillet(id: string, name: string): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 3,
    feature: {
      type: "fillet",
      version: 1,
      params: { edges: { kind: "all_edges" }, radius_mm: 1 },
    },
  };
}

function tree(features: FeatureResponse[]): FeatureTreeResponse {
  return {
    part_id: "p1",
    tree_version: 1,
    features,
    rollback_feature_id: null,
    can_undo: false,
    can_redo: false,
  };
}

function failing(
  featureId: string,
  code: string,
  message = "kernel says no",
): EvaluateTreeResult {
  return {
    part_id: "p1",
    tree_version: 1,
    last_good_feature_id: null,
    mesh_glb_id: null,
    properties: null,
    features: [
      { feature_id: featureId, status: "error", error: { code, message } },
    ],
  };
}

type Extra = Partial<PartBrowserProps>;

/** The browser over the REAL build derivation, so facts and rows agree. */
function renderPanel(
  features: FeatureResponse[],
  evaluation: EvaluateTreeResult | undefined,
  extra: Extra = {},
  rollbackId: string | null = null,
) {
  const built = { ...tree(features), rollback_feature_id: rollbackId };
  const props: PartBrowserProps = {
    partName: "Bracket",
    tree: built,
    treeError: null,
    evaluation,
    build: makeBuild({ tree: built, evaluation }),
    bodies: computeBodies(features),
    selectedFeatureId: null,
    renamingKey: null,
    onSelectFeature: vi.fn(),
    onEditFeature: vi.fn(),
    onDeleteFeature: vi.fn(),
    onSelectBody: vi.fn(),
    onEditBody: vi.fn(),
    onFeatureMenu: vi.fn(),
    onBodyMenu: vi.fn(),
    onOriginMenu: vi.fn(),
    onGroupMenu: vi.fn(),
    onRename: vi.fn(),
    onCancelRename: vi.fn(),
    onRenameFeature: vi.fn(),
    onRenameBody: vi.fn(),
    ...extra,
  };
  const view = render(<PartBrowser {...props} />);
  return {
    ...view,
    props,
    update: (next: Extra) =>
      view.rerender(<PartBrowser {...props} {...next} />),
  };
}

const row = (name: RegExp | string) => screen.getByRole("treeitem", { name });

beforeEach(() => {
  usePartBrowserStore.setState({
    partId: null,
    open: new Map(),
    query: "",
    filter: "all",
    usersOf: null,
    pickedBody: null,
    focusRequest: null,
  });
  usePartViewStore.getState().setSubject("other");
  usePartViewStore.getState().setSubject("p1");
  usePartViewStore.getState().setPartitioned(true);
});

describe("PartBrowser rebuild errors", () => {
  it("gives an extrude EXTRUDE advice for an open profile, not revolve advice", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")],
      failing("f2", "profile_not_closed"),
    );
    const row = screen.getByTestId("feature-error-1");
    expect(row).toHaveTextContent("closed region to extrude");
    // The revolve idiom (a construction centerline) must not leak across.
    expect(row).not.toHaveTextContent("centerline");
  });

  it("gives a revolve the axis idiom for the SAME error code", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), revolve("f2", "Revolve 1")],
      failing("f2", "profile_not_closed"),
    );
    const row = screen.getByTestId("feature-error-1");
    expect(row).toHaveTextContent("closed region to revolve");
    expect(row).toHaveTextContent("centerline");
  });

  it("keeps the raw code out of the text, on the row's data-error-code", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")],
      failing("f2", "profile_not_closed"),
    );
    const row = screen.getByTestId("feature-error-1");
    expect(row).toHaveAttribute("data-error-code", "profile_not_closed");
    expect(row).not.toHaveTextContent("profile_not_closed");
  });

  it("falls back to the server's own message for an unmapped code", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")],
      failing("f2", "some_new_kernel_code", "OCCT bailed out at edge 7."),
    );
    expect(screen.getByTestId("feature-error-1")).toHaveTextContent(
      "OCCT bailed out at edge 7.",
    );
  });

  it("announces the failure to assistive tech", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")],
      failing("f2", "profile_not_closed"),
    );
    expect(screen.getByTestId("feature-error-1")).toHaveAttribute(
      "role",
      "alert",
    );
  });

  it("offers the re-pick repair for a hole whose face reference is lost", () => {
    const onRepickFace = vi.fn();
    const { unmount } = renderPanel(
      [sketch("f1", "Sketch 1"), hole("f3", "Hole 1")],
      failing("f3", "subshape_unresolved", "Pick the face again."),
      { repairs: { onRepickFace } },
    );
    expect(screen.getByTestId("feature-error-1")).toHaveTextContent(
      "Pick the face again.",
    );
    fireEvent.click(screen.getByTestId("feature-repick-face-1"));
    expect(onRepickFace).toHaveBeenCalledTimes(1);
    unmount();

    // A different failure on the same feature offers no face repair — a button
    // that cannot fix anything is chrome that only decorates (mandate 3a).
    renderPanel(
      [sketch("f1", "Sketch 1"), hole("f3", "Hole 1")],
      failing("f3", "hole_too_deep"),
      { repairs: { onRepickFace } },
    );
    expect(
      screen.queryByTestId("feature-repick-face-1"),
    ).not.toBeInTheDocument();
  });

  it("shows no error row for a healthy tree", () => {
    renderPanel([sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")], {
      part_id: "p1",
      tree_version: 1,
      last_good_feature_id: "f2",
      mesh_glb_id: "sha256:abc",
      properties: null,
      features: [
        { feature_id: "f1", status: "ok" },
        { feature_id: "f2", status: "ok" },
      ],
    });
    expect(screen.queryByTestId("feature-error-1")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("humanises hole_thread_unsupported without leaking the kernel sentence", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), tappedHole("f2", "Hole1")],
      failing(
        "f2",
        "hole_thread_unsupported",
        "M7x1 is not an ISO 261 combination",
      ),
    );
    const row = screen.getByTestId("feature-error-1");
    // The code is on the row for tests and support, never in its text...
    expect(row).toHaveAttribute("data-error-code", "hole_thread_unsupported");
    expect(row).not.toHaveTextContent("hole_thread_unsupported");
    // ...and the copy points at the control that fixes it.
    expect(row).toHaveTextContent("choose a listed size and pitch");
    expect(row).not.toHaveTextContent("ISO 261 combination");
  });

  it("humanises hole_thread_mismatch and names the tap drill as the fix", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), tappedHole("f2", "Hole1")],
      failing(
        "f2",
        "hole_thread_mismatch",
        "A M10x1.5 thread cannot be tapped in a 20mm bore",
      ),
    );
    const row = screen.getByTestId("feature-error-1");
    expect(row).toHaveAttribute("data-error-code", "hole_thread_mismatch");
    expect(row).toHaveTextContent("tap drill");
    expect(row).not.toHaveTextContent("cannot be tapped in a 20mm bore");
  });

  it("offers the sketch when that is where the cure is", () => {
    const { props } = renderPanel(
      [sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")],
      failing("f2", "profile_not_closed"),
    );
    fireEvent.click(screen.getByTestId("feature-edit-sketch-1"));
    expect(props.onEditFeature).toHaveBeenCalledWith(
      expect.objectContaining({ id: "f1" }),
    );
  });
});

describe("PartBrowser rows", () => {
  const solved = (...ids: string[]): EvaluateTreeResult => ({
    part_id: "p1",
    tree_version: 1,
    last_good_feature_id: ids.at(-1) ?? null,
    mesh_glb_id: "sha256:abc",
    properties: null,
    features: ids.map((id) => ({ feature_id: id, status: "ok" as const })),
  });
  const part = () => [
    sketch("f1", "Base sketch"),
    extrude("f2", "Base"),
    fillet("f4", "Rounds"),
  ];

  it("starts with Origin closed, Bodies and Features open, sketches folded", () => {
    renderPanel(part(), solved("f1", "f2", "f4"));
    expect(row("Origin")).toHaveAttribute("aria-expanded", "false");
    expect(row("Bodies, 1")).toHaveAttribute("aria-expanded", "true");
    expect(row("Features, 2")).toHaveAttribute("aria-expanded", "true");
    expect(row("Base, extrude")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("treeitem", { name: /Base sketch/ })).toBeNull();
    fireEvent.click(screen.getByTestId("feature-unfold-1"));
    expect(row(/^Base sketch, sketch/)).toHaveAttribute("aria-level", "3");
  });

  it("says nothing about a feature that built", () => {
    renderPanel(part(), solved("f1", "f2", "f4"));
    expect(screen.getByTestId("feature-select-1").textContent).toBe("Base");
  });

  it("keeps a sketch used twice on its own row, with the count", () => {
    renderPanel(
      [sketch("f1", "Layout"), extrude("f2", "Boss"), extrude("f3", "Pocket")],
      solved("f1", "f2", "f3"),
    );
    expect(row(/^Layout, sketch, 2 features use it/)).toHaveAttribute(
      "aria-level",
      "2",
    );
    expect(screen.getByTestId("feature-users-0")).toHaveTextContent("2");
    expect(row("Boss, extrude")).not.toHaveAttribute("aria-expanded");
  });

  it("marks an unused sketch", () => {
    renderPanel([sketch("f1", "Spare")], solved("f1"));
    expect(row(/^Spare, sketch, nothing uses it/)).toBeVisible();
    expect(screen.getByTestId("feature-users-0")).toHaveTextContent("0");
  });

  it("reads rolled back and suppressed", () => {
    const features = part();
    features[1]!.feature.suppressed = true;
    renderPanel(features, solved("f1"), {}, "f2");
    expect(row("Base, extrude, suppressed")).toHaveTextContent("Suppressed");
    expect(row("Rounds, fillet, rolled back")).toBeVisible();
    expect(screen.getByTestId("browser-rolled-back")).toHaveTextContent(
      "Rolled back",
    );
  });

  it("opens a feature whose own sketch failed, so the reason is on screen", () => {
    renderPanel(part(), failing("f1", "sketch_over_constrained", "Too many."));
    expect(row(/^Base sketch, sketch.*failed$/)).toBeVisible();
    expect(screen.getByTestId("feature-error-0")).toHaveTextContent(
      "Too many.",
    );
  });

  it("selects on a click and edits on a double-click, Enter or a tap", () => {
    const { props } = renderPanel(part(), solved("f1", "f2", "f4"));
    const base = row("Base, extrude");
    fireEvent.click(base, { detail: 1 });
    expect(props.onSelectFeature).toHaveBeenCalledTimes(1);
    expect(props.onEditFeature).not.toHaveBeenCalled();
    fireEvent.doubleClick(base);
    fireEvent.keyDown(base, { key: "Enter" });
    expect(props.onEditFeature).toHaveBeenCalledTimes(2);
  });

  it("selects a body without opening the feature that made it", () => {
    const { props } = renderPanel(part(), solved("f1", "f2", "f4"));
    fireEvent.click(screen.getByTestId("body-select-0"), { detail: 1 });
    expect(props.onSelectBody).toHaveBeenCalledTimes(1);
    expect(props.onEditBody).not.toHaveBeenCalled();
  });

  it("marks what the open command changes without calling it selected", () => {
    renderPanel(part(), solved("f1", "f2", "f4"), {
      scopedFeatureIds: ["f2"],
    });
    expect(row("Base, extrude, in this command")).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("marks what made the face selected in the 3D view, and brings it out", () => {
    usePartBrowserStore.getState().setOpen("group:features", false);
    renderPanel(part(), solved("f1", "f2", "f4"), { faceMakerId: "f2" });
    expect(row("Base, extrude, made the selected face")).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("lights the picked body and not also its feature", () => {
    usePartBrowserStore.setState({
      pickedBody: { key: "body:f2", featureId: "f2" },
    });
    renderPanel(part(), solved("f1", "f2", "f4"), { selectedFeatureId: "f2" });
    expect(row(/^Body 1/)).toHaveAttribute("aria-selected", "true");
    expect(row("Base, extrude")).toHaveAttribute("aria-selected", "false");
  });

  it("opens a row's menu under a finger held for half a second", () => {
    vi.useFakeTimers();
    try {
      const { props } = renderPanel(part(), solved("f1", "f2", "f4"));
      const finger = { pointerId: 1, pointerType: "touch", isPrimary: true };
      const press = (ms: number) => {
        fireEvent.pointerDown(row("Base, extrude"), finger);
        act(() => void vi.advanceTimersByTime(ms));
        fireEvent.pointerUp(row("Base, extrude"), finger);
        fireEvent.click(row("Base, extrude"), { detail: 1 });
      };
      press(400);
      expect(props.onFeatureMenu).not.toHaveBeenCalled();
      expect(props.onSelectFeature).toHaveBeenCalledTimes(1);
      press(600);
      // The click of lifting that finger is not a press on the row.
      expect(props.onSelectFeature).toHaveBeenCalledTimes(1);
      expect(props.onFeatureMenu).toHaveBeenCalledTimes(1);
      expect(vi.mocked(props.onFeatureMenu).mock.lastCall?.[1].touch).toBe(
        true,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens each kind of row's menu on a right-click and from its button", () => {
    const { props } = renderPanel(part(), solved("f1", "f2", "f4"));
    fireEvent.contextMenu(row("Base, extrude"), { clientX: 40, clientY: 50 });
    expect(props.onFeatureMenu).toHaveBeenCalledWith(
      expect.objectContaining({ id: "f2" }),
      { x: 40, y: 50 },
      { up: undefined, down: undefined },
    );
    fireEvent.click(within(row("Base, extrude")).getByTestId("row-menu"));
    expect(props.onFeatureMenu).toHaveBeenCalledTimes(2);
    fireEvent.contextMenu(row(/^Body 1/));
    fireEvent.contextMenu(row("Features, 2"));
    expect(props.onBodyMenu).toHaveBeenCalledTimes(1);
    expect(props.onGroupMenu).toHaveBeenCalledWith("features", {
      x: 0,
      y: 0,
    });
    // A right-click selects nothing.
    expect(props.onSelectFeature).not.toHaveBeenCalled();
  });

  it("keeps the eye of a hidden body in view and hides on a click", () => {
    renderPanel(part(), solved("f1", "f2", "f4"));
    const eye = screen.getByTestId("body-visibility-0");
    expect(eye).toHaveAccessibleName("Hide Body 1");
    fireEvent.click(eye);
    expect(eye).toHaveAccessibleName("Show Body 1");
    expect(row(/^Body 1.*hidden$/)).toBeVisible();
  });

  it("renames in place: Enter keeps it once, Escape drops it", () => {
    const { props } = renderPanel(part(), solved("f1", "f2", "f4"), {
      renamingKey: "feature:f2",
    });
    const field = screen.getByTestId("feature-rename-1");
    fireEvent.change(field, { target: { value: "Plate" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(props.onRenameFeature).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "f2" }),
      "Plate",
      "Base",
    );
    fireEvent.keyDown(field, { key: "Escape" });
    expect(props.onRenameFeature).toHaveBeenCalledTimes(1);
    expect(props.onCancelRename).toHaveBeenCalled();
  });

  it("finds by name or kind, and shows where a sketch found is", () => {
    renderPanel(part(), solved("f1", "f2", "f4"));
    act(() => usePartBrowserStore.getState().setQuery("fillet"));
    expect(row("Rounds, fillet")).toBeVisible();
    expect(screen.queryByRole("treeitem", { name: /^Base/ })).toBeNull();
    act(() => usePartBrowserStore.getState().setQuery("base sk"));
    expect(row("Base, extrude")).toBeVisible();
    expect(row(/^Base sketch/)).toBeVisible();
    act(() => usePartBrowserStore.getState().setQuery("zzz"));
    expect(screen.getByTestId("browser-nothing-found")).toHaveTextContent(
      "Nothing matches “zzz”.",
    );
  });

  it("filters to what did not build", () => {
    renderPanel(part(), failing("f4", "fillet_failed", "Too big."));
    act(() => usePartBrowserStore.getState().setFilter("wrong"));
    expect(screen.getAllByRole("treeitem").map((r) => r.ariaLabel)).toEqual([
      "Features, 2",
      "Rounds, fillet, failed",
    ]);
  });
});

describe("PartBrowser keyboard", () => {
  const features = () => [
    sketch("f1", "Base sketch"),
    extrude("f2", "Base"),
    fillet("f4", "Rounds"),
  ];
  const at = () => document.activeElement?.getAttribute("aria-label");
  const press = (key: string, init: object = {}) =>
    fireEvent.keyDown(document.activeElement!, { key, ...init });

  it("is one Tab stop, on the selected row", () => {
    renderPanel(features(), undefined, { selectedFeatureId: "f4" });
    const stops = screen
      .getAllByRole("treeitem")
      .filter((item) => item.tabIndex === 0);
    expect(stops.map((item) => item.ariaLabel)).toEqual(["Rounds, fillet"]);
    expect(
      within(screen.getByRole("tree"))
        .getAllByRole("button", { hidden: true })
        .every((button) => button.tabIndex === -1),
    ).toBe(true);
  });

  it("walks, opens and closes with the arrows", () => {
    renderPanel(features(), undefined);
    act(() => row("Origin").focus());
    press("ArrowDown");
    expect(at()).toBe("Bodies, 1");
    press("ArrowLeft");
    expect(row("Bodies, 1")).toHaveAttribute("aria-expanded", "false");
    press("ArrowDown");
    press("ArrowDown");
    expect(at()).toBe("Base, extrude");
    press("ArrowRight");
    press("ArrowRight");
    expect(at()).toMatch(/^Base sketch/);
    press("ArrowLeft");
    expect(at()).toBe("Base, extrude");
    press("End");
    expect(at()).toBe("Rounds, fillet");
    press("Home");
    expect(at()).toBe("Origin");
  });

  it("jumps to a typed name, but only once the keyboard came here", () => {
    renderPanel(features(), undefined);
    act(() => row("Origin").focus());
    // After a click a letter is a command: it must reach the window.
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    press("r");
    expect(at()).toBe("Origin");
    expect(heard).toHaveBeenCalledTimes(1);
    press("ArrowDown");
    press("r");
    expect(at()).toBe("Rounds, fillet");
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", heard);
  });

  it("renames, deletes, hides and opens the menu", () => {
    const { props } = renderPanel(features(), undefined, {
      selectedFeatureId: "f4",
    });
    act(() => row("Rounds, fillet").focus());
    press("F2");
    expect(props.onRename).toHaveBeenCalledWith("feature:f4");
    press("Delete");
    expect(props.onDeleteFeature).toHaveBeenCalledWith(
      expect.objectContaining({ id: "f4" }),
    );
    press("F10", { shiftKey: true });
    expect(props.onFeatureMenu).toHaveBeenCalledTimes(1);
    press("Home");
    press("ArrowDown");
    press("ArrowDown");
    press("v");
    expect(row(/^Body 1.*hidden$/)).toBeVisible();
  });

  it("keys act on the lit row, wherever the keyboard is", () => {
    const { props } = renderPanel(features(), undefined, {
      selectedFeatureId: "f4",
    });
    act(() => row(/^Body 1/).focus());
    press("F2");
    expect(props.onRename).toHaveBeenCalledExactlyOnceWith("feature:f4");
    press("Delete");
    expect(props.onDeleteFeature).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "f4" }),
    );
  });

  it("with nothing lit, Delete and F2 do nothing", () => {
    const { props } = renderPanel(features(), undefined, {
      selectedFeatureId: null,
    });
    act(() => row("Rounds, fillet").focus());
    press("F2");
    press("Delete");
    expect(props.onRename).not.toHaveBeenCalled();
    expect(props.onDeleteFeature).not.toHaveBeenCalled();
  });
});

/**
 * A row that was not built says which failed feature it waits for (AUDIT-PRODUCT
 * N3), and a row that did not need that one says nothing.
 */
describe("PartBrowser skipped rows", () => {
  const bracket = () => [
    sketch("f1", "Base profile"),
    extrude("f2", "Base extrude"),
    hole("f3", "Hole 1"),
    extrude("f4", "Dowel hole"),
    extrude("f5", "Corner fillets R8"),
  ];

  const stranded = (): EvaluateTreeResult => ({
    part_id: "p1",
    tree_version: 1,
    last_good_feature_id: "f2",
    mesh_glb_id: "sha256:abc",
    properties: null,
    features: [
      { feature_id: "f1", status: "ok" },
      { feature_id: "f2", status: "ok" },
      {
        feature_id: "f3",
        status: "error",
        error: {
          code: "hole_off_body",
          message: "The hole removed no material",
        },
      },
      { feature_id: "f4", status: "ok" },
      {
        feature_id: "f5",
        status: "skipped",
        error: {
          code: "waiting_for_feature",
          message: "This feature uses a feature that failed.",
          upstream_feature_id: "f3",
        },
      },
    ],
  });

  it("names the failed feature on a row that waits for it, and on no other", () => {
    renderPanel(bracket(), stranded());
    const rows = screen.getAllByTestId("feature-row");
    expect(rows[4]).toHaveAttribute("data-blocked-by", "f3");
    expect(row(/^Corner fillets R8.*waiting for Hole 1$/)).toHaveTextContent(
      "Waiting",
    );
    // The independent one built, and says nothing.
    expect(rows[3]).not.toHaveAttribute("data-blocked-by");
    expect(screen.queryByTestId("feature-waiting-3")).toBeNull();
  });

  it("names an earlier failure that may be why a feature failed itself", () => {
    const evaluation = stranded();
    evaluation.features[4] = {
      feature_id: "f5",
      status: "error",
      error: {
        code: "cut_removed_nothing",
        message: "The cut misses the body.",
        upstream_feature_id: "f3",
      },
    };
    // Two failures: the pinned notice cannot say who waits for which.
    evaluation.features[3] = {
      feature_id: "f4",
      status: "skipped",
      error: {
        code: "waiting_for_feature",
        message: "This feature uses a feature that failed.",
        upstream_feature_id: "f3",
      },
    };
    renderPanel(bracket(), evaluation);
    expect(screen.getByTestId("feature-suspect-4")).toHaveTextContent(
      "It may be because Hole 1 failed. Fix that one first.",
    );
    expect(screen.getByTestId("feature-dependents-note")).toHaveTextContent(
      "1 feature waits for this one. Features that do not need it were built.",
    );
  });

  it("does not blame a failure for a row the user suppressed", () => {
    renderPanel([sketch("f1", "Sketch 1"), extrude("f2", "Extrude 1")], {
      part_id: "p1",
      tree_version: 1,
      last_good_feature_id: "f1",
      mesh_glb_id: null,
      properties: null,
      features: [
        { feature_id: "f1", status: "ok" },
        { feature_id: "f2", status: "suppressed" },
      ],
    });
    expect(screen.getAllByTestId("feature-row").at(0)).not.toHaveAttribute(
      "data-blocked-by",
    );
    expect(row("Extrude 1, extrude, suppressed")).toBeVisible();
  });
});

describe("PartBrowser row badge", () => {
  it("carries the designation for a TAPPED hole — the only place it is visible", () => {
    renderPanel(
      [sketch("f1", "Sketch 1"), tappedHole("f2", "Hole1")],
      undefined,
    );
    const row = screen.getAllByTestId("feature-row")[1]!;
    expect(row).toHaveTextContent("M10x1.5");
  });

  it("says only 'hole' for an untapped one (no phantom callout)", () => {
    renderPanel([sketch("f1", "Sketch 1"), hole("f2", "Hole1")], undefined);
    expect(row("Hole1, hole")).toBeVisible();
    expect(screen.queryByText(/M\d/)).toBeNull();
  });
});

describe("PartBrowser origin", () => {
  const ORIGIN = [
    ["origin-plane-XY", "Show XY plane"],
    ["origin-plane-XZ", "Show XZ plane"],
    ["origin-plane-YZ", "Show YZ plane"],
    ["origin-axis-X", "Show X axis"],
    ["origin-axis-Y", "Show Y axis"],
    ["origin-axis-Z", "Show Z axis"],
  ] as const;

  beforeEach(() =>
    usePartBrowserStore.getState().setOpen("group:origin", true),
  );

  it("keeps all six datums as named, pressable toggles", () => {
    renderPanel([sketch("f1", "Sketch 1")], undefined);
    for (const [testId, name] of ORIGIN) {
      const cell = screen.getByTestId(testId);
      expect(cell).toHaveAttribute("aria-pressed", "false");
      expect(cell).toHaveAccessibleName(name);
    }
    expect(
      within(screen.getByTestId("origin-list")).getAllByRole("treeitem"),
    ).toHaveLength(6);
  });

  it("draws a datum when its cell is pressed, and says so", () => {
    renderPanel([sketch("f1", "Sketch 1")], undefined);
    const cell = screen.getByTestId("origin-plane-XZ");
    fireEvent.click(cell);
    expect(cell).toHaveAttribute("aria-pressed", "true");
    expect(cell).toHaveAccessibleName("Hide XZ plane");
    fireEvent.click(cell);
    expect(cell).toHaveAttribute("aria-pressed", "false");
  });
});

describe("PartBrowser, what a search leaves out", () => {
  const base = () => [
    sketch("f1", "Sketch1"),
    extrude("f2", "Extrude1"),
    fillet("f4", "Fillet1"),
  ];

  it("lists everything again when the feature it was about is gone", () => {
    const { update } = renderPanel(base(), undefined);
    act(() => usePartBrowserStore.getState().showUsersOf("f4"));
    expect(screen.queryByRole("treeitem", { name: /^Extrude1/ })).toBeNull();
    update({ tree: tree(base().slice(0, 2)) });
    expect(usePartBrowserStore.getState().usersOf).toBeNull();
    expect(row(/^Extrude1/)).toBeInTheDocument();
  });

  it("brings a row back before it is renamed", () => {
    const { update } = renderPanel(base(), undefined, {
      selectedFeatureId: "f4",
    });
    act(() => usePartBrowserStore.getState().setQuery("extrude"));
    expect(screen.queryByRole("treeitem", { name: /^Fillet1/ })).toBeNull();
    update({ selectedFeatureId: "f4", renamingKey: "feature:f4" });
    expect(usePartBrowserStore.getState().query).toBe("");
    expect(screen.getByTestId("feature-rename-2")).toBeVisible();
    expect(screen.getByTestId("feature-rename-2")).toHaveFocus();
  });

  it("keeps the search when it lists the row being renamed", () => {
    const { update } = renderPanel(base(), undefined, {
      selectedFeatureId: "f4",
    });
    act(() => usePartBrowserStore.getState().setQuery("fillet"));
    update({ selectedFeatureId: "f4", renamingKey: "feature:f4" });
    expect(usePartBrowserStore.getState().query).toBe("fillet");
    expect(screen.getByTestId("feature-rename-2")).toHaveFocus();
  });

  it("opens the feature a sketch is folded under before renaming it", () => {
    const { update } = renderPanel(base(), undefined, {
      selectedFeatureId: "f1",
    });
    act(() => usePartBrowserStore.getState().setOpen("feature:f2", false));
    update({ selectedFeatureId: "f1", renamingKey: "feature:f1" });
    expect(screen.getByTestId("feature-rename-0")).toBeVisible();
    expect(screen.getByTestId("feature-rename-0")).toHaveFocus();
  });
});

describe("PartBrowser reorder", () => {
  // jsdom implements pointer EVENTS but not pointer CAPTURE, which the drag
  // relies on so the gesture survives the pointer leaving the row. It is
  // an environment gap, not an app branch — stubbed here rather than guarded in
  // the component, where the guard would exist only for the test.
  beforeAll(() => {
    Element.prototype.setPointerCapture ??= () => undefined;
    Element.prototype.releasePointerCapture ??= () => undefined;
  });

  const rows = () => [
    sketch("f1", "Sketch1"),
    extrude("f2", "Extrude1"),
    hole("f3", "Hole1"),
    fillet("f4", "Fillet1"),
  ];

  it("Alt+ArrowUp sends the FULL permutation with the row moved up one", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f4" });
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    expect(onReorder).toHaveBeenCalledWith(["f1", "f2", "f4", "f3"]);
  });

  it("Alt+ArrowDown moves the lit row, whichever has the keyboard", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f3" });
    fireEvent.keyDown(screen.getByTestId("feature-select-3"), {
      key: "ArrowDown",
      altKey: true,
    });
    expect(onReorder).toHaveBeenCalledWith(["f1", "f2", "f4", "f3"]);
  });

  it("refuses a seat above a reference WITHOUT sending it, and names the pair", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f3" });
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    expect(onReorder).not.toHaveBeenCalled();
    const refusal = screen.getByTestId("reorder-refusal");
    expect(refusal).toHaveTextContent(
      "Hole1 is built on Extrude1, so Extrude1 has to stay above it.",
    );
    // Reachable by the keyboard alone — not a hover-only tooltip.
    expect(refusal).toHaveAttribute("tabindex", "0");
    expect(refusal).toHaveAccessibleName(/Extrude1/);
  });

  it("offers no repair when the only legal seat is the one it started in", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f3" });
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    expect(screen.queryByTestId("reorder-repair")).toBeNull();
    // A refusal with no repair still has an exit.
    fireEvent.click(screen.getByTestId("reorder-refusal-dismiss"));
    expect(screen.queryByTestId("reorder-refusal")).toBeNull();
  });

  /**
   * Give the rows real bands. jsdom hands every element a zero rect, and the
   * seat is computed from where the pointer is against those bands — so the
   * drag cases are only meaningful once the list has a geometry to aim at.
   */
  const ROW_HEIGHT = 26;
  function layOutRows(): void {
    for (const row of screen.getAllByTestId(/^feature-select-/)) {
      const index = Number(row.dataset["testid"]?.split("-").at(-1));
      const top = index * ROW_HEIGHT;
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
        top,
        bottom: top + ROW_HEIGHT,
        left: 0,
        right: 200,
        width: 200,
        height: ROW_HEIGHT,
        x: 0,
        y: top,
        toJSON: () => ({}),
      } as DOMRect);
    }
  }
  /** The vertical middle of row `index`, in the stubbed layout. */
  const midOf = (index: number) => index * ROW_HEIGHT + ROW_HEIGHT / 2;

  it("paints a LEGAL seat while dragging, and commits it on release", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f4" });
    layOutRows();
    const grip = screen.getByTestId("feature-select-3");
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientY: midOf(3) });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: midOf(2) });
    const seat = screen.getByTestId("reorder-seat");
    expect(seat).toHaveAttribute("data-legal", "true");
    expect(seat).not.toHaveTextContent("built on");
    fireEvent.pointerUp(grip, { pointerId: 1 });
    expect(onReorder).toHaveBeenCalledWith(["f1", "f2", "f4", "f3"]);
  });

  it("marks an ILLEGAL seat and states the reason ON it, before release", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f3" });
    layOutRows();
    const grip = screen.getByTestId("feature-select-2");
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientY: midOf(2) });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: midOf(1) });
    const seat = screen.getByTestId("reorder-seat");
    expect(seat).not.toHaveAttribute("data-legal");
    expect(seat).toHaveTextContent(
      "Hole1 is built on Extrude1, so Extrude1 has to stay above it.",
    );
    fireEvent.pointerUp(grip, { pointerId: 1 });
    expect(onReorder).not.toHaveBeenCalled();
  });

  // Coming back to the tab reads the part again, in the middle of a drag.
  describe("when the list changes under a drag", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) =>
      fillet(id, id.toUpperCase()),
    ) as [FeatureResponse, FeatureResponse, FeatureResponse, FeatureResponse];
    const added = fillet("new", "NEW");
    /** Drag C to row *to* of A B C D, read *then* instead, and drop. */
    function dragC(to: number, then: FeatureResponse[]) {
      const onReorder = vi.fn().mockResolvedValue(null);
      const onNotMoved = vi.fn();
      const { update } = renderPanel([a, b, c, d], undefined, {
        onReorder,
        onNotMoved,
      });
      layOutRows();
      const held = screen.getByTestId("feature-select-2");
      fireEvent.pointerDown(held, {
        button: 0,
        pointerId: 1,
        clientY: midOf(2),
      });
      fireEvent.pointerMove(held, { pointerId: 1, clientY: midOf(to) });
      update({ tree: { ...tree(then), tree_version: 2 } });
      fireEvent.pointerUp(held, { pointerId: 1 });
      return { order: onReorder.mock.calls[0]?.[0], onReorder, onNotMoved };
    }

    it("moves the feature that was picked up, to where it was aimed", () => {
      expect(dragC(1, [added, a, b, c, d]).order).toEqual([
        "new",
        "a",
        "c",
        "b",
        "d",
      ]);
    });

    it("keeps to the side of the target it was aimed at", () => {
      // C was to go before B, which another window has put after it since.
      expect(dragC(1, [a, c, d, b]).order).toEqual(["a", "d", "c", "b"]);
      cleanup();
      // C was to go after D, which is above it now.
      expect(dragC(3, [d, a, b, c]).order).toEqual(["d", "c", "a", "b"]);
    });

    it("drops wherever the pointer is let go", () => {
      const onReorder = vi.fn().mockResolvedValue(null);
      renderPanel([a, b, c, d], undefined, { onReorder });
      layOutRows();
      const held = screen.getByTestId("feature-select-2");
      const at = (row: number) => ({ pointerId: 1, clientY: midOf(row) });
      fireEvent.pointerDown(held, { button: 0, ...at(2) });
      fireEvent.pointerMove(held, at(1));
      fireEvent.pointerUp(document.body, { pointerId: 1 });
      expect(onReorder).toHaveBeenCalledExactlyOnceWith(["a", "c", "b", "d"]);
      expect(screen.queryByTestId("reorder-seat")).toBeNull();
    });

    it("sends nothing when it is there already", () => {
      const { onReorder, onNotMoved } = dragC(1, [a, c, b, d]);
      expect(onReorder).not.toHaveBeenCalled();
      expect(onNotMoved).not.toHaveBeenCalled();
    });

    it.each([
      ["picked up", [a, b, d], "C was not moved. It is no longer there."],
      [
        "dropped on",
        [a, c, d],
        "C was not moved. B, where you dropped it, is no longer there.",
      ],
    ])("says so when the feature %s is gone", (_, then, message) => {
      const { onReorder, onNotMoved } = dragC(1, then);
      expect(onReorder).not.toHaveBeenCalled();
      expect(onNotMoved).toHaveBeenCalledExactlyOnceWith(message);
      expect(screen.queryByTestId("reorder-seat")).toBeNull();
    });
  });

  it("Escape abandons the drag — nothing sent, nothing seated", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f4" });
    layOutRows();
    const grip = screen.getByTestId("feature-select-3");
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientY: midOf(3) });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: midOf(1) });
    expect(screen.getByTestId("reorder-seat")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("reorder-seat")).toBeNull();
    fireEvent.pointerUp(grip, { pointerId: 1 });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("turns a refused DROP into a one-click move to the legal seat", () => {
    // Sketch, Extrude, Fillet, Hole — the hole dropped at slot 1 (above the
    // extrude it is drilled into) is refused, and slot 2 is offered instead.
    const order = [
      sketch("f1", "Sketch1"),
      extrude("f2", "Extrude1"),
      fillet("f4", "Fillet1"),
      hole("f3", "Hole1"),
    ];
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(order, undefined, { onReorder, selectedFeatureId: "f3" });
    layOutRows();
    const grip = screen.getByTestId("feature-select-3");
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientY: midOf(3) });
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: midOf(1) });
    fireEvent.pointerUp(grip, { pointerId: 1 });
    expect(onReorder).not.toHaveBeenCalled();
    const repair = screen.getByTestId("reorder-repair");
    expect(repair).toHaveTextContent("Move Hole1 after Extrude1");
    fireEvent.click(repair);
    expect(onReorder).toHaveBeenCalledWith(["f1", "f2", "f3", "f4"]);
  });

  it("takes the sketch under a feature along with it", () => {
    const order = [
      sketch("f1", "Sketch1"),
      extrude("f2", "Extrude1"),
      sketch("f5", "Pocket sketch"),
      {
        ...extrude("f6", "Pocket"),
        feature: {
          ...extrude("f6", "Pocket").feature,
          params: {
            profile: { kind: "feature", feature_id: "f5" },
            distance_mm: 5,
            operation: "cut",
            direction: "normal",
          },
        },
      } as FeatureResponse,
      fillet("f4", "Fillet1"),
    ];
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(order, undefined, { onReorder, selectedFeatureId: "f6" });
    fireEvent.keyDown(window, { key: "ArrowDown", altKey: true });
    expect(onReorder).toHaveBeenCalledWith(["f1", "f2", "f4", "f5", "f6"]);
  });

  it.each(["key", "menu", "drag"] as const)(
    "moves a row one place and back by %s, in any tree",
    (by) => {
      /** The rows as listed: each feature, then the sketches under it. */
      const listed = () =>
        screen.getAllByTestId("feature-row").map((item) =>
          // Not by role: that reads every style, in some sixty renders.
          item
            .querySelector<HTMLElement>('[role="treeitem"]')!
            .dataset["rowKey"]!.replace("feature:", ""),
        );
      let legal = 0;
      for (let seed = 1; seed <= 4; seed += 1) {
        const features = randomTree(seeded(seed), 7);
        const byId = new Map(features.map((f) => [f.id, f]));
        const onReorder = vi.fn().mockResolvedValue(null);
        /** Ask for the move on a list in this order; what was sent, if legal. */
        const ask = (
          order: readonly string[],
          id: string,
          delta: -1 | 1,
        ): { before: string[]; sent: string[] | null } => {
          onReorder.mockClear();
          const { props, unmount } = renderPanel(
            order.map((one) => byId.get(one)!),
            undefined,
            { onReorder, selectedFeatureId: id },
          );
          const before = listed();
          const own = before.filter((one) => !nestedIn(one));
          const item = screen.getByTestId(
            `feature-select-${order.indexOf(id)}`,
          );
          if (by === "key") {
            fireEvent.keyDown(window, {
              key: delta === -1 ? "ArrowUp" : "ArrowDown",
              altKey: true,
            });
          } else if (by === "menu") {
            fireEvent.contextMenu(item);
            const moves = vi.mocked(props.onFeatureMenu).mock.lastCall?.[2];
            act(() => (delta === -1 ? moves?.up : moves?.down)?.());
          } else {
            layOutRows();
            const target = own[own.indexOf(id) + delta];
            const at = midOf(order.indexOf(target ?? id));
            fireEvent.pointerDown(item, {
              button: 0,
              pointerId: 1,
              clientY: midOf(order.indexOf(id)),
            });
            fireEvent.pointerMove(item, { pointerId: 1, clientY: at });
            fireEvent.pointerUp(item, { pointerId: 1 });
          }
          unmount();
          const sent = onReorder.mock.lastCall?.[0] as string[] | undefined;
          return { before, sent: sent ?? null };
        };
        const nestedIn = (id: string) =>
          screen
            .getAllByTestId("feature-row")
            .some(
              (item) =>
                item.hasAttribute("data-under") &&
                item.querySelector(`[data-row-key="feature:${id}"]`) !== null,
            );
        /** The listed rows as blocks: a feature with the sketches under it. */
        const start = features.map((f) => f.id);
        const view = renderPanel(features, undefined);
        const own = listed().filter((id) => !nestedIn(id));
        const all = listed();
        view.unmount();
        const blocks = own.map((id, i) =>
          all.slice(
            all.indexOf(id),
            own[i + 1] === undefined ? undefined : all.indexOf(own[i + 1]!),
          ),
        );
        own.forEach((id, from) => {
          for (const delta of [-1, 1] as const) {
            const { sent } = ask(start, id, delta);
            if (sent === null) continue;
            legal += 1;
            const swapped = [...blocks];
            swapped[from] = blocks[from + delta]!;
            swapped[from + delta] = blocks[from]!;
            const back = ask(sent, id, delta === -1 ? 1 : -1);
            expect(back.before).toEqual(swapped.flat());
            expect(back.sent).not.toBeNull();
            const restored = renderPanel(
              back.sent!.map((one) => byId.get(one)!),
              undefined,
            );
            expect(listed()).toEqual(all);
            restored.unmount();
          }
        });
      }
      expect(legal).toBeGreaterThan(8);
    },
    30_000,
  );

  it("does not take the click that ends a drag for a selection", () => {
    const { props } = renderPanel(rows(), undefined, {
      onReorder: vi.fn().mockResolvedValue(null),
    });
    layOutRows();
    const item = screen.getByTestId("feature-select-3");
    fireEvent.pointerDown(item, { button: 0, pointerId: 1, clientY: midOf(3) });
    fireEvent.pointerMove(item, { pointerId: 1, clientY: midOf(2) });
    fireEvent.pointerUp(item, { pointerId: 1 });
    fireEvent.click(item, { detail: 1 });
    expect(props.onSelectFeature).not.toHaveBeenCalled();
  });

  it("states a SERVER refusal in the same words as its own", async () => {
    const onReorder = vi
      .fn()
      .mockResolvedValue({ featureId: "f3", referencesFeatureId: "f2" });
    renderPanel(rows(), undefined, { onReorder, selectedFeatureId: "f4" });
    fireEvent.keyDown(window, { key: "ArrowUp", altKey: true });
    expect(await screen.findByTestId("reorder-refusal")).toHaveTextContent(
      "Hole1 is built on Extrude1, so Extrude1 has to stay above it.",
    );
  });

  it("ignores Alt+Arrow while a name is being typed", () => {
    const onReorder = vi.fn().mockResolvedValue(null);
    renderPanel(rows(), undefined, {
      onReorder,
      selectedFeatureId: "f4",
      renamingKey: "feature:f4",
    });
    const field = screen.getByTestId("feature-rename-3");
    fireEvent.keyDown(field, { key: "ArrowUp", altKey: true });
    expect(onReorder).not.toHaveBeenCalled();
  });
});

describe("PartBrowser out-of-date Build features (OPENING-UPDATE)", () => {
  function custom(
    id: string,
    name: string,
    update: {
      to_version: string;
      summary: string;
      adds: string[];
      quiet: boolean;
      relays?: string[];
      separate: boolean;
    } | null,
  ): FeatureResponse {
    return {
      ...sketch(id, name),
      feature: {
        type: "custom",
        version: 1,
        params: {
          plugin_id: "loft.window",
          plugin_version: "1.1.0",
          inputs: {},
        },
      },
      ...(update === null ? {} : { plugin_update: update }),
    } as FeatureResponse;
  }
  const SPACERS = {
    to_version: "1.5.0",
    summary: "Adds 2 header spacers and 1 header ply. Draws the spacers.",
    adds: ["2 header spacers", "1 header ply"],
    quiet: false,
    separate: false,
  };
  // An update that changes no member (B7's floor to 1.3.0): no badge.
  const QUIET = {
    to_version: "1.3.0",
    summary: "Joists bear on replaces Joist direction.",
    adds: [],
    quiet: true,
    separate: false,
  };
  // A floor whose update re-lays it: badged, left by Update all.
  const RELAYS = {
    to_version: "1.3.0",
    summary: "Re-lays 19 joists from the outline's lowest corner.",
    adds: [],
    quiet: false,
    relays: ["19 joists"],
    separate: true,
  };

  it("badges each out-of-date row with what it adds and offers one Update all", () => {
    const onUpdatePlugins = vi.fn();
    renderPanel(
      [
        sketch("f1", "Outline"),
        custom("f2", "Floor", QUIET),
        custom("f3", "Window 1", SPACERS),
        custom("f4", "Window 2", SPACERS),
      ],
      undefined,
      { onUpdatePlugins },
    );
    expect(screen.queryByTestId("feature-update-badge-1")).toBeNull();
    const badge = screen.getByTestId("feature-update-badge-2");
    expect(badge).toHaveTextContent("Update");
    expect(badge).toHaveAttribute(
      "title",
      "Update to 1.5.0: adds 2 header spacers and 1 header ply",
    );
    expect(badge).toHaveAttribute(
      "aria-label",
      "Out of date: 1.5.0 available, adds 2 header spacers and 1 header ply",
    );
    expect(screen.getByTestId("feature-update-badge-3")).toBeInTheDocument();
    expect(screen.getByTestId("feature-update-strip")).toHaveTextContent(
      "2 Build features out of date",
    );
    fireEvent.click(screen.getByTestId("feature-update-all"));
    expect(onUpdatePlugins).toHaveBeenCalledWith(null);
  });

  it("shows no Update all when every feature is current or quiet", () => {
    renderPanel(
      [
        sketch("f1", "Outline"),
        custom("f2", "Floor", QUIET),
        custom("f3", "Walls", null),
      ],
      undefined,
      {
        onUpdatePlugins: vi.fn(),
      },
    );
    expect(screen.queryByTestId("feature-update-strip")).toBeNull();
  });

  it("counts one that re-lays but offers no Update all for it alone", () => {
    renderPanel([custom("f2", "Floor", RELAYS)], undefined, {
      onUpdatePlugins: vi.fn(),
    });
    expect(screen.getByTestId("feature-update-strip")).toHaveTextContent(
      "1 Build feature out of date · 1 to update on its own",
    );
    expect(screen.queryByTestId("feature-update-all")).toBeNull();
    expect(screen.getByTestId("feature-update-badge-0")).toHaveAttribute(
      "title",
      "Update to 1.3.0 on its own: re-lays 19 joists",
    );
  });

  it("lists what the last Update all left out of date, until dismissed", () => {
    const onDismissSkippedUpdates = vi.fn();
    renderPanel([custom("f2", "Floor", RELAYS)], undefined, {
      onUpdatePlugins: vi.fn(),
      skippedUpdates: [
        {
          feature_id: "f2",
          name: "Floor",
          reason: "separate",
          message: "Re-lays 19 joists. Update it on its own.",
        },
      ],
      onDismissSkippedUpdates,
    });
    const list = screen.getByTestId("feature-update-skipped");
    expect(list).toHaveTextContent("Left out of date");
    expect(list).toHaveTextContent(
      "Floor: Re-lays 19 joists. Update it on its own.",
    );
    fireEvent.click(screen.getByTestId("feature-update-skipped-dismiss"));
    expect(onDismissSkippedUpdates).toHaveBeenCalledTimes(1);
  });

  it("holds Update all while an update is in flight", () => {
    renderPanel([custom("f3", "Window 1", SPACERS)], undefined, {
      onUpdatePlugins: vi.fn(),
      updatingPlugins: true,
    });
    const button = screen.getByTestId("feature-update-all");
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("Updating…");
  });
});
