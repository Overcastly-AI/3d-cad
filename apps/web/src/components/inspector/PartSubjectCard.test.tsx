import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FeatureResponse, OverlayFace } from "../../api/parts";
import { computeBodies } from "../../features/bodies";
import type { PartSubject } from "../../features/partSubject";
import { makerOf, partSubject } from "../../features/partSubject";
import type { MadeFaces } from "../../routes/part/usePickOverlays";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { cleanCube } from "../../test/partBuildFixture";
import { DocumentUnitProvider } from "../../units/documentUnit";
import { bodyKey, usePartViewStore } from "../../viewport/partView";
import type { MaterialControls } from "../MaterialSection";
import { PartSubjectCard } from "./PartSubjectCard";

function made(id: string, name: string, type: string, params: object = {}) {
  return {
    id,
    name,
    part_id: "p",
    order_index: 0,
    created_at: "",
    updated_at: "",
    rolled_back: false,
    feature: { type, version: 1, params },
  } as unknown as FeatureResponse;
}
const from = (feature_id: string, merge = true) => ({
  profile: { kind: "feature", feature_id },
  distance_mm: 5,
  operation: "add",
  direction: "normal",
  merge,
});
const FEATURES = [
  made("s1", "Base sketch", "sketch"),
  made("e1", "Base", "extrude", from("s1")),
  made("e2", "Lid", "extrude", from("s1", false)),
];
const [SKETCH, BASE, LID] = FEATURES as [
  FeatureResponse,
  FeatureResponse,
  FeatureResponse,
];
const BODIES = computeBodies(FEATURES);
const face = (index: number, area_mm2: number, feature_id = "e1") =>
  ({
    index,
    planar: true,
    feature_id,
    signature: {
      area_mm2,
      normal: { x: 0, y: 0, z: 1 },
      centroid: { x: 0, y: 0, z: 0 },
    },
  }) as unknown as OverlayFace;

const input = {
  features: FEATURES,
  bodies: BODIES,
  selectedFeatureId: null,
  pickedBody: null,
  faces: [] as OverlayFace[],
  commandOpen: false,
};

const material: MaterialControls = {
  library: [
    {
      key: "steel_1018",
      name: "Steel (AISI 1018)",
      group: "Carbon and alloy steel",
      construction: false,
      density_kg_m3: 7870,
      source: "",
    },
  ],
  libraryError: null,
  assignment: { default_material: "steel_1018", bodies: [] },
  rows: BODIES.map((body) => ({
    baseFeatureId: body.baseFeatureId,
    name: body.label,
    ordinal: body.ordinal,
    material: "steel_1018",
    massG: 120,
    override: null,
    evaluated: true,
  })),
  error: null,
  mine: [],
  busy: false,
  assign: vi.fn(async () => true),
  onOpenPicker: vi.fn(),
};

function show(
  subject: PartSubject,
  isWhole = false,
  madeFaces: MadeFaces = "some",
) {
  if (subject.is === "part") throw new Error("nothing is selected");
  const on = {
    onSelect: vi.fn(),
    onEdit: vi.fn(),
    onClear: vi.fn(),
    onFaceLook: vi.fn(),
    onSketch: vi.fn(),
    onHole: vi.fn(),
  };
  render(
    <DocumentUnitProvider unit="mm">
      <PartSubjectCard
        subject={subject}
        madeBy={
          subject.is === "faces" ? makerOf(subject.faces, FEATURES) : undefined
        }
        madeFaces={madeFaces}
        features={FEATURES}
        plugins={undefined}
        build={cleanCube()}
        material={material}
        faces={{ stored: [], entries: [] }}
        isWhole={isWhole}
        {...on}
      />
    </DocumentUnitProvider>,
  );
  return on;
}
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("what the right panel is about", () => {
  it("is the part while nothing is selected, or while a command is open", () => {
    expect(partSubject(input).is).toBe("part");
    expect(
      partSubject({ ...input, selectedFeatureId: "e1", commandOpen: true }).is,
    ).toBe("part");
  });

  it("is a body only while its own row is the pick", () => {
    const pickedBody = { key: bodyKey("e2"), featureId: "e2" };
    const at = { ...input, pickedBody };
    expect(partSubject({ ...at, selectedFeatureId: "e2" })).toMatchObject({
      is: "body",
      madeBy: { id: "e2" },
    });
    expect(partSubject({ ...at, selectedFeatureId: "e1" }).is).toBe("feature");
    expect(partSubject(at).is).toBe("part");
  });

  it("is the lit faces when no feature is selected", () => {
    const faces = [face(1, 10)];
    expect(partSubject({ ...input, faces }).is).toBe("faces");
    expect(partSubject({ ...input, faces, selectedFeatureId: "e1" }).is).toBe(
      "feature",
    );
  });

  it("is the part again once the selected feature is gone", () => {
    expect(partSubject({ ...input, selectedFeatureId: "gone" }).is).toBe(
      "part",
    );
  });
});

