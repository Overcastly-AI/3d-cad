/**
 * ExtrudeEditor — the DOM half of the extrude authoring loop: does the form
 * publish what the user chose, in the unit the document is in?
 *
 * This is the other end of FINDINGS burn-down 2026-07-25 #5. That defect had
 * two halves: the viewport ignored `operation` when shading the ghost (locked
 * out in `viewport/extrudeGhost.test.ts`, below the r3f seam) and nothing
 * verified the editor even PUBLISHED the operation into the preview projection.
 * A dead field is only visible where it is produced and where it is consumed;
 * these cover the producing end.
 *
 * The viewport itself is a WebGL component jsdom cannot render, so the contract
 * asserted here is the props boundary — the `ExtrudePreviewState` handed up to
 * PartPage — not the pixels.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { Profiler } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ExtrudeParams } from "../api/parts";
import type { DatumFacePick, DatumFaceSlot, DatumRef } from "../features/datum";
import {
  defaultExtrudeForm,
  describeExtrudeDirection,
  type ExtrudeDirection,
  type ExtrudeForm,
  type ExtrudeOperation,
  type ExtrudePreviewState,
  formFromParams,
  type PlaneProvenance,
  type ProfileOption,
} from "../features/extrude";
import { DocumentUnitProvider } from "../units/documentUnit";
import { ExtrudeEditor, sweepRemovesNothing } from "./ExtrudeEditor";
import type { LengthUnit } from "@loft/design";
import { expectGated } from "../test/gated";

const PROFILES: ProfileOption[] = [
  { id: "sk1", name: "Sketch 1", provenance: "base" },
];

/** Two profiles: one on a datum plane, one seated on a model face (FB-4). */
const MIXED_PROFILES: ProfileOption[] = [
  { id: "sk1", name: "Sketch 1", provenance: "base" },
  { id: "sk2", name: "Sketch on face", provenance: "face" },
];

interface EditorOverrides {
  unit?: LengthUnit;
  onPreviewChange?: (p: ExtrudePreviewState | null) => void;
  onSubmit?: (p: ExtrudeParams) => void;
  error?: string | null;
  profiles?: ProfileOption[];
  initial?: ExtrudeForm;
  datumRefs?: DatumRef[];
  canPickFace?: boolean;
  onToggleFacePick?: (slot: DatumFaceSlot) => void;
  facePick?: DatumFacePick | null;
}

function renderEditor(overrides: EditorOverrides = {}) {
  const onPreviewChange = overrides.onPreviewChange ?? vi.fn();
  const onSubmit = overrides.onSubmit ?? vi.fn();
  const onCancel = vi.fn();
  const initial = overrides.initial ?? defaultExtrudeForm("sk1");
  const element = (more: EditorOverrides = {}) => {
    const props = { ...overrides, ...more };
    return (
      <DocumentUnitProvider unit={props.unit ?? "mm"}>
        <ExtrudeEditor
          mode="create"
          profiles={props.profiles ?? PROFILES}
          initial={initial}
          onSubmit={onSubmit}
          onCancel={onCancel}
          saving={false}
          error={props.error ?? null}
          onPreviewChange={onPreviewChange}
          datumRefs={props.datumRefs}
          canPickFace={props.canPickFace}
          onToggleFacePick={props.onToggleFacePick}
          facePick={props.facePick}
        />
      </DocumentUnitProvider>
    );
  };
  const view = render(element());
  return { ...view, element, onPreviewChange, onSubmit, onCancel };
}

/** The last non-null preview the editor published. */
function lastPreview(
  spy: ReturnType<typeof vi.fn>,
): ExtrudePreviewState | null {
  const calls = spy.mock.calls as Array<[ExtrudePreviewState | null]>;
  for (let i = calls.length - 1; i >= 0; i--) {
    const preview = calls[i]?.[0] ?? null;
    if (preview !== null) return preview;
  }
  return null;
}

