/**
 * TimelineStrip — the bottom strip.
 *
 * What is pinned here is everything that a screenshot cannot see and Playwright
 * pays 40 seconds to reach: the SLOT WIRING (which `rollback_feature_id` each
 * control writes — get it off by one and the build silently loses a feature),
 * the built/held boundary, the keyboard contract on the travel stop,
 * the optimistic-then-honest stop position, and the per-state chip treatment.
 *
 * Drag itself is a Playwright concern (jsdom has no layout, so measured slot
 * anchors are meaningless here); its math is `nearestSlotIndex`, unit-tested in
 * `features/rollback.test.ts`.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureTreeResponse,
} from "../api/parts";
import { fetchStepShape } from "../api/stepShape";
import { SHAPE_REST_MS } from "../features/shapeBefore";
import { TimelineStrip } from "./TimelineStrip";
import { expectGated } from "../test/gated";
import { usePreferencesStore } from "../settings/preferences";
import type { FeatureMoves } from "./partBrowser/PartBrowser";

vi.mock("../api/stepShape", () => ({
  fetchStepShape: vi.fn(() => new Promise(() => undefined)),
}));

function sketch(id: string, name: string): FeatureResponse {
  return {
    id,
    name,
    part_id: "p1",
    order_index: 0,
    created_at: "2026-07-30T00:00:00Z",
    updated_at: "2026-07-30T00:00:00Z",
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

/** With no *sketchId* it uses a sketch that is not in the tree. */
function extrude(
  id: string,
  name: string,
  sketchId = "elsewhere",
): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 1,
    feature: {
      type: "extrude",
      version: 1,
      params: {
        profile: { kind: "feature", feature_id: sketchId },
        distance_mm: 10,
        operation: "add",
        direction: "normal",
        merge: true,
      },
    },
  };
}

function fillet(id: string, name: string): FeatureResponse {
  return {
    ...sketch(id, name),
    order_index: 2,
    feature: {
      type: "fillet",
      version: 1,
      params: { edges: { kind: "all_edges" }, radius_mm: 2 },
    },
  };
}

const FEATURES = [
  sketch("f1", "Sketch1"),
  extrude("f2", "Extrude1"),
  fillet("f3", "Fillet1"),
];

function tree(
  features: readonly FeatureResponse[],
  rollbackFeatureId: string | null = null,
): FeatureTreeResponse {
  return {
    part_id: "p1",
    tree_version: 1,
    features: [...features],
    rollback_feature_id: rollbackFeatureId,
    can_undo: false,
    can_redo: false,
  };
}

function evaluated(
  statuses: Record<string, "ok" | "error" | "suppressed" | "skipped">,
): EvaluateTreeResult {
  return {
    part_id: "p1",
    tree_version: 1,
    last_good_feature_id: null,
    mesh_glb_id: null,
    properties: null,
    features: Object.entries(statuses).map(([feature_id, status]) => ({
      feature_id,
      status,
      ...(status === "error"
        ? { error: { code: "kernel_failed", message: "no" } }
        : {}),
    })),
  };
}

interface Options {
  features?: readonly FeatureResponse[];
  rollbackFeatureId?: string | null;
  evaluation?: EvaluateTreeResult | undefined;
  selectedFeatureId?: string | null;
  busy?: boolean;
  previewing?: boolean;
  stepKeys?: boolean;
  loading?: boolean;
  onReorder?: (order: string[]) => Promise<null>;
  onNotMoved?: (message: string) => void;
}