describe("a selected body", () => {
  const subject: PartSubject = {
    is: "body",
    body: BODIES[1]!,
    madeBy: LID,
  };
  beforeEach(() => {
    usePartViewStore.setState({ view: {}, partitioned: true });
  });

  it("opens the picker on that body, and goes to what made it", () => {
    const on = show(subject);
    press("Material: Steel (AISI 1018). Change");
    expect(material.onOpenPicker).toHaveBeenCalledWith("e2");
    expect(screen.getByTestId("selected-mass")).toHaveTextContent("120 g");
    press("Lid");
    expect(on.onSelect).toHaveBeenCalledWith(LID);
    press("Clear selection");
    expect(on.onClear).toHaveBeenCalled();
  });

  it("is drawn as asked", () => {
    show(subject);
    press("Ghost");
    expect(screen.getByRole("button", { name: "Ghost" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    press("Hidden");
    expect(usePartViewStore.getState().view[bodyKey("e2")]?.hidden).toBe(true);
  });

  it("leaves material and mass to the numbers below when it is the part", () => {
    show(subject, true);
    expect(screen.queryByTestId("selected-material")).toBeNull();
    expect(screen.queryByTestId("selected-mass")).toBeNull();
  });
});

describe("a selected feature", () => {
  it("says where it is in the build, and links both ways", () => {
    const on = show({ is: "feature", feature: BASE });
    expect(screen.getByTestId("selected-step")).toHaveTextContent("2 of 3");
    press("Base sketch");
    expect(on.onSelect).toHaveBeenCalledWith(SKETCH);
    press("Edit");
    expect(on.onEdit).toHaveBeenCalledWith(BASE);
  });

  it("lists what uses it", () => {
    show({ is: "feature", feature: SKETCH });
    expect(
      screen.getAllByTestId("used-by").map((row) => row.textContent),
    ).toEqual(["Base", "Lid"]);
  });

  it("says so when no face it made is left", () => {
    show({ is: "feature", feature: BASE }, false, "none");
    expect(screen.getByTestId("selected-no-faces")).toHaveTextContent(
      "No face it made is left on the part.",
    );
    cleanup();
    // A sketch never makes one, and before geometry answers nobody knows.
    show({ is: "feature", feature: SKETCH }, false, "none");
    expect(screen.queryByTestId("selected-no-faces")).toBeNull();
    cleanup();
    show({ is: "feature", feature: BASE }, false, "not known");
    expect(screen.queryByTestId("selected-no-faces")).toBeNull();
  });

  it("sends a long list to the browser", () => {
    const users = Array.from({ length: 5 }, (_, i) =>
      made(`u${i}`, `Boss ${i}`, "extrude", from("s1")),
    );
    render(
      <DocumentUnitProvider unit="mm">
        <PartSubjectCard
          subject={{ is: "feature", feature: SKETCH }}
          madeBy={undefined}
          madeFaces="none"
          features={[SKETCH, ...users]}
          plugins={undefined}
          build={cleanCube()}
          material={material}
          faces={{ stored: [], entries: [] }}
          isWhole={false}
          onSelect={vi.fn()}
          onEdit={vi.fn()}
          onClear={vi.fn()}
          onFaceLook={vi.fn()}
          onSketch={vi.fn()}
          onHole={vi.fn()}
        />
      </DocumentUnitProvider>,
    );
    press("5 features");
    expect(usePartBrowserStore.getState().usersOf).toBe("s1");
  });
});

describe("a selected face", () => {
  it("has its area, its maker, its look and what is done on it", () => {
    const top = face(4, 5026);
    const on = show({ is: "faces", faces: [top] });
    expect(screen.getByTestId("selected-area")).toHaveTextContent("5,026");
    press("Base");
    expect(on.onSelect).toHaveBeenCalledWith(BASE);
    press("Appearance of this face: Same as the body. Change");
    expect(on.onFaceLook).toHaveBeenCalledWith([4]);
    press("Sketch here");
    expect(on.onSketch).toHaveBeenCalledWith(top);
    press("Hole");
    expect(on.onHole).toHaveBeenCalled();
  });

  it("is a hole's wall by its diameter, with no area nobody has measured", () => {
    const wall = {
      index: 7,
      planar: false,
      feature_id: "e1",
      cylinder: { radius_mm: 5 },
    } as unknown as OverlayFace;
    show({ is: "faces", faces: [wall] });
    expect(screen.getByRole("heading")).toHaveTextContent("Cylindrical face");
    expect(screen.getByTestId("selected-size")).toHaveTextContent("Diameter");
    expect(screen.getByTestId("selected-size")).toHaveTextContent("10");
    expect(screen.queryByTestId("selected-area")).toBeNull();
    expect(screen.queryByTestId("selected-sketch")).toBeNull();
    expect(screen.getByTestId("made-by")).toHaveTextContent("Base");
  });

  it("adds several up, and offers nothing that needs one", () => {
    show({ is: "faces", faces: [face(1, 10), face(2, 20, "e2")] });
    expect(screen.getByRole("heading")).toHaveTextContent("2 flat faces");
    expect(screen.getByTestId("selected-area")).toHaveTextContent("30");
    expect(screen.queryByTestId("made-by")).toBeNull();
    expect(screen.queryByTestId("selected-sketch")).toBeNull();
  });
});
