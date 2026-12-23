/**
 * SketchStrip — the Finish group, where a caption used to contradict its own
 * key binding and one click could destroy unrecoverable work.
 *
 * UI-REVIEW 2026-07-30 F1: the `Esc` chip sat on EXIT under the caption "Esc
 * discards", but the sketch Escape cascade calls `finishSketch` at rest — the
 * SAVE handler. So Esc saved while the label promised it discarded, and the
 * button that really did discard asked nothing first. Unsaved entities were
 * never persisted, so undo cannot bring them back; this is the one exit in the
 * product that destroys work.
 *
 * These are render-and-wiring decisions about a destructive path, which is
 * exactly what a pure test cannot see and what is too expensive to re-check in
 * a browser on every change.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expectGated, expectNotGated } from "../test/gated";
import { DATUM_ORIGIN_ID, DATUM_PICKS } from "../sketch/datum";
import { useSketchStore } from "../sketch/store";
import { SketchStrip } from "./SketchStrip";

/** A drawn-but-never-saved rectangle: 4 entities, `featureId` still null. */
function drawUnsavedRectangle(): void {
  const store = () => useSketchStore.getState();
  store().begin();
  store().choosePlane("XY");
  store().setTool("rect");
  store().placeAt({ x: 0, y: 0 });
  store().placeAt({ x: 40, y: 25 });
  store().setTool("select");
}

beforeEach(() => {
  useSketchStore.getState().exit();
});

describe("no chip advertises Escape, because Escape no longer commits", () => {
  /*
   * This block used to assert the OPPOSITE — that Esc was advertised on SAVE —
   * and it was correct at the time (UI-REVIEW F1: the caption had sat on Exit
   * saying "Esc discards" while Esc actually saved). FB-13 then showed the
   * BINDING was the defect: Escape at rest ended the sketch, so the reflex
   * after a click that appeared to do nothing cost you the sketcher. `d2e2162`
   * made Escape unwind and then stop, like every tool we benchmark against.
   *
   * So the invariant survives and its sign flips: caption and binding must
   * AGREE. Neither chip may advertise a key that does not do that thing.
   */
  it("does not put Esc on SAVE — Escape no longer saves", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const save = screen.getByTestId("sketch-save");
    expect(save.textContent).not.toContain("Esc");
    expect(save.getAttribute("aria-label")).not.toMatch(/escape/i);
  });

  it("never tells the user Esc discards, either", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    // The original F1 inversion. Still guarded: Escape destroys nothing now,
    // so claiming it discards would be as wrong as claiming it saves.
    const exit = screen.getByTestId("sketch-exit");
    expect(exit.textContent).not.toContain("Esc");
    expect(exit.getAttribute("aria-label")).not.toMatch(/escape/i);
  });

  it("says how much Exit would destroy, and that it asks first", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const exit = screen.getByTestId("sketch-exit");
    expect(exit.textContent).toContain("discards 4");
    expect(exit.getAttribute("aria-label")).toContain("asks first");
  });
});

describe("exiting with unsaved entities asks before destroying them", () => {
  it("does not discard on the first click — it arms a confirm", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    fireEvent.click(screen.getByTestId("sketch-exit"));

    // The work must still exist. This is the assertion the old code failed.
    expect(useSketchStore.getState().entities).toHaveLength(4);
    expect(useSketchStore.getState().mode).not.toBe("off");
    expect(screen.getByTestId("sketch-discard-confirm")).toBeInTheDocument();
  });

  it("names the count and the irreversibility on the confirm itself", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    fireEvent.click(screen.getByTestId("sketch-exit"));

    const confirm = screen.getByTestId("sketch-discard-confirm");
    expect(confirm.textContent).toContain("Discard 4");
    expect(confirm.getAttribute("aria-label")).toContain("cannot be undone");
  });

  it("keeps the drawing when the user backs out", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    fireEvent.click(screen.getByTestId("sketch-exit"));

    fireEvent.click(screen.getByTestId("sketch-discard-cancel"));

    expect(useSketchStore.getState().entities).toHaveLength(4);
    expect(screen.getByTestId("sketch-exit")).toBeInTheDocument();
    expect(screen.queryByTestId("sketch-discard-confirm")).toBeNull();
  });

  it("discards only on explicit confirmation", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    fireEvent.click(screen.getByTestId("sketch-exit"));

    fireEvent.click(screen.getByTestId("sketch-discard-confirm"));

    expect(useSketchStore.getState().entities).toHaveLength(0);
    expect(useSketchStore.getState().mode).toBe("off");
  });
});