describe("ExtrudeEditor preview projection", () => {
  it("publishes the seeded form as a preview on open", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ onPreviewChange });
    expect(lastPreview(onPreviewChange)).toEqual({
      profileFeatureId: "sk1",
      distanceMm: 10,
      direction: "normal",
      extent: "one_side",
      operation: "add",
      twistDeg: 0,
      twistCentre: null,
    });
  });

  it("carries the CHOSEN operation into the preview (the dead-field bug)", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ onPreviewChange });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(lastPreview(onPreviewChange)?.operation).toBe("cut");
    fireEvent.click(screen.getByTestId("extrude-op-add"));
    expect(lastPreview(onPreviewChange)?.operation).toBe("add");
  });

  it("carries the chosen direction into the preview", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ onPreviewChange });
    fireEvent.click(screen.getByTestId("extrude-dir-reverse"));
    expect(lastPreview(onPreviewChange)?.direction).toBe("reverse");
  });

  it("publishes the distance in canonical mm from an inch document", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ unit: "in", onPreviewChange });
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "2" },
    });
    expect(lastPreview(onPreviewChange)?.distanceMm).toBeCloseTo(50.8, 9);
  });

  it("clears the ghost when the form goes incomplete", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ onPreviewChange });
    onPreviewChange.mockClear();
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "" },
    });
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });

  it("clears the ghost on unmount so a closed editor leaves nothing behind", () => {
    const onPreviewChange = vi.fn();
    const { unmount } = renderEditor({ onPreviewChange });
    onPreviewChange.mockClear();
    unmount();
    expect(onPreviewChange).toHaveBeenLastCalledWith(null);
  });
});

describe("ExtrudeEditor form", () => {
  it("labels the distance cell in the document unit", () => {
    renderEditor({ unit: "in" });
    // The unit is stamped on the cell, not left implicit — an inch document
    // must never present a bare number the user reads as millimetres.
    expect(screen.getByText("in")).toBeInTheDocument();
  });

  it("submits a canonical-mm distance converted from the document unit", () => {
    const onSubmit = vi.fn();
    renderEditor({ unit: "in", onSubmit });
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "1" },
    });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params.distance_mm).toBeCloseTo(25.4, 9);
    expect(params.profile).toEqual({ kind: "feature", feature_id: "sk1" });
  });

  it("keeps a stored twist when only the depth is edited (loft-script helical gear)", () => {
    // d823af9 added `twist_angle_deg` / `twist_center`; this editor shows
    // neither. Opening a loft-script gear and changing its depth used to PATCH
    // a fresh five-field envelope, and the twist was gone.
    const stored: ExtrudeParams = {
      profile: { kind: "feature", feature_id: "sk1" },
      distance_mm: 20,
      operation: "add",
      direction: "normal",
      merge: true,
      twist_angle_deg: 12.358,
      twist_center: { x: 1.5, y: -2 },
    };
    const onSubmit = vi.fn();
    renderEditor({ onSubmit, initial: formFromParams(stored, "mm") });
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "25" },
    });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ ...stored, distance_mm: 25 });
  });

  it("sends the neutral merge flag on a cut, whatever the stale toggle said", () => {
    const onSubmit = vi.fn();
    renderEditor({ onSubmit });
    fireEvent.click(screen.getByTestId("extrude-merge"));
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params.operation).toBe("cut");
    expect(params.merge).toBe(true);
  });

  it("hides the merge choice on a cut — it is meaningless there", () => {
    renderEditor();
    expect(screen.getByTestId("extrude-merge")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.queryByTestId("extrude-merge")).not.toBeInTheDocument();
  });

  it("explains a bad distance instead of silently disabling Save", () => {
    renderEditor();
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "-3" },
    });
    expect(
      screen.getByText("Distance must be a positive length."),
    ).toBeInTheDocument();
    expectGated(screen.getByTestId("extrude-submit"));
  });

  it("surfaces a server failure as an alert, not a swallowed error", () => {
    renderEditor({ error: "The profile is not a closed region." });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The profile is not a closed region.");
  });
});