function renderStrip(options: Options = {}) {
  const onMoveRollback = vi.fn();
  const onSelectFeature = vi.fn();
  const onEditFeature = vi.fn();
  const onChipContextMenu =
    vi.fn<
      (feature: FeatureResponse, at: unknown, moves: FeatureMoves) => void
    >();
  const props = {
    tree:
      options.loading === true
        ? undefined
        : tree(options.features ?? FEATURES, options.rollbackFeatureId ?? null),
    evaluation: options.evaluation,
    selectedFeatureId: options.selectedFeatureId ?? null,
    onSelectFeature,
    onEditFeature,
    onMoveRollback,
    busy: options.busy ?? false,
    previewing: options.previewing ?? false,
    stepKeys: options.stepKeys ?? true,
    building: false,
    onChipContextMenu,
    onNotMoved: options.onNotMoved ?? vi.fn(),
    ...(options.onReorder === undefined
      ? {}
      : { onReorder: options.onReorder }),
  };
  const view = render(<TimelineStrip {...props} />);
  const rerender = (next: Partial<typeof props>) =>
    view.rerender(<TimelineStrip {...props} {...next} />);
  return {
    ...view,
    rerender,
    onMoveRollback,
    onSelectFeature,
    onEditFeature,
    onChipContextMenu,
  };
}

