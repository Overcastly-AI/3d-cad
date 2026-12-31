/**
 * BodyInspector — the part title block, tested as the SIBLING of
 * `AssemblyInspector`.
 *
 * FINDINGS burn-down 2026-07-25 #7 was a drift defect: the part panel honoured
 * the document unit and the assembly panel silently did not, so one product
 * spoke two conventions and the same solid read `1.9156 in³` in one place and
 * `31,391.38 mm³` in the other. Covering only the panel that broke would leave
 * the pair free to drift again in the other direction, so both are pinned to
 * the same fixture and the same expectations.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Material } from "../api/materials";
import type { ShapeProperties } from "../api/tessellate";
import type { BodyMaterialRow } from "../features/materials";
import type { PartBuild } from "../features/partBuild";
import type { MaterialControls } from "./MaterialSection";
import {
  brokenFillet,
  cleanCube,
  rolledBack,
  strandedDownstream,
  unverified,
} from "../test/partBuildFixture";
import { DocumentUnitProvider } from "../units/documentUnit";
import { BodyInspector, BodyStatus } from "./BodyInspector";
import { partExportBinding } from "../features/partExport";
import { OutputDock } from "./OutputDrawer";
import { PartOutput } from "./header/PartOutput";
import type { LengthUnit } from "@loft/design";
import { usePanelFolds } from "../features/panelFolds";

/** The same 25.4 × 50.8 × 76.2 mm solid the assembly panel test uses. */
const PROPERTIES: ShapeProperties = {
  volume: 31391.38,
  surface_area: 6451.6,
  centroid: { x: 25.4, y: 50.8, z: 0 },
  bounding_box: {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 25.4, y: 50.8, z: 76.2 },
  },
  topology: { faces: 6, edges: 12, shells: 1 },
};

/**
 * The library AS SERVED (`GET /api/v1/materials`) — two real entries with their
 * handbook densities. Nothing in `apps/web` may type a density, so a fixture is
 * the only place one appears on this side of the wire.
 */
const LIBRARY: Material[] = [
  {
    key: "aluminium_6061",
    name: "Aluminum 6061",
    group: "Aluminum",
    construction: false,
    density_kg_m3: 2700,
    source: "ASM Metals Reference Book, typical",
  },
  {
    key: "steel_1018",
    name: "Steel (AISI 1018)",
    group: "Carbon and alloy steel",
    construction: false,
    density_kg_m3: 7870,
    source: "ASM Metals Reference Book, typical",
  },
  {
    key: "spf_lumber",
    name: "Spruce-pine-fir (SPF) lumber",
    group: "Wood",
    construction: true,
    density_kg_m3: 450,
    source:
      "AWC NDS 2018 Table 12.3.3A G = 0.42; Wood Handbook ch. 4, at 12% moisture content",
  },
];

function bodyRow(
  ordinal: number,
  name: string,
  material: BodyMaterialRow["material"],
  massG: number | null,
  override: BodyMaterialRow["override"] = null,
): BodyMaterialRow {
  return {
    baseFeatureId: `feat-${ordinal}`,
    name,
    ordinal,
    material,
    massG,
    override,
    evaluated: true,
  };
}

function controls(over: Partial<MaterialControls> = {}): MaterialControls {
  return {
    library: LIBRARY,
    libraryError: null,
    assignment: { default_material: null, bodies: [] },
    rows: [bodyRow(1, "Extrude1", null, null)],
    error: null,
    mine: [],
    busy: false,
    assign: vi.fn(async () => true),
    onOpenPicker: vi.fn(),
    ...over,
  };
}

/**
 * The readouts and the header's Export, fed by ONE `PartBuild` as in the
 * workspace, with the Output drawer open so its sentence is on screen. The
 * honesty this file exists to pin is that the two agree, which is exactly what
 * asserting across the composed pair proves.
 */
