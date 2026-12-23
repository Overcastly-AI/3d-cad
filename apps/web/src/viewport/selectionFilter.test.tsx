import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  useFilterOn,
  useSelectionFilterKeys,
  useSelectionFilterScope,
  useSelectionFilterStore,
  type PickKind,
} from "./selectionFilter";

function Scope({
  accepts,
  keys = true,
}: {
  accepts: PickKind[];
  keys?: boolean;
}) {
  useSelectionFilterScope(accepts, keys);
  useSelectionFilterKeys();
  return null;
}

let seen: Record<string, boolean> = {};
function Probe() {
  seen = {
    faces: useFilterOn("faces"),
    edges: useFilterOn("edges"),
    vertices: useFilterOn("vertices"),
  };
  return null;
}

const press = (key: string) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key }));
  });

afterEach(() => {
  useSelectionFilterStore.setState({ scope: null });
});

describe("selection filter", () => {
  it("the command sets the scope, every accepted kind on, the rest off", () => {
    render(
      <>
        <Scope accepts={["faces", "edges"]} />
        <Probe />
      </>,
    );
    expect(seen).toEqual({ faces: true, edges: true, vertices: false });
  });

  it("X and E toggle faces and edges; a kind out of scope ignores its key", () => {
    render(
      <>
        <Scope accepts={["edges", "vertices"]} />
        <Probe />
      </>,
    );
    press("e");
    expect(seen.edges).toBe(false);
    press("x");
    expect(seen.faces).toBe(false);
    expect(useSelectionFilterStore.getState().on.faces).toBe(true);
    press("e");
    expect(seen.edges).toBe(true);
  });

  it("keys stay with the sketcher when the scope says so", () => {
    render(
      <>
        <Scope accepts={["faces", "edges"]} keys={false} />
        <Probe />
      </>,
    );
    press("e");
    expect(seen.edges).toBe(true);
  });

  it("a one-kind scope shows no bar, so its key changes nothing", () => {
    render(
      <>
        <Scope accepts={["edges"]} />
        <Probe />
      </>,
    );
    press("e");
    expect(seen.edges).toBe(true);
  });

  it("the next command starts fresh, and leaving clears the scope", () => {
    const view = render(<Scope accepts={["faces", "edges"]} />);
    press("x");
    expect(useSelectionFilterStore.getState().on.faces).toBe(false);
    view.rerender(<Scope accepts={["edges"]} />);
    expect(useSelectionFilterStore.getState().on.faces).toBe(true);
    view.unmount();
    expect(useSelectionFilterStore.getState().scope).toBeNull();
  });
});