describe("TimelineStrip — the way", () => {
  it("draws one icon per feature, in build order, that says its name", () => {
    renderStrip();
    const names = [/^Sketch1 — /, /^Extrude1 — /, /^Fillet1 — /];
    names.forEach((name, i) => {
      const chip = screen.getByTestId(`timeline-chip-${i}`);
      expect(chip).toHaveAccessibleName(name);
      // Each carries a real verb glyph (the shared VERB_GLYPHS map).
      expect(chip.querySelector("svg")).not.toBeNull();
    });
  });

  it("says what a step does by a line and a color, and in words", () => {
    const cut = extrude("c", "Bore");
    if (cut.feature.type === "extrude") cut.feature.params.operation = "cut";
    renderStrip({ features: [extrude("a", "Base"), cut, fillet("f", "Edge")] });
    const line = (i: number) =>
      screen
        .getByTestId(`timeline-chip-${i}`)
        .querySelector("[data-line]")
        ?.getAttribute("data-line") ?? null;
    expect([0, 1, 2].map(line)).toEqual(["adds", "removes", null]);
    expect(screen.getByTestId("timeline-chip-1").className).toContain(
      "text-cut",
    );
    expect(screen.getByTestId("timeline-chip-1")).toHaveAccessibleName(
      /removes material/,
    );
  });

  it("reads the stop position against the build size", () => {
    renderStrip({ rollbackFeatureId: "f1" });
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("1 of 3");
  });

  it("marks ONLY the features past the stop as not built", () => {
    // Stop after Extrude1 → Fillet1 alone is past it.
    renderStrip({ rollbackFeatureId: "f2" });
    expect(screen.getByTestId("timeline-chip-0")).not.toHaveAttribute(
      "data-rolled-back",
    );
    expect(screen.getByTestId("timeline-chip-1")).not.toHaveAttribute(
      "data-rolled-back",
    );
    expect(screen.getByTestId("timeline-chip-2")).toHaveAttribute(
      "data-rolled-back",
      "true",
    );
  });

  it("hatches the steps past the stop, and stands between the two", () => {
    renderStrip({ rollbackFeatureId: "f2" });
    const built = screen.getByTestId("timeline-chip-1");
    const held = screen.getByTestId("timeline-chip-2");
    expect(built.className).not.toContain("hatch-held");
    expect(held.className).toContain("hatch-held");
    const stop = screen.getByTestId("timeline-stop");
    expect(built.nextElementSibling).toBe(stop);
    expect(stop.nextElementSibling).toBe(held);
  });

  it("says so in the accessible name, not only in the hatching", () => {
    renderStrip({ rollbackFeatureId: "f2" });
    expect(screen.getByTestId("timeline-chip-2")).toHaveAccessibleName(
      /not built/i,
    );
    expect(screen.getByTestId("timeline-chip-1")).toHaveAccessibleName(
      /step 2 of 3/i,
    );
  });

  it("selecting a chip hands the feature up (it is not a second selection model)", () => {
    const { onSelectFeature } = renderStrip();
    fireEvent.click(screen.getByTestId("timeline-chip-1"), { detail: 1 });
    expect(onSelectFeature).toHaveBeenCalledWith(FEATURES[1]);
  });

  it("one click selects, a double-click or the keyboard edits (Fusion's timeline)", () => {
    const { onSelectFeature, onEditFeature } = renderStrip();
    const chip = screen.getByTestId("timeline-chip-1");
    fireEvent.click(chip, { detail: 1 });
    expect(onEditFeature).not.toHaveBeenCalled();
    fireEvent.doubleClick(chip);
    expect(onEditFeature).toHaveBeenCalledWith(FEATURES[1]);
    onEditFeature.mockClear();
    onSelectFeature.mockClear();
    fireEvent.click(chip, { detail: 0 });
    expect(onEditFeature).toHaveBeenCalledWith(FEATURES[1]);
    expect(onSelectFeature).not.toHaveBeenCalled();
  });

  it("flags an errored feature and strikes a suppressed one", () => {
    renderStrip({
      evaluation: evaluated({ f1: "ok", f2: "error", f3: "suppressed" }),
    });
    const errored = screen.getByTestId("timeline-chip-1");
    expect(errored.querySelector("[data-line=failed]")).not.toBeNull();
    expect(errored.className).toContain("text-flag");
    const suppressed = screen.getByTestId("timeline-chip-2");
    expect(suppressed).toHaveAttribute("data-suppressed", "true");
    expect(suppressed).toHaveAccessibleName(/suppressed/);
  });

  it("invites the first feature when the part is empty", () => {
    renderStrip({ features: [] });
    expect(screen.getByTestId("timeline-empty")).toHaveTextContent(
      "start with a sketch",
    );
    expect(screen.getByTestId("timeline-to-tip")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.queryByTestId("timeline-stop")).not.toBeInTheDocument();
  });

  it("keeps its frame while the tree loads", () => {
    renderStrip({ loading: true });
    expect(screen.getByTestId("timeline-strip")).toBeInTheDocument();
    expect(screen.getByTestId("timeline-to-tip")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("TimelineStrip — the travel stop", () => {
  it("sits at the tip by default and says the build is whole", () => {
    renderStrip();
    const stop = screen.getByTestId("timeline-stop");
    expect(stop).toHaveAttribute("role", "slider");
    expect(stop).toHaveAttribute("aria-valuenow", "3");
    expect(stop).toHaveAttribute("aria-valuemax", "3");
    expect(stop).toHaveAttribute(
      "aria-valuetext",
      expect.stringContaining("Tip"),
    );
  });

  it("sits in the slot the tree names, and names the last built feature", () => {
    renderStrip({ rollbackFeatureId: "f1" });
    const stop = screen.getByTestId("timeline-stop");
    expect(stop).toHaveAttribute("aria-valuenow", "1");
    expect(stop).toHaveAttribute(
      "aria-valuetext",
      "After Sketch1 — 1 of 3 built",
    );
  });

  it("travels one op per arrow key, writing the LAST INCLUDED feature id", () => {
    const { onMoveRollback } = renderStrip();
    const stop = screen.getByTestId("timeline-stop");
    // From the tip, one step back = "everything up to Extrude1".
    fireEvent.keyDown(stop, { key: "ArrowLeft" });
    expect(onMoveRollback).toHaveBeenCalledWith("f2");
  });

  it("rolls forward to the tip with null (the API's tip sentinel)", () => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f1" });
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), {
      key: "ArrowRight",
    });
    expect(onMoveRollback).toHaveBeenCalledWith("f2");
    onMoveRollback.mockClear();
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), { key: "End" });
    expect(onMoveRollback).toHaveBeenCalledWith(null);
  });

  it("Home travels back to the first op", () => {
    const { onMoveRollback } = renderStrip();
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), { key: "Home" });
    expect(onMoveRollback).toHaveBeenCalledWith("f1");
  });

  it("does not travel past the tip", () => {
    const { onMoveRollback } = renderStrip();
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), {
      key: "ArrowRight",
    });
    expect(onMoveRollback).not.toHaveBeenCalled();
  });

  it("does not travel before the first op", () => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f1" });
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), {
      key: "ArrowLeft",
    });
    expect(onMoveRollback).not.toHaveBeenCalled();
  });

  it("holds still while a tree write is in flight", () => {
    const { onMoveRollback } = renderStrip({ busy: true });
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), {
      key: "ArrowLeft",
    });
    expect(onMoveRollback).not.toHaveBeenCalled();
    expect(screen.getByTestId("timeline-stop")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("LOOKS held too — no grab cursor, and every gate names the in-flight move", () => {
    // UI-REVIEW P2-D: the stop kept `cursor: ew-resize`, full opacity and its
    // brass hover while `aria-disabled`: controls advertising an action that
    // was being silently swallowed.
    const { onMoveRollback } = renderStrip({ busy: true });
    const stop = screen.getByTestId("timeline-stop");
    expect(stop.className).not.toContain("cursor-ew-resize");
    expect(stop.className).not.toContain("hover:text-brass-hover");

    for (const id of ["to-start", "back", "forward", "to-tip"]) {
      const button = screen.getByTestId(`timeline-${id}`);
      expectGated(button);
      expect(button).toHaveAttribute("title", "Moving the stop…");
      fireEvent.click(button);
    }
    fireEvent.keyDown(window, { key: "[" });
    expect(onMoveRollback).not.toHaveBeenCalled();
  });

  it("holds while an edit previews its input body, and says why", () => {
    // FILLET-EDIT-REPICK: the tree it is handed is the edit's DISPLAY (the
    // stop before the feature). Moving it would write a stop nobody chose.
    const { onMoveRollback } = renderStrip({
      rollbackFeatureId: "f2",
      previewing: true,
    });
    const stop = screen.getByTestId("timeline-stop");
    expect(stop).toHaveAttribute("aria-valuenow", "2");
    expect(stop).toHaveAttribute("aria-disabled", "true");
    expect(stop).toHaveAttribute("data-previewing", "true");
    fireEvent.keyDown(stop, { key: "End" });
    fireEvent.click(screen.getByTestId("timeline-back"));
    fireEvent.click(screen.getByTestId("timeline-to-tip"));
    fireEvent.keyDown(window, { key: "[" });
    expect(onMoveRollback).not.toHaveBeenCalled();
    expect(screen.getByTestId("timeline-to-tip")).toHaveAttribute(
      "title",
      "Finish the edit first",
    );
  });

  it("shows the new position immediately, then snaps back if the write fails", () => {
    const { rerender } = renderStrip();
    expect(screen.getByTestId("timeline-position")).toHaveTextContent(
      "3 steps",
    );
    fireEvent.keyDown(screen.getByTestId("timeline-stop"), { key: "Home" });
    // Optimistic: the stop is where the user put it before the server answers.
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("1 of 3");
    rerender({ busy: true });
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("1 of 3");
    // The write settled and the tree did NOT move (a rejected move) → the strip
    // must tell the truth rather than keep claiming the rollback.
    rerender({ busy: false });
    expect(screen.getByTestId("timeline-position")).toHaveTextContent(
      "3 steps",
    );
  });
});

