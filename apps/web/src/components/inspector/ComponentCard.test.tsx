import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { placeAppearances } from "../../api/appearances";
import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../../api/assemblies";
import type { MaterialAssignment } from "../../api/materials";
import { DocumentUnitProvider } from "../../units/documentUnit";
import { ComponentCard } from "./ComponentCard";

vi.mock("../../api/appearances", () => ({ placeAppearances: vi.fn() }));
vi.mock("../../api/measure", () => ({
  fetchEvaluationRequest: vi.fn(() => Promise.resolve({})),
}));
vi.mock("../../api/materials", () => ({
  fetchMaterials: () =>
    Promise.resolve([
      { key: "aluminium_6061", name: "Aluminum 6061" },
      { key: "steel_1018", name: "Steel (AISI 1018)" },
    ]),
}));

const placement = {
  position: { x: 0, y: 0, z: 0 },
  orientation: { x: 0, y: 0, z: 0, w: 1 },
};
const failed = { code: "x", message: "It failed." };
const steel = (id: string, extra: object = {}) => ({
  instance_id: id,
  part_mesh_glb_id: "sha256:a",
  placement,
  properties: {
    volume: 8000,
    mass_g: 62.96,
    bounding_box: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 20, z: 20 } },
  },
  ...extra,
});
const gone = (id: string, extra: object = {}) => ({
  instance_id: id,
  part_mesh_glb_id: null,
  placement,
  properties: null,
  error: failed,
  ...extra,
});

function show(
  kind: "part" | "assembly",
  rows: object[],
  materials: MaterialAssignment | null = null,
  features: object[] = [],
  actions: object = {},
) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DocumentUnitProvider unit="mm">
        <ComponentCard
          instance={
            {
              id: "c",
              name: "Clamp",
              ref_document_id: "d",
              ref_document_kind: kind,
              placement,
            } as unknown as InstanceResponse
          }
          evaluation={{ instances: rows } as unknown as EvaluateAssemblyResult}
          nameOf={() => "Bracket"}
          subPoses={new Map()}
          materials={materials}
          tree={{ features } as never}
          verbs={{
            state: { visibility: "solid", busy: false },
            actions: { setVisibility: () => {}, ...actions } as never,
          }}
          onClear={() => {}}
        />
      </DocumentUnitProvider>
    </QueryClientProvider>,
  );
}

const mixed = {
  default_material: "aluminium_6061",
  bodies: [{ base_feature_id: "b1", material: "steel_1018" }],
} as MaterialAssignment;
const bodiesAre = (...materials: string[]) =>
  vi.mocked(placeAppearances).mockResolvedValue({
    bodies: materials.map((material, at) => ({
      base_feature_id: `b${at + 1}`,
      material,
    })),
  } as never);

beforeEach(() => vi.mocked(placeAppearances).mockReset());

describe("ComponentCard", () => {
  it("says a sub-assembly's mass is without a part that did not build", () => {
    show("assembly", [
      steel("x", { path: ["c", "x"] }),
      gone("y", { path: ["c", "y"] }),
    ]);
    expect(screen.getByTestId("selected-mass")).toHaveTextContent("62.96");
    expect(screen.getByTestId("selected-without")).toHaveTextContent(
      "Without the part that did not build.",
    );
  });

  it("says a part's mass is without the features that failed", () => {
    show("part", [steel("c", { incomplete: failed })]);
    expect(screen.getByTestId("selected-mass")).toHaveTextContent("62.96");
    expect(screen.getByTestId("selected-without")).toHaveTextContent(
      "Without the features that did not build.",
    );
  });

  it("moves its part across the line, saying how many a copy takes", () => {
    const copyHere = vi.fn();
    show("part", [steel("c")], null, [], { partFile: { count: 4, copyHere } });
    fireEvent.click(
      screen.getByRole("button", { name: "Make a copy here (4 components)" }),
    );
    expect(copyHere).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("selected-save-out")).toBeNull();
  });

  it("says nothing beside whole numbers", () => {
    show("part", [steel("c")]);
    expect(screen.queryByTestId("selected-without")).toBeNull();
  });

  it("lists no default material that every body overrides", async () => {
    bodiesAre("steel_1018");
    show("part", [steel("c")], mixed);
    // Not a guess while geometry has yet to say which bodies there are.
    expect(screen.queryByTestId("selected-material")).toBeNull();
    expect(await screen.findByText("Steel (AISI 1018)")).toBeInTheDocument();
    expect(screen.getByTestId("selected-material")).not.toHaveTextContent(
      "Aluminum",
    );
  });

  it("lists both where a body has the default", async () => {
    bodiesAre("steel_1018", "aluminium_6061");
    show("part", [steel("c")], mixed);
    expect(
      await screen.findByText("Steel (AISI 1018), Aluminum 6061"),
    ).toBeInTheDocument();
  });

  it("asks nothing for a part with one material", async () => {
    show("part", [steel("c")], {
      default_material: "steel_1018",
      bodies: [],
    });
    expect(await screen.findByText("Steel (AISI 1018)")).toBeInTheDocument();
    expect(placeAppearances).not.toHaveBeenCalled();
  });

  it("asks what an add-on's members are made of", async () => {
    bodiesAre("steel_1018");
    show(
      "part",
      [steel("c")],
      { default_material: "aluminium_6061", bodies: [] },
      [{ feature: { type: "custom" } }],
    );
    expect(await screen.findByText("Steel (AISI 1018)")).toBeInTheDocument();
  });
});