describe("the prompt is derived, so it cannot outlive what it warns about", () => {
  it("exits straight away when there is nothing to lose", () => {
    const store = () => useSketchStore.getState();
    store().begin();
    store().choosePlane("XY");
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const exit = screen.getByTestId("sketch-exit");
    expect(exit.textContent).toContain("nothing to discard");

    fireEvent.click(exit);

    // No prompt for work that does not exist.
    expect(screen.queryByTestId("sketch-discard-confirm")).toBeNull();
    expect(store().mode).toBe("off");
  });

  it("dismisses an armed confirm once the sketch is saved under it", () => {
    drawUnsavedRectangle();
    const { rerender } = render(
      <SketchStrip onSave={vi.fn()} saving={false} saveError={null} />,
    );
    fireEvent.click(screen.getByTestId("sketch-exit"));
    expect(screen.getByTestId("sketch-discard-confirm")).toBeInTheDocument();

    // The live save loop binds the session to a persisted feature. Discarding
    // now would destroy nothing, so the warning must retract itself rather than
    // keep offering to discard saved work.
    useSketchStore.setState({ featureId: "feat-1" });
    rerender(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    expect(screen.queryByTestId("sketch-discard-confirm")).toBeNull();
    expect(screen.getByTestId("sketch-exit").textContent).toContain(
      "keeps saved edits",
    );
  });
});

/**
 * FOUNDER, 2026-08-02: *"there are no undo or redo buttons."* True — the shared
 * `HistoryGroup` was rendered by the part and assembly bands and NOT by this
 * one, so entering the sketcher removed undo exactly where the work is most
 * reversible and most error-prone.
 *
 * The trap while fixing it was to wire the familiar chrome to the familiar
 * handler. The part band's undo pops the server's FEATURE ring; a sketch in
 * progress is not a feature, so that pairing would have produced a button
 * captioned like sketch undo which silently rolls back the extrude you did
 * before opening the sketcher — the caption-vs-binding defect (UI-REVIEW F1,
 * FB-13) with a destructive twist. So what is asserted here is the BINDING and
 * the SCOPE, not the presence of two icons.
 */
describe("the sketcher's history buttons hold the SKETCH's stack", () => {
  it("renders the shared History group while drawing", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    expect(screen.getByTestId("undo-button")).toBeInTheDocument();
    expect(screen.getByTestId("redo-button")).toBeInTheDocument();
    // One control, one name, across all three workspaces.
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("un-draws the last shape — it does not touch the feature tree", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    fireEvent.click(screen.getByTestId("undo-button"));

    const state = useSketchStore.getState();
    expect(state.entities).toHaveLength(0);
    // Still in the sketch, still on the plane: a sketch edit was reversed, not
    // the session and certainly not a feature.
    expect(state.mode).toBe("draw");
    expect(state.plane).toEqual({ kind: "origin", base: "XY" });
  });

  it("redoes it back", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    fireEvent.click(screen.getByTestId("undo-button"));
    fireEvent.click(screen.getByTestId("redo-button"));

    expect(useSketchStore.getState().entities).toHaveLength(4);
  });

  it("says what one step reverses, so the scope is never implied", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    // The tooltip's second line on a READY button: this pair is scoped, and a
    // scoped pair is never silent about its scope.
    expect(screen.getByTestId("undo-button").textContent).toContain(
      "the last sketch edit",
    );
  });

  it("is honestly disabled with nothing drawn, and says why in sketch terms", () => {
    const store = () => useSketchStore.getState();
    store().begin();
    store().choosePlane("XY");
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const undo = screen.getByTestId("undo-button");
    expectGated(undo);
    // NOT "Nothing to undo": there may well be features to undo, and this
    // button is not the one that would do it.
    expect(undo.textContent).toContain("Nothing drawn yet");
  });

  it("keeps Ctrl+Z on the sketch's own stack", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(useSketchStore.getState().entities).toHaveLength(0);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(useSketchStore.getState().entities).toHaveLength(4);
  });

  it("leaves a focused field's native undo alone", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const field = document.createElement("input");
    document.body.appendChild(field);
    fireEvent.keyDown(field, { key: "z", ctrlKey: true, bubbles: true });
    expect(useSketchStore.getState().entities).toHaveLength(4);
    field.remove();
  });

  it("offers no history during the plane pick — there is nothing to reverse yet", () => {
    useSketchStore.getState().begin();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    expect(screen.queryByTestId("undo-button")).toBeNull();
  });
});

