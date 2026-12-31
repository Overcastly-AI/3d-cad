/** A SHELL STARTED FROM A CLICKED FACE never becomes a sealed hollow unasked. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { useFacePickStore } from "../features/facePickStore";
import { defaultShellForm } from "../features/shell";
import { ShellEditor } from "./ShellEditor";

const signature = {
  subshape_type: "face",
  surface: "plane",
  centroid: { x: 0, y: 0, z: 20 },
  normal: { x: 0, y: 0, z: 1 },
  area_mm2: 4,
} as const;
const overlay = {
  meshId: "now",
  edges: [],
  vertices: [],
  faces: [
    { index: 0, planar: true, signature },
    { index: 1, planar: false, signature: null },
  ],
} as never;
const store = () => useFacePickStore.getState();
const onSubmit = vi.fn();

function shellFrom(mesh: string, face: number) {
  store().open([], { mesh, face });
  render(
    <StrictMode>
      <ShellEditor
        mode="create"
        initial={defaultShellForm()}
        bodyFeatureId="e"
        onSubmit={onSubmit}
        onCancel={() => {}}
        saving={false}
        error={null}
      />
    </StrictMode>,
  );
}
const create = () => screen.getByTestId("shell-submit");
const count = () => screen.getByTestId("shell-open-count");
const enter = () =>
  fireEvent.keyDown(screen.getByTestId("shell-thickness"), { key: "Enter" });

afterEach(() => {
  act(() => store().close());
  onSubmit.mockClear();
});

it("asks for the face again when the part changed under it", () => {
  shellFrom("before", 0);
  expect(create()).toHaveAttribute("aria-disabled", "true");
  act(() => store().setOverlay(overlay));
  expect(count()).toHaveTextContent("The part changed. Click the face again.");
  expect(create()).toHaveAttribute("aria-disabled", "true");
  enter();
  expect(onSubmit).not.toHaveBeenCalled();
  act(() => store().toggle(signature));
  expect(count()).toHaveTextContent("1 face open");
  expect(create()).not.toHaveAttribute("aria-disabled", "true");
});

it("makes the sealed hollow once Clear is pressed", () => {
  shellFrom("now", 0);
  act(() => store().setOverlayError("No answer."));
  expect(count()).toHaveTextContent("The face could not be read.");
  expect(create()).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(screen.getByTestId("shell-pick-clear"));
  expect(count()).toHaveTextContent("a sealed hollow");
  enter();
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it("says that a curved face cannot be opened", () => {
  shellFrom("now", 1);
  act(() => store().setOverlay(overlay));
  expect(screen.getByTestId("shell-curved")).toHaveTextContent(
    "Only flat faces can be opened.",
  );
  expect(create()).not.toHaveAttribute("aria-disabled", "true");
});