describe("TimelineStrip — the step buttons and keys", () => {
  it("step the stop one at a time, and to either end", () => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f2" });
    const press = (id: string) =>
      fireEvent.click(screen.getByTestId(`timeline-${id}`));
    press("back");
    expect(onMoveRollback).toHaveBeenLastCalledWith("f1");
    press("to-start");
    expect(onMoveRollback).toHaveBeenLastCalledWith("f1");
  });

  it("say why they are off at the first step", () => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f1" });
    for (const id of ["to-start", "back"]) {
      const button = screen.getByTestId(`timeline-${id}`);
      expectGated(button);
      expect(button).toHaveAttribute("title", "Only the first step is built");
      fireEvent.click(button);
    }
    expect(onMoveRollback).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("timeline-forward"));
    expect(onMoveRollback).toHaveBeenCalledWith("f2");
  });

  it.each([
    ["[", false, "f1"],
    ["]", false, null],
    ["{", true, "f1"],
    ["}", true, null],
  ])("%s rolls the build from anywhere in the part", (key, shiftKey, to) => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f2" });
    fireEvent.keyDown(window, { key, shiftKey });
    expect(onMoveRollback).toHaveBeenCalledExactlyOnceWith(to);
  });

  it("leave the keys alone in a sketch or a command, and with Ctrl", () => {
    const { onMoveRollback, rerender } = renderStrip();
    fireEvent.keyDown(window, { key: "[", ctrlKey: true });
    rerender({ stepKeys: false });
    fireEvent.keyDown(window, { key: "[" });
    expect(onMoveRollback).not.toHaveBeenCalled();
  });

  it("TO TIP is the escape hatch, and is honestly gated once it is taken", () => {
    const { onMoveRollback } = renderStrip({ rollbackFeatureId: "f1" });
    const toTip = screen.getByTestId("timeline-to-tip");
    expect(toTip).not.toHaveAttribute("aria-disabled");
    fireEvent.click(toTip);
    expect(onMoveRollback).toHaveBeenCalledWith(null);
  });

  it("says WHY TO TIP is gated at the tip instead of just greying out", () => {
    renderStrip();
    const toTip = screen.getByTestId("timeline-to-tip");
    expect(toTip).toHaveAttribute("aria-disabled", "true");
    expect(toTip).toHaveAttribute("title", "Everything is built");
  });
});