/**
 * THE COUNT IS OF WHAT THE USER DREW. The frame materialises as a real
 * construction entity the moment a constraint reaches for it (SKETCH-2), and
 * the strip was reading `entities.length` straight — so grounding one corner of
 * a four-line rectangle turned the caption into "5 entities" and armed
 * "Discard 5 unsaved entities" over four. The constraint count already excluded
 * the frame's pins for exactly this reason; this is the other half.
 */
describe("the strip counts drawn geometry, never the frame", () => {
  it("still reads four after a corner is grounded to the origin", () => {
    drawUnsavedRectangle();
    const store = () => useSketchStore.getState();
    store().selectAt({ x: 40, y: 25 }, 1); // the far corner of the rectangle
    // The near corner already sits ON the origin, so reach the frame the way
    // the keyboard handle does rather than through a pointer pick.
    store().togglePick(DATUM_PICKS[DATUM_ORIGIN_ID]);
    expect(store().selection).toHaveLength(2);
    store().applyConstraint("coincident");
    // The frame IS in the buffer now — this is not a test that nothing changed.
    expect(store().entities).toHaveLength(5);
    expect(store().entities.some((e) => e.id === "origin")).toBe(true);

    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    expect(screen.getByTestId("sketch-save").textContent).toContain(
      "4 entities",
    );

    fireEvent.click(screen.getByTestId("sketch-exit"));
    expect(
      screen.getByTestId("sketch-discard-confirm").getAttribute("aria-label"),
    ).toBe("Discard 4 unsaved entities — this cannot be undone");
  });
});

/**
 * A CONTROL THAT LOOKS ENGAGED AND THEN DECLINES. `sketch-construction`
 * rendered pressed for a datum selection — an unmaterialised axis resolves to
 * no entity and `[].every(…)` is true — and pressing it hinted "Select an
 * entity to toggle construction."
 */
describe("the construction toggle never reads active for the frame", () => {
  it("is unpressed with only an axis selected, and stays unpressed", () => {
    drawUnsavedRectangle();
    const store = () => useSketchStore.getState();
    store().clearSelection();
    store().selectAt({ x: -30, y: 0 }, 1); // the X axis, off the rectangle
    expect(store().selection).toEqual([{ kind: "entity", id: "x-axis" }]);

    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    const chip = screen.getByTestId("sketch-construction");
    expect(chip.getAttribute("aria-pressed")).not.toBe("true");
    expect(chip.getAttribute("data-active")).not.toBe("true");
  });
});