function renderInspector(
  unit: LengthUnit,
  properties: ShapeProperties | null = PROPERTIES,
  build: PartBuild = cleanCube(),
  material: MaterialControls = controls(),
) {
  const view = render(
    <DocumentUnitProvider unit={unit}>
      <BodyInspector
        name="Bracket"
        properties={properties}
        build={build}
        material={material}
      />
      <BodyStatus build={build} />
      <PartOutput partExport={partExportBinding("p1", build)} />
      <OutputDock />
    </DocumentUnitProvider>,
  );
  fireEvent.click(screen.getByTestId("part-export-button"));
  return view;
}

beforeEach(() => {
  usePanelFolds.setState({ open: { whole: false, details: true } });
});

describe("BodyInspector", () => {
  it("renders millimetre readouts unchanged in an mm part", () => {
    renderInspector("mm");
    const volume = screen.getByTestId("prop-volume");
    expect(volume).toHaveTextContent("31,391.38");
    expect(volume).toHaveTextContent("mm³");
    expect(screen.getByTestId("prop-extents")).toHaveTextContent(
      "25.4 × 50.8 × 76.2",
    );
  });

  it("converts every readout to the document unit in an inch part", () => {
    renderInspector("in");
    const volume = screen.getByTestId("prop-volume");
    expect(volume).toHaveTextContent("1.9156");
    expect(volume).toHaveTextContent("in³");
    expect(volume).not.toHaveTextContent("mm");
    expect(screen.getByTestId("prop-extents")).toHaveTextContent("1 × 2 × 3");
    expect(screen.getByTestId("prop-bbox-max")).toHaveTextContent("1, 2, 3");
  });

  it("reads the SAME numbers as the assembly panel for the same solid", () => {
    // The pair must not drift again: these are byte-for-byte the strings
    // AssemblyInspector.test.tsx asserts for the identical fixture.
    renderInspector("in");
    expect(screen.getByTestId("prop-volume")).toHaveTextContent("1.9156");
    expect(screen.getByTestId("prop-centroid")).toHaveTextContent("1, 2, 0");
    expect(screen.getByTestId("prop-extents")).toHaveTextContent("1 × 2 × 3");
  });

  it("leaves topology counts unitless — a face count is not a length", () => {
    renderInspector("in");
    const faces = screen.getByTestId("prop-faces");
    expect(faces).toHaveTextContent("6");
    expect(faces).not.toHaveTextContent("in");
  });

  it("shows an em dash rather than stale numbers with no body yet", () => {
    renderInspector("in", null);
    expect(screen.getByTestId("prop-volume")).toHaveTextContent("—");
    expect(screen.getByTestId("prop-bbox-min")).toHaveTextContent("—");
  });
});

/**
 * The J2 half: the STATUS cell and the EXPORT strip live in this panel, and both
 * used to be entitled to nothing — "Up to date" from `isFetching` and "Ready"
 * from "is there a mesh id". Both are now derived from the same build facts the
 * feature tree's SOLVE cell reads, so this panel is where the agreement (or the
 * regression) shows up in one render.
 */