describe("TimelineStrip — a sketch under its feature", () => {
  const NESTED = [
    sketch("s1", "Outline"),
    extrude("e1", "Base", "s1"),
    sketch("s2", "Slot"),
    extrude("e2", "Cut", "s2"),
  ];

  it("has no mark of its own, and selecting it marks the feature", () => {
    renderStrip({ features: NESTED, selectedFeatureId: "s2" });
    expect(screen.getAllByTestId(/^timeline-chip-/)).toHaveLength(2);
    expect(screen.getByTestId("timeline-position")).toHaveTextContent(
      "2 steps",
    );
    expect(screen.getByTestId("timeline-chip-3")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("flags the feature when the sketch failed", () => {
    renderStrip({
      features: NESTED,
      evaluation: evaluated({ s1: "ok", e1: "ok", s2: "error", e2: "skipped" }),
    });
    expect(screen.getByTestId("timeline-chip-3")).toHaveAccessibleName(
      /failed to build/,
    );
  });

  it("puts the stop before the feature when rolled back to the sketch", () => {
    const { rerender, onMoveRollback } = renderStrip({
      features: NESTED,
      rollbackFeatureId: "s2",
    });
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("1 of 2");
    rerender({ tree: tree(NESTED, "s1") });
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("0 of 2");
    const stop = screen.getByTestId("timeline-stop");
    expect(stop).toHaveAttribute(
      "aria-valuetext",
      "Before Base — none of 2 built",
    );
    fireEvent.keyDown(stop, { key: "ArrowRight" });
    expect(onMoveRollback).toHaveBeenCalledWith("e1");
  });
});

describe("TimelineStrip — the marks by keyboard", () => {
  it("are one Tab stop, and the arrows go along them", () => {
    renderStrip();
    const mark = (i: number) => screen.getByTestId(`timeline-chip-${i}`);
    expect([0, 1, 2].map((i) => mark(i).tabIndex)).toEqual([-1, -1, 0]);
    mark(2).focus();
    fireEvent.keyDown(mark(2), { key: "ArrowLeft" });
    expect(mark(1)).toHaveFocus();
    expect(mark(1).tabIndex).toBe(0);
    fireEvent.keyDown(mark(1), { key: "Home" });
    expect(mark(0)).toHaveFocus();
  });

  it("move in the build order with Alt, and only one place", () => {
    const onReorder = vi.fn(() => Promise.resolve(null));
    renderStrip({ onReorder });
    const mark = screen.getByTestId("timeline-chip-1");
    fireEvent.keyDown(mark, { key: "ArrowLeft", altKey: true });
    expect(onReorder.mock.calls).toEqual([[["f2", "f1", "f3"]]]);
  });

  it("offer the same in their menu, by finger too", () => {
    const onReorder = vi.fn(() => Promise.resolve(null));
    const { onChipContextMenu } = renderStrip({ onReorder });
    fireEvent.contextMenu(screen.getByTestId("timeline-chip-0"));
    const [feature, , moves] = onChipContextMenu.mock.calls[0]!;
    expect(feature.id).toBe("f1");
    expect(moves.sideways).toBe(true);
    expect(moves.up).toBeUndefined();
    moves.down?.();
    expect(onReorder).toHaveBeenCalledWith(["f2", "f1", "f3"]);
  });

  it("say why a feature cannot go before what it is built on", () => {
    const onReorder = vi.fn(() => Promise.resolve(null));
    const used = sketch("s1", "Outline");
    renderStrip({
      features: [used, extrude("e1", "A", "s1"), extrude("e2", "B", "s1")],
      onReorder,
    });
    fireEvent.keyDown(screen.getByTestId("timeline-chip-1"), {
      key: "ArrowLeft",
      altKey: true,
    });
    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.getByTestId("reorder-refusal")).toHaveTextContent(
      /Not moved/,
    );
  });
});

describe("TimelineStrip — the card", () => {
  const card = () => screen.queryByTestId("timeline-card");
  const mark = (i: number) => screen.getByTestId(`timeline-chip-${i}`);

  it("says what a step is while the pointer is on it", () => {
    renderStrip();
    expect(card()).toBeNull();
    fireEvent.pointerEnter(mark(1), { pointerType: "mouse" });
    expect(card()).toHaveTextContent("Extrude1Extrude 10 mm, addStep 2 of 3");
    fireEvent.pointerLeave(mark(1));
    expect(card()).toBeNull();
  });

  it("gives the reason a step failed, and says what is held back", () => {
    renderStrip({
      rollbackFeatureId: "f2",
      evaluation: evaluated({ f1: "ok", f2: "error" }),
    });
    fireEvent.pointerEnter(mark(1), { pointerType: "mouse" });
    expect(card()?.querySelector(".text-flag")).toHaveTextContent("no");
    fireEvent.pointerEnter(mark(2), { pointerType: "mouse" });
    expect(card()).toHaveTextContent("Not built: past the stop");
  });

  it("comes with the keyboard, not with a finger, whose tap edits", () => {
    renderStrip();
    fireEvent.pointerEnter(mark(1), { pointerType: "touch" });
    expect(card()).toBeNull();
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => mark(1).focus());
    expect(card()).toHaveTextContent("Extrude1");
    act(() => mark(1).blur());
    expect(card()).toBeNull();
  });
});

describe("TimelineStrip — asks for the part before a step", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(fetchStepShape).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    usePreferencesStore.setState({ show_step_shape: true });
  });
  const mark = (i: number) => screen.getByTestId(`timeline-chip-${i}`);
  const rest = () => act(() => vi.advanceTimersByTimeAsync(SHAPE_REST_MS));
  const asked = () =>
    vi.mocked(fetchStepShape).mock.calls.map(([, featureId]) => featureId);
  const hover = (i: number) =>
    fireEvent.pointerEnter(mark(i), { pointerType: "mouse" });

  it("for the step the pointer rests on", async () => {
    renderStrip();
    hover(1);
    await rest();
    expect(asked()).toEqual(["f2"]);
  });

  it("not where Settings says no", async () => {
    usePreferencesStore.setState({ show_step_shape: false });
    renderStrip();
    hover(1);
    await rest();
    expect(asked()).toEqual([]);
  });

  it("not with a command open, nor while the part is built, and then does", async () => {
    const { rerender } = renderStrip({ stepKeys: false });
    hover(1);
    await rest();
    rerender({ stepKeys: true, building: true });
    await rest();
    expect(asked()).toEqual([]);
    rerender({ stepKeys: true, building: false });
    await rest();
    expect(asked()).toEqual(["f2"]);
  });

  it("for the step with the focus, until Escape, which does no more", async () => {
    renderStrip();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    fireEvent.keyDown(document.body, { key: "Tab" });
    behind.mockClear();
    act(() => mark(1).focus());
    await rest();
    expect(asked()).toEqual(["f2"]);
    fireEvent.keyDown(mark(1), { key: "Escape" });
    expect(screen.queryByTestId("timeline-card")).toBeNull();
    expect(vi.mocked(fetchStepShape).mock.calls[0]![3].aborted).toBe(true);
    expect(mark(1)).toHaveFocus();
    expect(behind).not.toHaveBeenCalled();
    // With nothing of its own left, the key goes on.
    fireEvent.keyDown(mark(1), { key: "Escape" });
    expect(behind).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", behind);
  });

  it("leaves Escape to a command opened from the focused step", async () => {
    const { rerender } = renderStrip();
    const behind = vi.fn();
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => mark(1).focus());
    await rest();
    rerender({ stepKeys: false });
    window.addEventListener("keydown", behind);
    fireEvent.keyDown(mark(1), { key: "Escape" });
    expect(behind).toHaveBeenCalledOnce();
    window.removeEventListener("keydown", behind);
  });

  it.each([
    [
      "touch",
      () =>
        fireEvent.pointerDown(document.body, {
          pointerType: "touch",
          isPrimary: true,
        }),
    ],
    ["key", () => fireEvent.keyDown(mark(0), { key: "Enter" })],
  ])("for the step a finger holds, until the next %s", async (_, next) => {
    renderStrip();
    const at = {
      clientX: 5,
      clientY: 5,
      pointerType: "touch",
      isPrimary: true,
    };
    fireEvent.pointerDown(mark(1), at);
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(asked()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(50));
    await rest();
    expect(asked()).toEqual(["f2"]);
    const signal = vi.mocked(fetchStepShape).mock.calls[0]![3];
    fireEvent.pointerUp(mark(1), at);
    expect(signal.aborted).toBe(false);
    next();
    expect(signal.aborted).toBe(true);
  });
});