/**
 * QA-R1: the offer rail ran the strip past the window at 1280 AND 1366, putting
 * the sketch's own FINISH/CANCEL outside the frame — measured, with a real
 * click at `sketch-save`'s centre doing nothing.
 *
 * The functional gate is `apps/web/e2e/qa-reach-batch.spec.ts` (real boxes, a
 * real window, a real click); jsdom cannot measure width. What lives here is the
 * RANKING, which is a decision rather than a measurement: the rail's words name
 * what the live selection can do and must outrank the Constrain flyouts'
 * permanent captions, so the band spends its last pixels on the transient
 * information. Invert the two and the e2e still passes — the band would simply
 * shed the more useful words — which is exactly why the ranking needs a guard
 * of its own.
 */
describe("the offer rail participates in the band's measured label tier", () => {
  /** A selection that unlocks at least one verb, so the rail is mounted. */
  function selectOneEdge(): void {
    drawUnsavedRectangle();
    const store = useSketchStore.getState();
    store.clearSelection();
    store.selectAt({ x: 20, y: 0 }, 1); // the rectangle's bottom edge
    expect(useSketchStore.getState().selection).toHaveLength(1);
  }

  it("declares a priority ABOVE the Constrain group's", () => {
    selectOneEdge();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const rail = screen.getByTestId("dimension-hint");
    const constrain = screen
      .getByTestId("constraint-group-relational")
      .closest("[data-label-priority]");

    const railPriority = Number(rail.getAttribute("data-label-priority"));
    const constrainPriority = Number(
      constrain?.getAttribute("data-label-priority"),
    );
    expect(Number.isFinite(railPriority), "the rail joins the ladder").toBe(
      true,
    );
    expect(
      Number.isFinite(constrainPriority),
      "the Constrain group joins the ladder",
    ).toBe(true);
    expect(railPriority).toBeGreaterThan(constrainPriority);
  });

  it("keeps every offer's keycap when the band sheds the rail's words", () => {
    selectOneEdge();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const offers = screen.getAllByTestId(/^verb-hint-/);
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      // The word hides by ancestor-attribute CSS; the Kbd cap carries no such
      // rule, so a shed rail still says "this key is live" instead of vanishing.
      expect(offer.querySelector("kbd")?.className ?? "").not.toContain(
        "data-labels=off",
      );
      expect(offer.querySelector("span")?.className ?? "").toContain(
        "[[data-labels=off]_&]:hidden",
      );
    }
  });
});

/**
 * THE CONSTRAINT CATALOGUE — what exists, and what this selection reaches.
 *
 * SKETCH-VOCAB-1's remaining half. REACH-1 made all five late verbs AUTHORABLE
 * through the offer rail, and the rail's own unit tests prove it — but an offer
 * only appears once the selection ALREADY fits, so four of them (angle,
 * diameter, collinear, midpoint) were reachable only by pressing a letter that
 * nothing on screen named. The catalogue is the surface that answers "what can
 * this tool do", and it listed twelve verbs of sixteen.
 */