// FB-4 — the founder's cut "somehow misses everything going a different way".
// A sketch on a model face inherits that face's OUTWARD normal, so the choice
// of Cut has to carry the direction with it, and the user has to SEE it.
describe("ExtrudeEditor cut direction on a face-seated sketch", () => {
  const faceForm = defaultExtrudeForm("sk2", "face");

  it("turns a cut into the material and publishes it to the ghost", () => {
    const onPreviewChange = vi.fn();
    renderEditor({
      profiles: MIXED_PROFILES,
      initial: faceForm,
      onPreviewChange,
    });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.getByTestId("extrude-dir-reverse")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const preview = lastPreview(onPreviewChange);
    expect(preview?.operation).toBe("cut");
    expect(preview?.direction).toBe("reverse");
  });

  it("submits the resolved direction, not the seeded one", () => {
    const onSubmit = vi.fn();
    renderEditor({ profiles: MIXED_PROFILES, initial: faceForm, onSubmit });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params.operation).toBe("cut");
    expect(params.direction).toBe("reverse");
  });

  it("keeps a direction the user picked when the operation changes", () => {
    renderEditor({ profiles: MIXED_PROFILES, initial: faceForm });
    fireEvent.click(screen.getByTestId("extrude-dir-normal"));
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.getByTestId("extrude-dir-normal")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("leaves a datum-plane sketch alone — no material side to infer", () => {
    renderEditor();
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.getByTestId("extrude-dir-normal")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("re-defaults when the profile is retargeted at a face-seated sketch", () => {
    renderEditor({ profiles: MIXED_PROFILES });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.getByTestId("extrude-dir-normal")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.change(screen.getByTestId("extrude-profile"), {
      target: { value: "sk2" },
    });
    expect(screen.getByTestId("extrude-dir-reverse")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("says where the sweep goes in words, before Save", () => {
    renderEditor({ profiles: MIXED_PROFILES, initial: faceForm });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(screen.getByTestId("extrude-direction-hint")).toHaveTextContent(
      "Cuts into the part",
    );
    // …and warns when the user overrides it back out of the solid.
    fireEvent.click(screen.getByTestId("extrude-dir-normal"));
    expect(screen.getByTestId("extrude-direction-hint")).toHaveTextContent(
      "nothing to remove",
    );
  });
});

// FB-19 — the sweep note moved behind a balloon affordance, which is only safe
// if the WARNING never goes with it. Two independent things have to hold: the
// predicate that decides "this is a warning" must agree with the sentence, and
// the row must render the two states differently.
describe("ExtrudeEditor sweep note (FB-19 density)", () => {
  const faceForm = defaultExtrudeForm("sk2", "face");
  const OPERATIONS: ExtrudeOperation[] = ["add", "cut"];
  const DIRECTIONS: ExtrudeDirection[] = ["normal", "reverse"];
  const SEATS: PlaneProvenance[] = ["face", "base"];

  it("flags exactly the sweeps whose own sentence says they remove nothing", () => {
    // The cross-derivation guard. `sweepRemovesNothing` is computed from the
    // three inputs, NOT by sniffing the prose — so this walks all eight
    // combinations and demands the two derivations agree. Reword the sentence
    // without moving the predicate (or vice versa) and this reddens, instead of
    // the warning quietly folding itself back into the balloon.
    const disagreements: string[] = [];
    for (const operation of OPERATIONS) {
      for (const direction of DIRECTIONS) {
        for (const provenance of SEATS) {
          const sentence = describeExtrudeDirection(
            operation,
            direction,
            provenance,
          );
          const saysNothing = sentence.includes("nothing to remove");
          const flagged = sweepRemovesNothing(operation, direction, provenance);
          if (saysNothing !== flagged) {
            disagreements.push(
              `${operation}/${direction}/${provenance}: sentence=${String(
                saysNothing,
              )} predicate=${String(flagged)} — "${sentence}"`,
            );
          }
        }
      }
    }
    expect(disagreements).toEqual([]);
    // Sanity: the walk must actually have found the warning case, or the
    // comparison above passes by covering nothing (all([]) is true).
    expect(sweepRemovesNothing("cut", "normal", "face")).toBe(true);
  });

  it("keeps an ordinary sweep note behind the balloon", () => {
    renderEditor({ profiles: MIXED_PROFILES, initial: faceForm });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    const note = screen.getByTestId("extrude-direction-hint");
    expect(note).toHaveAttribute("hidden");
    fireEvent.click(screen.getByTestId("extrude-direction-hint-toggle"));
    expect(note).not.toHaveAttribute("hidden");
  });

  it("pins the warning open, with no toggle to put it away", () => {
    renderEditor({ profiles: MIXED_PROFILES, initial: faceForm });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    fireEvent.click(screen.getByTestId("extrude-dir-normal"));
    expect(screen.getByTestId("extrude-direction-hint")).not.toHaveAttribute(
      "hidden",
    );
    expect(screen.queryByTestId("extrude-direction-hint-toggle")).toBeNull();
  });

  it("states the merge OUTCOME in the control's own label", () => {
    // The permanently-resident helper sentence is gone because the label does
    // its job: one element, one job (FB-19).
    renderEditor();
    expect(screen.getByTestId("extrude-merge")).toHaveAccessibleName(
      "Fuse into the touching body",
    );
    fireEvent.click(screen.getByTestId("extrude-merge"));
    expect(screen.getByTestId("extrude-merge")).toHaveAccessibleName(
      "Start a new body",
    );
  });
});

describe("ExtrudeEditor server errors", () => {
  it("surfaces a server failure as an alert, not a swallowed error", () => {
    renderEditor({ error: "The profile is not a closed region." });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The profile is not a closed region.");
  });
});

describe("ExtrudeEditor — the gauge writes the field in the SAME commit", () => {
  /**
   * Mounts the editor under a `<Profiler>` whose `onRender` reads the field
   * straight off the DOM at every commit. That is the property under test:
   * not "the field ends up right" (an effect gets there too, one commit late)
   * but "no commit ever shows the field behind the override it was handed" —
   * the one-commit lag that let the rod and the field disagree after a release.
   */
  function mountTracked(initial: ExtrudeForm) {
    const commits: string[] = [];
    const readField = () =>
      screen.queryByTestId<HTMLInputElement>("extrude-distance")?.value ??
      "<none>";
    let props: {
      initial: ExtrudeForm;
      depthOverride: { mm: number } | null;
      unit: LengthUnit;
    } = { initial, depthOverride: null, unit: "mm" };
    const tree = () => (
      <Profiler id="extrude" onRender={() => commits.push(readField())}>
        <DocumentUnitProvider unit={props.unit}>
          <ExtrudeEditor
            mode="create"
            profiles={PROFILES}
            initial={props.initial}
            onSubmit={vi.fn()}
            onCancel={vi.fn()}
            saving={false}
            error={null}
            depthOverride={props.depthOverride}
          />
        </DocumentUnitProvider>
      </Profiler>
    );
    const view = render(tree());
    return {
      commits,
      rerender: (next: Partial<typeof props>) => {
        props = { ...props, ...next };
        commits.length = 0;
        view.rerender(tree());
      },
    };
  }

  const field = () => screen.getByTestId("extrude-distance");

  it("the dragged value is in the field on the commit that carries it", () => {
    const t = mountTracked(defaultExtrudeForm("sk1"));
    t.rerender({ depthOverride: { mm: 26 } });
    // One commit, already reading 26. The effect this replaced produced
    // ["10", "26"]: a commit in which the field was a drag step behind.
    expect(t.commits).toEqual(["26"]);
  });

  it("a typed edit after a drag is not overwritten by the next render", () => {
    // The in-render write must run once per NEW override, never per render —
    // otherwise the field could not be typed into while an override stands.
    const t = mountTracked(defaultExtrudeForm("sk1"));
    const override = { mm: 26 };
    t.rerender({ depthOverride: override });
    fireEvent.change(field(), { target: { value: "33" } });
    t.rerender({ depthOverride: override });
    expect(field()).toHaveValue("33");
  });

  it("dragging back to the same number still arrives (the box is new)", () => {
    const t = mountTracked(defaultExtrudeForm("sk1"));
    t.rerender({ depthOverride: { mm: 26 } });
    fireEvent.change(field(), { target: { value: "33" } });
    t.rerender({ depthOverride: { mm: 26 } });
    expect(field()).toHaveValue("26");
  });

  it("a retarget re-seeds the field, and a drag in the same render lands on top", () => {
    const t = mountTracked(defaultExtrudeForm("sk1"));
    t.rerender({ depthOverride: { mm: 26 } });
    t.rerender({
      initial: { ...defaultExtrudeForm("sk1"), distanceInput: "40" },
    });
    expect(field()).toHaveValue("40");
    t.rerender({
      initial: { ...defaultExtrudeForm("sk1"), distanceInput: "50" },
      depthOverride: { mm: 12 },
    });
    expect(field()).toHaveValue("12");
  });

  it("a unit change re-writes a standing override in the new unit", () => {
    const t = mountTracked(defaultExtrudeForm("sk1"));
    t.rerender({ depthOverride: { mm: 25.4 } });
    t.rerender({ unit: "in" });
    expect(field()).toHaveValue("1");
  });
});

describe("ExtrudeEditor — a no-op Save sends the stored params back", () => {
  // The editor's OWN Save path (Enter in the distance field), in an inch
  // document, with a distance that has no inch text multiplying back to it:
  // only "an untouched field means the stored value" can carry it.
  for (const unit of ["mm", "in"] as const) {
    it(`byte-identical in a ${unit} document`, () => {
      const stored: ExtrudeParams = {
        profile: { kind: "feature", feature_id: "sk1" },
        distance_mm: 7.123456789012,
        operation: "add",
        direction: "normal",
        merge: true,
        twist_angle_deg: 31.280937437761875,
      };
      const onSubmit = vi.fn();
      renderEditor({ unit, onSubmit, initial: formFromParams(stored, unit) });
      fireEvent.keyDown(screen.getByTestId("extrude-distance"), {
        key: "Enter",
      });
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit.mock.calls[0]?.[0]).toEqual(stored);
    });
  }
});

describe("ExtrudeEditor — twist lives on Sweep now (TWIST-TO-SWEEP)", () => {
  /** A saved extrude whose twist axis is a point a script placed. */
  const LEGACY: ExtrudeParams = {
    profile: { kind: "feature", feature_id: "sk1" },
    distance_mm: 20,
    operation: "add",
    direction: "normal",
    merge: true,
    twist_angle_deg: 30,
    twist_center: { x: 25.400000000000002, y: 12.7 },
  };

  it("has no Twist field, axis control or cost note on a new extrude", () => {
    renderEditor();
    expect(screen.queryByTestId("extrude-twist")).toBeNull();
    expect(screen.queryByTestId("extrude-twist-centre-origin")).toBeNull();
    expect(screen.queryByTestId("extrude-twist-slow")).toBeNull();
    expect(screen.queryByTestId("extrude-legacy-twist")).toBeNull();
    expect(screen.queryByText(/twist/i)).toBeNull();
  });

  it("says a stored twist is legacy, read-only, in the document's unit", () => {
    renderEditor({ unit: "in", initial: formFromParams(LEGACY, "in") });
    const note = screen.getByTestId("extrude-legacy-twist");
    // Through the unit formatter, never the raw float (25.400000000000002 mm).
    expect(note).toHaveTextContent(
      "Twisted 30° about (1, 0.5) in (legacy). Use Sweep for new twists.",
    );
    expect(screen.queryByTestId("extrude-twist")).toBeNull();
  });

  it("says it without an axis when the twist is about the sketch origin", () => {
    const aboutOrigin: ExtrudeParams = { ...LEGACY };
    delete aboutOrigin.twist_center;
    renderEditor({ initial: formFromParams(aboutOrigin, "mm") });
    expect(screen.getByTestId("extrude-legacy-twist")).toHaveTextContent(
      "Twisted 30° (legacy). Use Sweep for new twists.",
    );
  });

  it("keeps BOTH twist fields when the distance is edited (data safety)", () => {
    const onSubmit = vi.fn();
    renderEditor({ onSubmit, initial: formFromParams(LEGACY, "mm") });
    fireEvent.change(screen.getByTestId("extrude-distance"), {
      target: { value: "35" },
    });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ ...LEGACY, distance_mm: 35 });
  });

  it("previews the legacy twist, so the ghost matches the rebuild", () => {
    const onPreviewChange = vi.fn();
    renderEditor({ onPreviewChange, initial: formFromParams(LEGACY, "mm") });
    expect(lastPreview(onPreviewChange)).toMatchObject({
      twistDeg: 30,
      twistCentre: LEGACY.twist_center,
    });
  });
});

describe("ExtrudeEditor — the Symmetric extent (EXTRUDE-SYMMETRIC)", () => {
  it("submits symmetric and hides the direction, which means nothing then", () => {
    const onSubmit = vi.fn();
    const onPreviewChange = vi.fn();
    renderEditor({ onSubmit, onPreviewChange });
    expect(screen.getByTestId("extrude-dir-normal")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("extrude-extent"), {
      target: { value: "symmetric" },
    });
    expect(screen.queryByTestId("extrude-dir-normal")).toBeNull();
    expect(lastPreview(onPreviewChange)?.extent).toBe("symmetric");
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params.extent).toBe("symmetric");
  });

  it("works for a cut, and never warns that a symmetric cut misses", () => {
    const onSubmit = vi.fn();
    renderEditor({
      onSubmit,
      profiles: [{ id: "sk1", name: "Sketch on face", provenance: "face" }],
    });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    fireEvent.change(screen.getByTestId("extrude-extent"), {
      target: { value: "symmetric" },
    });
    expect(sweepRemovesNothing("cut", "normal", "face", "symmetric")).toBe(
      false,
    );
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params).toMatchObject({ operation: "cut", extent: "symmetric" });
  });

  it("a one-sided create sends no extent key at all", () => {
    const onSubmit = vi.fn();
    renderEditor({ onSubmit });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("extent");
  });

  it("is not offered over a stored legacy twist, which it cannot carry", () => {
    const twisted: ExtrudeParams = {
      profile: { kind: "feature", feature_id: "sk1" },
      distance_mm: 20,
      operation: "add",
      direction: "normal",
      merge: true,
      twist_angle_deg: 30,
    };
    renderEditor({ initial: formFromParams(twisted, "mm") });
    expect(screen.queryByTestId("extrude-extent")).toBeNull();
  });
});

describe("ExtrudeEditor — end conditions (EXTRUDE-EXTENTS)", () => {
  const extentValues = () =>
    Array.from(
      (screen.getByTestId("extrude-extent") as HTMLSelectElement).options,
    ).map((option) => option.value);
  const choose = (value: string) =>
    fireEvent.change(screen.getByTestId("extrude-extent"), {
      target: { value },
    });

  it("offers Fusion's list, with Through All on a cut only", () => {
    renderEditor({});
    expect(extentValues()).toEqual([
      "one_side",
      "symmetric",
      "to_next",
      "to_face",
    ]);
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    expect(extentValues()).toEqual([
      "one_side",
      "symmetric",
      "through_all",
      "through_all_both",
      "to_next",
      "to_face",
    ]);
  });

  it("Through All hides the distance, keeps it on the wire, and has no ghost", () => {
    const onSubmit = vi.fn();
    const onPreviewChange = vi.fn();
    renderEditor({ onSubmit, onPreviewChange });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    choose("through_all");
    expect(screen.queryByTestId("extrude-distance")).toBeNull();
    expect(screen.getByTestId("extrude-dir-normal")).toBeInTheDocument();
    expect(onPreviewChange.mock.calls.at(-1)?.[0]).toBeNull();
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params).toMatchObject({
      operation: "cut",
      extent: "through_all",
      distance_mm: 10,
    });
    expect(params).not.toHaveProperty("to_face");
  });

  it("a cut-only extent clears when Cut switches to Add", () => {
    const onSubmit = vi.fn();
    renderEditor({ onSubmit });
    fireEvent.click(screen.getByTestId("extrude-op-cut"));
    choose("through_all_both");
    fireEvent.click(screen.getByTestId("extrude-op-add"));
    expect(
      (screen.getByTestId("extrude-extent") as HTMLSelectElement).value,
    ).toBe("one_side");
    expect(screen.getByTestId("extrude-distance")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("extent");
  });

  it("To Face waits for a plane, then sends it", () => {
    const onSubmit = vi.fn();
    renderEditor({ onSubmit });
    choose("to_face");
    expect(screen.queryByTestId("extrude-dir-normal")).toBeNull();
    expectGated(screen.getByTestId("extrude-submit"));
    expect(
      screen.getByText("Choose a face or plane to extrude to."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("extrude-to-face"), {
      target: { value: "origin:XZ" },
    });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params).toMatchObject({
      extent: "to_face",
      to_face: { kind: "datum_plane", plane: "XZ" },
    });
  });

  it("To Face folds a picked face in once, as a stable face reference", () => {
    const onSubmit = vi.fn();
    const onToggleFacePick = vi.fn();
    const signature = {
      normal: { x: 0, y: 0, z: 1 },
      centroid: { x: 1, y: 2, z: 10 },
      area_mm2: 100,
      subshape_type: "face" as const,
      surface: "plane" as const,
    };
    const view = renderEditor({
      onSubmit,
      canPickFace: true,
      onToggleFacePick,
    });
    choose("to_face");
    fireEvent.click(screen.getByTestId("extrude-to-face-pick"));
    expect(onToggleFacePick).toHaveBeenCalledWith("extrude-to-face");
    view.rerender(
      view.element({
        onSubmit,
        canPickFace: true,
        onToggleFacePick,
        facePick: {
          nonce: 1,
          slot: "extrude-to-face",
          face: { signature, anchorId: "ex1" },
        },
      }),
    );
    expect(screen.getByTestId("extrude-to-face-face")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params.to_face).toMatchObject({
      kind: "subshape",
      feature_id: "ex1",
      subshape_type: "face",
    });
  });

  it("an edited To Face extrude re-sends its stored target unchanged", () => {
    const stored: ExtrudeParams = {
      profile: { kind: "feature", feature_id: "sk1" },
      distance_mm: 7,
      operation: "add",
      direction: "normal",
      merge: true,
      extent: "to_face",
      to_face: { kind: "feature", feature_id: "dt1" },
    };
    const onSubmit = vi.fn();
    renderEditor({
      onSubmit,
      initial: formFromParams(stored, "mm"),
      datumRefs: [{ id: "dt1", name: "Datum 1" }],
    });
    fireEvent.click(screen.getByTestId("extrude-submit"));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual(stored);
  });

  it("switching away from To Face drops the target", () => {
    const stored: ExtrudeParams = {
      profile: { kind: "feature", feature_id: "sk1" },
      distance_mm: 7,
      operation: "add",
      direction: "normal",
      merge: true,
      extent: "to_face",
      to_face: { kind: "datum_plane", plane: "XY" },
    };
    const onSubmit = vi.fn();
    renderEditor({ onSubmit, initial: formFromParams(stored, "mm") });
    choose("one_side");
    fireEvent.click(screen.getByTestId("extrude-submit"));
    const params = onSubmit.mock.calls[0]?.[0] as ExtrudeParams;
    expect(params).not.toHaveProperty("to_face");
    expect(params).not.toHaveProperty("extent");
    expect(params.distance_mm).toBe(7);
  });
});