describe("TimelineStrip — room", () => {
  afterEach(() => usePreferencesStore.setState({ show_timeline: true }));

  it("brings the selected step into view, and a wheel runs along it", () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    const { rerender } = renderStrip();
    into.mockClear();
    rerender({ selectedFeatureId: "f1" });
    expect(into.mock.contexts).toEqual([screen.getByTestId("timeline-chip-0")]);
    const way = screen.getByTestId("timeline-way");
    fireEvent.wheel(way, { deltaY: 120 });
    expect(way.scrollLeft).toBe(120);
  });

  it("is gone when it is switched off in Settings", () => {
    usePreferencesStore.setState({ show_timeline: false });
    renderStrip();
    expect(screen.queryByTestId("timeline-strip")).toBeNull();
  });
});

/** Coming back to the tab reads the part again, in the middle of a drag. */
describe("TimelineStrip — the list changes under a drag", () => {
  beforeAll(() => {
    Element.prototype.setPointerCapture ??= () => undefined;
  });
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) =>
    fillet(id, id.toUpperCase()),
  ) as [FeatureResponse, FeatureResponse, FeatureResponse, FeatureResponse];
  const added = fillet("new", "NEW");
  const again = (features: FeatureResponse[]) => ({
    tree: { ...tree(features), tree_version: 2 },
  });
  /** Mark *at* takes the 100 px from 100 *at*. */
  const layOut = (element: Element | null | undefined, at: number) =>
    vi.spyOn(element as Element, "getBoundingClientRect").mockReturnValue({
      left: at * 100,
      right: at * 100 + 100,
      width: 100,
      top: 0,
      bottom: 40,
      height: 40,
    } as DOMRect);

  function dragMark(then: FeatureResponse[]) {
    const onReorder = vi.fn().mockResolvedValue(null);
    const onNotMoved = vi.fn();
    const { rerender } = renderStrip({
      features: [a, b, c, d],
      onReorder,
      onNotMoved,
    });
    [0, 1, 2, 3].forEach((at) =>
      layOut(screen.getByTestId(`timeline-chip-${at}`), at),
    );
    const held = screen.getByTestId("timeline-chip-2");
    fireEvent.pointerDown(held, { button: 0, pointerId: 1, clientX: 250 });
    fireEvent.pointerMove(held, { pointerId: 1, clientX: 150 });
    rerender(again(then));
    fireEvent.pointerUp(held, { pointerId: 1 });
    return { onReorder, onNotMoved };
  }

  it("moves the mark that was picked up", () => {
    const { onReorder } = dragMark([added, a, b, c, d]);
    expect(onReorder).toHaveBeenCalledWith(["new", "a", "c", "b", "d"]);
  });

  it("says so when the mark is gone", () => {
    const { onReorder, onNotMoved } = dragMark([a, b, d]);
    expect(onReorder).not.toHaveBeenCalled();
    expect(onNotMoved).toHaveBeenCalledExactlyOnceWith(
      "C was not moved. It is no longer there.",
    );
  });

  /** Drag the stop from the end to after B. */
  function dragStop(then: FeatureResponse[]) {
    const onNotMoved = vi.fn();
    const { rerender, onMoveRollback } = renderStrip({
      features: [a, b, c, d],
      onNotMoved,
    });
    [0, 1, 2, 3].forEach((at) =>
      layOut(screen.getByTestId(`timeline-chip-${at}`), at),
    );
    const stop = screen.getByRole("slider");
    layOut(stop, 4);
    fireEvent.pointerDown(stop, { button: 0, clientX: 450 });
    // Not yet a drag.
    fireEvent(window, new MouseEvent("pointermove", { clientX: 448 }));
    expect(screen.getByTestId("timeline-position")).toHaveTextContent(
      "4 steps",
    );
    fireEvent(window, new MouseEvent("pointermove", { clientX: 190 }));
    expect(screen.getByTestId("timeline-position")).toHaveTextContent("2 of 4");
    rerender(again(then));
    fireEvent(window, new MouseEvent("pointerup"));
    return { onMoveRollback, onNotMoved };
  }

  it("rolls back to the feature the stop was dropped after", () => {
    const { onMoveRollback, onNotMoved } = dragStop([added, a, b, c, d]);
    expect(onMoveRollback).toHaveBeenCalledExactlyOnceWith("b");
    expect(onNotMoved).not.toHaveBeenCalled();
  });

  it("leaves the stop and says so when that feature is gone", () => {
    const { onMoveRollback, onNotMoved } = dragStop([a, c, d]);
    expect(onMoveRollback).not.toHaveBeenCalled();
    expect(onNotMoved).toHaveBeenCalledExactlyOnceWith(
      "The stop was not moved. B, where you dropped it, is no longer there.",
    );
    expect(screen.getByTestId("timeline-position")).toHaveTextContent(
      "3 steps",
    );
  });
});