describe("the constraint catalogue lists the whole vocabulary", () => {
  /** Every verb the sketch keyboard fires, plus diameter (which rides D). */
  const VOCABULARY = [
    "horizontal",
    "vertical",
    "parallel",
    "perpendicular",
    "tangent",
    "collinear",
    "distance",
    "radius",
    "diameter",
    "angle",
    "equal",
    "coincident",
    "concentric",
    "midpoint",
    "symmetric",
    "fixed",
  ] as const;

  /**
   * A verb's catalogue row, opening the group that holds it. One menu is open
   * at a time: focus moving to the next trigger closes the last.
   */
  function catalogueRow(action: string): HTMLElement | null {
    const find = () => screen.queryByTestId(`constraint-${action}`);
    if (find() !== null) return find();
    for (const group of ["geometric", "dimensional", "relational"]) {
      const trigger = screen.getByTestId(`constraint-group-${group}`);
      if (trigger.getAttribute("aria-expanded") !== "true")
        fireEvent.click(trigger);
      if (find() !== null) return find();
    }
    return null;
  }

  it("offers a row for every verb the keyboard can fire", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    for (const action of VOCABULARY) {
      expect(
        catalogueRow(action),
        `${action} has no catalogue row — it is keyboard-only`,
      ).not.toBeNull();
    }
  });

  it("tells a user with nothing selected what each verb needs", () => {
    drawUnsavedRectangle();
    useSketchStore.getState().clearSelection();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    // The rail is empty here by construction, so these lines are the ONLY
    // thing in the product that can teach the pick shape for these verbs.
    expect(screen.queryAllByTestId(/^verb-hint-/)).toHaveLength(0);
    expect(catalogueRow("angle")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("needs 2 non-parallel lines"),
    );
    expect(catalogueRow("midpoint")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("needs a point + a line"),
    );
    expect(catalogueRow("collinear")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("needs 2 lines"),
    );
    expect(catalogueRow("diameter")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("needs a circle/arc"),
    );
  });

  /**
   * The anti-drift property at the RENDER level: the rail and the catalogue
   * read one predicate, so a verb the rail proposes must be a live row.
   */
  it("agrees with the offer rail about the same selection", () => {
    drawUnsavedRectangle();
    const store = useSketchStore.getState();
    store.clearSelection();
    store.selectAt({ x: 20, y: 0 }, 1); // the rectangle's bottom edge
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    // One line: D dimensions it, and an angle needs a second line.
    expect(catalogueRow("distance")).toHaveAttribute("data-available", "true");
    expect(catalogueRow("angle")).toHaveAttribute("data-available", "false");
    const offers = screen.getAllByTestId(/^verb-hint-/);
    expect(offers.length).toBeGreaterThan(0);
    for (const offer of offers) {
      const action = (offer.getAttribute("data-testid") ?? "").replace(
        "verb-hint-",
        "",
      );
      expect(
        catalogueRow(action),
        `the rail offered ${action}; the catalogue must call it live`,
      ).toHaveAttribute("data-available", "true");
    }
  });

  it("names the two-lines form of Symmetric, which REACH-1 made real", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);
    // The caption promised only "two points about a line" long after
    // `applyConstraintAction` had learned two lines plus a centerline — a
    // catalogue steering people away from a selection the verb accepts.
    expect(catalogueRow("symmetric")?.getAttribute("aria-label")).toMatch(
      /two lines about a selected centerline/i,
    );
  });
});

/**
 * THE FINISH GROUP DURING AN AUTOSAVE — the ~280 ms window in which the one
 * control that ends a sketch did nothing at all.
 *
 * `sketch-save` read `disabled={saving || …}`, and `saving` is `syncPending`,
 * which the debounced autosave raises for the length of a write. QA measured
 * the button going `aria-disabled="true"` 208/236/244 ms after an edit settles
 * and clearing at 481/513/526 ms (three runs); a real `page.mouse.click` at the
 * button's own centre inside that window resolved to `sketch-save` — the event
 * reached the button, nothing was on top of it — and the strip was still
 * mounted thirty seconds later. `ToolButton` swallows a click on an
 * `aria-disabled` control, so there was no queue, no re-arm, and no feedback.
 *
 * These cases are the cheap half of the gate. They can see that the control is
 * REACHABLE while a save is in flight and that a refusal, where one survives,
 * carries its reason — they cannot see that the click lands, because that is a
 * property of the page, not of this component. `apps/web/e2e/full-flow.spec.ts`
 * owns that half, clicking inside the real busy window against the real stack.
 */
