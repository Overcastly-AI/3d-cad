import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { RibPreviewResult } from "../api/ribPreview";
import { defaultRibForm } from "../features/rib";
import { useRibPreviewStore } from "../features/ribPreviewStore";
import { RibEditor } from "./RibEditor";

const SKETCHES = [
  { id: "s1", name: "Sketch1", open: false, used: false },
  { id: "s2", name: "Sketch2", open: true, used: false },
];
const initial = defaultRibForm("s2");
const empty = { triangles: [], edges: [], volume_mm3: 0 };

function setup() {
  const onSubmit = vi.fn();
  render(
    <RibEditor
      mode="create"
      sketches={SKETCHES}
      initial={initial}
      onSubmit={onSubmit}
      onCancel={() => {}}
      saving={false}
      error={null}
    />,
  );
  return onSubmit;
}

/** Answer the request on the table, as `useRibPreview` does. */
function answer(result: RibPreviewResult) {
  act(() => {
    const { request, setResult } = useRibPreviewStore.getState();
    if (request !== null) setResult(request, result);
  });
}

afterEach(cleanup);

describe("RibEditor", () => {
  it("publishes what it would create, and clears it on close", () => {
    setup();
    expect(useRibPreviewStore.getState().request?.thickness_mm).toBe(3);
    fireEvent.change(screen.getByTestId("rib-thickness"), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByTestId("rib-direction-normal"));
    expect(useRibPreviewStore.getState().request).toMatchObject({
      thickness_mm: 2,
      direction: "normal",
    });
    cleanup();
    expect(useRibPreviewStore.getState().request).toBeNull();
  });

  it("commits on Enter", () => {
    const onSubmit = setup();
    fireEvent.keyDown(screen.getByTestId("rib-thickness"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ thickness_mm: 3, extent: "to_next" }),
    );
  });

  it("shows the kernel's refusal and holds Create until it is cured", () => {
    const onSubmit = setup();
    const error = { code: "rib_ends_open", message: "One end meets no wall." };
    answer({ ...empty, error });
    expect(screen.getByTestId("rib-error").textContent).toBe(error.message);
    fireEvent.keyDown(screen.getByTestId("rib-thickness"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();

    // A change asks again: the old refusal no longer speaks for the form.
    fireEvent.click(screen.getByTestId("rib-flip"));
    expect(screen.queryByTestId("rib-error")).toBeNull();
    answer({ ...empty, volume_mm3: 5 });
    fireEvent.click(screen.getByTestId("rib-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("asks for a depth only at a fixed depth", () => {
    setup();
    expect(screen.queryByTestId("rib-depth")).toBeNull();
    fireEvent.click(screen.getByTestId("rib-extent-depth"));
    expect(screen.getByTestId("rib-depth")).toBeTruthy();
  });
});
