/**
 * The pattern card's own keys and limit: Enter on Cancel is Cancel's, and a
 * mistyped count draws nothing and says why.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultPatternForm, type PatternForm } from "../features/pattern";
import type { PatternPreviewState } from "../viewport/patternGhost";
import { PatternEditor } from "./PatternEditor";

afterEach(cleanup);

function open(form: Partial<PatternForm> = {}) {
  const onSubmit = vi.fn();
  const onPreviewChange =
    vi.fn<(preview: PatternPreviewState | null) => void>();
  render(
    <PatternEditor
      mode="create"
      initial={{ ...defaultPatternForm(), ...form }}
      onSubmit={onSubmit}
      onCancel={vi.fn()}
      onPreviewChange={onPreviewChange}
      saving={false}
      error={null}
    />,
  );
  return { onSubmit, preview: () => onPreviewChange.mock.lastCall?.[0] };
}

describe("PatternEditor", () => {
  it("creates on Enter in a field, never on Enter on Cancel", () => {
    const { onSubmit } = open();
    fireEvent.keyDown(screen.getByRole("button", { name: /cancel/i }), {
      key: "Enter",
    });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("pattern-count"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("previews up to the limit, and past it draws nothing and says why", () => {
    const { onSubmit, preview } = open({ countInput: "500" });
    expect(preview()?.instances).toHaveLength(499);

    fireEvent.change(screen.getByTestId("pattern-count"), {
      target: { value: "30000000" },
    });
    expect(preview()).toBeNull();
    expect(screen.getByText(/at most 500 instances/)).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId("pattern-count"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("counts a grid's product, on the second count's field", () => {
    const { preview } = open({
      countInput: "500",
      secondOn: true,
      count2Input: "500",
    });
    expect(preview()).toBeNull();
    expect(screen.getByText(/This one has 250000/)).toBeTruthy();
  });
});