describe("a save in flight is reported, not used as a refusal", () => {
  it("keeps SAVE reachable while an autosave is writing", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={true} saveError={null} />);

    expectNotGated(screen.getByTestId("sketch-save"));
  });

  it("delivers the click — the intent is never dropped on the floor", () => {
    drawUnsavedRectangle();
    const onSave = vi.fn();
    render(<SketchStrip onSave={onSave} saving={true} saveError={null} />);

    fireEvent.click(screen.getByTestId("sketch-save"));

    // The whole defect in one assertion: this was 0.
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("still SAYS a save is running — busy is a report, not a gate", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={true} saveError={null} />);

    const save = screen.getByTestId("sketch-save");
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save.textContent).toContain("Saving…");
  });

  it("keeps EXIT reachable too — it is not the destructive step", () => {
    drawUnsavedRectangle();
    render(<SketchStrip onSave={vi.fn()} saving={true} saveError={null} />);

    expectNotGated(screen.getByTestId("sketch-exit"));
  });

  it("refuses the DISCARD confirm and says why, where the user is looking", () => {
    drawUnsavedRectangle();
    const { rerender } = render(
      <SketchStrip onSave={vi.fn()} saving={false} saveError={null} />,
    );
    // Arm the confirm first: it only exists once Exit has asked.
    fireEvent.click(screen.getByTestId("sketch-exit"));
    rerender(<SketchStrip onSave={vi.fn()} saving={true} saveError={null} />);

    const discard = screen.getByTestId("sketch-discard-confirm");
    // This one refusal is REAL — a discard cannot call back a create already on
    // the wire — so it stays gated, and gated the way this product gates:
    // `aria-disabled`, still hoverable and focusable, so the reason is readable.
    expectGated(discard);
    expect(discard.textContent).toContain("wait — a save is landing");
  });

  it("still refuses an EMPTY sketch, and the caption names the reason", () => {
    const store = () => useSketchStore.getState();
    store().begin();
    store().choosePlane("XY");
    render(<SketchStrip onSave={vi.fn()} saving={false} saveError={null} />);

    const save = screen.getByTestId("sketch-save");
    expectGated(save);
    expect(save.textContent).toContain("nothing drawn yet");
  });
});

describe("the offset-plane panel explains a grey Sketch here (REASON-GATE)", () => {
  /*
   * The panel's commit used the native `disabled` attribute and no sentence:
   * clear the distance and "Sketch here" went grey, dropped out of the
   * accessibility tree, could not be hovered or focused, and said nothing. The
   * product rule every feature editor follows is "the action is enabled iff
   * there is no blocker sentence, and the sentence is shown" — one
   * computation, two readings (`submitBlocker.ts`).
   */
  function openOffsetPanel(onAuthor = vi.fn()) {
    useSketchStore.getState().begin();
    render(
      <SketchStrip
        onSave={vi.fn()}
        saving={false}
        saveError={null}
        onAuthorOffsetPlane={onAuthor}
      />,
    );
    fireEvent.click(screen.getByTestId("datum-offset-plane"));
    return {
      field: screen.getByTestId("offset-plane-offset"),
      confirm: screen.getByTestId("offset-plane-confirm"),
      onAuthor,
    };
  }

  /** The text the confirm's accessible description resolves to. */
  function description(el: HTMLElement): string {
    const ids = (el.getAttribute("aria-describedby") ?? "").split(" ");
    return ids
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
  }

  it("an empty distance gates the action AND names the way out", () => {
    const { field, confirm, onAuthor } = openOffsetPanel();
    fireEvent.change(field, { target: { value: "" } });
    expectGated(confirm);
    expect(confirm.textContent).toContain("Enter the offset.");
    // The same sentence reaches a screen reader, not a parallel one.
    expect(description(confirm)).toBe("Enter the offset.");
    fireEvent.click(confirm);
    expect(onAuthor).not.toHaveBeenCalled();
  });

  it("an unparseable distance says CHECK, not ENTER", () => {
    const { field, confirm } = openOffsetPanel();
    fireEvent.change(field, { target: { value: "abc" } });
    expectGated(confirm);
    expect(confirm.textContent).toContain("Check the offset.");
  });

  it("a valid distance carries no gate and no sentence, and commits", () => {
    const { field, confirm, onAuthor } = openOffsetPanel();
    fireEvent.change(field, { target: { value: "-12.5" } });
    expectNotGated(confirm);
    expect(confirm.querySelector("[data-disabled-reason]")).toBeNull();
    fireEvent.click(confirm);
    expect(onAuthor).toHaveBeenCalledWith({
      kind: "offset",
      base: "XY",
      offset_mm: -12.5,
      flip: false,
    });
  });
});