describe("BodyInspector status + export honesty", () => {
  it("says Up to date only for a whole body built from the current tree", () => {
    renderInspector("mm");
    expect(screen.getByTestId("body-status")).toHaveTextContent("Up to date");
    expect(screen.getByTestId("body-status")).toHaveAttribute(
      "data-body-status",
      "up-to-date",
    );
    expect(screen.queryByTestId("body-status-detail")).toBeNull();
    expect(screen.getByTestId("part-export-status")).toHaveTextContent("Ready");
  });

  it("calls a broken tree's body PARTIAL in the STATUS cell and in the strip", () => {
    renderInspector("mm", PROPERTIES, brokenFillet());
    const status = screen.getByTestId("body-status");
    expect(status).toHaveTextContent("Partial");
    expect(status).toHaveAttribute("data-body-status", "partial");
    // Not "Up to date" — the exact string the audit found on this screen.
    expect(status).not.toHaveTextContent("Up to date");
    expect(screen.getByTestId("body-status-detail")).toHaveTextContent(
      "Fillet1 failed · 1 feature left out",
    );

    // ...and the strip agrees, in the SAME word the status cell just used
    // (EXPORT-3: the strip used to say "Fillet1 failed" and go inert, which
    // told the truth about the tree and nothing about the file). The two cells
    // now report one fact — this body is not the whole part — and the strip adds what
    // that costs the artifact.
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Partial",
    );
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "The file leaves out Fillet1, which failed",
    );
    expect(screen.getByTestId("part-export-step")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("names the failure and what is missing in ONE register line", () => {
    // The title block gets a tabular clause, not a paragraph: four lines of
    // prose here push the EXPORT strip below the fold at 1366x768, and the
    // gated export is the thing that matters most on a broken part. The full
    // sentence is the viewport notice's job (asserted in e2e).
    renderInspector("mm", PROPERTIES, strandedDownstream());
    expect(screen.getByTestId("body-status-detail")).toHaveTextContent(
      "Hole 1 failed · 3 features left out",
    );
  });

  it("lets a deliberate rollback export, labelled partial", () => {
    renderInspector("mm", PROPERTIES, rolledBack());
    expect(screen.getByTestId("body-status")).toHaveTextContent("Rolled back");
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Partial",
    );
    expect(screen.getByTestId("part-export-step")).not.toHaveAttribute(
      "aria-disabled",
    );
    expect(screen.getByTestId("part-export-notice")).toHaveTextContent(
      "name will say partial",
    );
  });

  it("refuses to vouch for a body whose tree has moved on", () => {
    renderInspector("mm", PROPERTIES, unverified());
    expect(screen.getByTestId("body-status")).toHaveTextContent("Unverified");
    expect(screen.getByTestId("part-export-status")).toHaveTextContent(
      "Unverified",
    );
    expect(screen.getByTestId("part-export-step")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

/**
 * THE MASS HALF (#57b, docs/design/materials.md §6). The wire made `mass_g`
 * nullable precisely so a surface can tell "nobody said what this is made of"
 * from "it weighs nothing". These pin the four places that distinction is easy
 * to collapse: the TITLE, the mass ROW, the glyph absence renders as, and the
 * name of the body responsible.
 */
describe("BodyInspector — mass is claimed only once a material exists", () => {
  const WITH_MASS: ShapeProperties = {
    ...PROPERTIES,
    mass_g: 27,
    center_of_mass: { x: 25.4, y: 50.8, z: 0 },
  };

  it("is titled PROPERTIES, with no mass row, while nothing is assigned", () => {
    renderInspector("mm");
    expect(screen.getByRole("group", { name: "Properties" })).toBeTruthy();
    // The exact string the audit found over a panel with no mass in it.
    expect(screen.queryByRole("group", { name: "Mass properties" })).toBeNull();
    expect(screen.queryByTestId("prop-mass")).toBeNull();
  });

  it("renders absence as absence — never `0 g`", () => {
    const { container } = renderInspector("mm");
    expect(container.textContent).not.toMatch(/\b0 (g|kg|lb)\b/);
    expect(screen.getByTestId("material-hint")).toHaveTextContent(
      "Choose a material to get a mass",
    );
    expect(screen.getByTestId("material-pick")).toHaveTextContent(
      "No material",
    );
  });

  it("earns the MASS PROPERTIES title once a mass exists", () => {
    renderInspector(
      "mm",
      WITH_MASS,
      cleanCube(),
      controls({
        assignment: { default_material: "aluminium_6061", bodies: [] },
        rows: [bodyRow(1, "Extrude1", "aluminium_6061", 27)],
      }),
    );
    expect(screen.getByRole("group", { name: "Mass properties" })).toBeTruthy();
    const mass = screen.getByTestId("prop-mass");
    // materials.md §8: 10000 mm³ of aluminium 6061 = 27.0 g exactly.
    expect(mass).toHaveTextContent("27");
    expect(mass).toHaveTextContent("g");
    expect(screen.queryByTestId("material-hint")).toBeNull();
    // The density that produced it, straight from the served library.
    expect(screen.getByTestId("material-density")).toHaveTextContent("2,700");
  });

  it("reads the mass in POUNDS in an inch document (one units seam)", () => {
    renderInspector(
      "in",
      WITH_MASS,
      cleanCube(),
      controls({
        assignment: { default_material: "aluminium_6061", bodies: [] },
        rows: [bodyRow(1, "Extrude1", "aluminium_6061", 27)],
      }),
    );
    const mass = screen.getByTestId("prop-mass");
    expect(mass).toHaveTextContent("0.0595");
    expect(mass).toHaveTextContent("lb");
    expect(mass).not.toHaveTextContent(/\bg\b/);
  });

  it("shows the centre of MASS apart from the volume centroid", () => {
    // The mixed-material golden's numbers: the centre of mass sits 7.34 mm
    // toward the steel body, where the volume centroid stays at x=25.
    renderInspector(
      "mm",
      {
        ...PROPERTIES,
        mass_g: 84.56,
        centroid: { x: 25, y: 0, z: 0 },
        center_of_mass: { x: 32.3368, y: 0, z: 0 },
      },
      cleanCube(),
      controls({
        assignment: {
          default_material: "aluminium_6061",
          bodies: [{ base_feature_id: "feat-2", material: "steel_1018" }],
        },
        rows: [
          bodyRow(1, "Extrude1", "aluminium_6061", 27),
          bodyRow(2, "Extrude2", "steel_1018", 57.56, "steel_1018"),
        ],
      }),
    );
    expect(screen.getByTestId("prop-center-of-mass")).toHaveTextContent(
      "32.34, 0, 0",
    );
    expect(screen.getByTestId("prop-centroid")).toHaveTextContent("25, 0, 0");
    // A mixed part quotes no single density headline — the bodies carry theirs.
    expect(screen.queryByTestId("material-density")).toBeNull();
    expect(screen.getByTestId("material-body-mass-2")).toHaveTextContent(
      "57.56 g",
    );
  });

  it("hides the centre-of-mass row when there is no material", () => {
    renderInspector("mm");
    expect(screen.queryByTestId("prop-center-of-mass")).toBeNull();
    expect(screen.getByTestId("prop-centroid")).toHaveTextContent("25.4, 50.8");
  });

  it("NAMES the body that has no material instead of saying unknown", () => {
    renderInspector(
      "mm",
      PROPERTIES,
      cleanCube(),
      controls({
        assignment: { default_material: null, bodies: [] },
        rows: [
          bodyRow(1, "Extrude1", "aluminium_6061", 27),
          bodyRow(2, "Boss", null, null),
        ],
      }),
    );
    const notice = screen.getByTestId("material-unassigned");
    expect(notice).toHaveTextContent(
      "Boss has no material, so the part has no total mass.",
    );
    expect(notice).not.toHaveTextContent("unknown");
    expect(screen.queryByTestId("prop-mass")).toBeNull();
    expect(screen.getByTestId("material-body-mass-2")).toHaveTextContent("—");
  });
});

describe("BodyInspector — what it is made of opens the picker", () => {
  const twoBodies = {
    assignment: {
      default_material: "aluminium_6061",
      bodies: [{ base_feature_id: "feat-2", material: "steel_1018" }],
    },
    rows: [
      bodyRow(1, "Extrude1", "aluminium_6061", 27),
      bodyRow(2, "Pin", "steel_1018", 57.56, "steel_1018"),
    ],
  } satisfies Partial<MaterialControls>;

  it("opens it on the whole part", () => {
    const onOpenPicker = vi.fn();
    renderInspector(
      "mm",
      PROPERTIES,
      cleanCube(),
      controls({
        assignment: { default_material: "steel_1018", bodies: [] },
        rows: [bodyRow(1, "Extrude1", "steel_1018", 247)],
        onOpenPicker,
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Material: Steel (AISI 1018). Change",
      }),
    );
    expect(onOpenPicker).toHaveBeenCalledWith(null);
  });

  it("opens it on one body of several, and names every material in the part", () => {
    const onOpenPicker = vi.fn();
    renderInspector(
      "mm",
      PROPERTIES,
      cleanCube(),
      controls({ ...twoBodies, onOpenPicker }),
    );
    expect(screen.getByTestId("material-pick")).toHaveTextContent(
      "2 materialsAluminum 6061, Steel (AISI 1018)",
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Material of Pin: Steel (AISI 1018). Change",
      }),
    );
    expect(onOpenPicker).toHaveBeenCalledWith("feat-2");
  });

  it("says why when the library or the save failed", () => {
    renderInspector(
      "mm",
      PROPERTIES,
      cleanCube(),
      controls({
        library: [],
        libraryError: "The material library is offline.",
        error: "The material was not saved.",
      }),
    );
    expect(screen.getByTestId("material-library-error")).toHaveTextContent(
      "offline",
    );
    expect(screen.getByTestId("material-error")).toHaveTextContent("not saved");
  });

  it("says From member for a body cut from its member's material", () => {
    renderInspector(
      "mm",
      PROPERTIES,
      cleanCube(),
      controls({
        rows: [
          bodyRow(1, "Joist 1", "spf_lumber", 27),
          bodyRow(2, "Joist 2", "spf_lumber", 27),
        ],
      }),
    );
    expect(screen.getByTestId("material-body-pick-1")).toHaveTextContent(
      "Spruce-pine-fir (SPF) lumber · From member",
    );
  });
});

describe("BodyInspector — the whole part under a selection", () => {
  const show = (props: { whole?: boolean; massG?: number }) =>
    render(
      <DocumentUnitProvider unit="mm">
        <BodyInspector
          name="Bracket"
          properties={{ ...PROPERTIES, mass_g: props.massG ?? null }}
          build={cleanCube()}
          material={controls()}
          selected={<p>Extrude1</p>}
          selectedIsWhole={props.whole ?? false}
        />
      </DocumentUnitProvider>,
    );

  it("keeps the mass in view and the rest one click away", () => {
    show({ massG: 237.3 });
    const fold = screen.getByRole("button", { name: "Whole part 237.3 g" });
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("prop-volume")).toBeNull();
    fireEvent.click(fold);
    expect(screen.getByText("Extrude1")).toBeInTheDocument();
    expect(screen.getByTestId("prop-volume")).toHaveTextContent("31,391.38");
    // The next thing selected finds it as it was left.
    expect(usePanelFolds.getState().open.whole).toBe(true);
  });

  it("shows the volume in place of a mass nobody can know", () => {
    show({});
    expect(screen.getByTestId("whole-part")).toHaveTextContent("31,391.38 mm³");
  });

  it("does not fold the numbers of a part's only body", () => {
    show({ whole: true });
    expect(screen.queryByTestId("whole-part")).toBeNull();
    expect(screen.getByTestId("prop-volume")).toBeInTheDocument();
  });

  it("says when features are missing from the numbers", () => {
    renderInspector("mm", PROPERTIES, strandedDownstream());
    expect(screen.getByTestId("numbers-missing")).toHaveTextContent(
      "Without the 3 features that did not build.",
    );
  });

  it("says it beside the folded number too", () => {
    render(
      <DocumentUnitProvider unit="mm">
        <BodyInspector
          name="Bracket"
          properties={PROPERTIES}
          build={strandedDownstream()}
          material={controls()}
          selected={<p>Extrude1</p>}
        />
      </DocumentUnitProvider>,
    );
    expect(screen.getByTestId("numbers-missing")).toBeInTheDocument();
  });
});
