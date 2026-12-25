import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { FeatureTreeResponse } from "../../api/parts";
import { LaterFeaturesNote } from "./LaterFeaturesNote";

const TREE = {
  features: [
    { id: "e", name: "Extrude1", feature: { suppressed: false } },
    { id: "h", name: "Hole1", feature: { suppressed: false } },
    { id: "e2", name: "Extrude2", feature: { suppressed: false } },
    { id: "x", name: "Extrude3", feature: { suppressed: true } },
  ],
} as unknown as FeatureTreeResponse;

describe("LaterFeaturesNote", () => {
  it("says in one line that the later features are hidden", () => {
    render(<LaterFeaturesNote tree={TREE} editedFeatureId="h" />);
    expect(screen.getByTestId("later-features-hidden")).toHaveTextContent(
      "Features after Hole1 are hidden while you edit it.",
    );
  });

  it("says nothing with the whole part drawn, or nothing shown to hide", () => {
    const { rerender, container } = render(
      <LaterFeaturesNote tree={TREE} editedFeatureId={null} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<LaterFeaturesNote tree={TREE} editedFeatureId="e2" />);
    expect(container).toBeEmptyDOMElement();
  });
});
