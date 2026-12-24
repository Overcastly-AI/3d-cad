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
    answer({ ...empty, volume_mm3: 5 });
    fireEvent.keyDown(screen.getByTestId("rib-thickness"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ thickness_mm: 3, extent: "to_next" }),
    );
  });

  it("holds a fast Enter for the preview, then creates once", () => {
    const onSubmit = setup();
    const field = screen.getByTestId("rib-thickness");
    fireEvent.change(field, { target: { value: "2" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId("rib-submit").textContent).toContain("Checking");
    answer({ ...empty, volume_mm3: 5 });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ thickness_mm: 2 });
  });

  it("answers a fast Enter with the refusal", () => {
    const onSubmit = setup();
    fireEvent.click(screen.getByTestId("rib-submit"));
    const error = { code: "rib_ends_open", message: "One end meets no wall." };
    answer({ ...empty, error });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId("rib-error").textContent).toBe(error.message);
    // Nor does the next good preview create what nobody asked for again.
    fireEvent.click(screen.getByTestId("rib-flip"));
    answer({ ...empty, volume_mm3: 5 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("lets a held Enter go when the form changes", () => {
    const onSubmit = setup();
    const field = screen.getByTestId("rib-thickness");
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.change(field, { target: { value: "4" } });
    answer({ ...empty, volume_mm3: 5 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("lets a held Enter go when the part is left", () => {
    const onSubmit = setup();
    fireEvent.keyDown(screen.getByTestId("rib-thickness"), { key: "Enter" });
    act(() => useRibPreviewStore.getState().leave());
    answer({ ...empty, volume_mm3: 5 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("creates anyway when the preview cannot be fetched", () => {
    const onSubmit = setup();
    fireEvent.keyDown(screen.getByTestId("rib-thickness"), { key: "Enter" });
    act(() => {
      const { request, setFailure } = useRibPreviewStore.getState();
      if (request !== null) setFailure(request, "offline");
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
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

  it("asks where the thickness is measured only with a draft", () => {
    setup();
    expect(screen.queryByTestId("rib-thickness-at-base")).toBeNull();
    const field = screen.getByTestId("rib-draft");
    fireEvent.change(field, { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("rib-thickness-at-base"));
    expect(useRibPreviewStore.getState().request).toMatchObject({
      draft_angle_deg: 2,
      thickness_at: "base",
    });
    fireEvent.change(field, { target: { value: "45" } });
    expect(useRibPreviewStore.getState().request).toBeNull();
    expect(screen.getByText("Enter 0 to 30 degrees.")).toBeTruthy();
  });

  it("asks for a depth only at a fixed depth", () => {
    setup();
    expect(screen.queryByTestId("rib-depth")).toBeNull();
    fireEvent.click(screen.getByTestId("rib-extent-depth"));
    expect(screen.getByTestId("rib-depth")).toBeTruthy();
  });
});
