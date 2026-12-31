// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { UserMaterial } from "../api/ownMaterials";
import { MaterialForm } from "./MaterialForm";
import { MaterialUpdates } from "./MaterialUpdates";

afterEach(cleanup);

const type = (field: string, value: string) =>
  fireEvent.change(screen.getByTestId(`material-form-${field}`), {
    target: { value },
  });

it("keeps the typed density through a unit change, and says a refusal", async () => {
  const onSave = vi.fn(async () => "You already have a material of that name.");
  const onCancel = vi.fn();
  render(
    <MaterialForm
      start={{
        name: "",
        density_text: "",
        density_unit: "kg/m3",
        look: "steel_machined",
        source_text: "",
      }}
      editing={false}
      onSave={onSave}
      onCancel={onCancel}
      onTryLook={vi.fn()}
      onPutBack={vi.fn()}
    />,
  );
  const save = screen.getByTestId("material-form-save");
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByText("Give it a name.")).toBeTruthy();

  type("name", " Mill plate ");
  type("density", "2.810");
  type("unit", "g/cm3");
  expect(screen.getByTestId("material-form-density")).toHaveProperty(
    "value",
    "2.810",
  );
  expect(screen.getByTestId("material-form-equals").textContent).toBe(
    "2,810 kg/m³",
  );
  await act(async () => fireEvent.click(save));
  expect(onSave).toHaveBeenCalledWith({
    name: "Mill plate",
    density_text: "2.810",
    density_unit: "g/cm3",
    look: "steel_machined",
    source_text: "",
  });
  expect(screen.getByRole("alert").textContent).toContain("already have");
  fireEvent.keyDown(screen.getByTestId("material-form-name"), {
    key: "Escape",
  });
  expect(onCancel).toHaveBeenCalled();
});

it("updates the part's copy only when asked", () => {
  const held = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Mill plate",
    density_text: "2.81",
    density_unit: "g/cm3" as const,
    density_kg_m3: 2810,
    look: "steel_machined",
    source_text: "",
  };
  const now: UserMaterial = {
    ...held,
    density_text: "2.9",
    density_kg_m3: 2900,
    version: 2,
    updated_at: "",
  };
  const assignment = {
    default_material: `custom:${held.id}`,
    bodies: [],
    custom: [held],
  };
  const assign = vi.fn<(change: unknown) => Promise<boolean>>(async () => true);
  render(
    <MaterialUpdates
      assignment={assignment}
      mine={[now]}
      busy={false}
      assign={assign}
    />,
  );
  expect(assign).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("material-update-apply"));
  const change = assign.mock.calls[0]?.[0] as (one: object) => {
    custom: { density_kg_m3: number }[];
  };
  expect(change(assignment).custom[0]?.density_kg_m3).toBe(2900);
});
